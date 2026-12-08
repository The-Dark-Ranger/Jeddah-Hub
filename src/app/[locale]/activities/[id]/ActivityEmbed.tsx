'use client';

/* An activity's own interactive page (an uploaded HTML file), shown in a
 * sandboxed frame (src/lib/embedPolicy.ts): it runs its own scripts but
 * can't reach this site or the visitor's sign-in.
 *
 * - The frame is created only once this component runs in the browser, so
 *   its load event can't fire before React listens for it (a frame in the
 *   server-rendered HTML can finish loading first, which left the spinner
 *   up for good). A timer also reveals it after a few seconds regardless.
 * - Full screen enlarges this same frame over the page (and uses the
 *   browser's own full screen where it has one), so the page keeps its
 *   place and it works every time, on phones too. Close, Esc or the
 *   browser's own exit return it. Reload starts the page over. */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useTranslations } from 'next-intl';
import { EMBED_SANDBOX } from '@/lib/embedPolicy';
import styles from './Activity.module.css';

const noop = () => () => {};
/** True in the browser, false while rendering on the server. */
const useIsClient = () => useSyncExternalStore(noop, () => true, () => false);

/** How long the spinner may cover the frame before it is shown anyway. */
const REVEAL_AFTER_MS = 6000;

export default function ActivityEmbed({ src, title }: { src: string; title: string }) {
  const t = useTranslations('ActivityPage');
  const isClient = useIsClient();
  const wrapRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [attempt, setAttempt] = useState(0);
  const [loadedAttempt, setLoadedAttempt] = useState(-1);
  const [timedOutAttempt, setTimedOutAttempt] = useState(-1);
  const [expanded, setExpanded] = useState(false);
  const ready = loadedAttempt === attempt || timedOutAttempt === attempt;

  // The backstop: never leave a working page hidden behind the spinner.
  useEffect(() => {
    if (!isClient) return;
    const timer = window.setTimeout(() => setTimedOutAttempt(attempt), REVEAL_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [isClient, attempt]);

  const close = useCallback(() => {
    setExpanded(false);
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  }, []);

  const open = () => {
    setExpanded(true);
    // The browser's own full screen hides its toolbars too; where it doesn't
    // exist (iPhone) or is refused, the enlarged frame covers the page alone.
    const el = wrapRef.current;
    if (el?.requestFullscreen && !document.fullscreenElement) {
      void el.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
    }
  };

  useEffect(() => {
    if (!expanded) return;
    const root = document.documentElement;
    const previous = root.style.overflow;
    root.style.overflow = 'hidden';
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    // Leaving the browser's full screen (Esc, a swipe, the back button)
    // closes the enlarged frame as well.
    let wasFullscreen = false;
    const onFullscreen = () => {
      if (document.fullscreenElement) wasFullscreen = true;
      else if (wasFullscreen) setExpanded(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('fullscreenchange', onFullscreen);
    return () => {
      root.style.overflow = previous;
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('fullscreenchange', onFullscreen);
    };
  }, [expanded, close]);

  return (
    <section className={styles.section + ' ' + styles.embedSection} id="interactive" aria-labelledby="interactive-heading">
      <div className={styles.container}>
        <div className={styles.embedHeader}>
          <h2 id="interactive-heading" className={styles.embedHeading}>{t('embedHeading')}</h2>
          <div className={styles.embedTools}>
            <button type="button" className={styles.embedTool} onClick={() => setAttempt(a => a + 1)}
              aria-label={t('embedReload')} title={t('embedReload')}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7" /></svg>
            </button>
            <a href={src} target="_blank" rel="noopener noreferrer" className={styles.embedTool}
              aria-label={t('embedNewTab')} title={t('embedNewTab')}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-8 8M10 5H6a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-4" /></svg>
            </a>
            <button type="button" className={styles.embedOpen} onClick={open} aria-haspopup="dialog">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></svg>
              {t('embedOpen')}
            </button>
          </div>
        </div>

        <div
          ref={wrapRef}
          className={styles.embedFrameWrap + (expanded ? ' ' + styles.embedExpanded : '')}
          role={expanded ? 'dialog' : undefined}
          aria-modal={expanded || undefined}
          aria-label={expanded ? title : undefined}
          aria-busy={!ready}
        >
          {!ready && (
            <div className={styles.embedLoading} role="status">
              <span className={styles.spinner} aria-hidden="true" />
              <span className={styles.embedLoadingText}>{t('embedLoading')}</span>
            </div>
          )}
          {isClient && (
            <iframe
              key={attempt}
              src={src}
              title={t('embedTitle', { title })}
              className={styles.embedFrame + (ready ? ' ' + styles.embedFrameReady : '')}
              sandbox={EMBED_SANDBOX}
              allow="fullscreen"
              referrerPolicy="no-referrer"
              onLoad={() => setLoadedAttempt(attempt)}
            />
          )}
          {expanded && (
            <button ref={closeRef} type="button" className={styles.embedClose} onClick={close} aria-label={t('embedClose')}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
