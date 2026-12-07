import clsx from 'clsx';
import React, { useMemo, useRef, useState } from 'react';
import { MdCheckCircle, MdCheckCircleOutline, MdFolder, MdRotateRight } from 'react-icons/md';
import type { Book, BooksGroup } from '@/types/book';
import { useTranslation } from '@/hooks/useTranslation';
import { useSettingsStore } from '@/store/settingsStore';
import { getProgressPercentage } from '../utils/libraryUtils';
import {
  SPINE_FLAT_GAP_PX,
  SPINE_GAP_PX,
  loadSpinePoseOverrides,
  paginateSpines,
  saveSpinePoseOverride,
  type PlacedSpineItem,
  type SpinePose,
} from '../utils/spineLayout';

interface BookshelfSpineProps {
  items: (Book | BooksGroup)[];
  width: number;
  isSelectMode?: boolean;
  selectedBookSet?: ReadonlySet<string>;
  onOpenBook?: (book: Book) => void;
  onOpenGroup?: (group: BooksGroup) => void;
  onShowDetails?: (book: Book) => void;
  onToggleSelection?: (id: string, group?: BooksGroup) => void;
}

const getItemId = (item: Book | BooksGroup) => ('hash' in item ? item.hash : item.id);

const nextPose = (current: SpinePose): SpinePose => {
  if (current === 'upright') return 'leaning';
  if (current === 'leaning') return 'flat';
  return 'upright';
};

export const BookshelfSpine: React.FC<BookshelfSpineProps> = ({
  items,
  width,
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
  const [poseOverrides, setPoseOverrides] = useState<Record<string, SpinePose>>(() =>
    loadSpinePoseOverrides(),
  );
  const [poseMenuId, setPoseMenuId] = useState<string | null>(null);
  const longPressRef = useRef<{
    timer: number | null;
    x: number;
    y: number;
    fired: boolean;
  }>({ timer: null, x: 0, y: 0, fired: false });

  const clearLongPress = () => {
    if (longPressRef.current.timer !== null) {
      window.clearTimeout(longPressRef.current.timer);
      longPressRef.current.timer = null;
    }
  };

  const shelfWidth = Math.max(240, (width || 360) - 32);
  const ROW_HEIGHT = 196;

  const itemMap = useMemo(() => new Map(items.map((item) => [getItemId(item), item])), [items]);

  const rows = useMemo(
    () =>
      paginateSpines(
        items.map((item) => {
          const id = getItemId(item);
          return {
            id,
            isFolder: 'books' in item,
            poseOverride: poseOverrides[id] ?? null,
          };
        }),
        shelfWidth,
        ROW_HEIGHT,
      ),
    [items, poseOverrides, shelfWidth],
  );

  const handleOpen = (item: Book | BooksGroup) => {
    if (isSelectMode) {
      onToggleSelection?.(getItemId(item), 'books' in item ? item : undefined);
      return;
    }
    if ('hash' in item) {
      onOpenBook?.(item);
    } else {
      onOpenGroup?.(item);
    }
  };

  const handleCyclePose = (placed: PlacedSpineItem) => {
    if (placed.isFolder) return;
    const updated = saveSpinePoseOverride(placed.id, nextPose(placed.pose));
    setPoseOverrides(updated);
  };

  if (!items.length) return null;

  return (
    <div
      data-testid='bookshelf-spine'
      className='flex flex-col gap-6 px-4 py-3 sm:px-6'
      onClick={() => setPoseMenuId(null)}
    >
      {rows.map((row) => (
        <div key={row.rowIndex} className='flex flex-col'>
          <div
            className='flex items-end overflow-x-auto pb-0.5 pt-2'
            style={{ minHeight: `${ROW_HEIGHT + 12}px` }}
          >
            {row.items.map((placed, idx) => {
              const item = itemMap.get(placed.id);
              if (!item) return null;

              const isBook = 'hash' in item;
              const selected = isBook
                ? !!selectedBookSet?.has(item.hash)
                : !!selectedBookSet?.has(item.id);
              const progress = (isBook ? getProgressPercentage(item) : 0) ?? 0;
              const isFlat = placed.pose === 'flat';
              const isLeaning = placed.pose === 'leaning';
              const itemHeight = Math.round(ROW_HEIGHT * placed.heightFraction);
              const marginStart = idx === 0 ? 0 : isFlat ? SPINE_FLAT_GAP_PX : SPINE_GAP_PX;

              return (
                <div
                  key={placed.id}
                  style={{
                    marginInlineStart: `${marginStart}px`,
                    width: `${placed.width}px`,
                    height: isFlat ? `${placed.thickness}px` : `${itemHeight}px`,
                  }}
                  className={clsx(
                    'relative flex shrink-0 items-end',
                    isLeaning ? 'justify-end' : 'justify-center',
                  )}
                >
                  <button
                    type='button'
                    onPointerDown={(e) => {
                      clearLongPress();
                      longPressRef.current.fired = false;
                      if (!isBook || e.pointerType === 'mouse') return;
                      longPressRef.current.x = e.clientX;
                      longPressRef.current.y = e.clientY;
                      longPressRef.current.timer = window.setTimeout(() => {
                        longPressRef.current.timer = null;
                        longPressRef.current.fired = true;
                        setPoseMenuId(placed.id);
                      }, 450);
                    }}
                    onPointerMove={(e) => {
                      if (longPressRef.current.timer === null) return;
                      const dx = Math.abs(e.clientX - longPressRef.current.x);
                      const dy = Math.abs(e.clientY - longPressRef.current.y);
                      if (dx > 8 || dy > 8) clearLongPress();
                    }}
                    onPointerUp={clearLongPress}
                    onPointerCancel={clearLongPress}
                    onPointerLeave={clearLongPress}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (longPressRef.current.fired) {
                        longPressRef.current.fired = false;
                        return;
                      }
                      handleOpen(item);
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      if (isBook) {
                        setPoseMenuId((prev) => (prev === placed.id ? null : placed.id));
                      }
                    }}
                    title={
                      isBook
                        ? `${item.title} (${progress}%)`
                        : `${item.displayName} (${item.books.length})`
                    }
                    aria-label={isBook ? item.title : item.displayName}
                    className={clsx(
                      'group relative flex overflow-hidden rounded-t-[3px] rounded-b-[1px] text-left',
                      'focus-visible:ring-primary focus-visible:ring-2 focus-visible:outline-hidden',
                      !isEink && 'shadow-md transition-transform duration-150 active:scale-[0.98]',
                      isEink && 'border-base-content border',
                      selected && 'ring-2 ring-blue-500',
                    )}
                    style={{
                      width: isFlat ? `${placed.width}px` : `${placed.thickness}px`,
                      height: isFlat ? `${placed.thickness}px` : `${itemHeight}px`,
                      backgroundColor: isEink ? undefined : placed.palette.bg,
                      color: isEink ? undefined : placed.palette.text,
                      transformOrigin: 'bottom left',
                      transform: isLeaning ? `rotate(-${placed.leanDegrees}deg)` : undefined,
                    }}
                  >
                    {/* Tactile bookcloth groove highlight (disabled on e-ink) */}
                    {!isEink && (
                      <span
                        aria-hidden='true'
                        className='pointer-events-none absolute inset-y-0 left-0 w-[3px] opacity-25'
                        style={{ background: '#ffffff' }}
                      />
                    )}
                    {!isEink && (
                      <span
                        aria-hidden='true'
                        className='pointer-events-none absolute top-1.5 right-0 left-0 h-[2px] opacity-40'
                        style={{ backgroundColor: placed.palette.accent }}
                      />
                    )}

                    {isFlat ? (
                      <div className='flex h-full w-full items-center justify-between gap-1.5 px-2.5'>
                        <span className='truncate text-[11px] font-semibold leading-tight'>
                          {isBook ? item.title : item.displayName}
                        </span>
                        {isBook && progress > 0 && (
                          <span className='shrink-0 text-[9px] tabular-nums opacity-75'>
                            {progress}%
                          </span>
                        )}
                      </div>
                    ) : (
                      <div className='flex h-full w-full flex-col items-center justify-between gap-1.5 px-1 py-2.5'>
                        {!isBook && <MdFolder className='h-3.5 w-3.5 shrink-0 opacity-85' />}
                        <div className='flex min-h-0 w-full flex-1 items-center justify-center overflow-hidden'>
                          <span className='block max-h-full overflow-hidden text-ellipsis whitespace-nowrap text-[11px] font-semibold leading-none tracking-[0.12em] [writing-mode:vertical-rl] [text-orientation:mixed]'>
                            {isBook ? item.title : item.displayName}
                          </span>
                        </div>
                        {isBook ? (
                          <span
                            className='h-1.5 w-1.5 shrink-0 rounded-full'
                            style={{
                              backgroundColor:
                                item.readingStatus === 'finished'
                                  ? '#22c55e'
                                  : progress > 0
                                    ? placed.palette.accent
                                    : 'transparent',
                            }}
                          />
                        ) : (
                          <span className='text-[9px] tabular-nums opacity-75'>
                            {item.books.length}
                          </span>
                        )}
                      </div>
                    )}

                    {isSelectMode && (
                      <span className='absolute top-1 right-1 text-xs'>
                        {selected ? (
                          <MdCheckCircle className='fill-blue-400' />
                        ) : (
                          <MdCheckCircleOutline className='fill-gray-200' />
                        )}
                      </span>
                    )}
                  </button>

                  {/* Quick pose switcher popover */}
                  {poseMenuId === placed.id && isBook && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className='bg-base-100 border-base-content/15 absolute bottom-full left-1/2 z-20 mb-2 flex -translate-x-1/2 items-center gap-1 rounded-full border px-2 py-1 shadow-lg whitespace-nowrap'
                    >
                      <button
                        type='button'
                        onClick={() => {
                          handleCyclePose(placed);
                          setPoseMenuId(null);
                        }}
                        className='btn btn-ghost btn-xs gap-1 rounded-full'
                      >
                        <MdRotateRight className='h-3.5 w-3.5' />
                        <span>
                          {_('Spine Pose')}:{' '}
                          {placed.pose === 'upright'
                            ? _('Upright')
                            : placed.pose === 'leaning'
                              ? _('Leaning')
                              : _('Flat')}
                        </span>
                      </button>
                      {onShowDetails && (
                        <button
                          type='button'
                          onClick={() => {
                            setPoseMenuId(null);
                            onShowDetails(item);
                          }}
                          className='btn btn-ghost btn-xs rounded-full'
                        >
                          {_('Info')}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Shelf Plank */}
          <div
            aria-hidden='true'
            className={clsx(
              'h-2.5 w-full rounded-b-sm',
              isEink
                ? 'border-base-content bg-base-100 border-t-2'
                : 'bg-gradient-to-b from-amber-900/25 via-amber-900/35 to-amber-950/45 shadow-md dark:from-stone-700/80 dark:via-stone-800/90 dark:to-stone-900',
            )}
          />
        </div>
      ))}
    </div>
  );
};

export default BookshelfSpine;
