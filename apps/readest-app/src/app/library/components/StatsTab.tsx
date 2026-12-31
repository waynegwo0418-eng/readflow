import clsx from 'clsx';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowsClockwise,
  BookOpen,
  CalendarBlank,
  CaretLeft,
  CaretRight,
  CheckSquare,
  Clock,
  ClockCounterClockwise,
  Flame,
  Gauge,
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
import { ReadingSpeedPage } from '@/components/stats/ReadingSpeedStats';
import ReadingTimeChart from '@/components/stats/ReadingTimeChart';
import { useEnv } from '@/context/EnvContext';
import { useTrafficLight } from '@/hooks/useTrafficLight';
import { useTranslation } from '@/hooks/useTranslation';
import { useSettingsStore } from '@/store/settingsStore';
import { useThemeStore } from '@/store/themeStore';
import { computePeriodInsights, type JournalSession } from '@/services/statistics/readingJournal';
import type { ReadingMemoryItem } from '@/services/statistics/readingMemory';
import { getSpeedLanguages } from '@/services/statistics/readingSpeedStats';
import {
  formatSecondsAsMinutes,
  shiftPeriod,
  toDateKey,
  type ReadingRange,
} from '@/services/statistics/readingStats';
import { formatDuration } from '@/utils/duration';
import { getLocale } from '@/utils/misc';
import type { LibraryStatsSnapshot } from '../hooks/useLibraryStatsAndMemories';
import BookReadingArchiveSheet from './BookReadingArchiveSheet';
import ReadingJournalView from './ReadingJournalView';
import ReadingMemoryView from './ReadingMemoryView';

export type StatsSubView = 'overview' | 'journal' | 'memory' | 'calendar' | 'speed' | 'books';
type StatsScope = 'week' | 'month' | 'year' | 'all';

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
let savedStatsScrollTop = 0;

const SCOPE_OPTIONS: ReadonlyArray<{ id: StatsScope; labelKey: string }> = [
  { id: 'week', labelKey: 'Week' },
  { id: 'month', labelKey: 'Month' },
  { id: 'year', labelKey: 'Year' },
  { id: 'all', labelKey: 'All' },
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
  const [scope, setScope] = useState<StatsScope>('week');
  const [anchorDate, setAnchorDate] = useState(() => new Date());
  const [speedKey, setSpeedKey] = useState('');
  const [selectingBookStats, setSelectingBookStats] = useState(false);
  const [archiveBookMd5, setArchiveBookMd5] = useState<string | null>(null);
  const titlebarRef = useRef<HTMLDivElement>(null);
  const overviewScrollRef = useRef<HTMLDivElement>(null);
  const { isTrafficLightVisible } = useTrafficLight(titlebarRef);
  const windowButtonVisible = appService?.hasWindowBar && !isTrafficLightVisible;

  useLayoutEffect(() => {
    const el = overviewScrollRef.current;
    if (subView === 'overview' && el && savedStatsScrollTop > 0) {
      el.scrollTop = savedStatsScrollTop;
    }
    return () => {
      if (el) savedStatsScrollTop = el.scrollTop;
    };
  }, [subView]);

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
      }).formatRange(start, clampedEnd);
    }
    return { rangeStart: start, rangeEnd: clampedEnd, periodLabel: label };
  }, [scope, anchorDate, locale, _, today]);

  const canShiftForward = useMemo(() => {
    if (scope === 'all') return false;
    return shiftPeriod(scope as ReadingRange, anchorDate, 1) <= today;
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

  const formatTime = (seconds: number) => formatDuration(formatSecondsAsMinutes(seconds), _);
  const formatKpiTime = (seconds: number) => {
    const totalMins = formatSecondsAsMinutes(seconds);
    if (locale.toLowerCase().startsWith('zh')) {
      const h = Math.floor(totalMins / 60);
      const m = totalMins % 60;
      if (h > 0 && m > 0) return `${h}时${m}分`;
      if (h > 0) return `${h}时`;
      return `${m}分`;
    }
    return formatDuration(totalMins, _);
  };
  const headerBtnClass =
    'btn btn-ghost btn-sm btn-circle h-9 w-9 border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-base-content/80 hover:text-base-content eink:border-base-content eink:bg-base-100';

  if (subView !== 'overview') {
    return (
      <div className='flex min-h-0 flex-1 flex-col bg-[var(--surface-canvas)]'>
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
          data-testid='stats-subview'
          className='min-h-0 flex-1 overflow-y-auto'
          style={{ paddingTop: appService?.hasWindowBar ? '0px' : topSafePadding }}
        >
          <div className='mx-auto w-full max-w-5xl px-4 pb-10 pt-3 sm:px-6 lg:px-8'>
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

  const topBooksSlice = insights.topBooks.slice(0, 5);
  const topBookMaxSeconds = Math.max(1, topBooksSlice[0]?.seconds ?? 1);

  return (
    <div className='flex min-h-0 flex-1 flex-col bg-[var(--surface-canvas)]'>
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
        onScroll={(e) => {
          savedStatsScrollTop = e.currentTarget.scrollTop;
        }}
        className='min-h-0 flex-1 overflow-y-auto'
        style={{ paddingTop: appService?.hasWindowBar ? '0px' : topSafePadding }}
      >
        <div className='mx-auto flex w-full max-w-5xl flex-col gap-5 px-4 pb-10 pt-2 sm:px-6 lg:px-8'>
          {/* Unified Main Page Header (56px rhythm) */}
          <header className='flex h-14 items-center justify-between gap-3'>
            <h1 className='text-base-content truncate text-2xl font-bold tracking-tight'>
              {_('Statistics')}
            </h1>
            <div className='flex shrink-0 items-center gap-2'>
              <button
                type='button'
                disabled={loadingStats}
                onClick={() => {
                  onRefreshStats();
                  onSyncStats?.();
                }}
                aria-label={_('Refresh')}
                title={_('Refresh')}
                className={headerBtnClass}
              >
                <ArrowsClockwise size={18} className={clsx(loadingStats && 'animate-spin')} />
              </button>
              <button
                type='button'
                onClick={onOpenSettings}
                aria-label={_('Settings')}
                title={_('Settings')}
                className={headerBtnClass}
              >
                <GearSix size={18} />
              </button>
            </div>
          </header>

          {/* Zone 1: Scope Capsule + Period Stepper + 3-Tile KPI Row */}
          <div className='flex flex-col gap-3'>
            <div className='bg-[var(--surface-elevated)] border-[var(--border-subtle)] mx-auto grid w-full max-w-md grid-cols-4 rounded-full border p-1 lg:mx-0'>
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
                      'rounded-full py-1.5 text-xs font-semibold transition-colors active:scale-[0.97]',
                      active
                        ? 'bg-primary text-primary-content'
                        : 'text-base-content/65 hover:text-base-content',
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
                  className='btn btn-ghost btn-xs btn-circle text-base-content/80 disabled:bg-transparent disabled:text-base-content/35 disabled:opacity-100'
                >
                  <CaretLeft size={18} className='rtl:-scale-x-100' />
                </button>
                <span className='text-base-content text-xs font-semibold tabular-nums'>
                  {periodLabel}
                </span>
                <button
                  type='button'
                  disabled={!canShiftForward}
                  onClick={() => setAnchorDate((d) => shiftPeriod(scope as ReadingRange, d, 1))}
                  aria-label={_('Next')}
                  className='btn btn-ghost btn-xs btn-circle text-base-content/80 disabled:bg-transparent disabled:text-base-content/35 disabled:opacity-100'
                >
                  <CaretRight size={18} className='rtl:-scale-x-100' />
                </button>
              </div>
            )}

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
                className='rf-card rounded-2xl'
              />
            )}

            <section className='grid grid-cols-3 gap-2.5 sm:gap-3'>
              <div className='rf-card min-w-0 rounded-2xl p-3 sm:p-4'>
                <div className='text-base-content/60 flex items-center gap-1 text-xs font-medium sm:gap-1.5'>
                  <Clock size={14} weight='duotone' className='text-primary shrink-0' />
                  <span className='truncate'>{_('Reading Time')}</span>
                </div>
                <p className='text-base-content mt-1.5 whitespace-nowrap text-[15px] font-bold leading-snug tracking-tight tabular-nums sm:text-xl'>
                  {loadingStats && !stats ? (
                    <span className='rf-shimmer bg-[var(--surface-subtle)] inline-block h-5 w-14 rounded-md align-middle' />
                  ) : (
                    formatKpiTime(insights.totalSeconds)
                  )}
                </p>
              </div>

              <div className='rf-card min-w-0 rounded-2xl p-3 sm:p-4'>
                <div className='text-base-content/60 flex items-center gap-1 text-xs font-medium sm:gap-1.5'>
                  <Flame size={14} weight='duotone' className='shrink-0 text-amber-500' />
                  <span className='truncate'>{_('Active days')}</span>
                </div>
                <p className='text-base-content mt-1.5 whitespace-nowrap text-[15px] font-bold leading-snug tracking-tight tabular-nums sm:text-xl'>
                  {insights.readingDays}
                </p>
                <p className='text-base-content/55 mt-0.5 truncate text-[11px] font-medium tabular-nums'>
                  {_('{{count}}d streak', { count: stats?.streaks.current ?? 0 })}
                </p>
              </div>

              <div className='rf-card min-w-0 rounded-2xl p-3 sm:p-4'>
                <div className='text-base-content/60 flex items-center gap-1 text-xs font-medium sm:gap-1.5'>
                  <BookOpen size={14} weight='duotone' className='shrink-0 text-emerald-500' />
                  <span className='truncate'>{_('Daily Avg')}</span>
                </div>
                <p className='text-base-content mt-1.5 whitespace-nowrap text-[15px] font-bold leading-snug tracking-tight tabular-nums sm:text-xl'>
                  {formatKpiTime(insights.activeDailyAverageSeconds)}
                </p>
              </div>
            </section>
          </div>

          {/* Zones 2 & 3: Recharts Trend Chart + GitHub Activity Heatmap (2-col on desktop) */}
          <div className='grid grid-cols-1 gap-4 lg:grid-cols-12'>
            <section
              className={clsx(
                'rounded-2xl p-4 sm:p-5 lg:col-span-7',
                isEink ? 'bg-base-100 border-base-content border' : 'rf-card',
              )}
            >
              <div className='mb-2 flex items-baseline justify-between gap-2'>
                <h2 className='text-base-content text-base font-semibold'>{_('Reading Trend')}</h2>
                <span className='text-base-content/55 text-xs tabular-nums'>
                  {_('Finished')}: {insights.finishedBooksInRangeCount}
                </span>
              </div>
              <ReadingTimeChart
                daily={daily}
                controlledRange={scope}
                controlledPeriod={scope === 'all' ? today : anchorDate}
                dailyGoalMinutes={dailyGoalMinutes}
                hideControls
              />
            </section>

            <section
              className={clsx(
                'rounded-2xl p-4 sm:p-5 lg:col-span-5',
                isEink ? 'bg-base-100 border-base-content border' : 'rf-card',
              )}
            >
              <h2 className='text-base-content mb-2 text-base font-semibold'>{_('Activity')}</h2>
              <ReadingHeatmap
                daily={daily}
                dailyGoalMinutes={dailyGoalMinutes}
                sessions={sessions}
                onOpenBookHash={(hash) => {
                  const book = activeBooksByHash.get(hash);
                  if (book) onOpenBook(book);
                }}
              />
            </section>
          </div>

          {/* Zone 4: Top 5 Books + 3-Row Drill-Down Navigation */}
          <div className='grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start'>
            <section
              className={clsx(
                'rounded-2xl p-4 sm:p-5 lg:col-span-7',
                isEink ? 'bg-base-100 border-base-content border' : 'rf-card',
              )}
            >
              <div className='mb-3 flex items-center justify-between'>
                <div className='flex items-center gap-2'>
                  <BookOpen size={18} weight='duotone' className='text-primary' />
                  <h2 className='text-base font-semibold'>{_('Top Books')}</h2>
                </div>
                {stats && (
                  <button
                    type='button'
                    onClick={() => setSubView('books')}
                    className='text-base-content/65 hover:text-base-content inline-flex items-center text-xs font-medium'
                  >
                    <span>{_('Statistics by Book')}</span>
                    <CaretRight size={14} className='rtl:-scale-x-100' />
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
                        className='hover:bg-[var(--surface-subtle)] flex w-full items-center gap-3 rounded-xl p-2 text-start transition-colors disabled:opacity-65'
                      >
                        <div className='aspect-2/3 w-9 shrink-0 overflow-hidden rounded-lg shadow-xs'>
                          {book ? (
                            <BookCover
                              mode='grid'
                              book={book}
                              coverFit='crop'
                              imageClassName='rounded-lg'
                            />
                          ) : (
                            <div className='bg-[var(--surface-subtle)] h-full w-full' />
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
                          <div className='bg-[var(--surface-subtle)] mt-1.5 h-1.5 w-full overflow-hidden rounded-full'>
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

            <section
              className={clsx(
                'rounded-2xl p-4 sm:p-5 lg:col-span-5',
                isEink ? 'bg-base-100 border-base-content border' : 'rf-card',
              )}
            >
              <h2 className='text-base-content mb-3 text-base font-semibold'>{_('More')}</h2>
              <BoxedList className='!border-0 !bg-transparent !shadow-none' innerClassName='!p-0'>
                <NavigationRow
                  title={_('Reading Journal')}
                  icon={ClockCounterClockwise}
                  onClick={() => setSubView('journal')}
                  className='pe-2 text-start'
                />
                <NavigationRow
                  title={_('Reading Memory')}
                  icon={Quotes}
                  onClick={() => setSubView('memory')}
                  className='pe-2 text-start'
                />
                {stats && (
                  <NavigationRow
                    title={_('Reading Calendar')}
                    icon={CalendarBlank}
                    onClick={() => setSubView('calendar')}
                    className='pe-2 text-start'
                  />
                )}
                {stats && speedLanguages.length > 0 && (
                  <NavigationRow
                    title={_('Reading Speed')}
                    icon={Gauge}
                    onClick={() => {
                      setSpeedKey(speedLanguages[0]?.key ?? '');
                      setSubView('speed');
                    }}
                    className='pe-2 text-start'
                  />
                )}
              </BoxedList>
            </section>
          </div>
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
