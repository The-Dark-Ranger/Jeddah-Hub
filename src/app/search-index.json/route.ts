/* GET /search-index.json: what the site's search looks through (title, a
 * line of text and the address of every initiative, live or past activity
 * and published post). Only what visitors can already see. Served from the
 * CDN. Asked for when search is opened. */
import { NextResponse } from 'next/server';
import { getInitiatives, getPublishedBlogs } from '@/lib/publicData';
import { activityPath, initiativePath, newsPath } from '@/lib/slug';
import { listedActivities } from '@/lib/listedActivities';
import type { SearchEntry } from '@/lib/searchIndex';

export const dynamic = 'force-dynamic';
/** Kept by the CDN for a minute, then refreshed behind the scenes. */
const CACHE = { 'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=600' };

const text = (v: unknown, max = 160) => (typeof v === 'string' && v ? v.slice(0, max) : undefined);

export async function GET() {
  const [initiatives, posts] = await Promise.all([getInitiatives(), getPublishedBlogs()]);
  // Couldn't be read: say so, or the browser would keep an empty list.
  if (!initiatives || !posts) return NextResponse.json({ error: 'unavailable' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  const { current, past } = listedActivities(initiatives);
  const entries: SearchEntry[] = [
    ...initiatives.filter(d => !d.type).map((d): SearchEntry => ({
      kind: 'initiative', title: text(d.title) ?? '', titleAr: text(d.titleAr),
      text: text(d.description), textAr: text(d.descriptionAr), href: initiativePath(d as { id: string; title?: string; slug?: string }),
    })),
    ...[...current, ...past].map((a): SearchEntry => ({ kind: 'activity', title: a.title, text: text(a.subtitle || a.description), href: activityPath(a) })),
    ...posts.map((d): SearchEntry => ({
      kind: 'post', title: text(d.title) ?? '', text: text(d.excerpt) ?? text(d.content), href: newsPath(d as { id: string; title?: string; slug?: string }),
    })),
  ].filter(e => e.title);
  return NextResponse.json(entries, { headers: CACHE });
}
