import { NextResponse } from 'next/server';
import { FIRESTORE_REST } from '@/lib/emulators';
import { isRateLimited, clientIp } from '@/lib/rateLimit';
import { hasOnlyParams, photoResponse, requestedWidth } from '@/lib/photoResponse';

/* Serves a photo stored in the Firestore `media` collection (one document per
 * photo, see src/lib/media.ts) as a real image, so pages keep using a plain
 * <img src="/api/media/<id>"> (with ?w= for a smaller copy, see
 * lib/photoResponse.ts). Media documents are immutable, a new upload
 * always gets a new id, so responses are cached for a year at the CDN.
 * What reaches this code missed that cache and costs a database read, so
 * one visitor gets a generous but limited number per minute. */

const PROJECT = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
const ID_RE = /^[A-Za-z0-9]{20}$/;
const DATA_RE = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/;

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!PROJECT || !ID_RE.test(id) || !hasOnlyParams(req, ['w'])) return new NextResponse(null, { status: 404 });
  if (isRateLimited(`media:${clientIp(req)}`, 240, 60_000)) return new NextResponse(null, { status: 429 });

  let res: Response;
  try {
    res = await fetch(
      `${FIRESTORE_REST}/projects/${encodeURIComponent(PROJECT)}/databases/(default)/documents/media/${id}`,
      { signal: AbortSignal.timeout(8000), cache: 'no-store' },
    );
  } catch {
    return new NextResponse(null, { status: 504 });
  }
  if (!res.ok) return new NextResponse(null, { status: res.status === 404 ? 404 : 502 });

  const doc = await res.json().catch(() => null) as { fields?: { data?: { stringValue?: string } } } | null;
  const match = doc?.fields?.data?.stringValue?.match(DATA_RE);
  if (!match) return new NextResponse(null, { status: 404 });

  return photoResponse(Buffer.from(match[2], 'base64'), match[1], requestedWidth(req));
}
