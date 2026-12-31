import clsx from 'clsx';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityCalendar, type Activity } from 'react-activity-calendar';
import tinycolor from 'tinycolor2';
import { BookOpen, CaretLeft, CaretRight } from '@/components/icons';
import { useTranslation } from '@/hooks/useTranslation';
import { useSettingsStore } from '@/store/settingsStore';
import { resolveThemePalette, useThemeStore } from '@/store/themeStore';
import type { JournalSession } from '@/services/statistics/readingJournal';
import { formatSecondsAsMinutes, toDateKey } from '@/services/statistics/readingStats';
import { formatDuration } from '@/utils/duration';
import { getLocale } from '@/utils/misc';

// react-activity-calendar@3.2 calls CSS.supports() during theme validation;
// guard hosts (e.g. jsdom or older WebViews) where it is unavailable.
if (typeof globalThis !== 'undefined') {
  if (typeof globalThis.CSS === 'undefined') {
    (globalThis as { CSS?: Partial<typeof CSS> }).CSS = { supports: () => true };
  } else if (typeof globalThis.CSS.supports !== 'function') {
    try {
      Object.defineProperty(globalThis.CSS, 'supports', {
        value: () => true,
        configurable: true,
        writable: true,
      });
    } catch {
      // Ignore non-configurable host objects.
    }
  }
}

interface ReadingHeatmapProps {
  daily: Map<string, number>;
  dailyGoalMinutes?: number;
  sessions?: JournalSession[];
  onOpenBookHash?: (bookHash: string) => void;
}

/**
 * Goal-anchored intensity quantization (0..4) so uniform reading days
 * never collapse into all level-4 dark cells like naive quartiles did.
 */
export function computeHeatmapLevel(seconds: number, dailyGoalMinutes = 30): 0 | 1 | 2 | 3 | 4 {
  if (seconds <= 0) return 0;
  const minutes = formatSecondsAsMinutes(seconds);
  const goal = dailyGoalMinutes > 0 ? dailyGoalMinutes : 30;
  if (minutes >= goal * 1.75) return 4;
  if (minutes >= goal) return 3;
  if (minutes >= goal * 0.5) return 2;
  return 1;
}

const buildYearActivities = (
  daily: Map<string, number>,
  year: number,
  dailyGoalMinutes: number,
): Activity[] => {
  const activities: Activity[] = [];
  const d = new Date(year, 0, 1);
  while (d.getFullYear() === year) {
    const key = toDateKey(d);
    const sec = daily.get(key) ?? 0;
    activities.push({
      date: key,
      count: formatSecondsAsMinutes(sec),
      level: computeHeatmapLevel(sec, dailyGoalMinutes),
    });
    d.setDate(d.getDate() + 1);
  }
  return activities;
};

const ReadingHeatmap: React.FC<ReadingHeatmapProps> = ({
  daily,
  dailyGoalMinutes = 30,
  sessions = [],
  onOpenBookHash,
}) => {
  const _ = useTranslation();
  const { settings } = useSettingsStore();
  const { themeColor, isDarkMode } = useThemeStore();
  const isEink = !!settings.globalViewSettings?.isEink;
  const currentYear = new Date().getFullYear();
  const [year, setYear] = useState(currentYear);
  const [selected, setSelected] = useState<string | null>(null);
  const [hasLeftOverflow, setHasLeftOverflow] = useState(false);
  const scrollWrapRef = useRef<HTMLDivElement>(null);
  const pointerDownRef = useRef(false);

  const locale = getLocale();
  const todayKey = toDateKey(new Date());
  const defaultFocusKey = year === currentYear ? todayKey : `${year}-12-31`;
  const minYearKey = `${year}-01-01`;
  const maxYearKey = `${year}-12-31`;

  const handleGroupKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const deltaByKey: Record<string, number> = {
      ArrowLeft: -7,
      ArrowRight: 7,
      ArrowUp: -1,
      ArrowDown: 1,
    };
    const delta = deltaByKey[e.key];
    if (delta === undefined) return;
    e.preventDefault();
    e.stopPropagation();
    const base = new Date(`${selected ?? defaultFocusKey}T00:00:00`);
    base.setDate(base.getDate() + delta);
    const nextKey = toDateKey(base);
    if (nextKey < minYearKey) {
      setSelected(minYearKey);
    } else if (nextKey > maxYearKey) {
      setSelected(maxYearKey);
    } else {
      setSelected(nextKey);
    }
  };

  const firstYear = useMemo(() => {
    const years = [...daily.entries()]
      .filter(([key, sec]) => sec > 0 && /^\d{4}-/.test(key))
      .map(([key]) => Number(key.slice(0, 4)))
      .filter((y) => Number.isFinite(y) && y > 1990);
    return years.length > 0 ? Math.min(currentYear, ...years) : currentYear;
  }, [daily, currentYear]);

  const yearTotalSeconds = useMemo(
    () =>
      [...daily.entries()]
        .filter(([key, sec]) => key.startsWith(`${year}-`) && sec > 0)
        .reduce((sum, [, sec]) => sum + sec, 0),
    [daily, year],
  );

  const activities = useMemo(
    () => buildYearActivities(daily, year, dailyGoalMinutes),
    [daily, year, dailyGoalMinutes],
  );

  // Auto-scroll horizontal strip to show the latest months for the active year.
  useEffect(() => {
    const el = scrollWrapRef.current;
    if (!el) return;
    const raf = requestAnimationFrame(() => {
      if (year === currentYear && el.scrollWidth > el.clientWidth + 2) {
        el.scrollLeft = el.scrollWidth;
      }
      setHasLeftOverflow(el.scrollLeft > 2);
    });
    return () => cancelAnimationFrame(raf);
  }, [year, currentYear]);

  const selectedDayBooks = useMemo(() => {
    if (!selected || sessions.length === 0) return [];
    const byBook = new Map<string, { bookMd5: string; title: string; seconds: number }>();
    for (const s of sessions) {
      if (toDateKey(new Date(s.startedAtMs)) !== selected) continue;
      const prev = byBook.get(s.bookMd5);
      byBook.set(s.bookMd5, {
        bookMd5: s.bookMd5,
        title: s.title || s.bookMd5,
        seconds: (prev?.seconds ?? 0) + s.durationSec,
      });
    }
    return [...byBook.values()].sort((a, b) => b.seconds - a.seconds);
  }, [selected, sessions]);

  const formatTime = (seconds: number) => formatDuration(formatSecondsAsMinutes(seconds), _);
  const formatDay = (key: string) =>
    new Date(`${key}T00:00:00`).toLocaleDateString(locale, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    });

  const activePalette = useMemo(
    () => resolveThemePalette(themeColor, isDarkMode),
    [themeColor, isDarkMode],
  );
  // Dynamically derive a 5-step concrete-hex color ramp from the active theme
  // (avoids color-mix() for Chromium 109 e-ink compatibility).
  const theme = useMemo(() => {
    if (isEink) {
      return {
        light: ['#F5F5F5', '#C8C8C8', '#909090', '#505050', '#000000'],
        dark: ['#1A1A1A', '#505050', '#909090', '#C8C8C8', '#FFFFFF'],
      };
    }
    const buildRamp = (dark: boolean) => {
      const p = resolveThemePalette(themeColor, dark);
      const isBlack = tinycolor(p['base-100']).getLuminance() === 0;
      const empty = dark
        ? isBlack
          ? '#1E1E22'
          : tinycolor(p['base-100']).lighten(14).toHexString()
        : tinycolor(p['base-100']).darken(6).toHexString();
      const accent = p.primary;
      const pcts = dark ? [0, 28, 52, 76, 100] : [0, 26, 48, 74, 100];
      return pcts.map((pct) =>
        pct === 0 ? empty : tinycolor.mix(empty, accent, pct).toHexString(),
      );
    };
    return {
      light: buildRamp(false),
      dark: buildRamp(true),
    };
  }, [isEink, themeColor]);

  const monthLabels = useMemo(
    () =>
      Array.from({ length: 12 }, (_, i) =>
        new Date(2026, i, 1).toLocaleDateString(locale, { month: 'short' }),
      ),
    [locale],
  );
  const weekdayLabels = useMemo(
    () =>
      Array.from({ length: 7 }, (_, i) =>
        new Date(2026, 10, 1 + i).toLocaleDateString(locale, { weekday: 'narrow' }),
      ),
    [locale],
  );
  // Monday-first sticky rail labels matching `weekStart={1}` (`blockSize=13`, `blockMargin=4`, `labelHeight=19`).
  const mondayFirstRailLabels = useMemo(
    () => [weekdayLabels[1], '', weekdayLabels[3], '', weekdayLabels[5], '', weekdayLabels[0]],
    [weekdayLabels],
  );

  const changeYear = (delta: number) => {
    setYear((y) => y + delta);
    setSelected(null);
  };

  return (
    <div className='flex flex-col gap-3'>
      <div className='flex items-center justify-between'>
        <div>
          <span className='text-sm font-semibold tabular-nums'>{year}</span>
          <span className='text-base-content/55 ms-2 text-xs tabular-nums'>
            {formatTime(yearTotalSeconds)}
          </span>
        </div>
        <div className='flex items-center gap-1'>
          <button
            type='button'
            aria-label={_('Previous Year')}
            disabled={year <= firstYear}
            onClick={() => changeYear(-1)}
            className='btn btn-ghost btn-circle touch-target text-base-content/80 h-9 min-h-9 w-9 p-0 disabled:bg-transparent disabled:text-base-content/35 disabled:opacity-100'
          >
            <CaretLeft size={18} className='rtl:-scale-x-100' />
          </button>
          <button
            type='button'
            aria-label={_('Next Year')}
            disabled={year >= currentYear}
            onClick={() => changeYear(1)}
            className='btn btn-ghost btn-circle touch-target text-base-content/80 h-9 min-h-9 w-9 p-0 disabled:bg-transparent disabled:text-base-content/35 disabled:opacity-100'
          >
            <CaretRight size={18} className='rtl:-scale-x-100' />
          </button>
        </div>
      </div>

      {/* Single continuous horizontally scrollable GitHub-style calendar strip with sticky weekday rail */}
      <div className='flex items-start gap-1.5'>
        <div
          aria-hidden='true'
          className='text-base-content/75 flex shrink-0 flex-col gap-[4px] pt-[21px] text-[10px] leading-[13px] select-none'
        >
          {mondayFirstRailLabels.map((lbl, i) => (
            <span key={i} className='flex h-[13px] w-4 items-center justify-end'>
              {lbl}
            </span>
          ))}
        </div>
        <div
          ref={scrollWrapRef}
          role='group'
          tabIndex={0}
          aria-label={_('Reading activity')}
          onPointerDown={() => {
            pointerDownRef.current = true;
          }}
          onPointerUp={() => {
            pointerDownRef.current = false;
          }}
          onPointerCancel={() => {
            pointerDownRef.current = false;
          }}
          onFocus={() => {
            if (!pointerDownRef.current && selected === null) {
              setSelected(defaultFocusKey);
            }
          }}
          onScroll={(e) => {
            const next = e.currentTarget.scrollLeft > 2;
            if (next !== hasLeftOverflow) setHasLeftOverflow(next);
          }}
          onKeyDownCapture={handleGroupKeyDown}
          className={clsx(
            'min-w-0 flex-1 overflow-x-auto px-1 pb-1 outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]/40 focus-visible:rounded-lg [scrollbar-width:thin]',
            hasLeftOverflow &&
              '[mask-image:linear-gradient(to_right,transparent_0px,black_10px,black_100%)]',
          )}
        >
          <div className='min-w-max'>
            <ActivityCalendar
              data={activities}
              colorScheme={isDarkMode ? 'dark' : 'light'}
              theme={theme}
              labels={{ months: monthLabels, weekdays: weekdayLabels }}
              weekStart={1}
              blockSize={13}
              blockMargin={4}
              blockRadius={3}
              fontSize={11}
              showTotalCount={false}
              showColorLegend={false}
              showWeekdayLabels={false}
              renderBlock={(block, activity) =>
                React.cloneElement(block, {
                  ...({ 'data-date': activity.date } as Record<string, string>),
                  style: {
                    ...block.props.style,
                    cursor: 'pointer',
                    opacity: activity.date > todayKey ? 0.35 : 1,
                    stroke:
                      selected === activity.date ? activePalette['base-content'] : 'transparent',
                    strokeWidth: selected === activity.date ? 1.5 : 0,
                  },
                  onClick: () => {
                    pointerDownRef.current = false;
                    setSelected((prev) => (prev === activity.date ? null : activity.date));
                  },
                })
              }
            />
          </div>
        </div>
      </div>

      {/* Compact Legend & Status Row */}
      <div className='text-base-content/65 flex items-center justify-between gap-2 text-xs'>
        <span role='status' className='truncate tabular-nums'>
          {selected
            ? `${formatDay(selected)} · ${formatTime(daily.get(selected) ?? 0)}`
            : _('Tap any day to inspect')}
        </span>
        <div className='flex shrink-0 items-center gap-1'>
          <span>{_('Less')}</span>
          {(isDarkMode ? theme.dark : theme.light).map((color, idx) => (
            <span
              key={idx}
              aria-hidden='true'
              className='h-2.5 w-2.5 rounded-[2px] border border-[var(--border-subtle)]'
              style={{ backgroundColor: color }}
            />
          ))}
          <span>{_('More')}</span>
        </div>
      </div>

      {/* Inline Selected Day Book Breakdown */}
      {selected && (
        <div className='bg-[var(--surface-subtle)] flex flex-col gap-2 rounded-xl p-3 text-xs'>
          <div className='flex items-center justify-between'>
            <span className='text-base-content font-semibold'>{formatDay(selected)}</span>
            <span className='text-primary font-bold tabular-nums'>
              {formatTime(daily.get(selected) ?? 0)}
            </span>
          </div>
          {selectedDayBooks.length > 0 ? (
            <div className='flex flex-col gap-1.5'>
              {selectedDayBooks.map((item) => (
                <button
                  key={item.bookMd5}
                  type='button'
                  disabled={!onOpenBookHash}
                  onClick={() => onOpenBookHash?.(item.bookMd5)}
                  className={clsx(
                    'flex items-center justify-between gap-2 rounded-lg py-1 text-start',
                    onOpenBookHash && 'hover:bg-base-content/5 px-1.5 -mx-1.5',
                  )}
                >
                  <span className='text-base-content/85 flex min-w-0 items-center gap-1.5 truncate'>
                    <BookOpen size={13} weight='duotone' className='text-primary shrink-0' />
                    <span className='truncate' dir='auto'>
                      {item.title}
                    </span>
                  </span>
                  <span className='text-base-content/65 shrink-0 font-semibold tabular-nums'>
                    {formatTime(item.seconds)}
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <p className='text-base-content/55'>
              {(daily.get(selected) ?? 0) > 0
                ? _('Recorded reading time on this day')
                : _('No reading activity in this period')}
            </p>
          )}
        </div>
      )}
    </div>
  );
};

export default ReadingHeatmap;
