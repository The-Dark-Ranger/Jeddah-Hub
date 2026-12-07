/* The Content-Security-Policy for an uploaded activity page (/api/embed/<id>),
 * shared by next.config.ts and the route so the two can never disagree.
 *  - `sandbox` without allow-same-origin: the page gets an empty, unique
 *    origin, so it can't touch this site's cookies, storage or sign-ins,
 *    even when opened in its own tab. It may run scripts, send forms and
 *    fetch requests to other sites, open links in new tabs (which then
 *    behave normally), show alerts and download files (e.g. a calendar file).
 *  - only this site's own pages may frame it.
 *  - no plugins, and no <base> tag to redirect its relative links. */
export const EMBED_CSP = [
  'sandbox allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads',
  "frame-ancestors 'self'",
  "object-src 'none'",
  "base-uri 'none'",
].join('; ');

/** The same permissions, for the <iframe sandbox> attribute. */
export const EMBED_SANDBOX = 'allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads';

/** An activity's embed address: the site's own route and a document id. */
export function isEmbedUrl(value: unknown): value is string {
  return typeof value === 'string' && /^\/api\/embed\/[A-Za-z0-9]{20}$/.test(value);
}

/** An uploaded page's largest size in bytes: Firestore keeps a document
 *  under 1 MiB, and this leaves room for the rest of it. */
export const EMBED_MAX_BYTES = 900_000;
