/* POST /api/embed (signed-in members): stores one HTML file for a Hub
 * Activity's interactive section and returns the address that serves it
 * (/api/embed/<id>, see [id]/route.ts). Browsers can't write these to the
 * database directly (firestore.rules), so every upload passes here: only an
 * HTML document under the size limit is kept, and each member has a daily
 * limit. The file is never trusted: it is only ever served sandboxed. */
import { NextRequest, NextResponse } from 'next/server';
import { getFirestore } from 'firebase-admin/firestore';
import { requireRole } from '@/lib/serverAuth';
import { readJsonBody } from '@/lib/http';
import { isRateLimited } from '@/lib/rateLimit';
import { withinLimit, DAY } from '@/lib/persistentLimit';
import { adminApp } from '@/lib/firebaseAdmin';
import { MEMBER_ROLES } from '@/lib/memberAccounts';
import { EMBED_MAX_BYTES } from '@/lib/embedPolicy';

/** JSON escaping (quotes, line breaks) can make the body longer than the file. */
const MAX_BODY = 2 * EMBED_MAX_BYTES;

export async function POST(req: NextRequest) {
  const caller = await requireRole(req, [...MEMBER_ROLES]);
  if (!caller) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  if (isRateLimited(`embed-upload:${caller.uid}`, 10, 60_000)) {
    return NextResponse.json({ error: 'too_many' }, { status: 429 });
  }

  const body = await readJsonBody(req, MAX_BODY);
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
