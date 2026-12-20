/* POST /api/members/password-changed: called by the browser right after a
 * member chose a new password (My Profile, or the link from a reset email).
 *
 * Signs out every other device at once, as revokeSessions.ts does, but keeps
 * the sign-in that asked: Firebase alone would let the others carry on for up
 * to an hour. Then emails the member that the password changed, so a change
 * they didn't make doesn't go unnoticed. Does nothing unless Firebase itself
 * says the password changed just now. */
import type { NextRequest } from 'next/server';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { requireSignedIn } from '@/lib/serverAuth';
import { readJsonBody } from '@/lib/http';
import { json } from '@/lib/formGuard';
import { isRateLimited } from '@/lib/rateLimit';
import { withinLimit, DAY } from '@/lib/persistentLimit';
import { adminApp } from '@/lib/firebaseAdmin';
import { sendEmail } from '@/lib/email';
import { passwordChanged } from '@/lib/emails/password';

const JUST_NOW_MS = 10 * 60_000;

export async function POST(req: NextRequest) {
  const caller = await requireSignedIn(req);
  if (!caller) return json({ error: 'unauthorized' }, 401);
  if (isRateLimited(`password-changed:${caller.uid}`, 5, 10 * 60_000)) return json({ error: 'too_many' }, 429);
  const app = adminApp();
  if (!app) return json({ error: 'unavailable' }, 503);

  const lang = (await readJsonBody(req))?.locale === 'ar' ? 'ar' : 'en';
  try {
    const account = await getAuth(app).getUser(caller.uid);
    // Firebase moves this forward whenever the password changes.
    const changedAt = Date.parse(account.tokensValidAfterTime ?? '');
    if (!Number.isFinite(changedAt) || Date.now() - changedAt > JUST_NOW_MS) return json({ error: 'not_changed' }, 409);

    const db = getFirestore(app);
    const ref = db.doc(`session_revocations/${caller.uid}`);
    // Everything signed in before the caller's own sign-in; never moved back.
    await db.runTransaction(async tx => {
      const before = Number((await tx.get(ref)).get('at')) || 0;
      tx.set(ref, { at: Math.max(before, caller.authTime - 1) });
    });

    if (account.email && await withinLimit(`password-changed:${caller.uid}`, 10, DAY)) {
      const me = await db.doc(`users/${caller.uid}`).get();
      const name = (lang === 'ar' && me.get('displayNameAr')) || me.get('displayName');
      await sendEmail(passwordChanged({ lang, email: account.email, name: typeof name === 'string' ? name : null }));
    }
    return json({ ok: true });
  } catch (err) {
    console.error('[password-changed] failed:', (err as { code?: string } | null)?.code);
    return json({ error: 'unavailable' }, 503);
  }
}
