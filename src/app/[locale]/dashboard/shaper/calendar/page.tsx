'use client';

/* Dashboard > Calendar: everything happening across the hub. Phones open on
 * the week (a strip of days and that week's events); laptops open on a large
 * month grid, made to be shown in meetings, with a seven-column week too.
 * Events are stored in Firestore (calendar_events) and update live; see
 * lib/calendar/store.ts. */
import { useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import ModalPortal from '@/components/ModalPortal';
import EventDetails from '@/components/calendar/EventDetails';
import EventForm from '@/components/calendar/EventForm';
import { Icon } from '@/components/calendar/Icon';
import Sheet from '@/components/calendar/Sheet';
import { useWide } from '@/components/calendar/useWide';
import { DayGroup, MonthGrid, WeekColumns, WeekStrip, kindClass } from '@/components/calendar/Views';
import styles from '@/components/calendar/Calendar.module.css';
import { useCalendarAccess } from '@/lib/calendar/access';
import { useCalendarFormat } from '@/lib/calendar/format';
import {
  addDays, clashesByOccurrence, expandOccurrences, findClashes, fromKey, hubToday, monthGrid, occursOn, toKey, uniqueClashes, weekStart,
} from '@/lib/calendar/occurrences';
import { calendarActions, useCalendarStore } from '@/lib/calendar/store';
import { CALENDAR_KINDS, type CalendarEvent, type CalendarKind, type Occurrence } from '@/lib/calendar/types';

type View = 'week' | 'month';
type Open = { type: 'event'; occ: Occurrence } | { type: 'form'; editing: CalendarEvent | null } | { type: 'day'; day: string } | { type: 'clashes' | 'types' } | null;

export default function CalendarPage() {
  const t = useTranslations('Calendar');
  const f = useCalendarFormat();
  const wide = useWide();
  const access = useCalendarAccess();
  const { events, status, google } = useCalendarStore();
  const today = hubToday();

  const [viewChoice, setView] = useState<View | null>(null);
  const view: View = viewChoice ?? (wide ? 'month' : 'week');
  const [anchor, setAnchor] = useState(today);
  const [selected, setSelected] = useState<string | null>(null);
  // The kinds shown on the calendar: all ticked by default, untick to hide.
  const [kinds, setKinds] = useState<CalendarKind[]>(CALENDAR_KINDS);
  const allKinds = kinds.length === CALENDAR_KINDS.length;
  const [mine, setMine] = useState(false);
  const [open, setOpen] = useState<Open>(null);
  const [toast, setToast] = useState('');

  const grid = monthGrid(anchor);
  const wStart = weekStart(anchor);
  const range = view === 'month' ? { from: grid.from, to: grid.to } : { from: wStart, to: addDays(wStart, 6) };
  const period = view === 'month' ? { from: grid.monthFrom, to: grid.monthTo } : range;
  const inPeriod = period.from <= today && today <= period.to;

  const all = useMemo(() => expandOccurrences(events, range.from, range.to), [events, range.from, range.to]);
  const clashes = useMemo(() => findClashes(all), [all]);
  const clashMap = useMemo(() => clashesByOccurrence(clashes), [clashes]);
  const clashKeys = useMemo(() => new Set(clashMap.keys()), [clashMap]);
  const periodClashes = uniqueClashes(clashes.filter(c => c.a.date <= period.to && c.a.endDate >= period.from));

  // The open event as it is now, so its replies and invite status update while it's open.
  // Gone (deleted, by anyone): nothing to show.
  const liveEvent = open?.type === 'event' ? events.find(e => e.id === open.occ.event.id) : undefined;
  const openOcc = open?.type === 'event' && liveEvent ? { ...open.occ, event: liveEvent } : null;

  const occs = all.filter(o => kinds.includes(o.event.kind) && (!mine || o.event.createdBy === access.uid || o.event.people.some(p => p.userId === access.uid)));

  // Keeps the kinds in their usual order however they're ticked.
  const toggleKind = (k: CalendarKind) => setKinds(list => CALENDAR_KINDS.filter(x => (x === k ? !list.includes(k) : list.includes(x))));
  const toggleAllKinds = () => setKinds(allKinds ? [] : CALENDAR_KINDS);
  const showToast = (m: string) => { setToast(m); setTimeout(() => setToast(''), 2400); };
  const [linking, setLinking] = useState(false);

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
  function shift(n: number) {
    setAnchor(a => (view === 'month' ? toKey(new Date(fromKey(a).getFullYear(), fromKey(a).getMonth() + n, 1, 12)) : addDays(a, 7 * n)));
    setSelected(null);
  }
  function pickDay(d: string) {
    if (wide) return setOpen({ type: 'day', day: d });
    setSelected(s => (s === d ? null : d));
  }
  const openEvent = (occ: Occurrence) => setOpen({ type: 'event', occ });
  const newEvent = () => setOpen({ type: 'form', editing: null });

  // Phone agenda: the chosen day, or the rest of the week or month.
  const agendaDays: string[] = [];
  if (selected) agendaDays.push(selected);
  else for (let d = inPeriod ? today : period.from; d <= period.to; d = addDays(d, 1)) if (occs.some(o => occursOn(o, d))) agendaDays.push(d);

  // Phones get the short month name so the toolbar stays on one row.
  const title = view === 'month' ? f.date(anchor, { month: wide ? 'long' : 'short', year: 'numeric' }) : f.range(wStart, addDays(wStart, 6));
  const clashedPeople = new Set(periodClashes.map(c => c.userId)).size;

  return (
    <div className={styles.page}>
      <div className={styles.pageHead}>
        <div>
          <h1 className={styles.pageTitle}>{t('title')}</h1>
          <p className={styles.pageSubtitle}>{t('subtitle')}</p>
        </div>
        {access.canAdd && <button type="button" className={`${styles.btn} ${styles.primary} ${styles.addWide}`} onClick={newEvent}><Icon name="plus" />{t('addEvent')}</button>}
      </div>

      {status === 'error' && <p className={`${styles.banner} ${styles.bannerError}`} role="alert"><Icon name="alert" size={16} />{t('loadError')}</p>}
      {status === 'loading' && <p className={styles.banner} role="status">{t('loading')}</p>}
      {status === 'ready' && access.canLinkGoogle && !google.connected && (
        <div className={styles.banner}>
          <Icon name="mail" size={16} />
          <span className={styles.bannerText}>{google.error === 'relink' ? t('googleRelink') : t('googleOff')}</span>
          <button type="button" className={`${styles.btn} ${styles.slim}`} onClick={linkGoogle} disabled={linking}>{t('googleLink')}</button>
        </div>
      )}

      {/* One row: previous, the period, next, then Today and Week / Month. */}
      <div className={styles.toolbar}>
        <span className={styles.periodNav}>
          <button type="button" className={styles.iconBtn} onClick={() => shift(-1)} aria-label={t('previous')}><span className={styles.flip}><Icon name="left" size={20} /></span></button>
          <span className={styles.period}>{title}</span>
          <button type="button" className={styles.iconBtn} onClick={() => shift(1)} aria-label={t('next')}><span className={styles.flip}><Icon name="right" size={20} /></span></button>
        </span>
        {!inPeriod && <button type="button" className={styles.todayBtn} onClick={() => { setAnchor(today); setSelected(null); }}>{t('today')}</button>}
        <span className={styles.seg} role="group" aria-label={t('views')}>
          <button type="button" aria-pressed={view === 'week'} onClick={() => { setView('week'); setSelected(null); }}>{t('week')}</button>
          <button type="button" aria-pressed={view === 'month'} onClick={() => { setView('month'); setSelected(null); }}>{t('month')}</button>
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

      {periodClashes.length > 0 && kinds.length > 0 && (
        <div><button type="button" className={styles.warn} onClick={() => setOpen({ type: 'clashes' })}><Icon name="alert" size={16} />{t('clashes', { count: clashedPeople, shown: f.number(clashedPeople) })}</button></div>
      )}

      {view === 'month'
        ? <MonthGrid from={grid.from} cells={grid.cells} month={fromKey(anchor).getMonth()} today={today} occs={occs} selected={selected} clashKeys={clashKeys} onSelectDay={pickDay} onOpen={openEvent} />
        : wide
          ? <WeekColumns start={wStart} today={today} occs={occs} clashKeys={clashKeys} onOpen={openEvent} />
          : <WeekStrip start={wStart} today={today} occs={occs} selected={selected} onSelect={pickDay} />}

      {!wide && (
        <div className={styles.agenda}>
          {agendaDays.map(d => <DayGroup key={d} day={d} today={today} rows={occs.filter(o => occursOn(o, d))} clashKeys={clashKeys} onOpen={openEvent} />)}
          {!selected && !agendaDays.length && kinds.length > 0 && status === 'ready' && (
            <p className={styles.empty}>{!allKinds || mine ? t('nothingMatches') : inPeriod ? (view === 'week' ? t('nothingElseWeek') : t('nothingElseMonth')) : t('nothingPlanned')}</p>
          )}
          {selected && <p><button type="button" className={styles.link} onClick={() => setSelected(null)}>{view === 'week' ? t('showWholeWeek') : t('showWholeMonth')}</button></p>}
        </div>
      )}

      {access.canAdd && <button type="button" className={styles.fab} onClick={newEvent} aria-label={t('addEvent')}><Icon name="plus" size={26} /></button>}

      {openOcc && (
        <EventDetails occ={openOcc} clashes={clashMap.get(openOcc.key) ?? []} onClose={() => setOpen(null)}
          onEdit={() => setOpen({ type: 'form', editing: openOcc.event })} onToast={showToast} />
      )}
      {open?.type === 'form' && (
        <EventForm editing={open.editing} defaultDate={selected && selected >= today ? selected : today}
          onClose={() => setOpen(null)} onSaved={m => { setOpen(null); showToast(m); }} />
      )}
      {open?.type === 'day' && (
        <Sheet title={f.dayLong(open.day)} onClose={() => setOpen(null)}>
          <div className={styles.agenda}>
            <DayGroup day={open.day} today={today} rows={occs.filter(o => occursOn(o, open.day))} clashKeys={clashKeys} onOpen={openEvent} showLabel={false} />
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
  );
}
