/* Calendar: who "everyone in the hub" is, for events that invite every
 * member (allMembers). Current members only: alumni aren't invited.
 * No imports, so the server (lib/calendarGoogle.ts) and the screens agree. */
export const EVERYONE_ROLES = ['curator', 'vice_curator', 'impact_officer', 'shaper'];

/** A stored role in any spelling ("Vice Curator", "vice_curator") counts. */
export const isEveryoneRole = (role: unknown) =>
  typeof role === 'string' && EVERYONE_ROLES.includes(role.toLowerCase().replace(/\s+/g, '_'));
