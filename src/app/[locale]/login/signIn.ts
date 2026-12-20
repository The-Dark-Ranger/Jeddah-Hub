/* What the sign-in page's forms share. */
import {
  browserSessionPersistence, indexedDBLocalPersistence, sendEmailVerification, setPersistence, type User,
} from 'firebase/auth';
import { auth } from '@/lib/firebase';
import { KEEP_KEY } from '@/lib/sessionPolicy';

export const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,63}$/;

export const errorCodeOf = (err: unknown) => (err as { code?: string } | null)?.code ?? '';

/** Keeps the session on this device, or (a shared computer) only until the
 *  browser closes, and remembers the choice. */
export async function keepSession(keep: boolean) {
  try { localStorage.setItem(KEEP_KEY, keep ? '1' : '0'); } catch { /* storage blocked */ }
  await setPersistence(auth, keep ? indexedDBLocalPersistence : browserSessionPersistence)
    .catch(() => setPersistence(auth, browserSessionPersistence))
    .catch(() => { /* keep the default */ });
}

/** Emails the link that confirms the address, in the page's language: the
 *  hub's own email from jeddahhub.org (api/members/confirm-email), or
 *  Firebase's plainer one when that can't be sent. Too many requests is
 *  passed on as such: Firebase's email must not go around the limit. */
export async function sendConfirmLink(u: User, locale: string) {
  const res = await fetch('/api/members/confirm-email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await u.getIdToken()}` },
    body: JSON.stringify({ locale }),
  }).catch(() => null);
  if (res?.ok) return;
  if (res?.status === 429) throw Object.assign(new Error('too many requests'), { code: 'auth/too-many-requests' });
  auth.languageCode = locale;
  await sendEmailVerification(u, { url: `${window.location.origin}/${locale}/login` });
}
