import { NextResponse } from 'next/server';
import { isRateLimited, clientIp } from '@/lib/rateLimit';
import { IMMUTABLE, SECURITY_HEADERS, findFile, notFound, readFields, siteOf, unavailable, withHeightReporter } from '@/lib/embedStore';

/* Serves one file of an activity's uploaded site: /api/embed/<site>/<path>,
 * e.g. index.html, rsvp.html, config.js or assets/hero.webp. Every file gets
 * the same sandbox as a single page (see ../route.ts), so a page opened from
 * here, or straight from its address, still can't reach this site.
 *
 * Unlike a single page, a query string is allowed (an emailed link such as
 * rsvp.html?e=…&c=…), and any page of the site may fetch the others
 * (Access-Control-Allow-Origin): a sandboxed page has no origin of its own,
 * so without it the browser would refuse it its own data files. Everything
 * here is public already. */

const ID_RE = /^[A-Za-z0-9]{20}$/;
const TEXT = /^(text\/|application\/(json|xml)|image\/svg\+xml)/;

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!ID_RE.test(id)) return notFound();
  // A page asks for all its pictures and scripts at once; the CDN answers
  // most of them after the first visit.
  if (isRateLimited(`embed-file:${clientIp(req)}`, 600, 60_000)) return unavailable();

  let path: string;
  try {
    path = decodeURIComponent(new URL(req.url).pathname.slice(`/api/embed/${id}/`.length));
  } catch {
    return notFound();
  }

  const fields = await readFields('embeds', id);
  if (fields === 'error') return unavailable();
  const site = fields && siteOf(fields);
  const file = site && findFile(site.files, path);
  if (!file) return notFound();

  const data = await readFields('embed_files', file.id);
  if (data === 'error') return unavailable();
  const bytes = data?.data?.bytesValue;
  if (bytes === undefined) return notFound();

  const raw = Buffer.from(bytes, 'base64');
  // Pages get the height script (see embedStore.ts); everything else is served as uploaded.
  const body = file.type === 'text/html' ? withHeightReporter(raw, new URL(req.url).origin) : new Uint8Array(raw);
  return new NextResponse(body, {
    headers: {
      ...SECURITY_HEADERS,
      'Content-Type': TEXT.test(file.type) ? `${file.type}; charset=utf-8` : file.type,
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': IMMUTABLE,
    },
  });
}
