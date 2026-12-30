import clsx from 'clsx';
import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowsClockwise,
  BookOpen,
  BookOpenText,
  CaretLeft,
  CaretRight,
  CloudArrowUp,
  Flag,
  Flame,
  GearSix,
  Info,
  MagnifyingGlass,
  Plus,
  Quotes,
} from '@/components/icons';
import type { Book } from '@/types/book';
import BookCover from '@/components/BookCover';
import WindowButtons from '@/components/WindowButtons';
import { useEnv } from '@/context/EnvContext';
import { useDesktopSmoothScroll } from '@/hooks/useDesktopSmoothScroll';
import { useTrafficLight } from '@/hooks/useTrafficLight';
import { useTranslation } from '@/hooks/useTranslation';
import { saveSysSettings } from '@/helpers/settings';
import { useSettingsStore } from '@/store/settingsStore';
import { useThemeStore } from '@/store/themeStore';
import { toDateKey } from '@/services/statistics/readingStats';
import type { ReadingMemoryItem } from '@/services/statistics/readingMemory';
import { formatAuthors } from '@/utils/book';
import { formatDuration } from '@/utils/duration';
import { eventDispatcher } from '@/utils/event';
import { hapticSuccess } from '@/utils/haptics';
import { getLocale } from '@/utils/misc';
import {
  PULL_TO_RESUME_THRESHOLD_PX,
  applyPullToResumeDamping,
  computePullToResumeProgress,
  shouldOpenRecentBookOnRelease,
} from '../utils/homePullToResume';
import { getProgressPercentage, resolveBookReadingStatus } from '../utils/libraryUtils';
import ReadingGoalSheet from './ReadingGoalSheet';

interface HomeTabProps {
  books: Book[];
  daily: Map<string, number>;
  streaks: { current: number; longest: number };
  memories: ReadingMemoryItem[];
  onOpenBook: (book: Book, cfi?: string) => void;
  onShowBookDetails: (book: Book) => void;
  onImportBooks: (anchor: HTMLElement) => void;
  onOpenSearch?: () => void;
  onOpenWebDAV: () => void;
  onQuickSync?: () => void;
  isSyncing?: boolean;
  isActive?: boolean;
  onOpenSettings: () => void;
  onSwitchTab: (tab: 'home' | 'library' | 'stats', statsSubView?: 'overview' | 'memory') => void;
}

const ARC_RADIUS = 38;
const ARC_LENGTH = Math.PI * ARC_RADIUS * (220 / 180);

const getMondayFirstWeekDays = (today: Date): Date[] => {
  const day = today.getDay();
  const offsetToMonday = (day + 6) % 7;
  const monday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - offsetToMonday);
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    return d;
  });
};

export const HomeTab: React.FC<HomeTabProps> = ({
  books,
  daily,
  streaks,
  memories,
  onOpenBook,
  onShowBookDetails,
  onImportBooks,
  onOpenSearch,
  onOpenWebDAV,
  onQuickSync,
  isSyncing = false,
  isActive = true,
  onOpenSettings,
  onSwitchTab,
}) => {
  const _ = useTranslation();
  const { envConfig, appService } = useEnv();
  const { settings } = useSettingsStore();
  const { safeAreaInsets: insets, systemUIVisible, statusBarHeight } = useThemeStore();

  const isEink = !!settings.globalViewSettings?.isEink;
  const goalMinutes = settings.dailyReadingGoalMinutes ?? 30;
  const [goalSheetOpen, setGoalSheetOpen] = useState(false);
  const [selectedDayKey, setSelectedDayKey] = useState<string | null>(null);
  const [memoryId, setMemoryId] = useState<string | null>(null);

  // Pull-to-resume gesture state
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  useDesktopSmoothScroll(scrollContainerRef, isActive);
  const recentStripRef = useRef<HTMLDivElement>(null);
  const titlebarRef = useRef<HTMLDivElement>(null);
  const { isTrafficLightVisible } = useTrafficLight(titlebarRef);
  const windowButtonVisible = appService?.hasWindowBar && !isTrafficLightVisible;
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const pullAxisRef = useRef<'none' | 'x' | 'y'>('none');
  const [pullOffsetPx, setPullOffsetPx] = useState(0);

  const activeBooks = useMemo(() => books.filter((b) => !b.deletedAt), [books]);
  const booksByLastRead = useMemo(
    () => [...activeBooks].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)),
    [activeBooks],
  );
  const lastReadBook = booksByLastRead[0] ?? null;
  const recentBooks = useMemo(() => booksByLastRead.slice(1, 13), [booksByLastRead]);
  const finishedBooks = useMemo(
    () => booksByLastRead.filter((b) => resolveBookReadingStatus(b) === 'finished').slice(0, 6),
    [booksByLastRead],
  );

  const featuredMemory = useMemo(() => {
    if (!memories.length) return null;
    if (memoryId) {
      const found = memories.find((m) => m.id === memoryId);
      if (found) return found;
    }
    return memories[0]!;
  }, [memories, memoryId]);

  const handleShuffleMemory = () => {
    if (memories.length <= 1) return;
    const currentId = featuredMemory?.id;
    const pool = memories.filter((m) => m.id !== currentId);
    const picked = pool[Math.floor(Math.random() * pool.length)] ?? memories[0]!;
    setMemoryId(picked.id);
  };

  const today = new Date();
  const todayKey = toDateKey(today);
  const todaySeconds = daily.get(todayKey) ?? 0;
  const todayMinutes = Math.floor(todaySeconds / 60);
  const goalProgress =
    goalMinutes > 0 ? Math.min(1, todayMinutes / goalMinutes) : todaySeconds > 0 ? 1 : 0;
  const weekDays = getMondayFirstWeekDays(today);

  const locale = getLocale();
  const eyebrowDate = today.toLocaleDateString(locale, {
    month: 'long',
    day: 'numeric',
    weekday: 'long',
  });

  const topSafePadding = appService?.hasSafeAreaInset
    ? `max(${insets?.top ?? 0}px, ${systemUIVisible ? statusBarHeight : 0}px)`
    : '0px';

  const pullProgress = computePullToResumeProgress(pullOffsetPx);
  const canPullToResume = !isEink && !!lastReadBook;

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!canPullToResume || e.touches.length !== 1) return;
    const scroller = scrollContainerRef.current;
    pullAxisRef.current = 'none';
    if (scroller && scroller.scrollTop <= 1) {
      touchStartRef.current = { x: e.touches[0]!.clientX, y: e.touches[0]!.clientY };
    } else {
      touchStartRef.current = null;
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (touchStartRef.current === null || e.touches.length !== 1) return;
    const scroller = scrollContainerRef.current;
    if (scroller && scroller.scrollTop > 1) {
      touchStartRef.current = null;
      if (pullOffsetPx !== 0) setPullOffsetPx(0);
      return;
    }
    const deltaX = e.touches[0]!.clientX - touchStartRef.current.x;
    const deltaY = e.touches[0]!.clientY - touchStartRef.current.y;
    if (pullAxisRef.current === 'none') {
      if (Math.abs(deltaX) < 6 && Math.abs(deltaY) < 6) return;
      if (Math.abs(deltaY) > Math.abs(deltaX) * 1.5 && deltaY > 0) {
        pullAxisRef.current = 'y';
      } else {
        pullAxisRef.current = 'x';
        touchStartRef.current = null;
        if (pullOffsetPx !== 0) setPullOffsetPx(0);
        return;
      }
    }
    if (deltaY > 4) {
      setPullOffsetPx(applyPullToResumeDamping(deltaY));
    } else if (pullOffsetPx !== 0) {
      setPullOffsetPx(0);
    }
  };

  const handleTouchEnd = () => {
    if (touchStartRef.current === null) return;
    const released = pullOffsetPx;
    touchStartRef.current = null;
    pullAxisRef.current = 'none';
    setPullOffsetPx(0);
    if (shouldOpenRecentBookOnRelease(released, PULL_TO_RESUME_THRESHOLD_PX) && lastReadBook) {
      onOpenBook(lastReadBook);
    }
  };

  const heroProgress = (lastReadBook ? getProgressPercentage(lastReadBook) : 0) ?? 0;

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
      <div className='relative flex min-h-0 flex-1 flex-col'>
        {/* Pull-to-resume floating hint */}
        {canPullToResume && pullOffsetPx > 6 && (
          <div
            aria-live='polite'
            className='pointer-events-none absolute inset-x-0 top-2 z-20 flex justify-center px-4'
            style={{
              opacity: pullProgress,
              transform: `translate3d(0, ${Math.min(12, pullOffsetPx * 0.14).toFixed(1)}px, 0)`,
            }}
          >
            <div
              className={clsx(
                'flex items-center gap-2 rounded-full px-4 py-1.5 text-xs font-medium shadow-md',
                pullProgress >= 1
                  ? 'bg-primary text-primary-content'
                  : 'bg-base-100/90 text-base-content/80 border-base-content/10 border backdrop-blur-md',
              )}
            >
              <BookOpen size={14} weight='duotone' className='shrink-0' />
              <span className='max-w-[60vw] truncate'>
                {pullProgress >= 1
                  ? _('Release to resume {{title}}', { title: lastReadBook.title })
                  : _('Pull down to continue reading')}
              </span>
            </div>
          </div>
        )}
        <div
          ref={scrollContainerRef}
          data-testid='home-tab'
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={() => {
            touchStartRef.current = null;
            pullAxisRef.current = 'none';
            setPullOffsetPx(0);
          }}
          className={clsx(
            'relative min-h-0 flex-1 overflow-y-auto',
            pullOffsetPx > 0 ? 'overscroll-y-none' : 'overscroll-y-contain',
          )}
          style={{ paddingTop: appService?.hasWindowBar ? '0px' : topSafePadding }}
        >
          <div
            className='mx-auto flex w-full max-w-5xl flex-col gap-5 px-4 pt-3 sm:px-6'
            style={{
              paddingBottom: `calc(${appService?.hasSafeAreaInset ? (insets?.bottom ?? 0) : 0}px + var(--now-playing-inset, 0px) + 6.5rem)`,
              transform:
                pullOffsetPx > 0 ? `translate3d(0, ${pullOffsetPx.toFixed(1)}px, 0)` : undefined,
              transition:
                pullOffsetPx === 0 ? 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none',
            }}
          >
            {/* Main Tab Header */}
            <header className='flex items-end justify-between gap-3 pt-1'>
              <div>
                <p className='text-base-content/55 text-xs font-medium tracking-wide'>
                  {eyebrowDate}
                </p>
                <h1 className='text-base-content mt-0.5 text-2xl font-bold tracking-tight sm:text-3xl'>
                  {_('Home')}
                </h1>
              </div>

              <div className='flex items-center gap-1.5'>
                {onOpenSearch && (
                  <button
                    type='button'
                    onClick={onOpenSearch}
                    aria-label={_('Search Books')}
                    title={_('Search Books')}
                    className='btn btn-ghost btn-sm btn-circle bg-base-100/80 border-base-content/10 border'
                  >
                    <MagnifyingGlass size={16} />
                  </button>
                )}
                <button
                  type='button'
                  onClick={(e) => onImportBooks(e.currentTarget)}
                  aria-label={_('Import Books')}
                  title={_('Import Books')}
                  className='btn btn-ghost btn-sm btn-circle bg-base-100/80 border-base-content/10 border'
                >
                  <Plus size={16} />
                </button>
                <button
                  type='button'
                  onClick={onQuickSync ?? onOpenWebDAV}
                  disabled={isSyncing}
                  aria-label={isSyncing ? _('Syncing...') : _('Sync Now')}
                  title={isSyncing ? _('Syncing...') : _('Sync Now')}
                  className='btn btn-ghost btn-sm btn-circle bg-base-100/80 border-base-content/10 border transition-transform duration-150 active:scale-95'
                >
                  {isSyncing ? (
                    <ArrowsClockwise size={16} className='animate-spin text-primary' />
                  ) : (
                    <CloudArrowUp size={16} />
                  )}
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

            {/* Hero Continue Reading + Daily Goal (2-col on wide desktop) */}
            <div className='grid grid-cols-1 gap-4 lg:grid-cols-2 lg:items-stretch'>
              {/* Hero Continue Reading Card */}
              {lastReadBook ? (
                <section
                  aria-label={_('Continue Reading')}
                  className={clsx(
                    'relative overflow-hidden rounded-3xl p-4 sm:p-5',
                    isEink ? 'bg-base-100 border-base-content border' : 'rf-card',
                  )}
                >
                  {!isEink && (
                    <div
                      aria-hidden='true'
                      className='from-primary/10 via-base-100/0 pointer-events-none absolute inset-0 bg-gradient-to-br to-amber-500/8'
                    />
                  )}
                  <div className='relative flex items-center gap-4 sm:gap-5'>
                    <button
                      type='button'
                      data-book-cover-hash={lastReadBook.hash}
                      onClick={() => onOpenBook(lastReadBook)}
                      className='aspect-28/41 w-24 shrink-0 overflow-hidden rounded-xl shadow-md transition-transform active:scale-97 sm:w-28'
                    >
                      <BookCover
                        mode='grid'
                        book={lastReadBook}
                        coverFit='crop'
                        imageClassName='rounded-xl'
                      />
                    </button>

                    <div className='flex min-w-0 flex-1 flex-col'>
                      <span className='text-primary text-[11px] font-semibold tracking-wider uppercase'>
                        {_('Continue Reading')}
                      </span>
                      <h2
                        className='text-base-content mt-1 line-clamp-2 text-lg font-bold leading-snug'
                        dir='auto'
                      >
                        {lastReadBook.title}
                      </h2>
                      <p className='text-base-content/60 mt-0.5 line-clamp-1 text-xs'>
                        {formatAuthors(lastReadBook.author, lastReadBook.primaryLanguage) ||
                          lastReadBook.format}
                      </p>

                      <div className='mt-3 flex items-center gap-2'>
                        <div className='bg-base-content/12 h-1.5 flex-1 overflow-hidden rounded-full'>
                          <div
                            className='bg-primary h-full rounded-full transition-all duration-300'
                            style={{ width: `${Math.min(100, Math.max(0, heroProgress))}%` }}
                          />
                        </div>
                        <span className='text-base-content/75 text-xs font-semibold tabular-nums'>
                          {heroProgress}%
                        </span>
                      </div>

                      <div className='mt-3.5 flex items-center gap-2'>
                        <button
                          type='button'
                          onClick={() => onOpenBook(lastReadBook)}
                          className='btn btn-primary btn-sm rounded-full px-4 font-semibold shadow-xs'
                        >
                          <BookOpen size={16} weight='duotone' />
                          <span>{_('Continue Reading')}</span>
                        </button>
                        <button
                          type='button'
                          onClick={() => onShowBookDetails(lastReadBook)}
                          aria-label={_('Show Book Details')}
                          className='btn btn-ghost btn-sm btn-circle border-base-content/10 border'
                        >
                          <Info size={16} />
                        </button>
                      </div>
                    </div>
                  </div>
                </section>
              ) : (
                <section className='rf-card flex flex-col items-center rounded-3xl px-6 py-10 text-center'>
                  <div className='bg-primary/10 text-primary ring-primary/15 flex h-14 w-14 items-center justify-center rounded-2xl ring-1'>
                    <BookOpenText size={28} weight='duotone' />
                  </div>
                  <h2 className='text-base-content mt-3 text-lg font-bold'>
                    {_('Your Reading Space')}
                  </h2>
                  <p className='text-base-content/60 mt-1 max-w-sm text-xs'>
                    {_(
                      'Import your EPUB, PDF, or TXT books to start building your reading rhythm.',
                    )}
                  </p>
                  <button
                    type='button'
                    onClick={(e) => onImportBooks(e.currentTarget)}
                    className='btn btn-primary btn-sm mt-4 rounded-full px-5'
                  >
                    <Plus size={16} />
                    <span>{_('Import Books')}</span>
                  </button>
                </section>
              )}

              {/* Daily Goal + 7-Day Check-In Card */}
              <section
                aria-label={_('Daily Reading Goal')}
                className={clsx(
                  'rounded-3xl p-4 sm:p-5',
                  isEink ? 'bg-base-100 border-base-content border' : 'rf-card',
                )}
              >
                <div className='flex items-center justify-between gap-2'>
                  <div className='flex items-center gap-2'>
                    <Flag size={16} weight='duotone' className='text-primary' />
                    <h3 className='text-sm font-bold'>{_('Today Goal & Check-In')}</h3>
                  </div>
                  <button
                    type='button'
                    onClick={() => setGoalSheetOpen(true)}
                    className='btn btn-ghost btn-xs text-primary rounded-full px-2.5'
                  >
                    {goalMinutes > 0
                      ? _('Goal: {{count}} min', { count: goalMinutes })
                      : _('Set daily goal')}
                  </button>
                </div>

                <div className='mt-3 flex flex-col gap-4 sm:flex-row sm:items-center'>
                  {/* 220° Arc Progress Gauge */}
                  <button
                    type='button'
                    onClick={() => setGoalSheetOpen(true)}
                    className='flex items-center gap-3.5 text-start'
                  >
                    <div className='relative h-24 w-24 shrink-0'>
                      <svg viewBox='0 0 100 100' className='h-full w-full'>
                        <circle
                          cx='50'
                          cy='50'
                          r={ARC_RADIUS}
                          fill='none'
                          stroke='currentColor'
                          strokeWidth='8'
                          strokeLinecap='round'
                          strokeDasharray={`${ARC_LENGTH} ${Math.PI * 2 * ARC_RADIUS}`}
                          transform='rotate(160 50 50)'
                          className='text-base-content/12'
                        />
                        <circle
                          cx='50'
                          cy='50'
                          r={ARC_RADIUS}
                          fill='none'
                          stroke='currentColor'
                          strokeWidth='8'
                          strokeLinecap='round'
                          strokeDasharray={`${ARC_LENGTH * goalProgress} ${Math.PI * 2 * ARC_RADIUS}`}
                          transform='rotate(160 50 50)'
                          className={clsx(
                            'transition-all duration-500',
                            goalProgress >= 1 ? 'text-emerald-500' : 'text-primary',
                          )}
                        />
                      </svg>
                      <div className='absolute inset-0 flex flex-col items-center justify-center pt-1'>
                        <span className='text-base-content text-base font-bold tabular-nums'>
                          {todayMinutes}
                        </span>
                        <span className='text-base-content/55 text-[10px]'>{_('min today')}</span>
                      </div>
                    </div>

                    <div className='flex flex-col gap-1'>
                      <span className='text-base-content text-sm font-semibold tabular-nums'>
                        {goalProgress >= 1
                          ? _('Goal reached!')
                          : `${Math.round(goalProgress * 100)}% · ${formatDuration(goalMinutes, _)}`}
                      </span>
                      <div className='text-base-content/65 flex items-center gap-1 text-xs'>
                        <Flame
                          size={16}
                          weight='duotone'
                          className={clsx(
                            streaks.current > 0 ? 'text-amber-500' : 'text-base-content/40',
                          )}
                        />
                        <span className='tabular-nums'>
                          {_('Current streak: {{count}} days', { count: streaks.current })}
                        </span>
                      </div>
                      {goalMinutes > 0 && (
                        <span className='text-base-content/50 text-[11px]'>
                          {todayMinutes >= goalMinutes
                            ? _('Daily goal reached!')
                            : _('{{count}} min remaining', {
                                count: Math.max(0, goalMinutes - todayMinutes),
                              })}
                        </span>
                      )}
                    </div>
                  </button>

                  {/* 7-Day Check-In Dots */}
                  <div className='flex flex-1 flex-col gap-2 sm:items-end'>
                    <div className='grid w-full max-w-xs grid-cols-7 gap-1.5'>
                      {weekDays.map((day) => {
                        const key = toDateKey(day);
                        const secs = daily.get(key) ?? 0;
                        const met = goalMinutes > 0 ? secs >= goalMinutes * 60 : secs >= 60;
                        const partial = !met && secs >= 60;
                        const isToday = key === todayKey;
                        const isSelected = selectedDayKey === key;
                        const label = day.toLocaleDateString(locale, { weekday: 'narrow' });

                        return (
                          <button
                            key={key}
                            type='button'
                            aria-pressed={isSelected}
                            aria-label={`${key}: ${formatDuration(Math.floor(secs / 60), _)}`}
                            onClick={() => setSelectedDayKey(isSelected ? null : key)}
                            className='flex flex-col items-center gap-1 rounded-lg py-0.5 transition-transform active:scale-95'
                          >
                            <span
                              className={clsx(
                                'text-[10px]',
                                isToday ? 'text-primary font-bold' : 'text-base-content/50',
                              )}
                            >
                              {label}
                            </span>
                            <span
                              title={`${key}: ${formatDuration(Math.floor(secs / 60), _)}`}
                              className={clsx(
                                'flex h-7 w-7 items-center justify-center rounded-full text-[11px] font-semibold tabular-nums',
                                met
                                  ? 'bg-emerald-500 text-white eink:bg-base-content eink:text-base-100'
                                  : partial
                                    ? 'bg-primary/25 text-primary border-primary/40 border'
                                    : isToday
                                      ? 'border-primary/60 text-base-content border border-dashed'
                                      : 'bg-base-200 text-base-content/45',
                                isSelected &&
                                  'ring-primary ring-2 ring-offset-1 ring-offset-base-100',
                              )}
                            >
                              {day.getDate()}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    {selectedDayKey && (
                      <p
                        role='status'
                        className='text-base-content/70 self-end text-[11px] font-medium tabular-nums'
                      >
                        {new Date(`${selectedDayKey}T00:00:00`).toLocaleDateString(locale, {
                          month: 'short',
                          day: 'numeric',
                          weekday: 'short',
                        })}{' '}
                        · {formatDuration(Math.floor((daily.get(selectedDayKey) ?? 0) / 60), _)}
                      </p>
                    )}

                    <button
                      type='button'
                      onClick={() => onSwitchTab('stats')}
                      className='text-base-content/65 hover:text-base-content inline-flex items-center gap-0.5 self-end text-xs font-medium'
                    >
                      <span>{_('View full statistics')}</span>
                      <CaretRight size={16} className='rtl:-scale-x-100' />
                    </button>
                  </div>
                </div>
              </section>
            </div>

            {/* Reading Memory Spotlight */}
            {featuredMemory && (
              <section
                aria-label={_('Reading Memory')}
                className={clsx(
                  'rounded-3xl p-4 sm:p-5',
                  isEink ? 'bg-base-100 border-base-content border' : 'rf-card',
                )}
              >
                <div className='flex items-center justify-between gap-2'>
                  <div className='flex items-center gap-2'>
                    <Quotes size={20} weight='duotone' className='text-amber-500' />
                    <h3 className='text-sm font-bold'>{_('Reading Memory')}</h3>
                  </div>
                  <div className='flex items-center gap-2'>
                    {memories.length > 1 && (
                      <button
                        type='button'
                        onClick={handleShuffleMemory}
                        className='btn btn-ghost btn-xs gap-1 rounded-full'
                      >
                        <ArrowsClockwise size={14} />
                        <span>{_('Shuffle')}</span>
                      </button>
                    )}
                    <button
                      type='button'
                      onClick={() => onSwitchTab('stats', 'memory')}
                      className='text-base-content/65 hover:text-base-content inline-flex items-center text-xs font-medium'
                    >
                      <span>{_('All memories')}</span>
                      <CaretRight size={16} className='rtl:-scale-x-100' />
                    </button>
                  </div>
                </div>

                <button
                  type='button'
                  onClick={() => onOpenBook(featuredMemory.book, featuredMemory.note.cfi)}
                  className='bg-base-200/65 hover:bg-base-200 mt-3 flex w-full flex-col rounded-2xl p-3.5 text-start transition-colors'
                >
                  <div className='border-primary/60 border-s-3 ps-3'>
                    {featuredMemory.note.text?.trim() && (
                      <p
                        className='text-base-content/90 line-clamp-4 text-sm leading-relaxed'
                        dir='auto'
                      >
                        {featuredMemory.note.text.trim()}
                      </p>
                    )}
                    {featuredMemory.note.note?.trim() && (
                      <p
                        className='text-base-content/65 mt-1.5 line-clamp-2 text-xs italic'
                        dir='auto'
                      >
                        {featuredMemory.note.note.trim()}
                      </p>
                    )}
                  </div>
                  <div className='text-base-content/55 mt-2.5 flex items-center justify-between gap-2 text-[11px]'>
                    <span className='truncate font-medium'>《{featuredMemory.bookTitle}》</span>
                    <span className='shrink-0'>
                      {new Date(featuredMemory.timestampMs).toLocaleDateString(locale)}
                    </span>
                  </div>
                </button>
              </section>
            )}

            {/* Recent Books Horizontal Strip */}
            {recentBooks.length > 0 && (
              <section className='flex flex-col gap-2.5'>
                <div className='flex items-center justify-between px-1'>
                  <h3 className='text-sm font-bold'>{_('Recently Read')}</h3>
                  <button
                    type='button'
                    onClick={() => onSwitchTab('library')}
                    className='text-base-content/65 hover:text-base-content inline-flex items-center text-xs font-medium'
                  >
                    <span>{_('Open Library')}</span>
                    <CaretRight size={16} className='rtl:-scale-x-100' />
                  </button>
                </div>
                <div className='group/recent relative'>
                  {recentBooks.length > 3 && (
                    <>
                      <button
                        type='button'
                        aria-label={_('Previous')}
                        onClick={() =>
                          recentStripRef.current?.scrollBy({ left: -280, behavior: 'smooth' })
                        }
                        className='bg-base-100/90 border-base-content/15 text-base-content/75 hover:bg-base-100 hover:text-base-content pointer-events-none absolute start-1 top-[38%] z-10 hidden h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border opacity-0 shadow-md transition-opacity group-hover/recent:pointer-events-auto group-hover/recent:opacity-100 sm:flex'
                      >
                        <CaretLeft size={18} className='rtl:-scale-x-100' />
                      </button>
                      <button
                        type='button'
                        aria-label={_('Next')}
                        onClick={() =>
                          recentStripRef.current?.scrollBy({ left: 280, behavior: 'smooth' })
                        }
                        className='bg-base-100/90 border-base-content/15 text-base-content/75 hover:bg-base-100 hover:text-base-content pointer-events-none absolute end-1 top-[38%] z-10 hidden h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border opacity-0 shadow-md transition-opacity group-hover/recent:pointer-events-auto group-hover/recent:opacity-100 sm:flex'
                      >
                        <CaretRight size={18} className='rtl:-scale-x-100' />
                      </button>
                    </>
                  )}
                  <div
                    ref={recentStripRef}
                    data-lenis-prevent
                    className='no-scrollbar flex snap-x gap-3 overflow-x-auto pb-1'
                  >
                    {recentBooks.map((book) => {
                      const progress = getProgressPercentage(book) ?? 0;
                      return (
                        <button
                          key={book.hash}
                          type='button'
                          onClick={() => onOpenBook(book)}
                          className='flex w-24 shrink-0 snap-start flex-col text-start sm:w-28'
                        >
                          <div
                            data-book-cover-hash={book.hash}
                            className='aspect-28/41 w-full overflow-hidden rounded-lg shadow-sm'
                          >
                            <BookCover
                              mode='grid'
                              book={book}
                              coverFit='crop'
                              imageClassName='rounded-lg'
                            />
                          </div>
                          <span
                            className='text-base-content mt-1.5 line-clamp-1 text-xs font-semibold'
                            dir='auto'
                          >
                            {book.title}
                          </span>
                          <div className='mt-1 flex items-center gap-1.5'>
                            <div className='bg-base-content/12 h-1 flex-1 overflow-hidden rounded-full'>
                              <div
                                className='bg-primary h-full rounded-full'
                                style={{ width: `${Math.min(100, Math.max(0, progress))}%` }}
                              />
                            </div>
                            <span className='text-base-content/55 text-[10px] tabular-nums'>
                              {progress}%
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                  {recentBooks.length > 3 && (
                    <>
                      <div
                        aria-hidden='true'
                        className='from-base-200/80 eink:hidden pointer-events-none absolute inset-y-0 start-0 w-4 bg-gradient-to-r to-transparent rtl:bg-gradient-to-l'
                      />
                      <div
                        aria-hidden='true'
                        className='from-base-200/80 eink:hidden pointer-events-none absolute inset-y-0 end-0 w-6 bg-gradient-to-l to-transparent rtl:bg-gradient-to-r'
                      />
                    </>
                  )}
                </div>
              </section>
            )}

            {/* Finished Books Mini-Grid */}
            {finishedBooks.length > 0 && (
              <section className='flex flex-col gap-2.5'>
                <div className='flex items-center justify-between px-1'>
                  <h3 className='text-sm font-bold'>{_('Finished books')}</h3>
                  <button
                    type='button'
                    onClick={() => onSwitchTab('library')}
                    className='text-base-content/65 hover:text-base-content inline-flex items-center text-xs font-medium'
                  >
                    <span>{_('Browse Library')}</span>
                    <CaretRight size={16} className='rtl:-scale-x-100' />
                  </button>
                </div>
                <div className='grid grid-cols-3 gap-3 sm:grid-cols-6'>
                  {finishedBooks.map((book) => (
                    <button
                      key={book.hash}
                      type='button'
                      onClick={() => onOpenBook(book)}
                      data-book-cover-hash={book.hash}
                      className='flex flex-col text-start transition-transform duration-150 active:scale-[0.97]'
                    >
                      <div className='aspect-28/41 w-full overflow-hidden rounded-lg shadow-sm'>
                        <BookCover
                          mode='grid'
                          book={book}
                          coverFit='crop'
                          imageClassName='rounded-lg'
                        />
                      </div>
                      <span
                        className='text-base-content mt-1 line-clamp-1 text-[11px] font-medium'
                        dir='auto'
                      >
                        {book.title}
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            )}
          </div>
        </div>
      </div>

      <ReadingGoalSheet
        isOpen={goalSheetOpen}
        currentGoalMinutes={goalMinutes}
        onClose={() => setGoalSheetOpen(false)}
        onSave={async (nextMinutes) => {
          await saveSysSettings(envConfig, 'dailyReadingGoalMinutes', nextMinutes);
          hapticSuccess(appService?.hasHaptics);
          eventDispatcher.dispatch('toast', {
            type: 'success',
            message:
              nextMinutes > 0
                ? _('Daily goal saved: {{count}} min', { count: nextMinutes })
                : _('Daily goal cleared'),
          });
        }}
      />
    </div>
  );
};

export default React.memo(HomeTab);
