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
 *   browser's own exit return it. Reload starts the page over.
 * - The frame fits the page: each uploaded page reports its height (a script
 *   the server adds, see lib/embedStore.ts), and the frame grows to it, so a
 *   long page scrolls with the activity page instead of inside a box, on
 *   phones especially. Pages that fill the screen (a game, a deck) keep the
 *   usual frame, and so does a page whose height follows the frame's own
 *   (it would grow for ever). Moving to another page of a site fits again. */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useTranslations } from 'next-intl';
import { EMBED_SANDBOX } from '@/lib/embedPolicy';
import styles from './Activity.module.css';

const noop = () => () => {};
/** True in the browser, false while rendering on the server. */
const useIsClient = () => useSyncExternalStore(noop, () => true, () => false);

/** How long the spinner may cover the frame before it is shown anyway. */
const REVEAL_AFTER_MS = 6000;
/** The tallest the frame grows to fit its page. */
const MAX_FIT = 20_000;

/** What the page inside has reported, for fitting the frame. */
interface FitTrack { page: string; lastGap: number; sameGap: number; locked: boolean; fittedAt: number }
const freshTrack = (): FitTrack => ({ page: '', lastGap: -1, sameGap: 0, locked: false, fittedAt: 0 });

export default function ActivityEmbed({ src, title }: { src: string; title: string }) {
  const t = useTranslations('ActivityPage');
  const isClient = useIsClient();
  const wrapRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [fit, setFit] = useState<number | null>(null);
  const fitRef = useRef<number | null>(null);
  const track = useRef<FitTrack>(freshTrack());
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

  const applyFit = (h: number | null) => { fitRef.current = h; setFit(h); };

  // The page inside says how tall it is; only its own frame is listened to,
  // and only a number is read.
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const frame = frameRef.current;
      if (!frame || e.source !== frame.contentWindow) return;
      const d = e.data as { jhEmbedHeight?: unknown; jhEmbedView?: unknown; jhEmbedPage?: unknown } | null;
      if (!d || typeof d !== 'object') return;
      const h = d.jhEmbedHeight, view = d.jhEmbedView;
      if (typeof h !== 'number' || typeof view !== 'number' || !Number.isFinite(h) || !Number.isFinite(view)) return;
      const page = typeof d.jhEmbedPage === 'string' ? d.jhEmbedPage.slice(0, 500) : '';
      if (page !== track.current.page) track.current = { ...freshTrack(), page };
      const t = track.current;
      if (t.locked) return;
      // Taller than its window by this much; nothing more means it fits, or
      // fills its window by design, so the usual frame is right.
      const gap = Math.round(h - view);
      if (gap <= 2) { if (fitRef.current !== null && t.lastGap < 0) applyFit(null); return; }
      // A page whose height follows the frame's own answers every resize at
      // once, taller by the same amount again: keep the usual frame for it.
      // (Pictures loading one by one also add height, but not straight after
      // a resize.)
      const echo = Date.now() - t.fittedAt < 400 && Math.abs(gap - t.lastGap) <= 2;
      t.sameGap = echo ? t.sameGap + 1 : 0;
      t.lastGap = gap;
      if (t.sameGap >= 3) { t.locked = true; applyFit(null); return; }
      t.fittedAt = Date.now();
      applyFit(Math.min(Math.round(h), MAX_FIT));
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  const reload = () => {
    track.current = freshTrack();
    applyFit(null);
    setAttempt(a => a + 1);
  };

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
            <button type="button" className={styles.embedTool} onClick={reload}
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
          className={styles.embedFrameWrap + (expanded ? ' ' + styles.embedExpanded : '') + (fit && !expanded ? ' ' + styles.embedFitted : '')}
          style={fit && !expanded ? { height: fit } : undefined}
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
              ref={frameRef}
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
