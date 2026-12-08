/* POST /api/embed/file (signed-in members): stores one file of an activity's
 * uploaded site (a page, script, style sheet, picture, font…) and returns its
 * id; POST /api/embed then lists the files as one site. The body is the
 * file's own bytes; the X-File-Path header (URI-encoded) gives its name,
 * which decides the kind of file it is and how it will be served. Only the
 * kinds in EMBED_TYPES are kept, each under the size limit, with a daily
 * limit per member. Files are never trusted: they are only ever served
 * sandboxed (src/lib/embedPolicy.ts). */
import { NextRequest, NextResponse } from 'next/server';
import { getFirestore } from 'firebase-admin/firestore';
import { requireRole } from '@/lib/serverAuth';
import { isRateLimited } from '@/lib/rateLimit';
import { withinLimit, DAY } from '@/lib/persistentLimit';
import { adminApp } from '@/lib/firebaseAdmin';
import { MEMBER_ROLES } from '@/lib/memberAccounts';
import { EMBED_FILE_MAX_BYTES, cleanEmbedPath, embedTypeOf } from '@/lib/embedPolicy';

export async function POST(req: NextRequest) {
  const caller = await requireRole(req, [...MEMBER_ROLES]);
  if (!caller) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  if (isRateLimited(`embed-file:${caller.uid}`, 150, 60_000)) {
    return NextResponse.json({ error: 'too_many' }, { status: 429 });
  }

  let path: string | null = null;
  try { path = cleanEmbedPath(decodeURIComponent(req.headers.get('x-file-path') ?? '')); } catch { /* bad encoding */ }
  const type = path && embedTypeOf(path);
  if (!path || !type) return NextResponse.json({ error: 'unsupported' }, { status: 400 });

  if (Number(req.headers.get('content-length') ?? 0) > EMBED_FILE_MAX_BYTES) {
    return NextResponse.json({ error: 'too_large' }, { status: 400 });
  }
  const data = Buffer.from(await req.arrayBuffer().catch(() => new ArrayBuffer(0)));
  if (data.length > EMBED_FILE_MAX_BYTES) return NextResponse.json({ error: 'too_large' }, { status: 400 });
  // A page or script is text: a NUL byte means a binary file given a text name.
  if (type.startsWith('text/') && data.includes(0)) {
    return NextResponse.json({ error: 'invalid' }, { status: 400 });
  }
  if (!(await withinLimit(`embed-file:${caller.uid}`, 600, DAY))) {
    return NextResponse.json({ error: 'too_many' }, { status: 429 });
  }

  const app = adminApp();
  if (!app) return NextResponse.json({ error: 'unavailable' }, { status: 503 });
  const ref = await getFirestore(app).collection('embed_files').add({
    data, type, size: data.length, uploadedBy: caller.uid, createdAt: new Date().toISOString(),
  });
  return NextResponse.json({ id: ref.id, type, size: data.length });
}
