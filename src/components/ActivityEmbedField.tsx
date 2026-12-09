'use client';

/* Activity editor field for an optional interactive page, shown on the
 * activity's page in a sandboxed frame: one HTML file, or a whole site (its
 * pages, scripts, styles and pictures) chosen as files, a folder or a .zip,
 * or dropped on the field. Everything is uploaded as soon as it is chosen
 * (src/lib/embeds.ts) and the activity keeps only the page's address. */
import { useEffect, useId, useRef, useState, type DragEvent } from 'react';
import { useTranslations } from 'next-intl';
import { EMBED_MAX_BYTES, uploadEmbed, uploadEmbedFiles, saveEmbedSite, type UploadedFile } from '@/lib/embeds';
import { EMBED_FILE_MAX_BYTES, EMBED_SANDBOX, EMBED_SITE_MAX_BYTES, EMBED_SITE_MAX_FILES, isEmbedUrl } from '@/lib/embedPolicy';
import { expandZips, fromDrop, fromInput, prepareSite, type PickedFile } from '@/lib/embedFiles';
import { formatBytes } from '@/lib/imageCompress';
import type { ActivityFormData } from '@/lib/activityTypes';
import styles from './ActivityEmbedField.module.css';

interface Props {
  form: ActivityFormData;
  setForm: (update: (f: ActivityFormData) => ActivityFormData) => void;
}

/** What was uploaded this visit, so the start page can still be changed. */
interface Uploaded { summary: string; files: UploadedFile[]; pages: string[]; entry: string }

/** The preview's two screens: a phone, and a computer drawn at full size and scaled to fit. */
const SCREENS = { phone: { width: 390, height: 720 }, computer: { width: 1280, height: 800 } } as const;
type Screen = keyof typeof SCREENS;

const KB = (n: number) => Math.round(n / 1000);
const MB = (n: number) => Math.round(n / 1_000_000);
const list = (names: string[]) => names.length > 4 ? `${names.slice(0, 4).join(', ')} +${names.length - 4}` : names.join(', ');

export default function ActivityEmbedField({ form, setForm }: Props) {
  const t = useTranslations('Dashboard');
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState('');
  const [notes, setNotes] = useState<string[]>([]);
  const [uploaded, setUploaded] = useState<Uploaded | null>(null);
  const [dragging, setDragging] = useState(false);
  const [screen, setScreen] = useState<Screen>('phone');
  const boxRef = useRef<HTMLDivElement>(null);
  const [boxWidth, setBoxWidth] = useState(0);
  // The preview scales to the editor's width, which changes with the window.
  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const watch = new ResizeObserver(([entry]) => setBoxWidth(entry.contentRect.width));
    watch.observe(box);
    return () => watch.disconnect();
  }, [form.embedUrl]);
  const size = SCREENS[screen];
  // The frame's edge sits outside the page's own width (thicker on the phone).
  const edge = screen === 'phone' ? 16 : 2;
  const scale = boxWidth ? Math.min(1, boxWidth / (size.width + edge)) : 1;

  const failMessage = (code: string) => {
    const at = code.indexOf(':');
    const kind = at < 0 ? code : code.slice(0, at), name = at < 0 ? '' : code.slice(at + 1);
    if (kind === 'embed-too-large') return t('embedSiteTooLarge', { files: EMBED_SITE_MAX_FILES, max: MB(EMBED_SITE_MAX_BYTES) });
    if (kind === 'embed-invalid') return t('embedNotHtml');
    if (kind === 'embed-failed-429' || kind === 'embed-file-429') return t('embedTooMany');
    if (kind === 'embed-file-too_large') return t('embedFileTooLarge', { name, max: KB(EMBED_FILE_MAX_BYTES) });
    if (kind.startsWith('embed-file-') && name && !/-\d+$/.test(kind)) return t('embedFileRefused', { name });
    return t('embedFailed');
  };

  const run = async (gather: () => Promise<PickedFile[]>) => {
    setError(''); setNotes([]); setBusy(true);
    try {
      const site = await prepareSite(await expandZips(await gather()));
      const note = [
        site.skipped.length ? t('embedSkipped', { names: list(site.skipped) }) : '',
        site.shrunk.length ? t('embedShrunk', { names: list(site.shrunk) }) : '',
      ].filter(Boolean);
      if (!site.entry) { setError(site.files.length || site.skipped.length ? t('embedNoPage') : t('embedNotHtml')); return; }
      if (site.tooLarge.length) { setError(t('embedFileTooLarge', { name: site.tooLarge[0], max: KB(EMBED_FILE_MAX_BYTES) })); return; }
      const total = site.files.reduce((n, f) => n + f.blob.size, 0);
      if (site.files.length > EMBED_SITE_MAX_FILES || total > EMBED_SITE_MAX_BYTES) {
        setError(t('embedSiteTooLarge', { files: EMBED_SITE_MAX_FILES, max: MB(EMBED_SITE_MAX_BYTES) }));
        return;
      }

      // One page on its own keeps the simpler single-file form.
      if (site.files.length === 1) {
        if (total > EMBED_MAX_BYTES) { setError(t('embedFileTooLarge', { name: site.entry, max: KB(EMBED_MAX_BYTES) })); return; }
        const url = await uploadEmbed(await site.files[0].blob.text());
        setForm(f => ({ ...f, embedUrl: url }));
        setUploaded({ summary: site.entry, files: [], pages: [], entry: site.entry });
        setNotes(note);
        return;
      }

      setProgress({ done: 0, total: site.files.length });
      const files = await uploadEmbedFiles(site.files, done => setProgress({ done, total: site.files.length }));
      const url = await saveEmbedSite(files, site.entry);
      setForm(f => ({ ...f, embedUrl: url }));
      setUploaded({
        summary: t('embedSiteSummary', { count: files.length, size: formatBytes(total) }),
        files, pages: site.pages, entry: site.entry,
      });
      setNotes(note);
    } catch (err) {
      setError(failMessage(err instanceof Error ? err.message : ''));
    } finally {
      setBusy(false); setProgress(null);
    }
  };

  /** A different start page: the same files listed again (nothing re-uploaded). */
  const changeEntry = async (entry: string) => {
    if (!uploaded) return;
    setError(''); setBusy(true);
    try {
      const url = await saveEmbedSite(uploaded.files, entry);
      setForm(f => ({ ...f, embedUrl: url }));
      setUploaded({ ...uploaded, entry });
    } catch (err) {
      setError(failMessage(err instanceof Error ? err.message : ''));
    } finally {
      setBusy(false);
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (busy) return;
    // The dropped items must be read now: the browser empties them afterwards.
    const dropped = fromDrop(e.dataTransfer);
    void run(() => dropped);
  };

  return (
    <fieldset
      className={styles.fieldset + (dragging ? ' ' + styles.dragging : '')}
      onDragOver={e => { e.preventDefault(); if (!busy) setDragging(true); }}
      onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false); }}
      onDrop={onDrop}
    >
      <legend className={styles.legend}>{t('embedLegend')}</legend>
      <p className={styles.hint} id={`${id}-hint`}>
        {t('embedHint', { fileMax: KB(EMBED_FILE_MAX_BYTES), siteMax: MB(EMBED_SITE_MAX_BYTES) })}
      </p>

      {isEmbedUrl(form.embedUrl) ? (<>
        <div className={styles.screens} role="group" aria-label={t('embedPreviewAs')}>
          {(Object.keys(SCREENS) as Screen[]).map(s => (
            <button key={s} type="button" className={styles.screenBtn} aria-pressed={screen === s} onClick={() => setScreen(s)}>
              {t(s === 'phone' ? 'embedPhone' : 'embedComputer')}
            </button>
          ))}
        </div>
        <div ref={boxRef} className={styles.previewBox} style={{ height: Math.round((size.height + edge) * scale) }}>
          <iframe
            key={form.embedUrl}
            src={form.embedUrl}
            title={t('embedPreview')}
            className={styles.previewFrame + (screen === 'phone' ? ' ' + styles.previewPhone : '')}
            style={{ width: size.width, height: size.height, transform: `scale(${scale})` }}
            sandbox={EMBED_SANDBOX}
            referrerPolicy="no-referrer"
          />
        </div>
        <div className={styles.row}>
          <span className={styles.attached}>{uploaded?.summary || t('embedAttached')}</span>
          {uploaded && uploaded.pages.length > 1 && (
            <label className={styles.entry}>
              {t('embedStartPage')}
              <select value={uploaded.entry} disabled={busy} onChange={e => void changeEntry(e.target.value)}>
                {uploaded.pages.map(p => <option key={p} value={p}>{p}</option>)}
              </select>
            </label>
          )}
          <a className={styles.link} href={form.embedUrl} target="_blank" rel="noopener noreferrer">{t('embedPreview')}</a>
          <button type="button" className={styles.removeBtn} disabled={busy}
            onClick={() => { setForm(f => ({ ...f, embedUrl: '' })); setUploaded(null); setNotes([]); }}>
            {t('embedRemove')}
          </button>
        </div>
      </>) : null}

      <div className={styles.row}>
        <label className={styles.fileBtn}>
          <input
            type="file" multiple className={styles.fileInput} disabled={busy}
            aria-describedby={`${id}-hint`}
            onChange={e => { const files = fromInput(e.target.files ?? []); e.target.value = ''; if (files.length) void run(async () => files); }}
          />
          {t('embedChoose')}
        </label>
        <label className={styles.fileBtn}>
          <input
            type="file" className={styles.fileInput} disabled={busy}
            ref={el => { el?.setAttribute('webkitdirectory', ''); }}
            aria-describedby={`${id}-hint`}
            onChange={e => { const files = fromInput(e.target.files ?? []); e.target.value = ''; if (files.length) void run(async () => files); }}
          />
          {t('embedChooseFolder')}
        </label>
        <span className={styles.status}>{t('embedDrop')}</span>
      </div>
      {busy && (
        <p className={styles.status} role="status">
          {progress ? t('embedUploadingFiles', progress) : t('embedUploading')}
          {progress && <progress className={styles.progress} value={progress.done} max={progress.total} />}
        </p>
      )}
      {notes.map(n => <p key={n} className={styles.status}>{n}</p>)}
      {error && <p className={styles.error} role="alert">{error}</p>}
    </fieldset>
  );
}
