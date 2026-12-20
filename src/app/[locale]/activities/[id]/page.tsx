import type { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import ActivityClient, { type Activity } from './ActivityClient';
import { getInitiatives } from '@/lib/publicData';
import { activityPath, slugify } from '@/lib/slug';
import { isPublicActivity } from '@/lib/listedActivities';
import { alternateLanguages, SITE_URL } from '@/lib/seo';

/* Built on first visit (no list ahead of time), then served from the CDN
 * and rebuilt at most every 60 seconds, or straight away after a dashboard
 * edit refreshes the public data. */
export const revalidate = 60;
export function generateStaticParams() { return []; }

const decode = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };

/* URLs resolve the same way the browser fallback does: `slug` field, then a
 * slug of the title, then a bare doc id. Only Hub Activities match, and a
 * hidden one is treated as not there. */
function findActivity(all: Record<string, unknown>[], rawId: string): Activity | null {
  const activities = all.filter(isPublicActivity) as unknown as Activity[];
  return activities.find(a => a.slug === rawId)
    ?? activities.find(a => slugify(a.title || '') === rawId)
    ?? activities.find(a => a.id === rawId)
    ?? null;
}

/* What a shared link shows (WhatsApp, Instagram, X, search results): the
 * activity's own title, line and picture, and its own address. */
export async function generateMetadata({ params }: { params: Promise<{ locale: string; id: string }> }): Promise<Metadata> {
  const { locale, id } = await params;
  const all = await getInitiatives();
  const activity = all ? findActivity(all, decode(id)) : null;
  if (!activity) return {};
  const title = activity.title;
  const description = (activity.subtitle || activity.description || '').slice(0, 200) || undefined;
  const path = activityPath(activity);
  const images = activity.imageUrl ? [activity.imageUrl] : undefined;
  return {
    title,
    description,
    alternates: { canonical: `/${locale}${path}`, languages: alternateLanguages(path) },
    openGraph: { type: 'website', siteName: 'Jeddah Hub', title, description, url: `${SITE_URL}/${locale}${path}`, images },
    twitter: { card: images ? 'summary_large_image' : 'summary', title, description, images },
  };
}

/* The activity is loaded on the server so it arrives inside the page. */
export default async function ActivityPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const all = await getInitiatives();
  if (!all) return <ActivityClient />;
  return <ActivityClient initial={findActivity(all, decode(id))} />;
}
