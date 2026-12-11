/** Canonical production domain, already the address used throughout the
 *  transactional emails (welcome, invite, newsletter notify), so this is
 *  the single place other SEO code (sitemap, robots, per-page canonical
 *  URLs) should read it from instead of repeating the literal string. */
export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://jeddahhub.org';

export const LOCALES = ['en', 'ar'] as const;

/** `alternates.languages` map for a given path, e.g. alternateLanguages('/about')
 *  → { en: '/en/about', ar: '/ar/about' }. Matches the shape Next's Metadata
 *  API expects directly. */
export function alternateLanguages(path: string): Record<string, string> {
  const clean = path.startsWith('/') ? path : `/${path}`;
  return Object.fromEntries(LOCALES.map(l => [l, `/${l}${clean === '/' ? '' : clean}`]));
}

/** The short link to share for a page: the site and the page's own path,
 *  e.g. shareLink('/activities/funding-your-dreams') →
 *  https://jeddahhub.org/activities/funding-your-dreams. No language part:
 *  the site opens it in the reader's own language (src/proxy.ts). */
export function shareLink(path: string): string {
  return `${SITE_URL}${path.startsWith('/') ? path : `/${path}`}`;
}

/** Tags that apps and ad networks add to a link to follow who clicked it
 *  (Instagram and Facebook add utm_… and fbclid to a link in a bio). The
 *  site reads none of them. */
const TRACKING_PARAM = /^(?:utm_\w+|fbclid|gclid|gbraid|wbraid|dclid|msclkid|igshid|igsh|ttclid|twclid|li_fat_id|mc_cid|mc_eid|_ga|_gl)$/i;

/** `url` without tracking tags, or null when it has none. */
export function withoutTracking(url: URL): URL | null {
  const found = [...url.searchParams.keys()].filter(k => TRACKING_PARAM.test(k));
  if (found.length === 0) return null;
  const clean = new URL(url);
  for (const k of found) clean.searchParams.delete(k);
  return clean;
}
