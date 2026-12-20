'use client';

/* The site's search window (navbar button, or Ctrl/⌘ K): pages, initiatives,
 * activities and posts; inside the dashboard also the member's own pages.
 * Loaded only when first opened, and so is what it searches. */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Link, useRouter } from '@/i18n/routing';
import { useDashboardMenu } from '@/lib/dashboardMenu';
import { searchEntries, type SearchEntry } from '@/lib/searchIndex';
import styles from './SiteSearch.module.css';

/** Kept between openings; asked for again after a few minutes. */
let loaded: { at: number; entries: SearchEntry[] } | null = null;
const FRESH_MS = 5 * 60_000;

async function loadIndex(): Promise<SearchEntry[]> {
  if (loaded && Date.now() - loaded.at < FRESH_MS) return loaded.entries;
  const res = await fetch('/search-index.json');
  if (!res.ok) throw new Error(`search index: ${res.status}`);
  loaded = { at: Date.now(), entries: await res.json() };
  return loaded.entries;
}

export default function SiteSearch({ pages, onClose }: { pages: { href: string; label: string }[]; onClose: () => void }) {
  const t = useTranslations('Search');
  const locale = useLocale();
  const router = useRouter();
  const menu = useDashboardMenu();
  const id = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [typed, setTyped] = useState('');
  const [index, setIndex] = useState<SearchEntry[]>(loaded?.entries ?? []);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>(loaded ? 'ready' : 'loading');
  const [picked, setPicked] = useState(0);

  // A modal <dialog>: the browser keeps focus inside it and closes it on Escape.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    const overflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    // Not closed here: that would report it as closed by the reader.
    return () => { document.documentElement.style.overflow = overflow; };
  }, []);

  useEffect(() => {
    let live = true;
    loadIndex()
      .then(entries => { if (live) { setIndex(entries); setState('ready'); } })
      .catch(err => { console.error('[search]', err); if (live) setState('failed'); });
    return () => { live = false; };
  }, []);

  const ownPages = useMemo<SearchEntry[]>(() => {
    const seen = new Set<string>();
    return [...(menu?.groups.flatMap(g => g.items) ?? []), ...pages]
      .filter(p => !seen.has(p.href) && seen.add(p.href))
      .map(p => ({ kind: 'page', title: p.label, href: p.href }));
  }, [menu, pages]);
  // Nothing typed yet: where people usually go.
  const results = typed.trim() ? searchEntries([...ownPages, ...index], typed) : ownPages.slice(0, 8);
  const current = Math.min(picked, Math.max(0, results.length - 1));

  useEffect(() => {
    document.getElementById(`${id}-${current}`)?.scrollIntoView({ block: 'nearest' });
  }, [current, id]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing || results.length === 0) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setPicked((current + (e.key === 'ArrowDown' ? 1 : results.length - 1)) % results.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      router.push(results[current].href);
      onClose();
    }
  };

  const titleOf = (r: SearchEntry) => (locale === 'ar' && r.titleAr) || r.title;
  const textOf = (r: SearchEntry) => (locale === 'ar' && r.textAr) || r.text;

  return (
    <dialog ref={dialogRef} className={styles.dialog} aria-label={t('title')} onClose={onClose}
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={styles.panel}>
        <div className={styles.field}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          <input
            type="text" role="combobox" autoFocus value={typed} onChange={e => { setTyped(e.target.value); setPicked(0); }} onKeyDown={onKeyDown}
            placeholder={t('placeholder')} aria-label={t('placeholder')} aria-expanded={results.length > 0} aria-controls={`${id}-list`}
            aria-activedescendant={results.length > 0 ? `${id}-${current}` : undefined} aria-autocomplete="list"
            autoComplete="off" spellCheck={false} enterKeyHint="go" maxLength={100}
          />
          <button type="button" className={styles.close} onClick={onClose} aria-label={t('close')}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>
        <ul id={`${id}-list`} role="listbox" aria-label={t('results')} className={styles.list}>
          {results.map((r, i) => (
            <li key={r.kind + r.href} role="presentation">
              <Link id={`${id}-${i}`} role="option" aria-selected={i === current} tabIndex={-1} href={r.href} onClick={onClose}
                onMouseMove={() => setPicked(i)} className={styles.option}>
                <span className={styles.text}>
                  <span className={styles.optionTitle}><bdi>{titleOf(r)}</bdi></span>
                  {textOf(r) && <span className={styles.optionText}>{textOf(r)}</span>}
                </span>
                <span className={styles.kind}>{t(r.kind)}</span>
              </Link>
            </li>
          ))}
        </ul>
        <p className={styles.note} role="status">
          {state === 'failed' ? t('failed')
            : typed.trim() && results.length === 0 ? (state === 'loading' ? t('loading') : t('none', { query: typed.trim() })) : ''}
        </p>
      </div>
    </dialog>
  );
}
