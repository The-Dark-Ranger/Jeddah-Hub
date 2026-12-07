import { NextResponse } from 'next/server';
import { FIRESTORE_REST } from '@/lib/emulators';
import { isRateLimited, clientIp } from '@/lib/rateLimit';
import { EMBED_CSP } from '@/lib/embedPolicy';

/* Serves an activity's uploaded HTML page (see src/lib/embeds.ts).
 *
 * The file is someone's own code, so it is always served in a sandbox: the
 * Content-Security-Policy `sandbox` directive (src/lib/embedPolicy.ts, set
 * here and in next.config.ts) gives it a unique, empty origin even when it's opened directly,
 * so its scripts can't read this site's cookies, storage or sign-ins, call
 * its APIs as the visitor, or change the page around it. Only the site's own
 * pages may frame it (frame-ancestors 'self').
 *
 * Embed documents are immutable (a new upload gets a new id), so the CDN
 * keeps a response for a year. */

const PROJECT = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
const ID_RE = /^[A-Za-z0-9]{20}$/;

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!PROJECT || !ID_RE.test(id) || new URL(req.url).search) return new NextResponse(null, { status: 404 });
  if (isRateLimited(`embed:${clientIp(req)}`, 120, 60_000)) return new NextResponse(null, { status: 429 });

  let res: Response;
  try {
    res = await fetch(
      `${FIRESTORE_REST}/projects/${encodeURIComponent(PROJECT)}/databases/(default)/documents/embeds/${id}`,
      { signal: AbortSignal.timeout(8000), cache: 'no-store' },
    );
  } catch {
    return new NextResponse(null, { status: 504 });
  }
  if (!res.ok) return new NextResponse(null, { status: res.status === 404 ? 404 : 502 });

  const doc = await res.json().catch(() => null) as { fields?: { html?: { stringValue?: string } } } | null;
  const html = doc?.fields?.html?.stringValue;
  if (!html) return new NextResponse(null, { status: 404 });

  return new NextResponse(html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': EMBED_CSP,
      'X-Frame-Options': 'SAMEORIGIN',
      'X-Robots-Tag': 'noindex, nofollow',
      'Cache-Control': 'public, max-age=31536000, s-maxage=31536000, immutable',
    },
  });
}
