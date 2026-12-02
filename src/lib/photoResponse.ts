/* Server only. How the photo routes (/api/media/<id>, /api/img/…) answer:
 * the stored photo as a real image, cached by the CDN for a year (a changed
 * photo always gets a new address). A `w` of one of PHOTO_WIDTHS asks for a
 * smaller copy, for avatars, thumbnails and cards: a 44px avatar shouldn't
 * download a 1280px photo on a phone. Each size is made once per CDN
 * region and then served from the cache. */
import { NextResponse } from 'next/server';

/** The widths a page may ask for (the CDN keeps one copy of each). */
export const PHOTO_WIDTHS = [96, 192, 384, 768] as const;
export type PhotoWidth = (typeof PHOTO_WIDTHS)[number];

/** The `w` this request asks for, if it's one of PHOTO_WIDTHS. */
export function requestedWidth(req: Request): PhotoWidth | null {
  const w = Number(new URL(req.url).searchParams.get('w'));
  return (PHOTO_WIDTHS as readonly number[]).includes(w) ? (w as PhotoWidth) : null;
}

/** Larger images aren't decoded (a small file can claim a huge size and
 *  tie up the server); real photos here are at most 1920 px wide. */
const MAX_INPUT_PIXELS = 24_000_000;

/** Only `w` (see PHOTO_WIDTHS) and the photo routes' own parameters are
 *  accepted: any other value would make a new address the CDN has never
 *  seen, so each one would cost a database read and a resize. */
export function hasOnlyParams(req: Request, allowed: string[]): boolean {
  for (const key of new URL(req.url).searchParams.keys()) if (!allowed.includes(key)) return false;
  return true;
}

export async function photoResponse(bytes: Buffer, type: string, width: PhotoWidth | null): Promise<NextResponse> {
  let body: Buffer = bytes;
  let contentType = type;
  let resizeFailed = false;
  // GIFs may be animated: always served as they are.
  if (width && type !== 'image/gif') {
    try {
      const sharp = (await import('sharp')).default;
      body = await sharp(bytes, { limitInputPixels: MAX_INPUT_PIXELS }).rotate().resize({ width, withoutEnlargement: true }).webp({ quality: 76 }).toBuffer();
      contentType = 'image/webp';
    } catch (err) {
      // No image library on this server, or a photo it can't read: the
      // full photo still works.
      console.error('[photo] could not make a smaller copy', err);
      resizeFailed = true;
    }
  }
  return new NextResponse(new Uint8Array(body), {
    headers: {
      'Content-Type': contentType,
      // A full photo standing in for a failed resize is kept only briefly,
      // so the small copy is tried again rather than cached for a year.
      'Cache-Control': resizeFailed
        ? 'public, max-age=300, s-maxage=300'
        : 'public, max-age=31536000, s-maxage=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
