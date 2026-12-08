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

/** One uploaded file of a site: its path in the site and its document. */
export interface UploadedFile { path: string; id: string }

async function token(): Promise<string> {
  const user = auth?.currentUser;
  if (!user) throw new Error('not-signed-in');
  return user.getIdToken();
}

/** Uploads a site's files a few at a time, reporting each one done, and
 *  returns them. Throws `embed-file-<status>:<path>` for a refused file. */
export async function uploadEmbedFiles(
  files: { path: string; blob: Blob }[], onDone: (count: number) => void,
): Promise<UploadedFile[]> {
  const bearer = await token();
  const out: UploadedFile[] = new Array(files.length);
  let next = 0, done = 0;
  const worker = async () => {
    while (next < files.length) {
      const i = next++;
      const { path, blob } = files[i];
      const res = await fetch(`${EMBED_PREFIX}file`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream', 'X-File-Path': encodeURIComponent(path), Authorization: `Bearer ${bearer}` },
        body: blob,
      });
      const json = await res.json().catch(() => null) as { id?: string; error?: string } | null;
      if (!res.ok || !json?.id) throw new Error(`embed-file-${res.status === 400 ? json?.error ?? 'invalid' : res.status}:${path}`);
      out[i] = { path, id: json.id };
      onDone(++done);
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, files.length) }, worker));
  return out;
}

/** Lists uploaded files as one site opening on `entry`; returns its address.
 *  Throws `embed-too-large`, `embed-invalid` or `embed-failed-<status>`. */
export async function saveEmbedSite(files: UploadedFile[], entry: string): Promise<string> {
  const res = await fetch(EMBED_PREFIX.slice(0, -1), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await token()}` },
    body: JSON.stringify({ files, entry }),
  });
  const json = await res.json().catch(() => null) as { url?: string; error?: string } | null;
  if (res.status === 400) throw new Error(json?.error === 'too_large' ? 'embed-too-large' : 'embed-invalid');
  if (!res.ok || !isEmbedUrl(json?.url)) throw new Error(`embed-failed-${res.status}`);
  return json!.url!;
}
