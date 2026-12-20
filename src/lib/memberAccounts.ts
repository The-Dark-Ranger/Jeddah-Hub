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

/** A Role Assignments note such as "Incoming Shaper": the member stays off
 *  Who We Are (and the member counts) until they sign in for the first time. */
export const hideUntilSignIn = (note: string | null | undefined) => /\bincoming\b/i.test(note ?? '');

/** Roles a curator can assign; also the role a new member is listed under on Who We Are. */
export const MEMBER_ROLES = ['curator', 'vice_curator', 'impact_officer', 'shaper', 'alumni'] as const;
export type MemberRole = typeof MEMBER_ROLES[number];

/** 'not-configured': the server has no Firebase service account to create accounts with. */
export type CreateAccountResult = 'created' | 'exists' | 'failed' | 'not-configured';
