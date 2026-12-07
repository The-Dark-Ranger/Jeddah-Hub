import { NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebaseAdmin';
import { FIRESTORE_REST, USE_EMULATORS } from '@/lib/emulators';
import { isRateLimited, clientIp } from '@/lib/rateLimit';
import { EMBED_CSP } from '@/lib/embedPolicy';

/* Serves an activity's uploaded HTML page (see src/lib/embeds.ts).
 *
 * The file is someone's own code, so it is always served in a sandbox: the
 * Content-Security-Policy `sandbox` directive (src/lib/embedPolicy.ts, set
 * here and in next.config.ts) gives it a unique, empty origin even when it's
 * opened directly, so its scripts can't read this site's cookies, storage or
 * sign-ins, call its APIs as the visitor, or change the page around it. Only
 * the site's own pages may frame it (frame-ancestors 'self').
 *
 * It is read with the server's own access token (the same account as the
 * upload), so it works whatever the database's public rules say; without a
 * server key it falls back to the public read that firestore.rules allows.
 *
 * Embed documents are immutable (a new upload gets a new id), so the CDN
 * keeps a found page for a year. A missing page or a failed read gets a
 * short notice instead of a blank frame, and is never cached. */

const PROJECT = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
const ID_RE = /^[A-Za-z0-9]{20}$/;

const SECURITY_HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Content-Security-Policy': EMBED_CSP,
  'X-Frame-Options': 'SAMEORIGIN',
  'X-Robots-Tag': 'noindex, nofollow',
};

/** What the frame shows when the page can't be served, in both languages. */
function notice(status: number, en: string, ar: string): NextResponse {
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body{height:100%;margin:0}body{display:grid;place-items:center;font:15px/1.6 system-ui,-apple-system,"Segoe UI",Tahoma,sans-serif;color:#64748b;background:#f8fafc;text-align:center;padding:24px;box-sizing:border-box}
@media (prefers-color-scheme:dark){body{color:#94a3b8;background:#0f172a}}p{margin:.2rem 0}</style></head>
<body><div><p>${en}</p><p dir="rtl" lang="ar">${ar}</p></div></body></html>`;
  return new NextResponse(html, { status, headers: { ...SECURITY_HEADERS, 'Cache-Control': 'no-store' } });
}

const notFound = () => notice(404, 'This interactive page is no longer available.', 'هذه الصفحة التفاعلية لم تعد متاحة.');
const unavailable = () => notice(503, "This interactive page couldn't load. Try again in a moment.", 'تعذّر تحميل هذه الصفحة التفاعلية. حاول مرة أخرى بعد قليل.');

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

/** The stored HTML, null when there's no such page, or 'error'. Read over
 *  Firestore's REST interface: the Admin SDK's own connection fails on
 *  documents of a few hundred KB ("Did not receive document"), which an
 *  uploaded page often is. */
async function readEmbed(id: string): Promise<string | null | 'error'> {
  if (!PROJECT) return 'error';
  const token = await serverToken();
  try {
    const res = await fetch(
      `${FIRESTORE_REST}/projects/${encodeURIComponent(PROJECT)}/databases/(default)/documents/embeds/${id}`,
      {
        signal: AbortSignal.timeout(10_000), cache: 'no-store',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      },
    );
    if (res.status === 404) return null;
    if (!res.ok) {
      console.error('[embed] read refused', res.status);
      return 'error';
    }
    const doc = await res.json().catch(() => null) as { fields?: { html?: { stringValue?: string } } } | null;
    return doc?.fields?.html?.stringValue || null;
  } catch (err) {
    console.error('[embed] read failed', err);
    return 'error';
  }
}

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!ID_RE.test(id) || new URL(req.url).search) return notFound();
  if (isRateLimited(`embed:${clientIp(req)}`, 120, 60_000)) return unavailable();

  const html = await readEmbed(id);
  if (html === 'error') return unavailable();
  if (html === null) return notFound();

  return new NextResponse(html, {
    headers: { ...SECURITY_HEADERS, 'Cache-Control': 'public, max-age=31536000, s-maxage=31536000, immutable' },
  });
}
