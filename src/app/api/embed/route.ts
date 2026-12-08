/* POST /api/embed (signed-in members): stores a Hub Activity's interactive
 * page and returns the address that serves it (/api/embed/<id>, see
 * [id]/route.ts). Either one HTML file ({ html }), or a whole site
 * ({ files: [{ path, id }], entry }) whose files were uploaded one by one
 * through POST /api/embed/file: the site lists them by path, with the page
 * it opens on. Browsers can't write these to the database directly
 * (firestore.rules), so every upload passes here: only an HTML document
 * under the size limit is kept, a site's files must all be the member's own
 * uploads and of the kind their names say, and each member has a daily
 * limit. Nothing here is trusted: it is only ever served sandboxed. */
import { NextRequest, NextResponse } from 'next/server';
import { getFirestore } from 'firebase-admin/firestore';
import { requireRole } from '@/lib/serverAuth';
import { readJsonBody } from '@/lib/http';
import { isRateLimited } from '@/lib/rateLimit';
import { withinLimit, DAY } from '@/lib/persistentLimit';
import { adminApp } from '@/lib/firebaseAdmin';
import { MEMBER_ROLES } from '@/lib/memberAccounts';
import {
  EMBED_MAX_BYTES, EMBED_SITE_MAX_BYTES, EMBED_SITE_MAX_FILES, cleanEmbedPath, embedTypeOf, isEmbedId,
} from '@/lib/embedPolicy';

/** JSON escaping (quotes, line breaks) can make the body longer than the file. */
const MAX_BODY = 2 * EMBED_MAX_BYTES;

export async function POST(req: NextRequest) {
  const caller = await requireRole(req, [...MEMBER_ROLES]);
  if (!caller) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  if (isRateLimited(`embed-upload:${caller.uid}`, 10, 60_000)) {
    return NextResponse.json({ error: 'too_many' }, { status: 429 });
  }

  const body = await readJsonBody(req, MAX_BODY);
  if (Array.isArray(body?.files)) return saveSite(caller.uid, body.files, body.entry);
  const html = typeof body?.html === 'string' ? body.html : '';
  if (Buffer.byteLength(html, 'utf8') > EMBED_MAX_BYTES) {
    return NextResponse.json({ error: 'too_large' }, { status: 400 });
  }
  // Text that looks like a web page: an HTML tag near the start, and no
  // NUL bytes (a binary file renamed .html).
  if (!html.trim() || html.includes('\0') || !/<(!doctype|html|head|body|meta|div|main|section|style|script)\b/i.test(html.slice(0, 4000))) {
    return NextResponse.json({ error: 'invalid' }, { status: 400 });
  }
  if (!(await withinLimit(`embed-upload:${caller.uid}`, 20, DAY))) {
    return NextResponse.json({ error: 'too_many' }, { status: 429 });
  }

  const app = adminApp();
  if (!app) return NextResponse.json({ error: 'unavailable' }, { status: 503 });
  const ref = await getFirestore(app).collection('embeds').add({
    html, uploadedBy: caller.uid, createdAt: new Date().toISOString(),
  });
  return NextResponse.json({ url: `/api/embed/${ref.id}` });
}

/** A whole site: checks every listed file, then stores the list. */
async function saveSite(uid: string, rawFiles: unknown[], rawEntry: unknown) {
  const bad = (error = 'invalid') => NextResponse.json({ error }, { status: 400 });
  if (!rawFiles.length || rawFiles.length > EMBED_SITE_MAX_FILES) return bad(rawFiles.length ? 'too_large' : 'invalid');
  const listed: { path: string; id: string; type: string }[] = [];
  const seen = new Set<string>();
  for (const raw of rawFiles) {
    const item = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
    const path = typeof item.path === 'string' ? cleanEmbedPath(item.path) : null;
    const type = path && embedTypeOf(path);
    if (!path || !type || !isEmbedId(item.id) || seen.has(path.toLowerCase())) return bad();
    seen.add(path.toLowerCase());
    listed.push({ path, id: item.id, type });
  }
  const entry = typeof rawEntry === 'string' ? cleanEmbedPath(rawEntry) : null;
  if (!entry || embedTypeOf(entry) !== 'text/html' || !listed.some(f => f.path === entry)) return bad();
  if (!(await withinLimit(`embed-upload:${uid}`, 20, DAY))) {
    return NextResponse.json({ error: 'too_many' }, { status: 429 });
  }

  const app = adminApp();
  if (!app) return NextResponse.json({ error: 'unavailable' }, { status: 503 });
  const db = getFirestore(app);
  // Only the small fields: the files themselves can be close to 1 MiB each.
  const snaps = await db.getAll(...listed.map(f => db.collection('embed_files').doc(f.id)),
    { fieldMask: ['uploadedBy', 'type', 'size'] });
  let total = 0;
  const files = [];
  for (const [i, snap] of snaps.entries()) {
    const f = listed[i];
    if (!snap.exists || snap.get('uploadedBy') !== uid || snap.get('type') !== f.type) return bad();
    const size = Number(snap.get('size')) || 0;
    total += size;
    files.push({ ...f, size });
  }
  if (total > EMBED_SITE_MAX_BYTES) return bad('too_large');

  const ref = await db.collection('embeds').add({
    files, entry, size: total, uploadedBy: uid, createdAt: new Date().toISOString(),
  });
  return NextResponse.json({ url: `/api/embed/${ref.id}` });
}
