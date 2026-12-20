'use client';

/* The site's search window (navbar button, or Ctrl/⌘ K): pages, initiatives,
 * activities and posts; inside the dashboard also the member's own pages.
 * Loaded only when first opened (or when the button is pointed at), and so
 * is what it searches.
 *
 * Results come grouped by kind, with what matched marked, and a row of
 * filters narrows them to one kind. Before anything is typed it offers what
 * the reader opened recently (kept on this device only) and the main pages.
 * A word one typo away still finds its match. */
import { Fragment, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Link, useRouter } from '@/i18n/routing';
import { useDashboardMenu } from '@/lib/dashboardMenu';
import { matchParts, searchEntries, type SearchEntry, type SearchKind } from '@/lib/searchIndex';
import styles from './SiteSearch.module.css';

/** Kept between openings; asked for again after a few minutes. */
let loaded: { at: number; entries: SearchEntry[] } | null = null;
let loading: Promise<SearchEntry[]> | null = null;
const FRESH_MS = 5 * 60_000;

function loadIndex(): Promise<SearchEntry[]> {
  if (loaded && Date.now() - loaded.at < FRESH_MS) return Promise.resolve(loaded.entries);
  loading ??= fetch('/search-index.json')
    .then(async res => {
      if (!res.ok) throw new Error(`search index: ${res.status}`);
      loaded = { at: Date.now(), entries: await res.json() };
      return loaded.entries;
    })
    .finally(() => { loading = null; });
  return loading;
}

/** Starts loading what the search looks through, e.g. when its button is pointed at. */
export function preloadSearch() {
  void loadIndex().catch(() => { /* tried again when opened */ });
}

const KINDS: SearchKind[] = ['page', 'initiative', 'activity', 'post'];
type Filter = 'all' | SearchKind;

/** What the reader opened lately, on this device only: titles and addresses. */
const RECENT_KEY = 'jh-search-recent';
const RECENT_MAX = 5;
function readRecent(): SearchEntry[] {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(list) ? list.filter(e => e && typeof e.href === 'string' && e.href.startsWith('/') && typeof e.title === 'string').slice(0, RECENT_MAX) : [];
  } catch { return []; }
}
function remember(e: SearchEntry) {
  try {
    const { kind, title, titleAr, href, image, past } = e;
    const list = [{ kind, title, titleAr, href, image, past }, ...readRecent().filter(r => r.href !== href)].slice(0, RECENT_MAX);
    localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  } catch { /* private mode */ }
}

const ICONS: Record<SearchKind | 'recent', string> = {
  page: 'M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6M8 13h8M8 17h5',
  initiative: 'M12 2 2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5',
  activity: 'M8 2v4M16 2v4M3 9h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z',
  post: 'M4 4h13a1 1 0 0 1 1 1v14a2 2 0 0 0 2 2H6a2 2 0 0 1-2-2zM18 8h2a1 1 0 0 1 1 1v10a2 2 0 0 1-2 2M8 8h6M8 12h6M8 16h4',
  recent: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2',
};
const KindIcon = ({ kind }: { kind: SearchKind | 'recent' }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={ICONS[kind]} />
  </svg>
);

export default function SiteSearch({ pages, onClose }: { pages: { href: string; label: string }[]; onClose: () => void }) {
  const t = useTranslations('Search');
  const locale = useLocale();
  const router = useRouter();
  const menu = useDashboardMenu();
  const id = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [typed, setTyped] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [index, setIndex] = useState<SearchEntry[]>(loaded?.entries ?? []);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>(loaded ? 'ready' : 'loading');
  const [picked, setPicked] = useState(0);
  const [recent, setRecent] = useState<SearchEntry[]>([]);
  // Thumbnails that didn't load: their kind's icon instead.
  const [broken, setBroken] = useState<Set<string>>(() => new Set());

  // A modal <dialog>: the browser keeps focus inside it and closes it on Escape.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    const overflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    const read = setTimeout(() => setRecent(readRecent()), 0);
    // Not closed here: that would report it as closed by the reader.
    return () => { clearTimeout(read); document.documentElement.style.overflow = overflow; };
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

  const query = typed.trim();
  const found = useMemo(() => (query ? searchEntries([...ownPages, ...index], query, 60) : []), [query, ownPages, index]);
  const firstAt = (k: SearchKind) => { const i = found.findIndex(r => r.kind === k); return i === -1 ? Infinity : i; };
  const counts = useMemo(() => Object.fromEntries(KINDS.map(k => [k, found.filter(r => r.kind === k).length])) as Record<SearchKind, number>, [found]);

  // Nothing typed yet: recently opened, then where people usually go.
  // Typed: by kind, best first within each, a few of each unless filtered.
  const groups: { key: string; label: string; icon: SearchKind | 'recent'; rows: SearchEntry[] }[] = !query
    ? [
      ...(recent.length ? [{ key: 'recent', label: t('recent'), icon: 'recent' as const, rows: recent }] : []),
      { key: 'pages', label: t('quickLinks'), icon: 'page' as const, rows: ownPages.filter(p => !recent.some(r => r.href === p.href)).slice(0, 6) },
    ]
    // The kind with the best match comes first.
    : [...KINDS].sort((a, b) => firstAt(a) - firstAt(b)).filter(k => filter === 'all' || filter === k).map(k => ({
      key: k, label: t(`group.${k}`), icon: k,
      rows: found.filter(r => r.kind === k).slice(0, filter === 'all' ? 5 : 30),
    })).filter(g => g.rows.length);
  const results = groups.flatMap(g => g.rows);
  const current = Math.min(picked, Math.max(0, results.length - 1));

  useEffect(() => {
    document.getElementById(`${id}-${current}`)?.scrollIntoView({ block: 'nearest' });
  }, [current, id]);

  const go = (r: SearchEntry) => { remember(r); onClose(); };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (results.length === 0) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setPicked((current + (e.key === 'ArrowDown' ? 1 : results.length - 1)) % results.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      go(results[current]);
      router.push(results[current].href);
    }
  };

  const titleOf = (r: SearchEntry) => (locale === 'ar' && r.titleAr) || r.title;
  const textOf = (r: SearchEntry) => (locale === 'ar' && r.textAr) || r.text;
  const marked = (s: string) => matchParts(s, query).map((p, i) => (p.hit ? <mark key={i}>{p.text}</mark> : <Fragment key={i}>{p.text}</Fragment>));

  let n = -1;
  return (
    <dialog ref={dialogRef} className={styles.dialog} aria-label={t('title')} onClose={onClose}
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={styles.panel}>
        <div className={styles.field}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          <input
            type="text" role="combobox" autoFocus value={typed} onChange={e => { setTyped(e.target.value); setPicked(0); }} onKeyDown={onKeyDown}
            placeholder={t('placeholder')} aria-label={t('placeholder')} aria-expanded={results.length > 0} aria-controls={`${id}-list`}
            aria-activedescendant={results.length > 0 ? `${id}-${current}` : undefined} aria-autocomplete="list"
            autoComplete="off" spellCheck={false} enterKeyHint="go" maxLength={100}
          />
          {typed && (
            <button type="button" className={styles.clear} onClick={() => { setTyped(''); setFilter('all'); setPicked(0); }} aria-label={t('clear')}>
              {t('clear')}
            </button>
          )}
          <button type="button" className={styles.close} onClick={onClose} aria-label={t('close')}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        {query && found.length > 0 && (
          <div className={styles.filters} role="group" aria-label={t('filterBy')}>
            {(['all', ...KINDS] as Filter[]).filter(k => k === 'all' || counts[k] > 0).map(k => (
              <button key={k} type="button" className={styles.filter} aria-pressed={filter === k} onClick={() => { setFilter(k); setPicked(0); }}>
                {k === 'all' ? t('all') : t(`group.${k}`)}<span>{k === 'all' ? found.length : counts[k]}</span>
              </button>
            ))}
          </div>
        )}

        <div id={`${id}-list`} role="listbox" aria-label={t('results')} className={styles.list}>
          {groups.map(g => (
            <div key={g.key} role="group" aria-labelledby={`${id}-g-${g.key}`} className={styles.group}>
              <div id={`${id}-g-${g.key}`} className={styles.groupLabel} role="presentation">{g.label}</div>
              {g.rows.map(r => {
                const i = ++n;
                const text = query ? textOf(r) : undefined;
                return (
                  <Link key={g.key + r.href} id={`${id}-${i}`} role="option" aria-selected={i === current} tabIndex={-1} href={r.href}
                    onClick={() => go(r)} onMouseMove={() => setPicked(i)} className={styles.option}>
                    {r.image && !broken.has(r.image)
                      ? <img src={r.image} alt="" className={styles.thumb} loading="lazy" decoding="async"
                        onError={() => setBroken(s => new Set(s).add(r.image!))} />
                      : <span className={styles.icon + ' ' + styles[`k_${g.key === 'recent' ? 'recent' : r.kind}`]}><KindIcon kind={g.key === 'recent' ? 'recent' : r.kind} /></span>}
                    <span className={styles.text}>
                      <span className={styles.optionTitle}><bdi>{query ? marked(titleOf(r)) : titleOf(r)}</bdi></span>
                      {text && <span className={styles.optionText}>{marked(text)}</span>}
                    </span>
                    {(r.past || g.key === 'recent') && <span className={styles.kind}>{r.past ? t('past') : t(r.kind)}</span>}
                    <svg className={styles.enter} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                      <path d="M9 10l-5 5 5 5" /><path d="M20 4v7a4 4 0 0 1-4 4H4" />
                    </svg>
                  </Link>
                );
              })}
            </div>
          ))}
        </div>

        <p className={styles.note} role="status">
          {state === 'failed' ? t('failed')
            : query && results.length === 0 ? (state === 'loading' ? t('loading') : t('none', { query })) : ''}
        </p>

        <div className={styles.foot} aria-hidden="true">
          <span><kbd>↑</kbd><kbd>↓</kbd>{t('keyMove')}</span>
          <span><kbd>↵</kbd>{t('keyOpen')}</span>
          <span><kbd>Esc</kbd>{t('keyClose')}</span>
        </div>
      </div>
    </dialog>
  );
}
