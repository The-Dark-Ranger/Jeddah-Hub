/* Gathering a site's files in the browser before they are uploaded
 * (src/lib/embeds.ts): from a chosen folder, several chosen files, a .zip,
 * or anything dropped on the field. Paths keep their folders (assets/…), so
 * the pages' relative links still work once served; the folder that holds
 * everything is dropped, so index.html sits at the top. System clutter is
 * left out, kinds a site can't hold are reported, and pictures over the
 * per-file limit are shrunk to fit. */
import { EMBED_FILE_MAX_BYTES, cleanEmbedPath, embedTypeOf } from '@/lib/embedPolicy';

export interface PickedFile { path: string; blob: Blob }
export interface PreparedSite {
  files: PickedFile[];
  /** The page the site opens on. */
  entry: string;
  /** Every page, for choosing a different start page. */
  pages: string[];
  /** Files left out: kinds a site can't hold. */
  skipped: string[];
  /** Pictures that were shrunk to fit the per-file limit. */
  shrunk: string[];
  /** Files still over the limit. */
  tooLarge: string[];
}

const CLUTTER = /(^|\/)(__MACOSX|\.[^/]*|Thumbs\.db|desktop\.ini)(\/|$)/i;

/** Files from an <input type="file">, with their folders when a folder was chosen. */
export function fromInput(list: FileList | File[]): PickedFile[] {
  return Array.from(list).map(f => ({ path: f.webkitRelativePath || f.name, blob: f }));
}

/** Everything in a .zip. */
export async function fromZip(zip: Blob): Promise<PickedFile[]> {
  const { default: JSZip } = await import('jszip');
  const archive = await JSZip.loadAsync(zip);
  const entries = Object.values(archive.files).filter(e => !e.dir);
  return Promise.all(entries.map(async e => ({ path: e.name, blob: await e.async('blob') })));
}

/** Files and folders dropped on the page. */
export async function fromDrop(data: DataTransfer): Promise<PickedFile[]> {
  const roots = Array.from(data.items)
    .map(item => (item.kind === 'file' && 'webkitGetAsEntry' in item ? item.webkitGetAsEntry() : null))
    .filter((e): e is FileSystemEntry => !!e);
  if (!roots.length) return fromInput(data.files);
  const out: PickedFile[] = [];
  const walk = async (entry: FileSystemEntry, prefix: string): Promise<void> => {
    if (entry.isFile) {
      const file = await new Promise<File>((ok, fail) => (entry as FileSystemFileEntry).file(ok, fail));
      out.push({ path: prefix + entry.name, blob: file });
      return;
    }
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    // A folder is read in batches until an empty one comes back.
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((ok, fail) => reader.readEntries(ok, fail));
      if (!batch.length) break;
      for (const child of batch) await walk(child, `${prefix}${entry.name}/`);
    }
  };
  for (const root of roots) await walk(root, '');
  return out;
}

/** A .zip among the picked files is opened and its contents used instead. */
export async function expandZips(files: PickedFile[]): Promise<PickedFile[]> {
  const out: PickedFile[] = [];
  for (const f of files) {
    if (/\.zip$/i.test(f.path)) out.push(...await fromZip(f.blob));
    else out.push(f);
  }
  return out;
}

/** Tidies the picked files into a site. */
export async function prepareSite(picked: PickedFile[]): Promise<PreparedSite> {
  const skipped: string[] = [];
  let files: PickedFile[] = [];
  const seen = new Set<string>();
  for (const f of picked) {
    if (CLUTTER.test(f.path.replace(/\\/g, '/'))) continue;
    const path = cleanEmbedPath(f.path);
    if (!path || !embedTypeOf(path)) { skipped.push(f.path.split(/[\\/]/).pop() || f.path); continue; }
    if (seen.has(path.toLowerCase())) continue;
    seen.add(path.toLowerCase());
    files.push({ path, blob: f.blob });
  }

  // Drop the one folder everything sits in (my-site/index.html → index.html).
  for (;;) {
    const top = files[0]?.path.split('/')[0];
    if (!top || !files.every(f => f.path.startsWith(`${top}/`))) break;
    files = files.map(f => ({ ...f, path: f.path.slice(top.length + 1) }));
  }

  const pages = files.map(f => f.path).filter(p => embedTypeOf(p) === 'text/html')
    .sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b));
  const entry = pages.find(p => p.toLowerCase() === 'index.html')
    ?? pages.find(p => /(^|\/)index\.html?$/i.test(p)) ?? pages[0] ?? '';

  const shrunk: string[] = [];
  const tooLarge: string[] = [];
  files = await Promise.all(files.map(async f => {
    if (f.blob.size <= EMBED_FILE_MAX_BYTES) return f;
    const smaller = await shrinkImage(f);
    if (smaller) { shrunk.push(f.path); return { ...f, blob: smaller }; }
    tooLarge.push(f.path);
    return f;
  }));

  return { files, entry, pages, skipped, shrunk, tooLarge };
}

/** A smaller copy of a large picture in the same format, or null. */
async function shrinkImage(f: PickedFile): Promise<Blob | null> {
  const type = embedTypeOf(f.path);
  if (type !== 'image/png' && type !== 'image/jpeg' && type !== 'image/webp') return null;
  try {
    const bitmap = await createImageBitmap(f.blob);
    let scale = Math.min(1, 2400 / Math.max(bitmap.width, bitmap.height));
    for (let i = 0; i < 8; i++, scale *= 0.8) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>(ok => canvas.toBlob(ok, type, 0.85));
      // Some browsers can't write WebP and quietly give PNG instead.
      if (!blob || blob.type !== type) return null;
      if (blob.size <= EMBED_FILE_MAX_BYTES) return blob;
    }
  } catch { /* not a picture the browser can read */ }
  return null;
}
