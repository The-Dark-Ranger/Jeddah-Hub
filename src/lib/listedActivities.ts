/* Which Hub Activities visitors can browse. Two switches decide it:
 * - Hidden (`active` false): on no public page at all, not even its own.
 * - Archived, and not hidden: listed under Past Activities.
 * Visible and not archived is what's on now (and on the homepage). */
export interface ListedActivity {
  id: string; title: string; subtitle?: string; description?: string; date?: string; startsAt?: string; location?: string;
  imageUrl?: string; color?: string; kind?: string; slug?: string;
}

/** Whether visitors may see this Hub Activity anywhere on the site. */
export function isPublicActivity(d: { type?: unknown; active?: unknown }): boolean {
  return d.type === 'hub_activity' && d.active === true;
}

const created = (d: Record<string, unknown>) => (typeof d.createdAt === 'string' ? Date.parse(d.createdAt) || 0 : 0);

export function listedActivities(all: Record<string, unknown>[]): { current: ListedActivity[]; past: ListedActivity[] } {
  const activities = all.filter(d => isPublicActivity(d) && typeof d.title === 'string' && d.title).sort((a, b) => created(b) - created(a));
  const list = (keep: (d: Record<string, unknown>) => boolean) => activities.filter(keep) as unknown as ListedActivity[];
  return { current: list(d => d.archived !== true), past: list(d => d.archived === true) };
}
