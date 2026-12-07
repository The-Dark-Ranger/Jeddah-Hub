'use client';

/* An activity's own interactive page (an uploaded HTML file), shown in a
 * sandboxed frame (src/lib/embedPolicy.ts): it runs its own scripts but
 * can't reach this site or the visitor's sign-in. A placeholder covers the
 * frame until the page has loaded, and Full screen opens the same sandboxed
 * page in its own tab. */
import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { EMBED_SANDBOX } from '@/lib/embedPolicy';
import styles from './Activity.module.css';

export default function ActivityEmbed({ src, title }: { src: string; title: string }) {
  const t = useTranslations('ActivityPage');
  const [loaded, setLoaded] = useState(false);

  return (
    <section className={styles.section + ' ' + styles.embedSection} id="interactive" aria-labelledby="interactive-heading">
      <div className={styles.container}>
        <div className={styles.embedHeader}>
          <h2 id="interactive-heading" className={styles.embedHeading}>{t('embedHeading')}</h2>
          <a href={src} target="_blank" rel="noopener noreferrer" className={styles.embedOpen}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-8 8M10 5H6a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-4" /></svg>
            {t('embedOpen')}
          </a>
        </div>
        <div className={styles.embedFrameWrap} aria-busy={!loaded}>
          {!loaded && (
            <div className={styles.embedLoading} aria-hidden="true">
              <span className={styles.spinner} />
            </div>
          )}
          <iframe
            src={src}
            title={t('embedTitle', { title })}
            className={styles.embedFrame + (loaded ? ' ' + styles.embedFrameReady : '')}
            sandbox={EMBED_SANDBOX}
            allow="fullscreen"
            referrerPolicy="no-referrer"
            onLoad={() => setLoaded(true)}
          />
        </div>
      </div>
    </section>
  );
}
