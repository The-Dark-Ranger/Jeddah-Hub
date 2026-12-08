/* Reading activity pages and site files for /api/embed (server only).
 *
 * Read with the server's own access token (the same account as the upload),
 * so it works whatever the database's public rules say; without a server key
 * it falls back to the public read that firestore.rules allows. Read over
 * Firestore's REST interface: the Admin SDK's own connection fails on
 * documents of a few hundred KB ("Did not receive document"), which an
 * uploaded page or picture often is. */
import { NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebaseAdmin';
import { FIRESTORE_REST, USE_EMULATORS } from '@/lib/emulators';
import { EMBED_CSP } from '@/lib/embedPolicy';

const PROJECT = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;

/** A Firestore REST value, as far as these documents use them. */
export interface RestValue {
  stringValue?: string;
  bytesValue?: string;
  integerValue?: string;
  arrayValue?: { values?: RestValue[] };
  mapValue?: { fields?: Record<string, RestValue> };
}
export type RestFields = Record<string, RestValue>;

/** One file of a site, as the site document lists it. */
export interface SiteFile { path: string; id: string; type: string; size: number }

export const SECURITY_HEADERS = {
  'Content-Security-Policy': EMBED_CSP,
  'X-Frame-Options': 'SAMEORIGIN',
  'X-Robots-Tag': 'noindex, nofollow',
};
export const IMMUTABLE = 'public, max-age=31536000, s-maxage=31536000, immutable';

/** What the frame shows when the page can't be served, in both languages. */
function notice(status: number, en: string, ar: string): NextResponse {
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body{height:100%;margin:0}body{display:grid;place-items:center;font:15px/1.6 system-ui,-apple-system,"Segoe UI",Tahoma,sans-serif;color:#64748b;background:#f8fafc;text-align:center;padding:24px;box-sizing:border-box}
@media (prefers-color-scheme:dark){body{color:#94a3b8;background:#0f172a}}p{margin:.2rem 0}</style></head>
<body><div><p>${en}</p><p dir="rtl" lang="ar">${ar}</p></div></body></html>`;
  return new NextResponse(html, {
    status, headers: { ...SECURITY_HEADERS, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

export const notFound = () => notice(404, 'This interactive page is no longer available.', 'هذه الصفحة التفاعلية لم تعد متاحة.');
export const unavailable = () => notice(503, "This interactive page couldn't load. Try again in a moment.", 'تعذّر تحميل هذه الصفحة التفاعلية. حاول مرة أخرى بعد قليل.');

/** The server's own access token, so the read doesn't depend on the
 *  database's public rules; null without a server key (public read). */
async function serverToken(): Promise<string | null> {
  if (USE_EMULATORS) return 'owner';
  try {
    const token = await adminApp()?.options.credential?.getAccessToken();
    return token?.access_token ?? null;
  } catch (err) {
    console.error('[embed] no server token', err);
    return null;
  }
}

/** A document's fields, null when there's no such document, or 'error'. */
export async function readFields(collection: 'embeds' | 'embed_files', id: string): Promise<RestFields | null | 'error'> {
  if (!PROJECT) return 'error';
  const token = await serverToken();
  try {
    const res = await fetch(
      `${FIRESTORE_REST}/projects/${encodeURIComponent(PROJECT)}/databases/(default)/documents/${collection}/${id}`,
      {
        signal: AbortSignal.timeout(10_000), cache: 'no-store',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      },
    );
    if (res.status === 404) return null;
    if (!res.ok) {
      console.error('[embed] read refused', collection, res.status);
      return 'error';
    }
    const doc = await res.json().catch(() => null) as { fields?: RestFields } | null;
    return doc?.fields ?? null;
  } catch (err) {
    console.error('[embed] read failed', collection, err);
    return 'error';
  }
}

/** A site document's file list and start page (null for a single page). */
export function siteOf(fields: RestFields): { files: SiteFile[]; entry: string } | null {
  const list = fields.files?.arrayValue?.values;
  const entry = fields.entry?.stringValue;
  if (!list || !entry) return null;
  const files = list.flatMap(v => {
    const f = v.mapValue?.fields;
    const path = f?.path?.stringValue, id = f?.id?.stringValue, type = f?.type?.stringValue;
    return path && id && type ? [{ path, id, type, size: Number(f?.size?.integerValue ?? 0) }] : [];
  });
  return { files, entry };
}

/** The file a request path names: exactly, then ignoring case, then a
 *  folder's index.html, then (for files uploaded without their folders)
 *  the only file with that name. */
export function findFile(files: SiteFile[], path: string): SiteFile | null {
  const lower = path.toLowerCase();
  const base = (p: string) => p.slice(p.lastIndexOf('/') + 1).toLowerCase();
  const sameName = files.filter(f => base(f.path) === base(path));
  return files.find(f => f.path === path)
    ?? files.find(f => f.path.toLowerCase() === lower)
    ?? files.find(f => f.path.toLowerCase() === `${lower.replace(/\/$/, '')}/index.html`)
    ?? (sameName.length === 1 ? sameName[0] : null);
}

/* ── Fitting the frame to the page ──────────────────────────────────────
 * Every uploaded page is served with this small script added at its end. It
 * tells the activity page around it how tall the page and its window are, so
 * the frame grows to fit and the visitor scrolls one page instead of a box
 * inside a page (ActivityEmbed.tsx). It runs inside the same sandbox as the
 * page, does nothing when the page is opened on its own, and sends only two
 * numbers and the page's path (never its query, which can hold an RSVP code),
 * addressed to this site alone. */

/** A string as a JavaScript literal that is safe inside a <script> tag:
 *  the characters that could end the tag or the line are escaped. */
const scriptString = (s: string) =>
  JSON.stringify(s).replace(/[<>/\u2028\u2029]/g, c => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

const reporter = (origin: string) => `<script>(function(){try{if(window.parent===window)return;var to=${scriptString(origin)},last='',q=0,page=location.pathname;
function send(){q=0;var d=document.documentElement,b=document.body,h=Math.ceil(Math.max(d.scrollHeight,b?b.scrollHeight:0));var v=window.innerHeight,k=h+'/'+v;if(k!==last){last=k;window.parent.postMessage({jhEmbedHeight:h,jhEmbedView:v,jhEmbedPage:page},to);}}
function soon(){if(!q)q=requestAnimationFrame(send);}
addEventListener('load',function(){last='';soon();});addEventListener('resize',soon);
if(window.ResizeObserver){var ro=new ResizeObserver(soon);ro.observe(document.documentElement);if(document.body)ro.observe(document.body);}else{setInterval(send,1000);}
soon();}catch(e){}})();</script>`;

/** The page with the height script added, just before </body> (or at the
 *  end), addressed to `origin` (the site serving it). Done on the bytes, so
 *  a page in any text encoding stays as it was. Without a plain origin, the
 *  page is served as uploaded. */
export function withHeightReporter(page: Buffer | string, origin: string): Uint8Array<ArrayBuffer> {
  const raw = typeof page === 'string' ? Buffer.from(page, 'utf8') : page;
  if (!/^https?:\/\/[a-z0-9.-]+(:\d{2,5})?$/i.test(origin)) return new Uint8Array(raw);
  // latin1 maps each byte to one character, so the index is the byte offset.
  const at = raw.toString('latin1').toLowerCase().lastIndexOf('</body>');
  const script = Buffer.from(reporter(origin), 'utf8');
  const out = at < 0 ? Buffer.concat([raw, script]) : Buffer.concat([raw.subarray(0, at), script, raw.subarray(at)]);
  return new Uint8Array(out);
}
