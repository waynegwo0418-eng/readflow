import clsx from 'clsx';
import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowsClockwise,
  BookOpen,
  BookOpenText,
  CaretLeft,
  CaretRight,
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
import { useTrafficLight } from '@/hooks/useTrafficLight';
import { useTranslation } from '@/hooks/useTranslation';
import { saveSysSettings } from '@/helpers/settings';
import { useSettingsStore } from '@/store/settingsStore';
import { useThemeStore } from '@/store/themeStore';
import { formatSecondsAsMinutes, toDateKey } from '@/services/statistics/readingStats';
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

// Preserve Home scroll position across single-active-tab unmounts.
let savedHomeScrollTop = 0;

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
  onOpenSettings,
  onSwitchTab,
  isActive = true,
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

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const recentStripRef = useRef<HTMLDivElement>(null);
  const titlebarRef = useRef<HTMLDivElement>(null);
  const { isTrafficLightVisible } = useTrafficLight(titlebarRef);
  const windowButtonVisible = appService?.hasWindowBar && !isTrafficLightVisible;
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const pullAxisRef = useRef<'none' | 'x' | 'y'>('none');
  const [pullOffsetPx, setPullOffsetPx] = useState(0);

  useLayoutEffect(() => {
    const el = scrollContainerRef.current;
    if (el && savedHomeScrollTop > 0) {
      el.scrollTop = savedHomeScrollTop;
    }
    return () => {
      if (el) savedHomeScrollTop = el.scrollTop;
    };
  }, []);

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

  const todayKey = toDateKey(new Date());
  const today = useMemo(() => new Date(`${todayKey}T00:00:00`), [todayKey]);
  const weekDays = useMemo(() => getMondayFirstWeekDays(today), [today]);

  const todaySeconds = daily.get(todayKey) ?? 0;
  const todayMinutes = formatSecondsAsMinutes(todaySeconds);
  const goalProgress =
    goalMinutes > 0 ? Math.min(1, todayMinutes / goalMinutes) : todaySeconds > 0 ? 1 : 0;

  const locale = getLocale();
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
  const headerBtnClass =
    'btn btn-ghost btn-sm btn-circle h-9 w-9 border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-base-content/80 hover:text-base-content eink:border-base-content eink:bg-base-100';

  return (
    <div className='flex min-h-0 flex-1 flex-col bg-[var(--surface-canvas)]'>
      {appService?.hasWindowBar && (
        <div
          ref={titlebarRef}
          className={clsx(
            'titlebar z-20 flex h-10 w-full shrink-0 items-center justify-end pe-3 ps-4 sm:h-[44px] sm:pe-4',
            isTrafficLightVisible && 'max-md:pl-16!',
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
        {/* Pull-to-resume floating hint (solid opaque surface — zero blur ghosting) */}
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
                'flex items-center gap-2 rounded-full border px-4 py-1.5 text-xs font-medium shadow-md',
                pullProgress >= 1
                  ? 'bg-primary text-primary-content border-transparent'
                  : 'bg-[var(--surface-elevated)] text-base-content border-[var(--border-subtle)]',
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
          onScroll={(e) => {
            savedHomeScrollTop = e.currentTarget.scrollTop;
          }}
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
            className='mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 pt-2 sm:px-6 lg:px-8'
            style={{
              paddingBottom: 'calc(2rem + var(--now-playing-inset, 0px))',
              transform:
                pullOffsetPx > 0 ? `translate3d(0, ${pullOffsetPx.toFixed(1)}px, 0)` : undefined,
              transition:
                pullOffsetPx === 0 ? 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none',
            }}
          >
            {/* Unified Main Page Header (56px rhythm) */}
            <header className='flex h-14 items-center justify-between gap-3'>
              <h1 className='text-base-content truncate text-2xl font-bold tracking-tight'>
                {_('Home')}
              </h1>
              <div className='flex shrink-0 items-center gap-2'>
                {onOpenSearch && (
                  <button
                    type='button'
                    onClick={onOpenSearch}
                    aria-label={_('Search Books')}
                    title={_('Search Books')}
                    className={headerBtnClass}
                  >
                    <MagnifyingGlass size={18} />
                  </button>
                )}
                <button
                  type='button'
                  onClick={(e) => onImportBooks(e.currentTarget)}
                  aria-label={_('Import Books')}
                  title={_('Import Books')}
                  className={headerBtnClass}
                >
                  <Plus size={18} />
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

            {/* Hero Continue Reading Card + Compact Goal Strip */}
            <div className='grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-stretch'>
              {lastReadBook ? (
                <section
                  aria-label={_('Continue Reading')}
                  className={clsx(
                    'rounded-2xl p-4 sm:p-5 lg:col-span-7',
                    isEink ? 'bg-base-100 border-base-content border' : 'rf-card',
                  )}
                >
                  <div className='flex items-center gap-4 sm:gap-5'>
                    <button
                      type='button'
                      data-book-cover-hash={lastReadBook.hash}
                      onClick={() => onOpenBook(lastReadBook)}
                      className='aspect-2/3 w-[88px] shrink-0 overflow-hidden rounded-lg shadow-md transition-transform active:scale-[0.97] sm:w-[104px]'
                    >
                      <BookCover
                        mode='grid'
                        book={lastReadBook}
                        coverFit='crop'
                        imageClassName='rounded-lg'
                      />
                    </button>

                    <div className='flex min-w-0 flex-1 flex-col'>
                      <span className='text-primary text-xs font-semibold'>
                        {_('Continue Reading')}
                      </span>
                      <h2
                        className='text-base-content mt-1 line-clamp-2 text-base font-bold leading-snug sm:text-lg'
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
                            className='bg-primary h-full rounded-full'
                            style={{ width: `${Math.min(100, Math.max(0, heroProgress))}%` }}
                          />
                        </div>
                        <span className='text-base-content/75 shrink-0 text-xs font-semibold tabular-nums'>
                          {heroProgress}%
                        </span>
                      </div>

                      <div className='mt-3.5 flex items-center gap-2'>
                        <button
                          type='button'
                          onClick={() => onOpenBook(lastReadBook)}
                          className='btn btn-primary btn-sm whitespace-nowrap rounded-full px-4 font-semibold'
                        >
                          <BookOpen size={16} weight='duotone' />
                          <span>{_('Continue Reading')}</span>
                        </button>
                        <button
                          type='button'
                          onClick={() => onShowBookDetails(lastReadBook)}
                          aria-label={_('Show Book Details')}
                          className='btn btn-ghost btn-sm btn-circle shrink-0 border border-[var(--border-subtle)]'
                        >
                          <Info size={16} />
                        </button>
                      </div>
                    </div>
                  </div>
                </section>
              ) : (
                <section
                  className={clsx(
                    'flex flex-col items-center rounded-2xl px-6 py-6 text-center lg:col-span-7 [@media(min-height:500px)]:py-10',
                    isEink ? 'bg-base-100 border-base-content border' : 'rf-card',
                  )}
                >
                  <div className='bg-primary/12 text-primary flex h-12 w-12 items-center justify-center rounded-2xl'>
                    <BookOpenText size={24} weight='duotone' />
                  </div>
                  <h2 className='text-base-content mt-3 text-base font-bold'>
                    {_('Your Reading Space')}
                  </h2>
                  <p className='text-base-content/60 mt-1 max-w-sm text-balance text-xs'>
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

              {/* Compact Today Goal & Monday-first 7-Day Check-In Strip */}
              <section
                aria-label={_('Daily Reading Goal')}
                className={clsx(
                  'flex flex-col justify-between gap-4 rounded-2xl p-4 sm:p-5 lg:col-span-5',
                  isEink ? 'bg-base-100 border-base-content border' : 'rf-card',
                )}
              >
                <div className='flex items-start justify-between gap-3'>
                  <button
                    type='button'
                    onClick={() => setGoalSheetOpen(true)}
                    className='min-w-0 text-start'
                  >
                    <div className='flex items-center gap-1.5 text-xs font-semibold text-base-content/70'>
                      <Flag size={14} weight='duotone' className='text-primary' />
                      <span>{_('Today')}</span>
                    </div>
                    <div className='mt-1 flex items-baseline gap-1.5 tabular-nums'>
                      <span className='text-base-content text-2xl font-bold'>{todayMinutes}</span>
                      <span className='text-base-content/55 text-xs'>
                        {goalMinutes > 0 ? `/ ${formatDuration(goalMinutes, _)}` : _('min today')}
                      </span>
                    </div>
                  </button>
                  <button
                    type='button'
                    onClick={() => onSwitchTab('stats')}
                    className='text-base-content/70 hover:text-base-content inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-2.5 py-1 text-xs font-semibold tabular-nums'
                  >
                    <Flame
                      size={14}
                      weight='duotone'
                      className={streaks.current > 0 ? 'text-amber-500' : 'text-base-content/40'}
                    />
                    <span>{_('{{count}} days', { count: streaks.current })}</span>
                    <CaretRight size={12} className='rtl:-scale-x-100' />
                  </button>
                </div>

                {/* Linear Progress Bar */}
                <div className='bg-base-content/10 h-2 w-full overflow-hidden rounded-full'>
                  <div
                    className={clsx(
                      'h-full rounded-full',
                      goalProgress >= 1 ? 'bg-emerald-500' : 'bg-primary',
                    )}
                    style={{ width: `${Math.round(goalProgress * 100)}%` }}
                  />
                </div>

                {/* 7-Day Monday-first Check-in Dots */}
                <div className='grid grid-cols-7 gap-1'>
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
                        aria-label={`${key}: ${formatDuration(formatSecondsAsMinutes(secs), _)}`}
                        onClick={() => setSelectedDayKey(isSelected ? null : key)}
                        className='flex flex-col items-center gap-1 rounded-lg py-0.5 active:scale-95'
                      >
                        <span
                          className={clsx(
                            'text-xs',
                            isToday ? 'text-primary font-bold' : 'text-base-content/50',
                          )}
                        >
                          {label}
                        </span>
                        <span
                          className={clsx(
                            'flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold tabular-nums',
                            met
                              ? 'bg-emerald-500 text-white eink:bg-base-content eink:text-base-100'
                              : partial
                                ? 'bg-primary/20 text-primary border border-primary/40'
                                : isToday
                                  ? 'border-primary/60 text-base-content border border-dashed'
                                  : 'bg-[var(--surface-subtle)] text-base-content/60',
                            isSelected &&
                              'ring-primary ring-2 ring-offset-1 ring-offset-[var(--surface-elevated)]',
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
                    className='text-base-content/70 text-end text-xs font-medium tabular-nums'
                  >
                    {new Date(`${selectedDayKey}T00:00:00`).toLocaleDateString(locale, {
                      month: 'short',
                      day: 'numeric',
                      weekday: 'short',
                    })}{' '}
                    · {formatDuration(formatSecondsAsMinutes(daily.get(selectedDayKey) ?? 0), _)}
                  </p>
                )}
              </section>
            </div>

            {/* Recent Books Horizontal Strip */}
            {recentBooks.length > 0 && (
              <section className='flex flex-col gap-3'>
                <div className='flex items-center justify-between'>
                  <h3 className='text-base-content text-base font-semibold'>
                    {_('Recently Read')}
                  </h3>
                  <button
                    type='button'
                    onClick={() => onSwitchTab('library')}
                    className='text-base-content/65 hover:text-base-content inline-flex items-center gap-0.5 text-xs font-medium'
                  >
                    <span>{_('Open Library')}</span>
                    <CaretRight size={14} className='rtl:-scale-x-100' />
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
                        className='bg-[var(--surface-elevated)] border-[var(--border-subtle)] text-base-content/80 hover:text-base-content pointer-events-none absolute start-1 top-[36%] z-10 hidden h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border opacity-0 shadow-md transition-opacity group-hover/recent:pointer-events-auto group-hover/recent:opacity-100 sm:flex'
                      >
                        <CaretLeft size={16} className='rtl:-scale-x-100' />
                      </button>
                      <button
                        type='button'
                        aria-label={_('Next')}
                        onClick={() =>
                          recentStripRef.current?.scrollBy({ left: 280, behavior: 'smooth' })
                        }
                        className='bg-[var(--surface-elevated)] border-[var(--border-subtle)] text-base-content/80 hover:text-base-content pointer-events-none absolute end-1 top-[36%] z-10 hidden h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border opacity-0 shadow-md transition-opacity group-hover/recent:pointer-events-auto group-hover/recent:opacity-100 sm:flex'
                      >
                        <CaretRight size={16} className='rtl:-scale-x-100' />
                      </button>
                    </>
                  )}
                  <div
                    ref={recentStripRef}
                    className='flex snap-x gap-3.5 overflow-x-auto pb-2 [scrollbar-width:thin]'
                  >
                    {recentBooks.map((book) => {
                      const progress = getProgressPercentage(book) ?? 0;
                      return (
                        <button
                          key={book.hash}
                          type='button'
                          onClick={() => onOpenBook(book)}
                          className='flex w-[96px] shrink-0 snap-start flex-col text-start sm:w-[112px]'
                        >
                          <div
                            data-book-cover-hash={book.hash}
                            className='aspect-2/3 w-full overflow-hidden rounded-lg shadow-sm'
                          >
                            <BookCover
                              mode='grid'
                              book={book}
                              coverFit='crop'
                              imageClassName='rounded-lg'
                            />
                          </div>
                          <span
                            className='text-base-content mt-1.5 line-clamp-2 min-h-[2.4em] text-xs font-semibold leading-tight'
                            dir='auto'
                          >
                            {book.title}
                          </span>
                          <div className='mt-1 flex w-full items-center gap-1.5'>
                            <div className='bg-base-content/12 h-1 flex-1 overflow-hidden rounded-full'>
                              <div
                                className='bg-primary h-full rounded-full'
                                style={{ width: `${Math.min(100, Math.max(0, progress))}%` }}
                              />
                            </div>
                            <span className='text-base-content/55 text-xs tabular-nums'>
                              {progress}%
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </section>
            )}

            {/* Reading Memory Spotlight (only shown when user has highlights/notes) */}
            {featuredMemory && (
              <section
                aria-label={_('Reading Memory')}
                className={clsx(
                  'rounded-2xl p-4 sm:p-5',
                  isEink ? 'bg-base-100 border-base-content border' : 'rf-card',
                )}
              >
                <div className='flex items-center justify-between gap-2'>
                  <div className='flex items-center gap-2'>
                    <Quotes size={18} weight='duotone' className='text-amber-500' />
                    <h3 className='text-base font-semibold'>{_('Reading Memory')}</h3>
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
                      <CaretRight size={14} className='rtl:-scale-x-100' />
                    </button>
                  </div>
                </div>

                <button
                  type='button'
                  onClick={() => onOpenBook(featuredMemory.book, featuredMemory.note.cfi)}
                  className='bg-[var(--surface-subtle)] mt-3 flex w-full flex-col rounded-xl p-3.5 text-start transition-colors hover:brightness-97'
                >
                  <div className='border-primary/60 border-s-2 ps-3'>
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
                  <div className='text-base-content/55 mt-2.5 flex items-center justify-between gap-2 text-xs'>
                    <span className='truncate font-medium'>《{featuredMemory.bookTitle}》</span>
                    <span className='shrink-0 tabular-nums'>
                      {new Date(featuredMemory.timestampMs).toLocaleDateString(locale)}
                    </span>
                  </div>
                </button>
              </section>
            )}

            {/* Finished Books Mini-Grid */}
            {finishedBooks.length > 0 && (
              <section className='flex flex-col gap-3'>
                <div className='flex items-center justify-between'>
                  <h3 className='text-base font-semibold'>{_('Finished books')}</h3>
                  <button
                    type='button'
                    onClick={() => onSwitchTab('library')}
                    className='text-base-content/65 hover:text-base-content inline-flex items-center gap-0.5 text-xs font-medium'
                  >
                    <span>{_('Browse Library')}</span>
                    <CaretRight size={14} className='rtl:-scale-x-100' />
                  </button>
                </div>
                <div className='flex flex-wrap gap-3.5'>
                  {finishedBooks.map((book) => (
                    <button
                      key={book.hash}
                      type='button'
                      onClick={() => onOpenBook(book)}
                      data-book-cover-hash={book.hash}
                      className='flex w-[96px] shrink-0 flex-col text-start transition-transform duration-150 active:scale-[0.97] sm:w-[112px]'
                    >
                      <div className='aspect-2/3 w-full overflow-hidden rounded-lg shadow-sm'>
                        <BookCover
                          mode='grid'
                          book={book}
                          coverFit='crop'
                          imageClassName='rounded-lg'
                        />
                      </div>
                      <span
                        className='text-base-content mt-1.5 line-clamp-2 min-h-[2.4em] text-xs font-medium leading-tight'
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
