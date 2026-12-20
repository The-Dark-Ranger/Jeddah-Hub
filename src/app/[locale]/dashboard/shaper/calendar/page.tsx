'use client';

/* Dashboard > Calendar: everything happening across the hub. Phones open on
 * the week (a strip of days and that week's events); laptops open on a large
 * month grid, made to be shown in meetings, with a seven-column week too, and
 * a List of what's coming up on both. Events are stored in Firestore
 * (calendar_events) and update live; see lib/calendar/store.ts.
 *
 * Getting around: swipe the days on a phone, or use the arrow keys, T (today),
 * N (new event) and W / M / L (views) on a computer. Tap the period's name to
 * go to any date. The address keeps the date and view (?date=…&view=…), and
 * ?event=<id> opens that event: the link in every Google invite does this.
 * Saving an event moves the calendar to its date and highlights it. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import ModalPortal from '@/components/ModalPortal';
import EventDetails from '@/components/calendar/EventDetails';
import EventForm from '@/components/calendar/EventForm';
import { Icon } from '@/components/calendar/Icon';
import Sheet from '@/components/calendar/Sheet';
import { useWide } from '@/components/calendar/useWide';
import { DayGroup, ListView, MarksContext, MonthGrid, WeekColumns, WeekStrip, kindClass, type Marks } from '@/components/calendar/Views';
import styles from '@/components/calendar/Calendar.module.css';
import { useCalendarAccess } from '@/lib/calendar/access';
import { useCalendarFormat } from '@/lib/calendar/format';
import {
  addDays, clashesByOccurrence, expandOccurrences, findClashes, fromKey, hubNowMinutes, hubToday, monthGrid, occursOn, toKey, uniqueClashes, weekStart,
} from '@/lib/calendar/occurrences';
import { calendarActions, useCalendarStore } from '@/lib/calendar/store';
import { CALENDAR_KINDS, type CalendarEvent, type CalendarKind, type Occurrence } from '@/lib/calendar/types';

type View = 'week' | 'month' | 'list';
const VIEWS: View[] = ['week', 'month', 'list'];
type Open = { type: 'event'; occ: Occurrence } | { type: 'form'; editing: CalendarEvent | null; date?: string } | { type: 'day'; day: string } | { type: 'clashes' | 'types' } | null;

const VIEW_KEY = 'jh-calendar-view';
const isDateKey = (s: string | null): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(fromKey(s).getTime());
/** How many days the List view shows at first, and adds with Show more. */
const LIST_DAYS = 60;

/** The first time a weekly series happens on or after `from` (or its start). */
function firstFrom(e: CalendarEvent, from: string): string {
  if (!e.weekly || e.startDate >= from) return e.startDate;
  return expandOccurrences([e], from, addDays(from, 7 * 60))[0]?.date ?? e.startDate;
}

/** The event's occurrence on that date. */
function occurrenceOn(e: CalendarEvent, date: string): Occurrence {
  return expandOccurrences([e], date, date).find(o => o.date === date) ?? { event: e, key: `${e.id}@${date}`, date, endDate: e.endDate };
}

export default function CalendarPage() {
  const t = useTranslations('Calendar');
  const f = useCalendarFormat();
  const wide = useWide();
  const access = useCalendarAccess();
  const { events, status, google, newSince } = useCalendarStore();
  const today = hubToday();

  const [viewChoice, setViewChoice] = useState<View | null>(null);
  const view: View = viewChoice ?? (wide ? 'month' : 'week');
  const [anchor, setAnchor] = useState(today);
  const [selected, setSelected] = useState<string | null>(null);
  // The kinds shown on the calendar: all ticked by default, untick to hide.
  const [kinds, setKinds] = useState<CalendarKind[]>(CALENDAR_KINDS);
  const allKinds = kinds.length === CALENDAR_KINDS.length;
  const [mine, setMine] = useState(false);
  const [open, setOpen] = useState<Open>(null);
  const [toast, setToast] = useState('');
  const [flashId, setFlashId] = useState<string | null>(null);
  const [listDays, setListDays] = useState(LIST_DAYS);
  const [nowMinutes, setNowMinutes] = useState(-1);
  const [linking, setLinking] = useState(false);
  // An event to open from the address: state, so it opens whether the events
  // arrive after it (a fresh page) or were already loaded (from the dashboard).
  const [pendingEvent, setPendingEvent] = useState<string | null>(null);
  const dateInput = useRef<HTMLInputElement>(null);

  const setView = (v: View) => {
    setViewChoice(v);
    setSelected(null);
    try { localStorage.setItem(VIEW_KEY, v); } catch { /* private mode */ }
  };

  // The address (?date, ?view, ?event: the invite links) and the view chosen last time.
  // Read once, as it was on arrival: the address is tidied up straight after.
  const arrival = useRef<URLSearchParams | null>(null);
  useEffect(() => {
    const q = (arrival.current ??= new URL(window.location.href).searchParams);
    const fromUrl = q.get('view') as View | null;
    let saved: string | null = null;
    try { saved = localStorage.getItem(VIEW_KEY); } catch { /* private mode */ }
    const v = VIEWS.includes(fromUrl as View) ? fromUrl : VIEWS.includes(saved as View) ? saved as View : null;
    const date = q.get('date');
    const id = q.get('event');
    const apply = setTimeout(() => {
      if (v) setViewChoice(v);
      if (isDateKey(date)) setAnchor(date);
      if (id && /^[A-Za-z0-9_-]{1,64}$/.test(id)) setPendingEvent(id);
    }, 0);
    return () => clearTimeout(apply);
  }, []);

  // Keep the date and view in the address, so a reload or a shared link comes back here.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (anchor === today) url.searchParams.delete('date'); else url.searchParams.set('date', anchor);
    if (viewChoice) url.searchParams.set('view', viewChoice);
    url.searchParams.delete('event');
    if (url.href !== window.location.href) window.history.replaceState(window.history.state, '', url);
  }, [anchor, viewChoice, today]);

  // Clock for the "Now" tags.
  useEffect(() => {
    const tick = () => setNowMinutes(hubNowMinutes());
    const first = setTimeout(tick, 0);
    const every = setInterval(tick, 60_000);
    return () => { clearTimeout(first); clearInterval(every); };
  }, []);

  // Seen: what's on the calendar now stops counting as new (the tags stay for this visit).
  useEffect(() => {
    if (status === 'ready' && access.uid) calendarActions.markSeen(access.uid);
  }, [status, events.length, access.uid]);

  const newIds = useMemo(() => new Set(newSince === null ? [] : events
    .filter(e => e.createdAt !== undefined && e.createdAt > newSince && e.createdBy !== access.uid).map(e => e.id)), [events, newSince, access.uid]);
  const newEvents = events.filter(e => newIds.has(e.id)).sort((a, b) => (a.startDate < b.startDate ? -1 : 1));

  const grid = monthGrid(anchor);
  const wStart = weekStart(anchor);
  const listFrom = anchor > today ? anchor : today;
  const range = view === 'month' ? { from: grid.from, to: grid.to }
    : view === 'list' ? { from: listFrom, to: addDays(listFrom, listDays - 1) }
      : { from: wStart, to: addDays(wStart, 6) };
  const period = view === 'month' ? { from: grid.monthFrom, to: grid.monthTo } : range;
  const inPeriod = period.from <= today && today <= period.to;

  const all = useMemo(() => expandOccurrences(events, range.from, range.to), [events, range.from, range.to]);
  const clashes = useMemo(() => findClashes(all), [all]);
  const clashMap = useMemo(() => clashesByOccurrence(clashes), [clashes]);
  const clashKeys = useMemo(() => new Set(clashMap.keys()), [clashMap]);
  const periodClashes = uniqueClashes(clashes.filter(c => c.a.date <= period.to && c.a.endDate >= period.from));

  const involvesMe = (e: CalendarEvent) => e.createdBy === access.uid || !!e.allMembers || e.people.some(p => p.userId === access.uid);
  const occs = all.filter(o => kinds.includes(o.event.kind) && (!mine || involvesMe(o.event)));

  // Laptops: what's next, beside the month or week, whichever period is shown.
  const soon = useMemo(() => expandOccurrences(events, today, addDays(today, 60)), [events, today]);
  const upNext = soon
    .filter(o => o.endDate >= today && kinds.includes(o.event.kind) && (!mine || involvesMe(o.event)))
    .sort((a, b) => a.date.localeCompare(b.date) || (a.event.startTime ?? '').localeCompare(b.event.startTime ?? ''))
    .slice(0, 6);

  // The open event as it is now, so its replies and invite status update while it's open.
  // Gone (deleted, by anyone): nothing to show.
  const liveEvent = open?.type === 'event' ? events.find(e => e.id === open.occ.event.id) : undefined;
  const openOcc = open?.type === 'event' && liveEvent ? { ...open.occ, event: liveEvent } : null;

  // Keeps the kinds in their usual order however they're ticked.
  const toggleKind = (k: CalendarKind) => setKinds(list => CALENDAR_KINDS.filter(x => (x === k ? !list.includes(k) : list.includes(x))));
  const toggleAllKinds = () => setKinds(allKinds ? [] : CALENDAR_KINDS);
  const showToast = useCallback((m: string, ms = 2600) => { setToast(m); setTimeout(() => setToast(''), ms); }, []);

  /** Moves the calendar to a date (selecting it on phones) and, with an id, highlights that event. */
  const goTo = useCallback((date: string, id?: string) => {
    setAnchor(date);
    setSelected(wide ? null : date);
    if (id) {
      setFlashId(id);
      setTimeout(() => setFlashId(x => (x === id ? null : x)), 2600);
      // Bring it into view once drawn.
      setTimeout(() => document.querySelector(`[data-event="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 80);
    }
  }, [wide]);

  // ?event=<id> (from an invite): open it once the events are in.
  useEffect(() => {
    const id = pendingEvent;
    if (!id || status !== 'ready') return;
    const e = events.find(x => x.id === id);
    // Its next date (a weekly series), or its own date.
    const date = e ? firstFrom(e, today) : '';
    const show = setTimeout(() => {
      setPendingEvent(null);
      if (e) { goTo(date, e.id); setOpen({ type: 'event', occ: occurrenceOn(e, date) }); }
    }, 0);
    return () => clearTimeout(show);
  }, [pendingEvent, status, events, today, goTo]);

  // Back from Google's sign-in (Link Google Calendar): say how it went, once.
  useEffect(() => {
    const url = new URL(window.location.href);
    const result = url.searchParams.get('google');
    if (!result) return;
    const key = ['linked', 'wrong_account', 'no_access', 'cancelled'].includes(result) ? result : 'failed';
    let hide: ReturnType<typeof setTimeout> | undefined;
    const show = setTimeout(() => {
      url.searchParams.delete('google');
      window.history.replaceState(null, '', url);
      setToast(t(`googleResult.${key}`));
      hide = setTimeout(() => setToast(''), 6000);
    }, 0);
    return () => { clearTimeout(show); clearTimeout(hide); };
  }, [t]);

  async function linkGoogle() {
    setLinking(true);
    const url = await calendarActions.linkGoogle(f.locale).catch(() => null);
    if (url) window.location.assign(url);
    else { setLinking(false); showToast(t('googleResult.failed')); }
  }
  const shift = useCallback((n: number) => {
    setAnchor(a => (view === 'month' ? toKey(new Date(fromKey(a).getFullYear(), fromKey(a).getMonth() + n, 1, 12))
      : addDays(a, (view === 'list' ? 30 : 7) * n)));
    setSelected(null);
  }, [view]);
  function pickDay(d: string) {
    if (wide) return setOpen({ type: 'day', day: d });
    setSelected(s => (s === d ? null : d));
  }
  const openEvent = (occ: Occurrence) => setOpen({ type: 'event', occ });
  const newEvent = useCallback((date?: string) => setOpen({ type: 'form', editing: null, date }), []);

  // Saved: go to its date, so a moved event is where it now is, and highlight it.
  function saved(message: string, e: CalendarEvent) {
    const date = firstFrom(e, today);
    setOpen(null);
    goTo(date, e.id);
    showToast(t('savedOn', { date: f.dayLong(date) }) || message);
  }

  // Computers: arrow keys move, T today, N new event, W / M / L views.
  useEffect(() => {
    if (!wide) return;
    const onKey = (ev: KeyboardEvent) => {
      const el = ev.target as HTMLElement | null;
      if (open || ev.metaKey || ev.ctrlKey || ev.altKey || el?.closest('input, textarea, select, [contenteditable="true"]')) return;
      const rtl = document.documentElement.dir === 'rtl';
      const k = ev.key.toLowerCase();
      if (ev.key === 'ArrowRight' && view !== 'list') shift(rtl ? -1 : 1);
      else if (ev.key === 'ArrowLeft' && view !== 'list') shift(rtl ? 1 : -1);
      else if (k === 't') { setAnchor(today); setSelected(null); }
      else if (k === 'n' && access.canAdd) newEvent();
      else if (k === 'w') setView('week');
      else if (k === 'm') setView('month');
      else if (k === 'l') setView('list');
      else return;
      ev.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [wide, open, view, shift, today, access.canAdd, newEvent]);

  // Phones: swipe the week strip or month across to move.
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const onTouchStart = (e: React.TouchEvent) => { swipe.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }; };
  const onTouchEnd = (e: React.TouchEvent) => {
    const s = swipe.current;
    swipe.current = null;
    if (!s || view === 'list') return;
    const dx = e.changedTouches[0].clientX - s.x, dy = e.changedTouches[0].clientY - s.y;
    if (Math.abs(dx) < 50 || Math.abs(dy) > Math.abs(dx) * 0.7) return;
    const rtl = document.documentElement.dir === 'rtl';
    shift((dx < 0) !== rtl ? 1 : -1);
  };

  function jumpPicker() {
    const input = dateInput.current;
    if (!input) return;
    try { input.showPicker(); } catch { input.focus(); input.click(); }
  }

  // Phone agenda: the chosen day, or the rest of the week or month.
  const agendaDays: string[] = [];
  if (selected) agendaDays.push(selected);
  else for (let d = inPeriod ? today : period.from; d <= period.to; d = addDays(d, 1)) if (occs.some(o => occursOn(o, d))) agendaDays.push(d);

  // Phones get the short month name so the toolbar stays on one row.
  const title = view === 'list' ? t('upcoming')
    : view === 'month' ? f.date(anchor, { month: wide ? 'long' : 'short', year: 'numeric' }) : f.range(wStart, addDays(wStart, 6));
  const clashedPeople = new Set(periodClashes.map(c => c.userId)).size;
  const marks: Marks = { today, nowMinutes, newIds, flashId };
  const loading = status === 'idle' || status === 'loading';

  return (
    <MarksContext.Provider value={marks}>
      <div className={styles.page}>
        <div className={styles.pageHead}>
          <div>
            <h1 className={styles.pageTitle}>{t('title')}</h1>
            <p className={styles.pageSubtitle}>{t('subtitle')}</p>
          </div>
          {access.canAdd && <button type="button" className={`${styles.btn} ${styles.primary} ${styles.addWide}`} onClick={() => newEvent()}><Icon name="plus" />{t('addEvent')}</button>}
        </div>

        {status === 'error' && <p className={`${styles.banner} ${styles.bannerError}`} role="alert"><Icon name="alert" size={16} />{t('loadError')}</p>}
        {status === 'ready' && access.canLinkGoogle && !google.connected && (
          <div className={styles.banner}>
            <Icon name="mail" size={16} />
            <span className={styles.bannerText}>{google.error === 'relink' ? t('googleRelink') : t('googleOff')}</span>
            <button type="button" className={`${styles.btn} ${styles.slim}`} onClick={linkGoogle} disabled={linking}>{t('googleLink')}</button>
          </div>
        )}

        {/* New since the last visit: each one opens where it is. */}
        {newEvents.length > 0 && (
          <div className={styles.newBanner} role="status">
            <span className={styles.newBannerHead}><span className={styles.newTag}>{t('newTag')}</span>{t('newSince', { count: newEvents.length, shown: f.number(newEvents.length) })}</span>
            <span className={styles.newList}>
              {newEvents.slice(0, 6).map(e => (
                <button key={e.id} type="button" className={`${styles.newItem} ${kindClass[e.kind]}`} onClick={() => {
                  const date = firstFrom(e, today);
                  goTo(date, e.id);
                  setOpen({ type: 'event', occ: occurrenceOn(e, date) });
                }}>
                  <i aria-hidden="true" /><b>{f.title(e)}</b><small>{f.dayShort(firstFrom(e, today))}</small>
                </button>
              ))}
            </span>
          </div>
        )}

        {/* One row: previous, the period (tap to pick a date), next, then Today and the views. */}
        <div className={styles.toolbar}>
          <span className={styles.periodNav}>
            {view !== 'list' && <button type="button" className={styles.iconBtn} onClick={() => shift(-1)} aria-label={t('previous')}><span className={styles.flip}><Icon name="left" size={20} /></span></button>}
            <button type="button" className={styles.period} onClick={jumpPicker} title={t('jumpToDate')} aria-label={`${title}. ${t('jumpToDate')}`}>
              {title}<span className={styles.periodCaret} aria-hidden="true">▾</span>
            </button>
            <input ref={dateInput} type="date" className={styles.hiddenDate} tabIndex={-1} aria-hidden="true" value={anchor}
              onChange={e => { if (isDateKey(e.target.value)) goTo(e.target.value); }} />
            {view !== 'list' && <button type="button" className={styles.iconBtn} onClick={() => shift(1)} aria-label={t('next')}><span className={styles.flip}><Icon name="right" size={20} /></span></button>}
          </span>
          {!inPeriod && <button type="button" className={styles.todayBtn} onClick={() => { setAnchor(today); setSelected(null); }}>{t('today')}</button>}
          <span className={styles.seg} role="group" aria-label={t('views')}>
            {VIEWS.map(v => <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}>{t(v)}</button>)}
          </span>
        </div>

        {/* Whose events, then which kinds are shown. */}
        <div className={styles.filterRow} role="group" aria-label={t('filters')}>
          <span className={styles.seg} role="group">
            <button type="button" aria-pressed={!mine} onClick={() => setMine(false)}>{t('filterEveryone')}</button>
            <button type="button" aria-pressed={mine} onClick={() => setMine(true)}>{t('filterMine')}</button>
          </span>
          {/* Laptops have room for the kinds inline; phones get one Types button. */}
          {wide ? CALENDAR_KINDS.map(k => (
            <button key={k} type="button" className={`${styles.chip} ${kindClass[k]}`} aria-pressed={kinds.includes(k)} onClick={() => toggleKind(k)}>
              <i aria-hidden="true" />{t(`kinds.${k}`)}
            </button>
          )).concat(
            <button key="all" type="button" className={styles.link} onClick={toggleAllKinds}>{allKinds ? t('deselectAll') : t('selectAll')}</button>,
          ) : (
            <button type="button" className={styles.typesBtn} aria-pressed={!allKinds} onClick={() => setOpen({ type: 'types' })}>
              {kinds.length > 0 && <span className={styles.typeDots} aria-hidden="true">{kinds.map(k => <i key={k} className={kindClass[k]} />)}</span>}
              {allKinds ? t('typesAll') : kinds.length ? t('typesSome', { shown: f.number(kinds.length), total: f.number(CALENDAR_KINDS.length) }) : t('typesNone')}
            </button>
          )}
        </div>

        {!kinds.length && <p className={styles.empty}>{t('noTypesSelected')}</p>}

        {periodClashes.length > 0 && kinds.length > 0 && view !== 'list' && (
          <div><button type="button" className={styles.warn} onClick={() => setOpen({ type: 'clashes' })}><Icon name="alert" size={16} />{t('clashes', { count: clashedPeople, shown: f.number(clashedPeople) })}</button></div>
        )}

        {loading ? (
          <div className={styles.skeleton} role="status" aria-label={t('loading')}>
            {Array.from({ length: wide ? 35 : 7 }, (_, i) => <span key={i} />)}
          </div>
        ) : (
          <div className={wide && view !== 'list' ? styles.withRail : undefined}>
          <div className={styles.surface} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
            {view === 'list'
              ? <ListView from={listFrom} days={listDays} today={today} occs={occs} clashKeys={clashKeys} onOpen={openEvent} onMore={() => setListDays(n => n + LIST_DAYS)} />
              : view === 'month'
                ? <MonthGrid from={grid.from} cells={grid.cells} month={fromKey(anchor).getMonth()} today={today} occs={occs} selected={selected} clashKeys={clashKeys}
                  onSelectDay={pickDay} onOpen={openEvent} onAdd={wide && access.canAdd ? newEvent : undefined} />
                : wide
                  ? <WeekColumns start={wStart} today={today} occs={occs} clashKeys={clashKeys} onOpen={openEvent} onAdd={access.canAdd ? newEvent : undefined} />
                  : <WeekStrip start={wStart} today={today} occs={occs} selected={selected} onSelect={pickDay} />}
          </div>
          {wide && view !== 'list' && (
            <aside className={styles.rail} aria-labelledby="cal-up-next">
              <h2 id="cal-up-next" className={styles.railTitle}>{t('upNext')}</h2>
              {upNext.length === 0 ? <p className={styles.railEmpty}>{t('nothingSoon')}</p> : (
                <ul className={styles.railList}>
                  {upNext.map(o => (
                    <li key={o.key}>
                      <button type="button" className={`${styles.railItem} ${kindClass[o.event.kind]}`} onClick={() => { goTo(o.date, o.event.id); openEvent(o); }}>
                        <span className={styles.railDate} aria-hidden="true">
                          <b>{f.date(o.date, { day: 'numeric' })}</b><small>{f.date(o.date, { month: 'short' })}</small>
                        </span>
                        <span className={styles.railText}>
                          <span className={styles.railName}>{f.title(o.event)}</span>
                          <small>
                            {o.date === today ? t('today') : f.date(o.date, { weekday: 'long' })}
                            {o.event.startTime ? ` · ${f.time(o.event.startTime)}` : ''}
                            {f.location(o.event) ? ` · ${f.location(o.event)}` : ''}
                          </small>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <button type="button" className={styles.link} onClick={() => setView('list')}>{t('seeAllUpcoming')}</button>
            </aside>
          )}
          </div>
        )}

        {!wide && view !== 'list' && !loading && (
          <div className={styles.agenda}>
            {agendaDays.map(d => <DayGroup key={d} day={d} today={today} rows={occs.filter(o => occursOn(o, d))} clashKeys={clashKeys} onOpen={openEvent}
              onAdd={selected && access.canAdd && d >= today ? newEvent : undefined} />)}
            {!selected && !agendaDays.length && kinds.length > 0 && status === 'ready' && (
              <p className={styles.emptyBig}><Icon name="calendar" size={28} />{!allKinds || mine ? t('nothingMatches') : inPeriod ? (view === 'week' ? t('nothingElseWeek') : t('nothingElseMonth')) : t('nothingPlanned')}</p>
            )}
            {selected && <p><button type="button" className={styles.link} onClick={() => setSelected(null)}>{view === 'week' ? t('showWholeWeek') : t('showWholeMonth')}</button></p>}
          </div>
        )}

        {wide && <p className={styles.keys}>{t('keyboardHint')}</p>}

        {access.canAdd && <button type="button" className={styles.fab} onClick={() => newEvent(selected && selected >= today ? selected : undefined)} aria-label={t('addEvent')}><Icon name="plus" size={26} /></button>}

        {openOcc && (
          <EventDetails occ={openOcc} clashes={clashMap.get(openOcc.key) ?? []} onClose={() => setOpen(null)}
            onEdit={() => setOpen({ type: 'form', editing: openOcc.event })} onToast={showToast} />
        )}
        {open?.type === 'form' && (
          <EventForm editing={open.editing} defaultDate={open.date ?? (selected && selected >= today ? selected : anchor > today ? anchor : today)}
            onClose={() => setOpen(null)} onSaved={saved} />
        )}
        {open?.type === 'day' && (
          <Sheet title={f.dayLong(open.day)} onClose={() => setOpen(null)}>
            <div className={styles.agenda}>
              <DayGroup day={open.day} today={today} rows={occs.filter(o => occursOn(o, open.day))} clashKeys={clashKeys} onOpen={openEvent} showLabel={false}
                onAdd={access.canAdd && open.day >= today ? newEvent : undefined} />
            </div>
          </Sheet>
        )}
        {open?.type === 'types' && (
          <Sheet title={t('typesTitle')} onClose={() => setOpen(null)}
            footer={<>
              <button type="button" className={`${styles.btn} ${styles.slim}`} onClick={toggleAllKinds}>{allKinds ? t('deselectAll') : t('selectAll')}</button>
              <button type="button" className={`${styles.btn} ${styles.primary}`} onClick={() => setOpen(null)}>{t('done')}</button>
            </>}>
            <div className={styles.typeList}>
              {CALENDAR_KINDS.map(k => (
                <button key={k} type="button" className={`${styles.typeRow} ${kindClass[k]}`} aria-pressed={kinds.includes(k)} onClick={() => toggleKind(k)}>
                  <i aria-hidden="true" />
                  <span><b>{t(`kinds.${k}`)}</b><small>{t(`kindHints.${k}`)}</small></span>
                  <span className={styles.tick} aria-hidden="true">{kinds.includes(k) && <Icon name="check" size={18} />}</span>
                </button>
              ))}
            </div>
          </Sheet>
        )}
        {open?.type === 'clashes' && (
          <Sheet title={t('clashesTitle')} onClose={() => setOpen(null)}>
            <ul className={styles.people}>
              {periodClashes.map((c, i) => (
                <li key={i}><span className={styles.personName}>{t('clashLine', { name: f.person(c.userId), a: f.title(c.a.event), b: f.title(c.b.event) })}<br /><small>{f.dayLong(c.a.date)}</small></span></li>
              ))}
            </ul>
          </Sheet>
        )}
        {toast && <ModalPortal><div className={styles.toast} role="status">{toast}</div></ModalPortal>}
      </div>
    </MarksContext.Provider>
  );
}
