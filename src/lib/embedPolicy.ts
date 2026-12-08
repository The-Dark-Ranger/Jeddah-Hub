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

/* ── Whole sites: several pages, scripts, styles and pictures ──────────────
 * Each file is its own document (`embed_files`), under the same 1 MiB limit,
 * and the site (`embeds`) lists them by path. It is served from
 * /api/embed/<id>/<path>, so the pages' relative links (assets/hero.webp,
 * config.js, rsvp.html) work as they did on the author's computer. */

/** One file's largest size in bytes. */
export const EMBED_FILE_MAX_BYTES = 900_000;
/** A whole site's largest size and file count. */
export const EMBED_SITE_MAX_BYTES = 15_000_000;
export const EMBED_SITE_MAX_FILES = 120;

/** The kinds of file a site may hold, by extension, and how they're served. */
export const EMBED_TYPES: Readonly<Record<string, string>> = {
  html: 'text/html', htm: 'text/html',
  css: 'text/css', js: 'text/javascript', mjs: 'text/javascript',
  json: 'application/json', txt: 'text/plain', csv: 'text/csv', xml: 'application/xml',
  svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
  gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', ico: 'image/x-icon',
  woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf',
  mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4',
  mp4: 'video/mp4', webm: 'video/webm', pdf: 'application/pdf',
};

/** The served type for a file path, or null for a kind a site can't hold. */
export function embedTypeOf(path: string): string | null {
  const ext = /\.([a-z0-9]+)$/i.exec(path)?.[1]?.toLowerCase();
  return (ext && EMBED_TYPES[ext]) || null;
}

/** A tidy relative path (forward slashes, no leading slash, no `.` or `..`
 *  parts, sensible characters), or null when it can't be one. */
export function cleanEmbedPath(raw: string): string | null {
  const parts = raw.replace(/\\/g, '/').split('/').filter(p => p && p !== '.');
  if (!parts.length || parts.some(p => p === '..' || p.length > 120)) return null;
  const path = parts.join('/');
  if (path.length > 300 || /[\u0000-\u001f"<>\\|?*#%]/.test(path)) return null;
  return path;
}

/** A file document's id, as Firestore makes them. */
export function isEmbedId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9]{20}$/.test(value);
}
