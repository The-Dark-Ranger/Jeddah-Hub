'use client';

/* Activity editor field for an optional interactive page: an HTML file
 * (a mini-site, a registration deck, a game…) shown on the activity's page
 * in a sandboxed frame. The file is uploaded as soon as it is chosen
 * (src/lib/embeds.ts) and the activity keeps only its address. */
import { useId, useState } from 'react';
import { useTranslations } from 'next-intl';
import { EMBED_MAX_BYTES, uploadEmbed } from '@/lib/embeds';
import { EMBED_SANDBOX } from '@/lib/embedPolicy';
import type { ActivityFormData } from '@/lib/activityTypes';
import styles from './ActivityEmbedField.module.css';

interface Props {
  form: ActivityFormData;
  setForm: (update: (f: ActivityFormData) => ActivityFormData) => void;
}

export default function ActivityEmbedField({ form, setForm }: Props) {
  const t = useTranslations('Dashboard');
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fileName, setFileName] = useState('');

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setError('');
    const isHtml = /\.html?$/i.test(file.name) || file.type === 'text/html';
    if (!isHtml) { setError(t('embedNotHtml')); return; }
    if (file.size > EMBED_MAX_BYTES) { setError(t('embedTooLarge', { max: Math.round(EMBED_MAX_BYTES / 1000) })); return; }
    setBusy(true);
    try {
      const url = await uploadEmbed(await file.text());
      setForm(f => ({ ...f, embedUrl: url }));
      setFileName(file.name);
    } catch (err) {
      const code = err instanceof Error ? err.message : '';
      setError(code === 'embed-too-large' ? t('embedTooLarge', { max: Math.round(EMBED_MAX_BYTES / 1000) })
        : code === 'embed-invalid' ? t('embedNotHtml')
        : code === 'embed-failed-429' ? t('embedTooMany')
        : t('embedFailed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <fieldset className={styles.fieldset}>
      <legend className={styles.legend}>{t('embedLegend')}</legend>
      <p className={styles.hint} id={`${id}-hint`}>{t('embedHint')}</p>

      {form.embedUrl ? (<>
        <iframe
          key={form.embedUrl}
          src={form.embedUrl}
          title={t('embedPreview')}
          className={styles.previewFrame}
          sandbox={EMBED_SANDBOX}
          referrerPolicy="no-referrer"
        />
        <div className={styles.row}>
          <span className={styles.attached}>{fileName || t('embedAttached')}</span>
          <a className={styles.link} href={form.embedUrl} target="_blank" rel="noopener noreferrer">{t('embedPreview')}</a>
          <button type="button" className={styles.removeBtn}
            onClick={() => { setForm(f => ({ ...f, embedUrl: '' })); setFileName(''); }}>
            {t('embedRemove')}
          </button>
        </div>
      </>) : null}

      <div className={styles.row}>
        <label className={styles.fileBtn}>
          <input
            type="file" className={styles.fileInput}
            accept=".html,.htm,text/html" disabled={busy}
            aria-describedby={`${id}-hint`}
            onChange={e => { void onFile(e.target.files?.[0]); e.target.value = ''; }}
          />
          {form.embedUrl ? t('embedReplace') : t('embedChoose')}
        </label>
        {busy && <p className={styles.status} role="status">{t('embedUploading')}</p>}
      </div>
      {error && <p className={styles.error} role="alert">{error}</p>}
    </fieldset>
  );
}
