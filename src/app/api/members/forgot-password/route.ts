/* POST /api/members/forgot-password: emails a member the link to choose a new
 * password (src/lib/emails/password.ts), in the language of the sign-in page.
 *
 * The answer is the same whether or not the address has an account, and the
 * lookup happens after it is sent, so neither the reply nor its timing tells
 * anyone who is a member. Only a hub member's address gets an email; any
 * other is refused silently, and a network that keeps trying them is ignored
 * for a day and reported to the hub inbox. The link carries Firebase's
 * one-time code to this site's sign-in page
 * (/{locale}/login#mode=resetPassword&oobCode=…).
 *
 * Answers 503 when the email can't be sent from here (no Resend key, no
 * service account): the page then asks Firebase to send its own, plainer
 * email. That depends on the setup, never on the address. */
import { after, type NextRequest } from 'next/server';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import type { App } from 'firebase-admin/app';
import { readJsonBody, siteOrigin } from '@/lib/http';
import { isBotSubmission, isCrossSite, json } from '@/lib/formGuard';
import { isRateLimited, clientIp } from '@/lib/rateLimit';
import { countUse, limitReached, withinLimit, withinEmailBudget, HOUR, DAY } from '@/lib/persistentLimit';
import { isBlockedBot } from '@/lib/botCheck';
import { requestHost, verifyRecaptchaToken } from '@/lib/serverRecaptcha';
import { isValidEmail } from '@/lib/validateEmail';
import { adminApp } from '@/lib/firebaseAdmin';
import { emailConfigured, sendEmail } from '@/lib/email';
import { passwordReset, resetGuessingAlert } from '@/lib/emails/password';
import { SITE_URL } from '@/lib/seo';
import { normalizeRole } from '@/lib/role';
import { MEMBER_ROLES } from '@/lib/memberAccounts';

/** The page's own minimum: one field takes a person at least this long. */
const MIN_FILL_MS = 1000;

/** Addresses that aren't members', from one network in a day, before it is
 *  treated as someone guessing. A few are typos. */
const MAX_UNKNOWN = 8;

/** The member's account, or null: no account, a disabled one, or one that
 *  belongs to nobody in the hub (no role, and none waiting for them). */
async function memberAccount(app: App, email: string) {
  let account;
  try {
    account = await getAuth(app).getUserByEmail(email);
  } catch (err) {
    if ((err as { code?: string } | null)?.code === 'auth/user-not-found') return null;
    throw err;
  }
  if (account.disabled) return null;
  const db = getFirestore(app);
  const profile = await db.doc(`users/${account.uid}`).get();
  const isMember = [profile.get('role'), (await db.doc(`role_assignments/${email}`).get()).get('role')]
    .some(r => (MEMBER_ROLES as readonly string[]).includes(normalizeRole(typeof r === 'string' ? r : '')));
  return isMember ? { uid: account.uid, profile } : null;
}

/** Runs after the reply has gone. Every refusal here is silent: the person
 *  asking sees the same page, so a guesser learns nothing, not even that
 *  they were noticed. */
async function sendLink(app: App, email: string, lang: 'en' | 'ar', origin: string, network: string) {
  try {
    const guesses = `forgot-unknown:${network}`;
    if (await limitReached(guesses, MAX_UNKNOWN, DAY)) return;
    // Per address, so nobody can fill a member's inbox from many networks.
    // If the counters can't be read, nothing is sent.
    if (!(await withinLimit(`forgot-email:${email}`, 3, HOUR, { failClosed: true }))
        || !(await withinLimit(`forgot-email-day:${email}`, 6, DAY, { failClosed: true }))) return;

    const member = await memberAccount(app, email);
    if (!member) {
      const uses = await countUse(guesses, MAX_UNKNOWN, DAY);
      if (uses === MAX_UNKNOWN) {
        console.warn('[forgot-password] many unknown addresses from one network: ignoring it for a day');
        // At most a few of these a day, however many networks are used.
        if (await withinLimit('forgot-alert', 3, DAY, { failClosed: true })) await sendEmail(resetGuessingAlert({ attempts: uses }));
      }
      return;
    }
    if (!(await withinEmailBudget())) return;
    const code = new URL(await getAuth(app).generatePasswordResetLink(email)).searchParams.get('oobCode');
    if (!code) return;
    const name = (lang === 'ar' && member.profile.get('displayNameAr')) || member.profile.get('displayName');
    // After the #: browsers never send that part to any server, so the code
    // stays out of request logs.
    const url = `${origin}/${lang}/login#mode=resetPassword&oobCode=${encodeURIComponent(code)}`;
    await sendEmail(passwordReset({ lang, email, name: typeof name === 'string' ? name : null, url }));
  } catch (err) {
    console.error('[forgot-password] failed:', (err as { code?: string } | null)?.code);
  }
}

export async function POST(req: NextRequest) {
  if (isCrossSite(req)) return json({ error: 'denied' }, 403);
  const network = clientIp(req);
  if (isRateLimited(`forgot:${network}`, 6, 10 * 60_000)) return json({ error: 'too_many' }, 429);
  if (await isBlockedBot('forgot-password')) return json({ error: 'denied' }, 403);

  const body = await readJsonBody(req);
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!isValidEmail(email)) return json({ error: 'invalid_email' }, 400);
  // A bot's submission gets the usual answer and nothing happens.
  if (isBotSubmission(body, MIN_FILL_MS)) return json({ ok: true });
  if (!(await verifyRecaptchaToken(body?.token, { action: 'forgot', host: requestHost(req) }))) return json({ error: 'check_failed' }, 400);
  if (!(await withinLimit(`forgot-network:${network}`, 20, HOUR, { failClosed: true }))) return json({ error: 'too_many' }, 429);

  const app = adminApp();
  if (!app || !emailConfigured()) return json({ error: 'unavailable' }, 503);

  const lang = body?.locale === 'ar' ? 'ar' : 'en';
  const origin = siteOrigin(req, SITE_URL);
  after(() => sendLink(app, email, lang, origin, network));
  return json({ ok: true });
}
