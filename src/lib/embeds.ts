import { auth } from '@/lib/firebase';
import { isEmbedUrl, EMBED_MAX_BYTES } from '@/lib/embedPolicy';

/* An activity's interactive page: an HTML file a member uploads, kept one per
 * document in the `embeds` collection and served by /api/embed/<id>. The
 * activity stores only that address (`embedUrl`). The file runs inside a
 * sandbox (see api/embed/[id]/route.ts): it can show anything and run its
 * own scripts, but it can't reach the site, its sign-ins or its data. */

const EMBED_PREFIX = '/api/embed/';

export { isEmbedUrl, EMBED_MAX_BYTES };

/** Uploads the file's text and returns the address that serves it. Throws
 *  `embed-too-large`, `embed-invalid` or `embed-failed-<status>`. */
export async function uploadEmbed(html: string): Promise<string> {
  if (new TextEncoder().encode(html).length > EMBED_MAX_BYTES) throw new Error('embed-too-large');
  const user = auth?.currentUser;
  if (!user) throw new Error('not-signed-in');
  const res = await fetch(EMBED_PREFIX.slice(0, -1), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` },
    body: JSON.stringify({ html }),
  });
  const json = await res.json().catch(() => null) as { url?: string; error?: string } | null;
  if (res.status === 400) throw new Error(json?.error === 'too_large' ? 'embed-too-large' : 'embed-invalid');
  if (!res.ok || !isEmbedUrl(json?.url)) throw new Error(`embed-failed-${res.status}`);
  return json!.url!;
}
