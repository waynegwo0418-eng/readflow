import clsx from 'clsx';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  MdCheckCircle,
  MdCheckCircleOutline,
  MdChevronLeft,
  MdChevronRight,
  MdInfoOutline,
  MdMenuBook,
} from 'react-icons/md';
import type { Book, BooksGroup } from '@/types/book';
import type { LibraryCoverFitType } from '@/types/settings';
import BookCover from '@/components/BookCover';
import { useTranslation } from '@/hooks/useTranslation';
import { useSettingsStore } from '@/store/settingsStore';
import { formatAuthors } from '@/utils/book';
import {
  COVER_FLOW_VISIBILITY_THRESHOLD,
  computeCoverFlowTransform,
  coverFlowReleaseTarget,
  coverFlowResist,
  coverFlowVisibleRange,
} from '../utils/coverFlowGeometry';
import { getProgressPercentage } from '../utils/libraryUtils';

interface BookshelfCoverFlowProps {
  items: (Book | BooksGroup)[];
  width: number;
  coverFit?: LibraryCoverFitType;
  skeuomorphicCovers?: boolean;
  isSelectMode?: boolean;
  selectedBookSet?: ReadonlySet<string>;
  onOpenBook?: (book: Book) => void;
  onOpenGroup?: (group: BooksGroup) => void;
  onShowDetails?: (book: Book) => void;
  onToggleSelection?: (id: string, group?: BooksGroup) => void;
}

const getItemId = (item: Book | BooksGroup) => ('hash' in item ? item.hash : item.id);

const getItemSelected = (
  item: Book | BooksGroup,
  selectedBookSet?: ReadonlySet<string>,
): boolean => {
  if (!selectedBookSet) return false;
  if ('hash' in item) return selectedBookSet.has(item.hash);
  return (
    selectedBookSet.has(item.id) ||
    (item.books.length > 0 && item.books.every((b) => selectedBookSet.has(b.hash)))
  );
};

const COVERFLOW_LAST_ID_KEY = 'rf_coverflow_last_id';

const resolveInitialCoverFlowIndex = (items: (Book | BooksGroup)[]): number => {
  if (typeof window === 'undefined' || items.length === 0) return 0;
  try {
    const savedId = window.sessionStorage.getItem(COVERFLOW_LAST_ID_KEY);
    if (!savedId) return 0;
    const idx = items.findIndex((item) => getItemId(item) === savedId);
    return idx >= 0 ? idx : 0;
  } catch {
    return 0;
  }
};

export const BookshelfCoverFlow: React.FC<BookshelfCoverFlowProps> = ({
  items,
  width,
  coverFit = 'crop',
  skeuomorphicCovers,
  isSelectMode = false,
  selectedBookSet,
  onOpenBook,
  onOpenGroup,
  onShowDetails,
  onToggleSelection,
}) => {
  const _ = useTranslation();
  const { settings } = useSettingsStore();
  const isEink = !!settings.globalViewSettings?.isEink;

  const initialIndexRef = useRef<number | null>(null);
  if (initialIndexRef.current === null) {
    initialIndexRef.current = resolveInitialCoverFlowIndex(items);
  }
  const [position, setPosition] = useState(initialIndexRef.current);
  const positionRef = useRef(initialIndexRef.current);
  const targetRef = useRef(initialIndexRef.current);
  const animRafRef = useRef<number | null>(null);
  const lastWheelAtRef = useRef(0);
  const suppressClickUntilRef = useRef(0);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startPos: number;
    lastX: number;
    lastTs: number;
    velocity: number;
    moved: boolean;
    axisLocked: 'none' | 'x' | 'y';
  } | null>(null);

  const stageWidth = Math.max(280, width || 360);
  const coverWidth = Math.round(Math.min(Math.max(stageWidth * 0.44, 150), 232));
  const coverHeight = Math.round((coverWidth * 41) / 28);
  const dragStep = Math.max(40, coverWidth * 0.62);

  useEffect(() => {
    const maxIdx = Math.max(0, items.length - 1);
    if (positionRef.current > maxIdx) {
      positionRef.current = maxIdx;
      targetRef.current = maxIdx;
      setPosition(maxIdx);
    }
  }, [items.length]);

  const stopAnimation = useCallback(() => {
    if (animRafRef.current !== null) {
      cancelAnimationFrame(animRafRef.current);
      animRafRef.current = null;
    }
  }, []);

  useEffect(() => stopAnimation, [stopAnimation]);

  const animateTo = useCallback(
    (targetIndex: number) => {
      const clamped = Math.max(0, Math.min(items.length - 1, targetIndex));
      targetRef.current = clamped;
      if (isEink) {
        positionRef.current = clamped;
        setPosition(clamped);
        return;
      }

      stopAnimation();
      let lastTime = performance.now();
      const step = (now: number) => {
        const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
        lastTime = now;
        const diff = targetRef.current - positionRef.current;
        if (Math.abs(diff) < 0.003) {
          positionRef.current = targetRef.current;
          setPosition(targetRef.current);
          animRafRef.current = null;
          return;
        }
        // Frame-rate independent exponential spring for locked 60/120/144Hz motion
        const factor = 1 - Math.exp(-14 * dt);
        const next = positionRef.current + diff * factor;
        positionRef.current = next;
        setPosition(next);
        animRafRef.current = requestAnimationFrame(step);
      };
      animRafRef.current = requestAnimationFrame(step);
    },
    [items.length, isEink, stopAnimation],
  );

  const effectivePosition = Math.min(position, Math.max(0, items.length - 1));
  const activeIndex = items.length
    ? Math.max(0, Math.min(items.length - 1, Math.round(effectivePosition)))
    : 0;
  const activeItem = items[activeIndex];

  useEffect(() => {
    if (!activeItem || dragRef.current || typeof window === 'undefined') return;
    try {
      window.sessionStorage.setItem(COVERFLOW_LAST_ID_KEY, getItemId(activeItem));
    } catch {
      // ignore storage errors
    }
  }, [activeItem]);

  const handleOpenItem = useCallback(
    (item: Book | BooksGroup) => {
      if (isSelectMode) {
        onToggleSelection?.(getItemId(item), 'books' in item ? item : undefined);
        return;
      }
      if ('hash' in item) {
        onOpenBook?.(item);
      } else {
        onOpenGroup?.(item);
      }
    },
    [isSelectMode, onOpenBook, onOpenGroup, onToggleSelection],
  );

  const visibleRange = useMemo(
    () => coverFlowVisibleRange(effectivePosition, items.length),
    [effectivePosition, items.length],
  );

  const wheelDeltaAccRef = useRef(0);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const rawDelta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      const scaledDelta =
        e.deltaMode === 1 ? rawDelta * 40 : e.deltaMode === 2 ? rawDelta * 320 : rawDelta;
      if (scaledDelta === 0) return;

      const baseIndex = Math.round(targetRef.current);
      const direction = scaledDelta > 0 ? 1 : -1;
      const nextIndex = baseIndex + direction;
      if (nextIndex < 0 || nextIndex >= items.length) {
        wheelDeltaAccRef.current = 0;
        return;
      }

      e.preventDefault();
      // Reset accumulator if direction reversed
      if (
        (wheelDeltaAccRef.current > 0 && scaledDelta < 0) ||
        (wheelDeltaAccRef.current < 0 && scaledDelta > 0)
      ) {
        wheelDeltaAccRef.current = 0;
      }
      wheelDeltaAccRef.current += scaledDelta;
      if (Math.abs(wheelDeltaAccRef.current) < 24) return;

      const now = performance.now();
      if (now - lastWheelAtRef.current < 140) return;
      lastWheelAtRef.current = now;
      wheelDeltaAccRef.current = 0;
      animateTo(nextIndex);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [animateTo, items.length]);

  if (!items.length || !activeItem) return null;

  const isBook = 'hash' in activeItem;
  const activeProgress = isBook ? getProgressPercentage(activeItem) : null;

  return (
    <div
      data-testid='bookshelf-coverflow'
      tabIndex={0}
      onKeyDown={(e) => {
        if ((e.target as HTMLElement)?.closest('button, input, a, select, textarea')) {
          return;
        }
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          animateTo(Math.round(targetRef.current) - 1);
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          animateTo(Math.round(targetRef.current) + 1);
        } else if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handleOpenItem(activeItem);
        }
      }}
      className='flex flex-col items-center px-3 py-4 focus:outline-hidden sm:px-6'
    >
      {/* 3D CoverFlow Stage */}
      <div
        ref={stageRef}
        className='relative flex w-full touch-pan-y select-none items-center justify-center overflow-hidden'
        style={{
          height: `${coverHeight + 44}px`,
          perspective: `${coverWidth * 6}px`,
        }}
        onPointerDown={(e) => {
          if (e.button !== 0 && e.pointerType === 'mouse') return;
          stopAnimation();
          dragRef.current = {
            pointerId: e.pointerId,
            startX: e.clientX,
            startY: e.clientY,
            startPos: positionRef.current,
            lastX: e.clientX,
            lastTs: performance.now(),
            velocity: 0,
            moved: false,
            axisLocked: 'none',
          };
        }}
        onPointerMove={(e) => {
          const drag = dragRef.current;
          if (!drag || drag.pointerId !== e.pointerId) return;
          const totalDx = e.clientX - drag.startX;
          const totalDy = e.clientY - drag.startY;
          if (drag.axisLocked === 'none') {
            if (Math.abs(totalDx) < 6 && Math.abs(totalDy) < 6) return;
            if (Math.abs(totalDy) > Math.abs(totalDx) * 1.15) {
              drag.axisLocked = 'y';
              return;
            }
            drag.axisLocked = 'x';
            drag.moved = true;
            e.currentTarget.setPointerCapture?.(e.pointerId);
          }
          if (drag.axisLocked === 'y') return;

          const now = performance.now();
          const dt = Math.max(0.004, (now - drag.lastTs) / 1000);
          const stepDx = e.clientX - drag.lastX;
          drag.velocity = -stepDx / dragStep / dt;
          drag.lastX = e.clientX;
          drag.lastTs = now;

          const rawPos = drag.startPos - totalDx / dragStep;
          const resisted = coverFlowResist(rawPos, items.length);
          positionRef.current = resisted;
          setPosition(resisted);
        }}
        onPointerUp={(e) => {
          const drag = dragRef.current;
          if (!drag || drag.pointerId !== e.pointerId) return;
          if (drag.moved) {
            suppressClickUntilRef.current = performance.now() + 180;
          }
          if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
            e.currentTarget.releasePointerCapture?.(e.pointerId);
          }
          dragRef.current = null;
          if (drag.axisLocked === 'y') return;
          const target = drag.moved
            ? coverFlowReleaseTarget(positionRef.current, drag.velocity, items.length, !isEink)
            : Math.round(positionRef.current);
          animateTo(target);
        }}
        onPointerCancel={(e) => {
          if (!dragRef.current) return;
          if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
            e.currentTarget.releasePointerCapture?.(e.pointerId);
          }
          dragRef.current = null;
          animateTo(Math.round(positionRef.current));
        }}
      >
        {visibleRange &&
          Array.from(
            { length: visibleRange[1] - visibleRange[0] + 1 },
            (_, offset) => visibleRange[0] + offset,
          ).map((index) => {
            const item = items[index]!;
            const distance = index - effectivePosition;
            const tf = computeCoverFlowTransform(distance, coverWidth);
            if (tf.alpha < COVER_FLOW_VISIBILITY_THRESHOLD) return null;

            const isFocused = Math.abs(distance) < 0.35;
            const selected = getItemSelected(item, selectedBookSet);
            const coverBook = 'hash' in item ? item : item.books[0];

            return (
              <div
                key={getItemId(item)}
                role='button'
                tabIndex={-1}
                aria-label={'hash' in item ? item.title : item.displayName}
                onClick={() => {
                  if (dragRef.current?.moved || performance.now() < suppressClickUntilRef.current) {
                    return;
                  }
                  if (isFocused) {
                    handleOpenItem(item);
                  } else {
                    animateTo(index);
                  }
                }}
                className={clsx(
                  'absolute top-4 cursor-pointer will-change-transform',
                  !isEink && 'drop-shadow-xl',
                )}
                style={{
                  width: `${coverWidth}px`,
                  height: `${coverHeight}px`,
                  zIndex: tf.zIndex,
                  opacity: tf.alpha,
                  transform: `translate3d(${tf.x.toFixed(1)}px, 0, ${(-tf.depth).toFixed(1)}px) scale(${tf.scale.toFixed(4)}) rotateY(${tf.rotationY.toFixed(2)}deg)`,
                  transformStyle: 'preserve-3d',
                }}
              >
                <div
                  className={clsx(
                    'relative h-full w-full overflow-hidden rounded-lg',
                    isFocused
                      ? 'ring-primary/50 ring-2 eink:ring-base-content'
                      : 'border-base-content/10 border',
                    'bg-base-100',
                  )}
                >
                  {coverBook ? (
                    <BookCover
                      mode='grid'
                      book={coverBook}
                      coverFit={coverFit}
                      showSpine={skeuomorphicCovers}
                      imageClassName='rounded-lg'
                    />
                  ) : null}
                  {'books' in item && (
                    <div className='bg-base-100/90 text-base-content absolute bottom-2 left-2 right-2 flex items-center justify-between rounded-md px-2 py-1 text-xs font-medium shadow-sm'>
                      <span className='truncate'>{item.displayName}</span>
                      <span className='shrink-0 opacity-70'>{item.books.length}</span>
                    </div>
                  )}
                  {selected && <div className='absolute inset-0 bg-black/30' />}
                  {isSelectMode && (
                    <div className='absolute right-2 bottom-2 text-lg'>
                      {selected ? (
                        <MdCheckCircle className='fill-blue-500' />
                      ) : (
                        <MdCheckCircleOutline className='fill-gray-300' />
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
      </div>

      {/* Focused Book Metadata + Action Strip */}
      <div className='mt-2 flex w-full max-w-md flex-col items-center text-center'>
        <h3 className='text-base-content line-clamp-1 text-base font-bold' dir='auto'>
          {isBook ? activeItem.title : activeItem.displayName}
        </h3>
        <p className='text-base-content/60 mt-0.5 line-clamp-1 text-xs'>
          {isBook
            ? formatAuthors(activeItem.author, activeItem.primaryLanguage) || activeItem.format
            : _('{{count}} books', { count: activeItem.books.length })}
        </p>

        {isBook && activeProgress !== null && (
          <div className='mt-2.5 flex w-48 items-center gap-2'>
            <div className='bg-base-content/15 h-1.5 flex-1 overflow-hidden rounded-full'>
              <div
                className='bg-primary h-full rounded-full transition-all duration-200'
                style={{ width: `${Math.min(100, Math.max(0, activeProgress))}%` }}
              />
            </div>
            <span className='text-base-content/70 text-xs font-medium tabular-nums'>
              {activeProgress}%
            </span>
          </div>
        )}

        <div className='mt-4 flex items-center justify-center gap-2'>
          <button
            type='button'
            disabled={activeIndex <= 0}
            onClick={() => animateTo(Math.round(targetRef.current) - 1)}
            aria-label={_('Previous')}
            className='btn btn-ghost btn-sm btn-circle border-base-content/10 border disabled:opacity-30'
          >
            <MdChevronLeft className='h-5 w-5 rtl:-scale-x-100' />
          </button>

          <button
            type='button'
            onClick={() => handleOpenItem(activeItem)}
            className='btn btn-primary btn-sm rounded-full px-5 font-semibold shadow-xs'
          >
            <MdMenuBook className='h-4 w-4' />
            <span>
              {isSelectMode
                ? getItemSelected(activeItem, selectedBookSet)
                  ? _('Deselect')
                  : _('Select')
                : isBook
                  ? _('Open')
                  : _('Open Group')}
            </span>
          </button>

          {isBook && onShowDetails && (
            <button
              type='button'
              onClick={() => onShowDetails(activeItem)}
              aria-label={_('Show Book Details')}
              className='btn btn-ghost btn-sm rounded-full border-base-content/10 border px-3'
            >
              <MdInfoOutline className='h-4 w-4' />
              <span className='text-xs'>{_('Info')}</span>
            </button>
          )}

          <button
            type='button'
            disabled={activeIndex >= items.length - 1}
            onClick={() => animateTo(Math.round(targetRef.current) + 1)}
            aria-label={_('Next')}
            className='btn btn-ghost btn-sm btn-circle border-base-content/10 border disabled:opacity-30'
          >
            <MdChevronRight className='h-5 w-5 rtl:-scale-x-100' />
          </button>
        </div>

        {/* Fast Scrubber Slider when there are multiple items */}
        {items.length > 1 && (
          <div className='mt-3 flex w-full max-w-xs items-center gap-2.5'>
            <input
              type='range'
              min={0}
              max={items.length - 1}
              step={1}
              value={activeIndex}
              aria-label={_('CoverFlow Scrubber')}
              onChange={(e) => animateTo(Number(e.target.value))}
              className='range range-xs range-primary flex-1'
            />
            <span className='text-base-content/55 shrink-0 text-[11px] tabular-nums'>
              {activeIndex + 1} / {items.length}
            </span>
          </div>
        )}
      </div>
    </div>
  );
};

export default BookshelfCoverFlow;
