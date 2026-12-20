/* Changing a password: the way to the form on My Profile, the reminder to
 * replace a one-time password, and what happens after a change. */
import type { User } from 'firebase/auth';

export const PASSWORD_FORM_ID = 'password';
export const PASSWORD_FORM_HREF = `/dashboard/shaper/profile#${PASSWORD_FORM_ID}`;

/** Scrolls to the form and briefly highlights it. The form only exists once
 *  the profile has loaded, so the browser's own jump to #password finds
 *  nothing when arriving from another page: My Profile calls this after
 *  loading, and links on the same page call it directly. */
export function showPasswordForm() {
  const form = document.getElementById(PASSWORD_FORM_ID);
  if (!form) return;
  form.scrollIntoView({ behavior: 'smooth', block: 'start' });
  form.setAttribute('data-highlight', 'true');
  setTimeout(() => form.removeAttribute('data-highlight'), 2200);
}

/** Set when this device's member signed in with a one-time password, until
 *  they choose their own. Kept on the device, not the tab: closing the tab
 *  must not end the reminder. Every sign-in sets or clears it. */
const MUST_CHANGE_KEY = 'jh-default-pw';

export function mustChangePassword(): boolean {
  try { return typeof window !== 'undefined' && localStorage.getItem(MUST_CHANGE_KEY) === '1'; } catch { return false; }
}

export function setMustChangePassword(must: boolean) {
  try {
    if (must) localStorage.setItem(MUST_CHANGE_KEY, '1');
    else localStorage.removeItem(MUST_CHANGE_KEY);
  } catch { /* storage blocked */ }
}

/** After a member changed their password: signs out their other devices and
 *  emails them a notice (api/members/password-changed). Best effort, and
 *  waited for at most a few seconds: the new password is already saved. */
export async function reportPasswordChange(user: User, locale: string) {
  try {
    const res = await fetch('/api/members/password-changed', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken(true)}` },
      body: JSON.stringify({ locale }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) console.warn('[password] other devices were not told:', res.status);
  } catch (err) {
    console.warn('[password] other devices were not told', err);
  }
}
