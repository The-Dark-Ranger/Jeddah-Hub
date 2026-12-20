/* POST /api/members/forgot-password: emails a member the link to choose a new
 * password (src/lib/emails/password.ts), in the language of the sign-in page.
 *
 * The answer is the same whether or not the address has an account, and the
 * lookup happens after it is sent, so neither the reply nor its timing tells
 * anyone who is a member. The link carries Firebase's one-time code to this
 * site's sign-in page (/{locale}/login?mode=resetPassword&oobCode=…).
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
import { withinLimit, withinEmailBudget, HOUR, DAY } from '@/lib/persistentLimit';
import { isBlockedBot } from '@/lib/botCheck';
import { requestHost, verifyRecaptchaToken } from '@/lib/serverRecaptcha';
import { isValidEmail } from '@/lib/validateEmail';
import { adminApp } from '@/lib/firebaseAdmin';
import { emailConfigured, sendEmail } from '@/lib/email';
import { passwordReset } from '@/lib/emails/password';
import { SITE_URL } from '@/lib/seo';

/** The page's own minimum: one field takes a person at least this long. */
const MIN_FILL_MS = 1000;

async function sendLink(app: App, email: string, lang: 'en' | 'ar', origin: string) {
  // Per address, so nobody can fill a member's inbox from many networks.
  if (!(await withinLimit(`forgot-email:${email}`, 3, HOUR)) || !(await withinLimit(`forgot-email-day:${email}`, 6, DAY))) return;
  try {
    const auth = getAuth(app);
    const account = await auth.getUserByEmail(email);
    if (account.disabled || !(await withinEmailBudget())) return;
    const code = new URL(await auth.generatePasswordResetLink(email)).searchParams.get('oobCode');
    if (!code) return;
    const name = await getFirestore(app).doc(`users/${account.uid}`).get()
      .then(d => (lang === 'ar' && d.get('displayNameAr')) || d.get('displayName'))
      .catch(() => null);
    const url = `${origin}/${lang}/login?mode=resetPassword&oobCode=${encodeURIComponent(code)}`;
    await sendEmail(passwordReset({ lang, email, name: typeof name === 'string' ? name : null, url }));
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    // No such member: nothing to send, and nothing to say about it.
    if (code !== 'auth/user-not-found') console.error('[forgot-password] failed:', code);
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
  if (!(await withinLimit(`forgot-network:${network}`, 20, HOUR))) return json({ error: 'too_many' }, 429);

  const app = adminApp();
  if (!app || !emailConfigured()) return json({ error: 'unavailable' }, 503);

  const lang = body?.locale === 'ar' ? 'ar' : 'en';
  const origin = siteOrigin(req, SITE_URL);
  after(() => sendLink(app, email, lang, origin));
  return json({ ok: true });
}
