'use client';

/* Calendar views: the agenda list (phones, the List view and the This week
 * panel), the phone week strip, the month grid (dots on phones, labelled
 * events on wide screens) and the seven-column week for wide screens.
 * What's new since the member's last visit, what's on now, what has passed
 * and the event just saved are marked the same way in every view (Marks). */
import { createContext, useContext } from 'react';
import { useTranslations } from 'next-intl';
import { addDays, dayDiff, fromKey, isHappeningNow, occursOn } from '@/lib/calendar/occurrences';
import { useCalendarFormat, type CalendarFormat } from '@/lib/calendar/format';
import type { CalendarKind, Occurrence } from '@/lib/calendar/types';
import { Icon } from './Icon';
import styles from './Calendar.module.css';

export const kindClass: Record<CalendarKind, string> = {
  initiative: styles.kInitiative, hub: styles.kHub, external: styles.kExternal, deadline: styles.kDeadline,
};

/** How events are marked: new since the last visit, on now, just saved. */
export interface Marks { today: string; nowMinutes: number; newIds: Set<string>; flashId: string | null }
export const MarksContext = createContext<Marks>({ today: '', nowMinutes: -1, newIds: new Set(), flashId: null });

/** The small "Public" tag on Hub events that have a public Hub Activity page. */
export function PublicTag() {
  const t = useTranslations('Calendar');
  return <span className={styles.publicTag}>{t('publicTag')}</span>;
}

const cx = (...c: (string | false | undefined | null)[]) => c.filter(Boolean).join(' ');

/** The marks of one occurrence: its classes and its New / Now tags. */
function useMark() {
  const t = useTranslations('Calendar');
  const m = useContext(MarksContext);
  return (o: Occurrence) => {
    const now = isHappeningNow(o, m.today, m.nowMinutes);
    const isNew = m.newIds.has(o.event.id);
    return {
      className: cx(o.endDate < m.today && styles.past, now && styles.live, m.flashId === o.event.id && styles.flash),
      tags: (
        <>
          {now && <span className={styles.nowTag}><i aria-hidden="true" />{t('now')}</span>}
          {isNew && <span className={styles.newTag}>{t('newTag')}</span>}
        </>
      ),
      isNew, now,
    };
  };
}

function useTimeLabel() {
  const t = useTranslations('Calendar');
  const f = useCalendarFormat();
  return (o: Occurrence, day: string, short = false) => {
    if (o.date !== o.endDate) {
      if (!short) return t('dayOf', { n: f.number(dayDiff(day, o.date) + 1), total: f.number(dayDiff(o.endDate, o.date) + 1) });
      return t('allDay');
    }
    if (o.event.kind === 'deadline') return t('due');
    return o.event.startTime ? f.time(o.event.startTime) : t('allDay');
  };
}

function subLine(o: Occurrence, f: CalendarFormat, kindLabel: string) {
  return f.location(o.event) || f.initiative(o.event.initiativeId) || kindLabel;
}

export function EventRow({ occ, day, clash, onOpen, showDate = false }: {
  occ: Occurrence; day: string; clash: boolean; onOpen: () => void;
  /** Lists across several days (What's new): the date goes above the time. */
  showDate?: boolean;
}) {
  const t = useTranslations('Calendar');
  const f = useCalendarFormat();
  const timeLabel = useTimeLabel();
  const mark = useMark()(occ);
  const e = occ.event;
  return (
    <button type="button" className={cx(styles.row, kindClass[e.kind], mark.className)} onClick={onOpen} data-event={e.id}>
      <span className={styles.bar} aria-hidden="true" />
      <span className={styles.time}>
        {showDate && <b>{f.dayShort(occ.date)}</b>}
        {timeLabel(occ, day)}
        {e.endTime && e.startTime && occ.date === occ.endDate && <small>{f.time(e.endTime)}</small>}
      </span>
      <span className={styles.rowMain}>
        <span className={styles.rowTitle}>{mark.tags}{f.title(e)}</span>
        <span className={styles.rowSub}>
          {e.weekly && <span className={styles.repeat} title={t('everyWeek')}><Icon name="repeat" size={13} /></span>}
          {e.allMembers && <span className={styles.repeat} title={t('inviteEveryone')}><Icon name="people" size={13} /></span>}
          {e.source === 'activity' && <PublicTag />}
          {e.source === 'invite' && <span className={styles.inviteMark} aria-hidden="true"><Icon name="mail" size={11} /></span>}
          <span>{subLine(occ, f, t(`kinds.${e.kind}`))}</span>
        </span>
      </span>
      <span className={styles.flag}>{clash ? <Icon name="alert" /> : <span className={styles.chev}><Icon name="right" size={16} /></span>}</span>
    </button>
  );
}

export function DayGroup({ day, today, rows, clashKeys, onOpen, showLabel = true, onAdd }: {
  day: string; today: string; rows: Occurrence[]; clashKeys: Set<string>; onOpen: (o: Occurrence) => void; showLabel?: boolean;
  /** Offers "Add event on this day" under the day's events. */
  onAdd?: (day: string) => void;
}) {
  const t = useTranslations('Calendar');
  const f = useCalendarFormat();
  const n = dayDiff(day, today);
  return (
    <section className={styles.dayGroup}>
      {showLabel && (
        <h3 className={cx(styles.dayLabel, n === 0 && styles.dayLabelToday, n < 0 && styles.dayLabelPast)}>
          {n === 0 ? t('today') : n === 1 ? t('tomorrow') : f.dayLong(day)}
          {(n === 0 || n === 1) && <span>{f.dayLong(day)}</span>}
        </h3>
      )}
      {rows.length
        ? rows.map(o => <EventRow key={o.key} occ={o} day={day} clash={clashKeys.has(o.key)} onOpen={() => onOpen(o)} />)
        : <p className={styles.empty}>{t('nothingPlanned')}</p>}
      {onAdd && (
        <button type="button" className={styles.addDay} onClick={() => onAdd(day)}>
          <Icon name="plus" size={16} />{t('addOnDay', { date: f.dayLong(day) })}
        </button>
      )}
    </section>
  );
}

/** Upcoming events, day by day, from `from` for `days` days. */
export function ListView({ from, days, today, occs, clashKeys, onOpen, onMore }: {
  from: string; days: number; today: string; occs: Occurrence[]; clashKeys: Set<string>; onOpen: (o: Occurrence) => void; onMore: () => void;
}) {
  const t = useTranslations('Calendar');
  const f = useCalendarFormat();
  const to = addDays(from, days - 1);
  const list: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) if (occs.some(o => occursOn(o, d))) list.push(d);
  return (
    <div className={cx(styles.agenda, styles.listView)}>
      {list.map(d => <DayGroup key={d} day={d} today={today} rows={occs.filter(o => occursOn(o, d))} clashKeys={clashKeys} onOpen={onOpen} />)}
      {!list.length && <p className={styles.emptyBig}><Icon name="calendar" size={28} />{t('nothingUpcoming', { shown: f.number(days) })}</p>}
      <p className={styles.center}><button type="button" className={`${styles.btn} ${styles.slim}`} onClick={onMore}>{t('showMore')}</button></p>
    </div>
  );
}

export function WeekStrip({ start, today, occs, selected, onSelect }: {
  start: string; today: string; occs: Occurrence[]; selected: string | null; onSelect: (d: string) => void;
}) {
  const f = useCalendarFormat();
  const marks = useContext(MarksContext);
  return (
    <div className={styles.strip}>
      {Array.from({ length: 7 }, (_, i) => {
        const d = addDays(start, i);
        const dayOccs = occs.filter(o => occursOn(o, d));
        const kinds = [...new Set(dayOccs.map(o => o.event.kind))].slice(0, 3);
        const hasNew = dayOccs.some(o => marks.newIds.has(o.event.id));
        return (
          <button key={d} type="button" className={cx(styles.sday, d === today && styles.isToday, selected === d && styles.isSel, d < today && styles.isPast)}
            onClick={() => onSelect(d)} aria-pressed={selected === d} aria-label={f.dayLong(d)}>
            <span className={styles.dow}>{f.date(d, { weekday: 'narrow' })}</span>
            <span className={styles.num}>{f.date(d, { day: 'numeric' })}{hasNew && <i className={styles.newDot} aria-hidden="true" />}</span>
            <span className={styles.dots} aria-hidden="true">{kinds.map(k => <i key={k} className={kindClass[k]} />)}</span>
          </button>
        );
      })}
    </div>
  );
}

export function MonthGrid({ from, cells, month, today, occs, selected, clashKeys, onSelectDay, onOpen, onAdd }: {
  from: string; cells: number; month: number; today: string; occs: Occurrence[]; selected: string | null;
  clashKeys: Set<string>; onSelectDay: (d: string) => void; onOpen: (o: Occurrence) => void;
  /** Wide screens: a + in each day adds an event on it. */
  onAdd?: (d: string) => void;
}) {
  const t = useTranslations('Calendar');
  const f = useCalendarFormat();
  const mark = useMark();
  const marks = useContext(MarksContext);
  return (
    <div className={styles.grid}>
      {Array.from({ length: 7 }, (_, i) => (
        <span key={i} className={cx(styles.wd, isWeekend(addDays(from, i)) && styles.wdWeekend)} aria-hidden="true">
          <span className={styles.wdShort}>{f.date(addDays(from, i), { weekday: 'narrow' })}</span>
          <span className={styles.wdLong}>{f.date(addDays(from, i), { weekday: 'short' })}</span>
        </span>
      ))}
      {Array.from({ length: cells }, (_, i) => {
        const d = addDays(from, i);
        const rows = occs.filter(o => occursOn(o, d));
        const kinds = [...new Set(rows.map(o => o.event.kind))].slice(0, 3);
        const hasNew = rows.some(o => marks.newIds.has(o.event.id));
        return (
          <div key={d} className={cx(styles.mday, fromKey(d).getMonth() !== month && styles.isOut, d === today && styles.isToday,
            selected === d && styles.isSel, d < today && styles.isPast, isWeekend(d) && styles.weekend)}>
            <button type="button" className={styles.hit} onClick={() => onSelectDay(d)} aria-pressed={selected === d} aria-label={f.dayLong(d)} />
            <span className={styles.num}>{f.date(d, { day: 'numeric' })}{hasNew && <i className={styles.newDot} aria-hidden="true" />}</span>
            {onAdd && d >= today && (
              <button type="button" className={styles.addHere} onClick={() => onAdd(d)} aria-label={t('addOnDay', { date: f.dayLong(d) })} title={t('addOnDay', { date: f.dayLong(d) })}>
                <Icon name="plus" size={14} />
              </button>
            )}
            <span className={styles.dots} aria-hidden="true">{kinds.map(k => <i key={k} className={kindClass[k]} />)}</span>
            <span className={styles.chipCol}>
              {rows.slice(0, 3).map(o => {
                const m = mark(o);
                return (
                  <button key={o.key} type="button" className={cx(styles.evChip, kindClass[o.event.kind], m.className)} onClick={() => onOpen(o)} data-event={o.event.id}>
                    <span className={styles.evChipText}>
                      {m.isNew && <i className={styles.newDot} aria-hidden="true" />}
                      {o.event.startTime && o.date === o.endDate && <b>{f.time(o.event.startTime)}</b>}
                      {f.title(o.event)}{clashKeys.has(o.key) ? ' ⚠' : ''}
                    </span>
                  </button>
                );
              })}
              {rows.length > 3 && <button type="button" className={styles.more} onClick={() => onSelectDay(d)}>+{f.number(rows.length - 3)}</button>}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** Friday and Saturday, the weekend in Saudi Arabia. */
const isWeekend = (d: string) => fromKey(d).getDay() >= 5;

export function WeekColumns({ start, today, occs, clashKeys, onOpen, onAdd }: {
  start: string; today: string; occs: Occurrence[]; clashKeys: Set<string>; onOpen: (o: Occurrence) => void; onAdd?: (d: string) => void;
}) {
  const t = useTranslations('Calendar');
  const f = useCalendarFormat();
  const timeLabel = useTimeLabel();
  const mark = useMark();
  return (
    <div className={styles.cols}>
      {Array.from({ length: 7 }, (_, i) => {
        const d = addDays(start, i);
        const rows = occs.filter(o => occursOn(o, d));
        return (
          <section key={d} className={cx(styles.col, d === today && styles.colToday, d < today && styles.colPast, isWeekend(d) && styles.weekend)}>
            <h3 className={styles.colHead}><span>{f.date(d, { weekday: 'short' })}</span><b>{f.date(d, { day: 'numeric' })}</b></h3>
            {rows.map(o => {
              const m = mark(o);
              return (
                <button key={o.key} type="button" className={cx(styles.card, kindClass[o.event.kind], m.className)} onClick={() => onOpen(o)} data-event={o.event.id}>
                  <span className={styles.cardTime}>
                    {timeLabel(o, d)}
                    {o.event.endTime && o.event.startTime && o.date === o.endDate && <> – {f.time(o.event.endTime)}</>}
                    {clashKeys.has(o.key) && <span className={styles.flag}><Icon name="alert" size={14} /></span>}
                    {o.event.source === 'invite' && <span className={styles.inviteMark} aria-hidden="true"><Icon name="mail" size={11} /></span>}
                    {o.event.weekly && <span className={styles.repeat}><Icon name="repeat" size={12} /></span>}
                    {o.event.allMembers && <span className={styles.repeat}><Icon name="people" size={12} /></span>}
                    {o.event.source === 'activity' && <PublicTag />}
                  </span>
                  <span className={styles.cardTitle}>{m.tags}{f.title(o.event)}</span>
                  {(f.location(o.event) || o.event.initiativeId) && <span className={styles.cardPlace}>{f.location(o.event) || f.initiative(o.event.initiativeId)}</span>}
                </button>
              );
            })}
            {onAdd && d >= today && (
              <button type="button" className={styles.colAdd} onClick={() => onAdd(d)} aria-label={t('addOnDay', { date: f.dayLong(d) })}>
                <Icon name="plus" size={14} />
              </button>
            )}
            {!rows.length && !onAdd && <p className={styles.colEmpty}>—</p>}
          </section>
        );
      })}
    </div>
  );
}
