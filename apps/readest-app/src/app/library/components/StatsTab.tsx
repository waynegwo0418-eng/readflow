import clsx from 'clsx';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowsClockwise,
  BookOpen,
  BookOpenText,
  CalendarBlank,
  CaretLeft,
  CaretRight,
  CheckSquare,
  Clock,
  ClockCounterClockwise,
  Flame,
  GearSix,
  Quotes,
} from '@/components/icons';
import EmptyState, { LoadingSkeleton } from '@/components/EmptyState';
import type { Book } from '@/types/book';
import BookCover from '@/components/BookCover';
import WindowButtons from '@/components/WindowButtons';
import { BoxedList, NavigationRow } from '@/components/settings/primitives';
import SubPageHeader from '@/components/settings/SubPageHeader';
import BookStatsList from '@/components/stats/BookStatsList';
import ReadingCalendar from '@/components/stats/ReadingCalendar';
import ReadingHeatmap from '@/components/stats/ReadingHeatmap';
import { ReadingSpeedPage, ReadingSpeedSection } from '@/components/stats/ReadingSpeedStats';
import ReadingTimeChart from '@/components/stats/ReadingTimeChart';
import { useEnv } from '@/context/EnvContext';
import { useDesktopSmoothScroll } from '@/hooks/useDesktopSmoothScroll';
import { useTrafficLight } from '@/hooks/useTrafficLight';
import { useTranslation } from '@/hooks/useTranslation';
import { useSettingsStore } from '@/store/settingsStore';
import { useThemeStore } from '@/store/themeStore';
import { computePeriodInsights, type JournalSession } from '@/services/statistics/readingJournal';
import type { ReadingMemoryItem } from '@/services/statistics/readingMemory';
import { getSpeedLanguages } from '@/services/statistics/readingSpeedStats';
import { shiftPeriod, toDateKey, type ReadingRange } from '@/services/statistics/readingStats';
import { formatDuration } from '@/utils/duration';
import { getLocale } from '@/utils/misc';
import type { LibraryStatsSnapshot } from '../hooks/useLibraryStatsAndMemories';
import BookReadingArchiveSheet from './BookReadingArchiveSheet';
import ReadingJournalView from './ReadingJournalView';
import ReadingMemoryView from './ReadingMemoryView';

export type StatsSubView = 'overview' | 'journal' | 'memory' | 'calendar' | 'speed' | 'books';
type StatsScope = 'all' | 'week' | 'month' | 'year';

interface StatsTabProps {
  books: Book[];
  stats: LibraryStatsSnapshot | null;
  sessions: JournalSession[];
  memories: ReadingMemoryItem[];
  loadingStats: boolean;
  statsFailed: boolean;
  initialSubView?: StatsSubView;
  onSubViewConsumed?: () => void;
  onRefreshStats: () => void;
  onSyncStats?: () => void;
  onOpenBook: (book: Book, cfi?: string) => void;
  onOpenSettings: () => void;
  isActive?: boolean;
}

const EMPTY_DAILY = new Map<string, number>();

const SCOPE_OPTIONS: ReadonlyArray<{ id: StatsScope; labelKey: string }> = [
  { id: 'all', labelKey: 'All' },
  { id: 'week', labelKey: 'Week' },
  { id: 'month', labelKey: 'Month' },
  { id: 'year', labelKey: 'Year' },
];

export const StatsTab: React.FC<StatsTabProps> = ({
  books,
  stats,
  sessions,
  memories,
  loadingStats,
  statsFailed,
  initialSubView,
  onSubViewConsumed,
  onRefreshStats,
  onSyncStats,
  onOpenBook,
  onOpenSettings,
  isActive = true,
}) => {
  const _ = useTranslation();
  const { appService } = useEnv();
  const { settings } = useSettingsStore();
  const { safeAreaInsets: insets, systemUIVisible, statusBarHeight } = useThemeStore();

  const isEink = !!settings.globalViewSettings?.isEink;
  const dailyGoalMinutes = settings.dailyReadingGoalMinutes ?? 30;
  const locale = getLocale();

  const [subView, setSubView] = useState<StatsSubView>(initialSubView ?? 'overview');
  const [scope, setScope] = useState<StatsScope>('all');
  const [anchorDate, setAnchorDate] = useState(() => new Date());
  const [speedKey, setSpeedKey] = useState('');
  const [selectingBookStats, setSelectingBookStats] = useState(false);
  const [archiveBookMd5, setArchiveBookMd5] = useState<string | null>(null);
  const titlebarRef = useRef<HTMLDivElement>(null);
  const overviewScrollRef = useRef<HTMLDivElement>(null);
  const subviewScrollRef = useRef<HTMLDivElement>(null);
  useDesktopSmoothScroll(overviewScrollRef, isActive && subView === 'overview');
  useDesktopSmoothScroll(subviewScrollRef, isActive && subView !== 'overview');
  const { isTrafficLightVisible } = useTrafficLight(titlebarRef);
  const windowButtonVisible = appService?.hasWindowBar && !isTrafficLightVisible;

  useEffect(() => {
    if (initialSubView && initialSubView !== 'overview') {
      setSubView(initialSubView);
      onSubViewConsumed?.();
    }
  }, [initialSubView, onSubViewConsumed]);

  useEffect(() => {
    if (!isActive || subView === 'overview') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || archiveBookMd5) return;
      const target = e.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      ) {
        return;
      }
      e.preventDefault();
      setSelectingBookStats(false);
      setSubView('overview');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isActive, subView, archiveBookMd5]);

  const todayKey = toDateKey(new Date());
  const today = useMemo(() => new Date(`${todayKey}T23:59:59`), [todayKey]);
  const { rangeStart, rangeEnd, periodLabel } = useMemo(() => {
    if (scope === 'all') {
      return { rangeStart: null as Date | null, rangeEnd: today, periodLabel: _('All Time') };
    }
    const r = scope as ReadingRange;
    const start = shiftPeriod(r, anchorDate, 0);
    const nextStart = shiftPeriod(r, start, 1);
    const end = new Date(nextStart.getFullYear(), nextStart.getMonth(), nextStart.getDate() - 1);
    const clampedEnd = end > today ? today : end;

    let label = '';
    if (scope === 'year') {
      label = String(start.getFullYear());
    } else if (scope === 'month') {
      label = start.toLocaleDateString(locale, { month: 'long', year: 'numeric' });
    } else {
      label = new Intl.DateTimeFormat(locale, {
        month: 'short',
        day: 'numeric',
      }).formatRange(start, end);
    }
    return { rangeStart: start, rangeEnd: clampedEnd, periodLabel: label };
  }, [scope, anchorDate, locale, _, today]);

  const canShiftForward = useMemo(() => {
    if (scope === 'all') return false;
    const nextStart = shiftPeriod(scope as ReadingRange, anchorDate, 1);
    return nextStart <= today;
  }, [scope, anchorDate, today]);

  const daily = stats?.daily ?? EMPTY_DAILY;

  const insights = useMemo(
    () =>
      computePeriodInsights({
        daily,
        sessions,
        books,
        bookStats: stats?.bookStats ?? [],
        notes: memories.map((m) => ({ book: m.book, note: m.note })),
        rangeStart,
        rangeEnd,
        dailyGoalMinutes,
      }),
    [daily, sessions, books, stats?.bookStats, memories, rangeStart, rangeEnd, dailyGoalMinutes],
  );

  const activeBooksByHash = useMemo(
    () => new Map(books.filter((b) => !b.deletedAt).map((b) => [b.hash, b])),
    [books],
  );

  const archiveTarget = useMemo(() => {
    if (!archiveBookMd5) return null;
    const book = activeBooksByHash.get(archiveBookMd5) ?? null;
    const stat = insights.topBooks.find((b) => b.bookMd5 === archiveBookMd5);
    if (!book) return null;
    return {
      book,
      seconds: stat?.seconds ?? 0,
      pages: stat?.pages ?? 0,
    };
  }, [archiveBookMd5, activeBooksByHash, insights.topBooks]);

  const speedLanguages = useMemo(
    () => (stats ? getSpeedLanguages(stats.speedQuarters) : []),
    [stats],
  );

  const topSafePadding = appService?.hasSafeAreaInset
    ? `max(${insets?.top ?? 0}px, ${systemUIVisible ? statusBarHeight : 0}px)`
    : '0px';

  const formatTime = (seconds: number) => formatDuration(Math.max(0, Math.round(seconds / 60)), _);

  const eyebrowDate = today.toLocaleDateString(locale, {
    month: 'long',
    day: 'numeric',
    weekday: 'long',
  });

  if (subView !== 'overview') {
    return (
      <div className='flex min-h-0 flex-1 flex-col'>
        {appService?.hasWindowBar && (
          <div
            ref={titlebarRef}
            className={clsx(
              'titlebar z-20 flex h-10 w-full shrink-0 items-center justify-end pe-3 ps-4 sm:h-[44px] sm:pe-4',
              isTrafficLightVisible && 'pl-16!',
            )}
          >
            {isActive && (
              <WindowButtons
                headerRef={titlebarRef}
                showMinimize={windowButtonVisible}
                showMaximize={windowButtonVisible}
                showClose={windowButtonVisible}
              />
            )}
          </div>
        )}
        <div
          key={`subview-${subView}`}
          ref={subviewScrollRef}
          data-testid='stats-subview'
          className='min-h-0 flex-1 overflow-y-auto'
          style={{ paddingTop: appService?.hasWindowBar ? '0px' : topSafePadding }}
        >
          <div
            className='mx-auto w-full max-w-5xl px-4 pt-3 sm:px-6'
            style={{
              paddingBottom: `calc(${appService?.hasSafeAreaInset ? (insets?.bottom ?? 0) : 0}px + var(--now-playing-inset, 0px) + 6.5rem)`,
            }}
          >
            {subView === 'journal' && (
              <>
                <SubPageHeader
                  parentLabel={_('Statistics')}
                  currentLabel={_('Reading Journal')}
                  description={_('Continuous reading sessions, milestones, and highlights')}
                  onBack={() => setSubView('overview')}
                />
                <ReadingJournalView
                  books={books}
                  sessions={sessions}
                  memories={memories}
                  onOpenBook={onOpenBook}
                />
              </>
            )}

            {subView === 'memory' && (
              <>
                <SubPageHeader
                  parentLabel={_('Statistics')}
                  currentLabel={_('Reading Memory')}
                  description={_('Revisit your saved highlights, annotations, and book notes')}
                  onBack={() => setSubView('overview')}
                />
                <ReadingMemoryView
                  memories={memories}
                  onOpenBook={onOpenBook}
                  loading={loadingStats && memories.length === 0}
                />
              </>
            )}

            {subView === 'calendar' && (
              <>
                <SubPageHeader
                  parentLabel={_('Statistics')}
                  currentLabel={_('Reading Calendar')}
                  description={_('See which books you read each day and for how long')}
                  onBack={() => setSubView('overview')}
                />
                {stats ? (
                  <BoxedList innerClassName='px-2! py-3'>
                    <ReadingCalendar db={stats.db} daily={stats.daily} />
                  </BoxedList>
                ) : loadingStats ? (
                  <BoxedList innerClassName='px-4 py-4'>
                    <LoadingSkeleton variant='panel' />
                  </BoxedList>
                ) : (
                  <BoxedList>
                    <EmptyState
                      compact
                      icon={<CalendarBlank size={24} weight='duotone' />}
                      title={_('No reading statistics available yet')}
                    />
                  </BoxedList>
                )}
              </>
            )}

            {subView === 'speed' && (
              <>
                <SubPageHeader
                  parentLabel={_('Statistics')}
                  currentLabel={_('Reading Speed')}
                  description={_(
                    'How fast you read in each language, and how it changes over time',
                  )}
                  onBack={() => setSubView('overview')}
                />
                {stats ? (
                  <ReadingSpeedPage
                    languages={speedLanguages}
                    quarters={stats.speedQuarters}
                    books={stats.bookSpeeds}
                    selected={speedKey}
                    onSelect={setSpeedKey}
                  />
                ) : loadingStats ? (
                  <BoxedList innerClassName='px-4 py-4'>
                    <LoadingSkeleton variant='panel' />
                  </BoxedList>
                ) : (
                  <BoxedList>
                    <EmptyState
                      compact
                      icon={<CalendarBlank size={24} weight='duotone' />}
                      title={_('No reading statistics available yet')}
                    />
                  </BoxedList>
                )}
              </>
            )}

            {subView === 'books' && (
              <>
                <SubPageHeader
                  parentLabel={_('Statistics')}
                  currentLabel={_('Statistics by Book')}
                  description={_('Each book’s reading time, most recently read first')}
                  onBack={() => {
                    setSelectingBookStats(false);
                    setSubView('overview');
                  }}
                  rightSlot={
                    stats &&
                    stats.totals.books > 0 && (
                      <button
                        type='button'
                        className='btn btn-ghost btn-sm text-base-content -me-4 gap-2 px-3'
                        onClick={() => setSelectingBookStats((v) => !v)}
                      >
                        {selectingBookStats ? (
                          _('Cancel')
                        ) : (
                          <>
                            <CheckSquare size={16} />
                            <span>{_('Select')}</span>
                          </>
                        )}
                      </button>
                    )
                  }
                />
                {stats ? (
                  <BookStatsList
                    db={stats.db}
                    selecting={selectingBookStats}
                    onSelectingDone={() => setSelectingBookStats(false)}
                    reloadKey={stats}
                    onChange={onRefreshStats}
                  />
                ) : loadingStats ? (
                  <BoxedList innerClassName='px-4 py-4'>
                    <LoadingSkeleton variant='panel' />
                  </BoxedList>
                ) : (
                  <BoxedList>
                    <EmptyState
                      compact
                      icon={<CalendarBlank size={24} weight='duotone' />}
                      title={_('No reading statistics available yet')}
                    />
                  </BoxedList>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    );
  }

  const maxHabit = Math.max(1, insights.weekdayAverageSeconds, insights.weekendAverageSeconds);
  const topBooksSlice = insights.topBooks.slice(0, 5);
  const topBookMaxSeconds = Math.max(1, topBooksSlice[0]?.seconds ?? 1);

  return (
    <div className='flex min-h-0 flex-1 flex-col'>
      {appService?.hasWindowBar && (
        <div
          ref={titlebarRef}
          className={clsx(
            'titlebar z-20 flex h-10 w-full shrink-0 items-center justify-end pe-3 ps-4 sm:h-[44px] sm:pe-4',
            isTrafficLightVisible && 'pl-16!',
          )}
        >
          {isActive && (
            <WindowButtons
              headerRef={titlebarRef}
              showMinimize={windowButtonVisible}
              showMaximize={windowButtonVisible}
              showClose={windowButtonVisible}
            />
          )}
        </div>
      )}
      <div
        key='overview'
        ref={overviewScrollRef}
        data-testid='stats-tab'
        className='min-h-0 flex-1 overflow-y-auto'
        style={{ paddingTop: appService?.hasWindowBar ? '0px' : topSafePadding }}
      >
        <div
          className='mx-auto flex w-full max-w-5xl flex-col gap-5 px-4 pt-3 sm:px-6'
          style={{
            paddingBottom: `calc(${appService?.hasSafeAreaInset ? (insets?.bottom ?? 0) : 0}px + var(--now-playing-inset, 0px) + 6.5rem)`,
          }}
        >
          {/* Main Tab Header */}
          <header className='flex items-end justify-between gap-3 pt-1'>
            <div>
              <p className='text-base-content/55 text-xs font-medium tracking-wide'>
                {eyebrowDate}
              </p>
              <h1 className='text-base-content mt-0.5 text-2xl font-bold tracking-tight sm:text-3xl'>
                {_('Statistics')}
              </h1>
            </div>

            <div className='flex items-center gap-1.5'>
              <button
                type='button'
                disabled={loadingStats}
                onClick={() => {
                  onRefreshStats();
                  onSyncStats?.();
                }}
                aria-label={_('Refresh')}
                title={_('Refresh')}
                className='btn btn-ghost btn-sm btn-circle bg-base-100/80 border-base-content/10 border'
              >
                <ArrowsClockwise size={16} className={clsx(loadingStats && 'animate-spin')} />
              </button>
              <button
                type='button'
                onClick={() => setSubView('journal')}
                className='btn btn-ghost btn-sm bg-base-100/80 border-base-content/10 gap-1.5 rounded-full border px-3'
              >
                <ClockCounterClockwise size={16} />
                <span className='text-xs'>{_('Reading Journal')}</span>
              </button>
              <button
                type='button'
                onClick={onOpenSettings}
                aria-label={_('Settings')}
                title={_('Settings')}
                className='btn btn-ghost btn-sm btn-circle bg-base-100/80 border-base-content/10 border'
              >
                <GearSix size={16} />
              </button>
            </div>
          </header>

          {/* Scope Selector Capsule */}
          <div className='flex flex-col gap-2.5'>
            <div className='bg-base-100/90 border-base-content/10 grid grid-cols-4 rounded-full border p-1'>
              {SCOPE_OPTIONS.map((opt) => {
                const active = scope === opt.id;
                return (
                  <button
                    key={opt.id}
                    type='button'
                    onClick={() => {
                      setScope(opt.id);
                      setAnchorDate(new Date());
                    }}
                    className={clsx(
                      'rounded-full py-1.5 text-xs font-semibold transition-all duration-150 active:scale-[0.97]',
                      active
                        ? 'bg-primary text-primary-content shadow-2xs'
                        : 'text-base-content/70 hover:text-base-content',
                    )}
                  >
                    {_(opt.labelKey)}
                  </button>
                );
              })}
            </div>

            {scope !== 'all' && (
              <div className='flex items-center justify-between px-1'>
                <button
                  type='button'
                  onClick={() => setAnchorDate((d) => shiftPeriod(scope as ReadingRange, d, -1))}
                  aria-label={_('Previous')}
                  className='btn btn-ghost btn-xs btn-circle'
                >
                  <CaretLeft size={18} className='rtl:-scale-x-100' />
                </button>
                <span className='text-base-content text-xs font-semibold'>{periodLabel}</span>
                <button
                  type='button'
                  disabled={!canShiftForward}
                  onClick={() => setAnchorDate((d) => shiftPeriod(scope as ReadingRange, d, 1))}
                  aria-label={_('Next')}
                  className='btn btn-ghost btn-xs btn-circle disabled:opacity-30'
                >
                  <CaretRight size={18} className='rtl:-scale-x-100' />
                </button>
              </div>
            )}
          </div>

          {statsFailed && (
            <EmptyState
              compact
              icon={<ArrowsClockwise size={24} weight='duotone' />}
              title={_('Failed to load reading statistics')}
              action={
                <button
                  type='button'
                  onClick={onRefreshStats}
                  className='btn btn-ghost btn-xs text-primary rounded-full px-3'
                >
                  {_('Retry')}
                </button>
              }
              className='rf-card rounded-3xl'
            />
          )}

          {/* Summary & Trend Chart Card */}
          <section
            className={clsx(
              'rounded-3xl p-4 sm:p-5',
              isEink ? 'bg-base-100 border-base-content border' : 'rf-card',
            )}
          >
            <div className='flex items-baseline justify-between gap-3'>
              <div>
                <p className='text-base-content/55 text-xs font-medium'>{periodLabel}</p>
                <p className='text-base-content mt-0.5 text-2xl font-bold tabular-nums'>
                  {loadingStats && !stats ? (
                    <span
                      aria-label={_('Loading...')}
                      className='rf-shimmer bg-base-200/80 inline-block h-7 w-24 rounded-lg align-middle'
                    />
                  ) : (
                    formatTime(insights.totalSeconds)
                  )}
                </p>
              </div>
              <div className='text-end'>
                <p className='text-base-content/55 text-[11px]'>{_('Active days')}</p>
                <p className='text-base-content text-sm font-semibold tabular-nums'>
                  {_('{{count}} days', { count: insights.readingDays })}
                </p>
              </div>
            </div>
            <div className='mt-3'>
              <ReadingTimeChart
                daily={daily}
                controlledRange={scope === 'all' ? 'month' : scope}
                controlledPeriod={scope === 'all' ? today : anchorDate}
                hideControls
              />
            </div>
          </section>

          {/* 4-Tile KPI Metrics Grid */}
          <section className='grid grid-cols-2 gap-3 sm:grid-cols-4'>
            <div className='rf-card rounded-2xl p-3.5'>
              <div className='text-base-content/55 flex items-center gap-1.5 text-[11px] font-medium'>
                <Clock size={14} weight='duotone' className='text-primary' />
                <span>{_('Daily Avg')}</span>
              </div>
              <p className='mt-1.5 text-base font-bold tabular-nums'>
                {formatTime(insights.dailyAverageSeconds)}
              </p>
            </div>

            <div className='rf-card rounded-2xl p-3.5'>
              <div className='text-base-content/55 flex items-center gap-1.5 text-[11px] font-medium'>
                <Flame size={14} weight='duotone' className='text-amber-500' />
                <span>{_('Current Streak')}</span>
              </div>
              <p className='mt-1.5 text-base font-bold tabular-nums'>
                {_('{{count}} days', { count: stats?.streaks.current ?? 0 })}
              </p>
            </div>

            <div className='rf-card rounded-2xl p-3.5'>
              <div className='text-base-content/55 flex items-center gap-1.5 text-[11px] font-medium'>
                <BookOpenText size={14} weight='duotone' className='text-emerald-500' />
                <span>{_('Books Read')}</span>
              </div>
              <p className='mt-1.5 text-base font-bold tabular-nums'>
                {insights.activeBooksCount.toLocaleString(locale)}
              </p>
            </div>

            <div className='rf-card rounded-2xl p-3.5'>
              <div className='text-base-content/55 flex items-center gap-1.5 text-[11px] font-medium'>
                <Quotes size={14} weight='duotone' className='text-violet-500' />
                <span>{_('Reading Memory')}</span>
              </div>
              <p className='mt-1.5 text-base font-bold tabular-nums'>
                {insights.notesInRangeCount.toLocaleString(locale)}
              </p>
            </div>
          </section>

          {/* Weekday vs Weekend Reading Habit Bar */}
          <section className='rf-card rounded-3xl p-4 sm:p-5'>
            <h3 className='text-sm font-bold'>{_('Reading Rhythm')}</h3>
            <div className='mt-3 flex flex-col gap-2.5 text-xs'>
              <div className='flex items-center gap-3'>
                <span className='text-base-content/65 w-24 shrink-0'>{_('Weekday avg')}</span>
                <div className='bg-base-200 h-2 flex-1 overflow-hidden rounded-full'>
                  <div
                    className='bg-primary h-full rounded-full'
                    style={{
                      width: `${Math.round((insights.weekdayAverageSeconds / maxHabit) * 100)}%`,
                    }}
                  />
                </div>
                <span className='w-16 shrink-0 text-end font-semibold tabular-nums'>
                  {formatTime(insights.weekdayAverageSeconds)}
                </span>
              </div>
              <div className='flex items-center gap-3'>
                <span className='text-base-content/65 w-24 shrink-0'>{_('Weekend avg')}</span>
                <div className='bg-base-200 h-2 flex-1 overflow-hidden rounded-full'>
                  <div
                    className='h-full rounded-full bg-amber-500'
                    style={{
                      width: `${Math.round((insights.weekendAverageSeconds / maxHabit) * 100)}%`,
                    }}
                  />
                </div>
                <span className='w-16 shrink-0 text-end font-semibold tabular-nums'>
                  {formatTime(insights.weekendAverageSeconds)}
                </span>
              </div>
            </div>
          </section>

          {/* Reading Journal & Reading Memory Previews (2-col on wide desktop) */}
          <div className='grid grid-cols-1 gap-5 lg:grid-cols-2 lg:items-start'>
            {/* Reading Journal Preview Card */}
            <section className='rf-card rounded-3xl p-4 sm:p-5'>
              <div className='mb-3 flex items-center justify-between'>
                <div className='flex items-center gap-2'>
                  <ClockCounterClockwise size={20} weight='duotone' className='text-primary' />
                  <h3 className='text-sm font-bold'>{_('Reading Journal')}</h3>
                </div>
                <button
                  type='button'
                  onClick={() => setSubView('journal')}
                  className='text-base-content/65 hover:text-base-content inline-flex items-center text-xs font-medium'
                >
                  <span>{_('More')}</span>
                  <CaretRight size={16} className='rtl:-scale-x-100' />
                </button>
              </div>
              <ReadingJournalView
                books={books}
                sessions={sessions}
                memories={memories}
                onOpenBook={onOpenBook}
                compact
                onExpand={() => setSubView('journal')}
              />
            </section>

            {/* Reading Memory Preview Card */}
            <section className='rf-card rounded-3xl p-4 sm:p-5'>
              <div className='flex items-center justify-between'>
                <div className='flex items-center gap-2'>
                  <Quotes size={20} weight='duotone' className='text-amber-500' />
                  <h3 className='text-sm font-bold'>{_('Reading Memory')}</h3>
                </div>
                <button
                  type='button'
                  onClick={() => setSubView('memory')}
                  className='text-base-content/65 hover:text-base-content inline-flex items-center text-xs font-medium'
                >
                  <span>{_('Browse all ({{count}})', { count: memories.length })}</span>
                  <CaretRight size={16} className='rtl:-scale-x-100' />
                </button>
              </div>
              {memories[0] ? (
                <button
                  type='button'
                  onClick={() => setSubView('memory')}
                  className='bg-base-200/60 hover:bg-base-200 mt-3 flex w-full flex-col rounded-2xl p-3 text-start transition-colors'
                >
                  <p
                    className='text-base-content/90 line-clamp-2 text-xs leading-relaxed'
                    dir='auto'
                  >
                    {memories[0].note.text?.trim() || memories[0].note.note?.trim()}
                  </p>
                  <span className='text-base-content/55 mt-1.5 text-[11px]'>
                    《{memories[0].bookTitle}》 ·{' '}
                    {new Date(memories[0].timestampMs).toLocaleDateString(locale)}
                  </span>
                </button>
              ) : (
                <p className='text-base-content/55 mt-2 text-xs'>
                  {_(
                    'Highlight sentences or jot down thoughts while reading to build your memories.',
                  )}
                </p>
              )}
            </section>
          </div>

          {/* Heatmap & Calendar */}
          <BoxedList title={_('Activity')} innerClassName='pe-4 pt-4'>
            <div className='pb-4'>
              <ReadingHeatmap daily={daily} />
            </div>
            {stats && (
              <NavigationRow
                title={_('Reading Calendar')}
                icon={CalendarBlank}
                onClick={() => setSubView('calendar')}
                className='pe-0 text-start'
              />
            )}
          </BoxedList>

          {/* Reading Speed Section */}
          {stats && speedLanguages.length > 0 && (
            <ReadingSpeedSection
              languages={speedLanguages}
              quarters={stats.speedQuarters}
              onOpen={(key) => {
                setSpeedKey(key);
                setSubView('speed');
              }}
            />
          )}

          {/* Top Books in Period */}
          <section className='rf-card rounded-3xl p-4 sm:p-5'>
            <div className='mb-3 flex items-center justify-between'>
              <div className='flex items-center gap-2'>
                <BookOpen size={20} weight='duotone' className='text-primary' />
                <h3 className='text-sm font-bold'>{_('Top Books')}</h3>
              </div>
              {stats && (
                <button
                  type='button'
                  onClick={() => setSubView('books')}
                  className='text-base-content/65 hover:text-base-content inline-flex items-center text-xs font-medium'
                >
                  <span>{_('Statistics by Book')}</span>
                  <CaretRight size={16} className='rtl:-scale-x-100' />
                </button>
              )}
            </div>

            {topBooksSlice.length === 0 ? (
              <EmptyState
                compact
                icon={<BookOpen size={22} weight='duotone' />}
                title={_('No reading statistics yet')}
              />
            ) : (
              <div className='flex flex-col gap-2.5'>
                {topBooksSlice.map((entry) => {
                  const book = activeBooksByHash.get(entry.bookMd5);
                  const pct = Math.max(6, Math.round((entry.seconds / topBookMaxSeconds) * 100));
                  return (
                    <button
                      key={entry.bookMd5}
                      type='button'
                      disabled={!book}
                      onClick={() => book && setArchiveBookMd5(book.hash)}
                      className='hover:bg-base-200/65 flex w-full items-center gap-3 rounded-2xl p-2 text-left transition-colors disabled:opacity-65'
                    >
                      <div className='aspect-28/41 w-9 shrink-0 overflow-hidden rounded-md shadow-xs'>
                        {book ? (
                          <BookCover
                            mode='grid'
                            book={book}
                            coverFit='crop'
                            imageClassName='rounded-md'
                          />
                        ) : (
                          <div className='bg-base-300 h-full w-full' />
                        )}
                      </div>
                      <div className='min-w-0 flex-1'>
                        <div className='flex items-center justify-between gap-2'>
                          <span className='truncate text-xs font-semibold' dir='auto'>
                            {entry.title}
                          </span>
                          <span className='text-base-content/70 shrink-0 text-xs font-semibold tabular-nums'>
                            {formatTime(entry.seconds)}
                          </span>
                        </div>
                        <div className='bg-base-200 mt-1.5 h-1.5 w-full overflow-hidden rounded-full'>
                          <div
                            className='bg-primary h-full rounded-full'
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* All Time Quick Summary */}
          {stats && (
            <div className='text-base-content/55 flex flex-wrap items-center justify-center gap-4 px-2 text-xs'>
              <span>
                {_('Today')}: {formatTime(daily.get(toDateKey(today)) ?? 0)}
              </span>
              <span>·</span>
              <span>
                {_('Longest Streak')}: {_('{{count}} days', { count: stats.streaks.longest })}
              </span>
              <span>·</span>
              <span>
                {_('All Time')}: {formatTime(stats.totals.seconds)}
              </span>
            </div>
          )}
        </div>
      </div>

      <BookReadingArchiveSheet
        book={archiveTarget?.book ?? null}
        totalSeconds={archiveTarget?.seconds ?? 0}
        totalPages={archiveTarget?.pages ?? 0}
        sessions={sessions}
        memories={memories}
        onClose={() => setArchiveBookMd5(null)}
        onOpenBook={onOpenBook}
      />
    </div>
  );
};

export default React.memo(StatsTab);
