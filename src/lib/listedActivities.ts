/* Which Hub Activities visitors can browse: those live on the homepage, and
 * past ones (archived). One a curator has only hidden is in neither list. */
export interface ListedActivity {
  id: string; title: string; subtitle?: string; description?: string; date?: string; startsAt?: string; location?: string;
  imageUrl?: string; color?: string; kind?: string; slug?: string;
}

const created = (d: Record<string, unknown>) => (typeof d.createdAt === 'string' ? Date.parse(d.createdAt) || 0 : 0);

export function listedActivities(all: Record<string, unknown>[]): { current: ListedActivity[]; past: ListedActivity[] } {
  const activities = all.filter(d => d.type === 'hub_activity' && typeof d.title === 'string' && d.title).sort((a, b) => created(b) - created(a));
  const list = (keep: (d: Record<string, unknown>) => boolean) => activities.filter(keep) as unknown as ListedActivity[];
  return { current: list(d => d.active === true && d.archived !== true), past: list(d => d.archived === true) };
}
