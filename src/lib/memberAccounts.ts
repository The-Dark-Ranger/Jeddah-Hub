/* Shared by the browser and the /api/members/create-account route.
 *
 * Curator-created accounts start with a random one-time password
 * (generateTempPassword in firebaseAdmin.ts). After signing in with one, the
 * dashboard keeps the member on My Profile until they choose their own
 * password (mustChangePassword in passwordForm.ts). */

/** Minimum length for a member's own password. */
export const PASSWORD_MIN = 8;

/** True for a password the member didn't choose: a one-time "Tmp-XXXX-XXXX-XXXX"
 *  password, or anything shorter than the minimum (older accounts were
 *  created with a short shared password). */
export function isTemporaryPassword(pw: string): boolean {
  return /^Tmp-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(pw) || pw.length < PASSWORD_MIN;
}

/** True for a password someone would guess early on: a very common one, one
 *  character or short run repeated, a plain sequence, or the member's own
 *  email name or the hub's name with little added. */
export function isEasyToGuess(pw: string, email = ''): boolean {
  const p = pw.toLowerCase().replace(/[@4]/g, 'a').replace(/0/g, 'o').replace(/[$5]/g, 's').replace(/3/g, 'e').replace(/[1!]/g, 'i');
  const raw = pw.toLowerCase();
  if (/^(.{1,3})\1+$/.test(raw)) return true;
  if (['01234567890123456789', '98765432109876543210', 'abcdefghijklmnopqrstuvwxyz', 'qwertyuiopasdfghjklzxcvbnm'].some(s => s.includes(raw))) return true;
  const own = email.toLowerCase().split('@')[0].replace(/[^a-z]/g, '');
  const words = ['password', 'passwort', 'qwerty', 'iloveyou', 'welcome', 'letmein', 'admin', 'jeddah', 'jeddahhub', 'shaper', 'shapers', 'globalshapers', 'saudi', 'football', 'monkey', 'dragon', ...(own.length >= 4 ? [own] : [])];
  // Only the word, with digits or symbols around it.
  return [raw, p].some(v => words.includes(v.replace(/^[^a-z]+|[^a-z]+$/g, ''))) || words.includes(p.replace(/[^a-z]/g, '').replace(/(i|o|e|s)+$/, ''));
}

/** A Role Assignments note such as "Incoming Shaper": the member stays off
 *  Who We Are (and the member counts) until they sign in for the first time. */
export const hideUntilSignIn = (note: string | null | undefined) => /\bincoming\b/i.test(note ?? '');

/** Roles a curator can assign; also the role a new member is listed under on Who We Are. */
export const MEMBER_ROLES = ['curator', 'vice_curator', 'impact_officer', 'shaper', 'alumni'] as const;
export type MemberRole = typeof MEMBER_ROLES[number];

/** 'not-configured': the server has no Firebase service account to create accounts with. */
export type CreateAccountResult = 'created' | 'exists' | 'failed' | 'not-configured';
