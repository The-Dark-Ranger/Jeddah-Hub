import type { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import ProjectClient, { type Initiative, type InitiativeData, type UserRecord } from './ProjectClient';
import { getInitiatives, getPublicProfiles } from '@/lib/publicData';
import { initiativePath, slugify } from '@/lib/slug';
import { alternateLanguages, SITE_URL } from '@/lib/seo';

/* Built on first visit (no list ahead of time), then served from the CDN
 * and rebuilt at most every 60 seconds, or straight away after a dashboard
 * edit refreshes the public data. */
export const revalidate = 60;
export function generateStaticParams() { return []; }

const decode = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };

/* URLs resolve the same way the browser fallback does: `slug` field, then a
 * slug of the title, then old "name--docId" or bare-id links. Hub Activities
 * are excluded. */
function findInitiative(real: Initiative[], rawId: string): Initiative | null {
  const legacyId = rawId.includes('--') ? rawId.slice(rawId.lastIndexOf('--') + 2) : rawId;
  return real.find(d => d.slug === rawId)
    ?? real.find(d => slugify(d.title || '') === rawId)
    ?? real.find(d => d.id === legacyId)
    ?? null;
}

const initiativesOf = (all: Record<string, unknown>[]) => all.filter(d => !d.type) as unknown as Initiative[];

/* What a shared link shows (WhatsApp, Instagram, X, search results): the
 * initiative's own name, summary and picture in the page's language, and
 * its own address. */
export async function generateMetadata({ params }: { params: Promise<{ locale: string; id: string }> }): Promise<Metadata> {
  const { locale, id } = await params;
  const all = await getInitiatives();
  const initiative = all ? findInitiative(initiativesOf(all), decode(id)) : null;
  if (!initiative) return {};
  const ar = locale === 'ar';
  const title = (ar && initiative.titleAr) || initiative.title;
  const description = ((ar && initiative.descriptionAr) || initiative.description || '').slice(0, 200) || undefined;
  const path = initiativePath(initiative);
  const picture = initiative.imageUrl || initiative.images?.[0];
  const images = picture ? [picture] : undefined;
  return {
    title,
    description,
    alternates: { canonical: `/${locale}${path}`, languages: alternateLanguages(path) },
    openGraph: { type: 'website', siteName: 'Jeddah Hub', title, description, url: `${SITE_URL}/${locale}${path}`, images },
    twitter: { card: images ? 'summary_large_image' : 'summary', title, description, images },
  };
}

/* The initiative, its members' public profiles and related initiatives are
 * loaded on the server so they arrive inside the page. */
export default async function InitiativePage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const [all, profiles] = await Promise.all([getInitiatives(), getPublicProfiles()]);
  if (!all) return <ProjectClient />;

  const real = initiativesOf(all);
  const initiative = findInitiative(real, decode(id));

  let related: Initiative[] = [];
  let users: UserRecord[] = [];
  if (initiative) {
    // "More initiatives": same category first, then active before archived.
    related = real
      .filter(o => o.id !== initiative.id)
      .sort((x, y) =>
        Number(y.category === initiative.category) - Number(x.category === initiative.category)
        || Number(y.status !== 'archived') - Number(x.status !== 'archived'))
      .slice(0, 3);
    const memberIds = new Set((initiative.members ?? []).map(m => m.userId).filter(Boolean));
    users = (profiles ?? []).filter(p => memberIds.has(p.id)) as unknown as UserRecord[];
  }

  const initial: InitiativeData = { initiative, related, users };
  return <ProjectClient initial={initial} />;
}
