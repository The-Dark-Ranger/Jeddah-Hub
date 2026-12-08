import { NextResponse } from 'next/server';
import { isRateLimited, clientIp } from '@/lib/rateLimit';
import { IMMUTABLE, SECURITY_HEADERS, notFound, readFields, siteOf, unavailable, withHeightReporter } from '@/lib/embedStore';

/* Serves an activity's uploaded HTML page (see src/lib/embeds.ts), or, for a
 * whole site, sends the frame on to the site's start page
 * (/api/embed/<id>/<entry>, see [...path]/route.ts), so its relative links
 * resolve inside the site.
 *
 * The file is someone's own code, so it is always served in a sandbox: the
 * Content-Security-Policy `sandbox` directive (src/lib/embedPolicy.ts, set
 * here and in next.config.ts) gives it a unique, empty origin even when it's
 * opened directly, so its scripts can't read this site's cookies, storage or
 * sign-ins, call its APIs as the visitor, or change the page around it. Only
 * the site's own pages may frame it (frame-ancestors 'self').
 *
 * Embed documents are immutable (a new upload gets a new id), so the CDN
 * keeps a found page for a year. A missing page or a failed read gets a
 * short notice instead of a blank frame, and is never cached. */

const ID_RE = /^[A-Za-z0-9]{20}$/;

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!ID_RE.test(id) || new URL(req.url).search) return notFound();
  if (isRateLimited(`embed:${clientIp(req)}`, 120, 60_000)) return unavailable();

  const fields = await readFields('embeds', id);
  if (fields === 'error') return unavailable();
  if (fields === null) return notFound();

  const site = siteOf(fields);
  if (site) {
    const entry = site.entry.split('/').map(encodeURIComponent).join('/');
    return new NextResponse(null, {
      status: 307,
      headers: { ...SECURITY_HEADERS, Location: `/api/embed/${id}/${entry}`, 'Cache-Control': IMMUTABLE },
    });
  }

  const html = fields.html?.stringValue;
  if (!html) return notFound();
  return new NextResponse(withHeightReporter(html, new URL(req.url).origin), {
    headers: { ...SECURITY_HEADERS, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': IMMUTABLE },
  });
}
