'use client';

import clsx from 'clsx';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  MdArrowBack,
  MdChevronLeft,
  MdChevronRight,
  MdCloseFullscreen,
  MdMenuBook,
  MdViewAgenda,
  MdZoomIn,
  MdZoomOut,
} from 'react-icons/md';
import { TbColumns1, TbColumns2 } from 'react-icons/tb';
import type { Book, BookConfig } from '@/types/book';
import type { Insets } from '@/types/misc';
import { useEnv } from '@/context/EnvContext';
import { useSettingsStore } from '@/store/settingsStore';
import { useBookDataStore } from '@/store/bookDataStore';
import { useTranslation } from '@/hooks/useTranslation';
import { saveViewSettings } from '@/helpers/settings';
import { openCbzComicArchive, openEpubComicArchive, type ComicArchive } from './comicArchive';
import {
  type ComicBackground,
  type ComicPageLayout,
  type ComicReadingMode,
  findSpreadIndexForPage,
  fractionToPageIndex,
  isWideComicPage,
  planComicSpreads,
} from './comicSpreadPlanner';

interface ComicReaderViewProps {
  bookKey: string;
  book: Book;
  file: File;
  config: BookConfig;
  gridInsets: Insets;
  initialMode?: ComicReadingMode;
  initialLayout?: ComicPageLayout;
  initialAloneFirstPage?: boolean;
  initialBackground?: ComicBackground;
  onGoToLibrary: () => void;
  onExitComicReader: (lastPageIndex: number, pageCount: number) => void;
}

const PRELOAD_WINDOW = 2;
const LRU_KEEP_RADIUS = 10;
const MIN_ZOOM = 1;
const MAX_ZOOM = 4;

const BG_CLASSES: Record<ComicBackground, string> = {
  dark: 'bg-[#0f0f12] text-zinc-100',
  light: 'bg-[#fafafa] text-zinc-900',
  sepia: 'bg-[#f4ecd8] text-[#3a2f22]',
};

const ComicReaderView: React.FC<ComicReaderViewProps> = ({
  bookKey,
  book,
  file,
  config,
  gridInsets,
  initialMode = 'rtl',
  initialLayout = 'single',
  initialAloneFirstPage = true,
  initialBackground = 'dark',
  onGoToLibrary,
  onExitComicReader,
}) => {
  const _ = useTranslation();
  const { envConfig, appService } = useEnv();
  const { settings } = useSettingsStore();
  const setConfig = useBookDataStore((s) => s.setConfig);
  const saveConfig = useBookDataStore((s) => s.saveConfig);
  const getConfig = useBookDataStore((s) => s.getConfig);

  const [archive, setArchive] = useState<ComicArchive | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mode, setMode] = useState<ComicReadingMode>(initialMode);
  const [layout, setLayout] = useState<ComicPageLayout>(initialLayout);
  const [aloneFirstPage, setAloneFirstPage] = useState<boolean>(initialAloneFirstPage);
  const [background, setBackground] = useState<ComicBackground>(initialBackground);
  const [currentPage, setCurrentPage] = useState<number>(0);
  const [widePageIndices, setWidePageIndices] = useState<Set<number>>(() => new Set());
  const [chromeVisible, setChromeVisible] = useState<boolean>(true);
  const [pageUrls, setPageUrls] = useState<Record<number, string>>({});

  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  const urlCacheRef = useRef<Map<number, string>>(new Map());
  const loadingPagesRef = useRef<Set<number>>(new Set());
  const stageRef = useRef<HTMLDivElement | null>(null);
  const webtoonRef = useRef<HTMLDivElement | null>(null);
  const webtoonItemRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const currentPageRef = useRef(currentPage);
  currentPageRef.current = currentPage;
  const archiveRef = useRef<ComicArchive | null>(null);
  archiveRef.current = archive;

  const panDragRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);
  const pinchRef = useRef<{
    startDist: number;
    startZoom: number;
  } | null>(null);
  const swipeTouchRef = useRef<{ x: number; y: number; at: number } | null>(null);

  // Load archive on mount / file change
  useEffect(() => {
    let cancelled = false;
    setLoadError(null);
    setArchive(null);

    const openArchive = book.format === 'CBZ' ? openCbzComicArchive : openEpubComicArchive;
    openArchive(file)
      .then((opened) => {
        if (cancelled) {
          void opened.dispose();
          return;
        }
        if (opened.pageCount === 0) {
          void opened.dispose();
          setLoadError(_('No comic images found in this file.'));
          return;
        }
        setArchive(opened);

        const savedProg = config.progress ?? book.progress;
        let initialIndex = 0;
        if (Array.isArray(savedProg) && savedProg.length >= 2 && savedProg[1]! > 0) {
          const cur = Number(savedProg[0] ?? 1);
          const tot = Number(savedProg[1] ?? 1);
          if (tot === opened.pageCount) {
            initialIndex = Math.max(0, Math.min(opened.pageCount - 1, Math.round(cur) - 1));
          } else {
            const fraction = Math.max(0, Math.min(1, cur / tot));
            initialIndex = fractionToPageIndex(fraction, opened.pageCount);
          }
        }
        setCurrentPage(initialIndex);
      })
      .catch((err) => {
        if (!cancelled) {
          console.error('Failed to open comic archive:', err);
          setLoadError(_('Unable to open comic book.'));
        }
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file, book.format]);

  // Dispose archive and revoke all ObjectURLs on unmount
  useEffect(() => {
    const cache = urlCacheRef.current;
    return () => {
      for (const url of cache.values()) {
        URL.revokeObjectURL(url);
      }
      cache.clear();
      if (archiveRef.current) {
        void archiveRef.current.dispose();
      }
    };
  }, []);

  const pageCount = archive?.pageCount ?? 0;

  const spreads = useMemo(
    () =>
      planComicSpreads(pageCount, {
        layout: mode === 'webtoon' ? 'single' : layout,
        aloneFirstPage,
        widePageIndices,
      }),
    [pageCount, mode, layout, aloneFirstPage, widePageIndices],
  );

  const currentSpreadIndex = useMemo(
    () => findSpreadIndexForPage(spreads, currentPage),
    [spreads, currentPage],
  );

  const activeSpread = spreads[currentSpreadIndex] ?? { pages: [0], isSpread: false };

  const ensurePageLoaded = useCallback((index: number) => {
    const targetArchive = archiveRef.current;
    if (!targetArchive || index < 0 || index >= targetArchive.pageCount) return;
    if (urlCacheRef.current.has(index) || loadingPagesRef.current.has(index)) return;

    loadingPagesRef.current.add(index);
    targetArchive
      .loadBlob(index)
      .then((blob) => {
        const url = URL.createObjectURL(blob);
        urlCacheRef.current.set(index, url);
        setPageUrls((prev) => ({ ...prev, [index]: url }));
      })
      .catch(() => {})
      .finally(() => {
        loadingPagesRef.current.delete(index);
      });
  }, []);

  // Load current spread + adjacent preload window, and evict distant ObjectURLs
  useEffect(() => {
    if (!archive || archive.pageCount === 0) return;

    const minPreload = Math.max(0, currentPage - PRELOAD_WINDOW);
    const maxPreload = Math.min(archive.pageCount - 1, currentPage + PRELOAD_WINDOW + 1);
    for (let i = minPreload; i <= maxPreload; i++) {
      ensurePageLoaded(i);
    }

    const evicted: number[] = [];
    for (const [idx, url] of urlCacheRef.current.entries()) {
      if (Math.abs(idx - currentPage) > LRU_KEEP_RADIUS) {
        URL.revokeObjectURL(url);
        urlCacheRef.current.delete(idx);
        evicted.push(idx);
      }
    }
    if (evicted.length > 0) {
      setPageUrls((prev) => {
        const next = { ...prev };
        for (const idx of evicted) delete next[idx];
        return next;
      });
    }
  }, [archive, currentPage, ensurePageLoaded]);

  // Persist reading progress (debounced) + flush on unmount
  const persistProgress = useCallback(
    (pageIdx: number, totalPages: number) => {
      if (totalPages <= 0) return;
      const latestConfig = getConfig(bookKey) ?? config;
      const progressTuple: [number, number] = [pageIdx + 1, totalPages];
      setConfig(bookKey, { progress: progressTuple });
      void saveConfig(envConfig, bookKey, { ...latestConfig, progress: progressTuple }, settings);
    },
    [bookKey, config, envConfig, getConfig, saveConfig, settings, setConfig],
  );

  useEffect(() => {
    if (pageCount <= 0) return;
    const timer = setTimeout(() => {
      persistProgress(currentPage, pageCount);
    }, 400);
    return () => clearTimeout(timer);
  }, [currentPage, pageCount, persistProgress]);

  useEffect(() => {
    return () => {
      if (archiveRef.current && archiveRef.current.pageCount > 0) {
        persistProgress(currentPageRef.current, archiveRef.current.pageCount);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const resetZoom = useCallback(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  const goToSpread = useCallback(
    (nextSpreadIdx: number) => {
      if (spreads.length === 0) return;
      const clamped = Math.max(0, Math.min(spreads.length - 1, nextSpreadIdx));
      const targetPage = spreads[clamped]?.pages[0] ?? 0;
      setCurrentPage(targetPage);
      resetZoom();
    },
    [spreads, resetZoom],
  );

  const stepNext = useCallback(() => {
    goToSpread(currentSpreadIndex + 1);
  }, [currentSpreadIndex, goToSpread]);

  const stepPrev = useCallback(() => {
    goToSpread(currentSpreadIndex - 1);
  }, [currentSpreadIndex, goToSpread]);

  const jumpToPage = useCallback(
    (pageIdx: number) => {
      if (pageCount <= 0) return;
      const clamped = Math.max(0, Math.min(pageCount - 1, pageIdx));
      setCurrentPage(clamped);
      resetZoom();
      if (mode === 'webtoon') {
        webtoonItemRefs.current
          .get(clamped)
          ?.scrollIntoView({ behavior: 'instant', block: 'start' });
      }
    },
    [pageCount, mode, resetZoom],
  );

  // Scroll initial target into view when switching into Webtoon mode
  useEffect(() => {
    if (mode === 'webtoon' && pageCount > 0) {
      requestAnimationFrame(() => {
        webtoonItemRefs.current
          .get(currentPageRef.current)
          ?.scrollIntoView({ behavior: 'instant', block: 'start' });
      });
    }
  }, [mode, pageCount]);

  // Keyboard navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

      if (e.key === 'Escape') {
        if (zoom > 1) {
          resetZoom();
        } else {
          setChromeVisible((v) => !v);
        }
        return;
      }

      if (mode === 'webtoon') return;

      if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (mode === 'rtl') stepPrev();
        else stepNext();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (mode === 'rtl') stepNext();
        else stepPrev();
      } else if (e.key === 'PageDown' || e.key === ' ') {
        e.preventDefault();
        stepNext();
      } else if (e.key === 'PageUp') {
        e.preventDefault();
        stepPrev();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mode, zoom, resetZoom, stepNext, stepPrev]);

  const handleSelectMode = (nextMode: ComicReadingMode) => {
    setMode(nextMode);
    resetZoom();
    saveViewSettings(envConfig, bookKey, 'comicReadingMode', nextMode, false, false);
  };

  const handleToggleLayout = () => {
    const nextLayout: ComicPageLayout = layout === 'single' ? 'double' : 'single';
    setLayout(nextLayout);
    resetZoom();
    saveViewSettings(envConfig, bookKey, 'comicPageLayout', nextLayout, false, false);
  };

  const handleToggleAloneFirstPage = () => {
    const next = !aloneFirstPage;
    setAloneFirstPage(next);
    saveViewSettings(envConfig, bookKey, 'comicAloneFirstPage', next, false, false);
  };

  const handleCycleBackground = () => {
    const order: ComicBackground[] = ['dark', 'light', 'sepia'];
    const next = order[(order.indexOf(background) + 1) % order.length]!;
    setBackground(next);
    saveViewSettings(envConfig, bookKey, 'comicBackground', next, false, false);
  };

  const handleImageLoad = (pageIdx: number, e: React.SyntheticEvent<HTMLImageElement>) => {
    const img = e.currentTarget;
    if (isWideComicPage(img.naturalWidth, img.naturalHeight)) {
      setWidePageIndices((prev) => {
        if (prev.has(pageIdx)) return prev;
        const next = new Set(prev);
        next.add(pageIdx);
        return next;
      });
    }
  };

  const handleStageTap = (clientX: number) => {
    if (zoom > 1) return;
    if (mode === 'webtoon') {
      setChromeVisible((v) => !v);
      return;
    }
    const width = stageRef.current?.clientWidth || window.innerWidth;
    const ratio = clientX / Math.max(1, width);
    if (ratio < 0.28) {
      if (mode === 'rtl') stepNext();
      else stepPrev();
    } else if (ratio > 0.72) {
      if (mode === 'rtl') stepPrev();
      else stepNext();
    } else {
      setChromeVisible((v) => !v);
    }
  };

  const handleWebtoonScroll = () => {
    const scroller = webtoonRef.current;
    if (!scroller || pageCount === 0) return;
    const midY = scroller.getBoundingClientRect().top + scroller.clientHeight * 0.4;
    for (const [idx, el] of webtoonItemRefs.current.entries()) {
      const r = el.getBoundingClientRect();
      if (r.top <= midY && r.bottom >= midY) {
        if (idx !== currentPage) setCurrentPage(idx);
        break;
      }
    }
  };

  // Ordered pages for current spread (reversed visually for RTL double spreads)
  const displaySpreadPages =
    mode === 'rtl' && activeSpread.pages.length === 2
      ? [activeSpread.pages[1]!, activeSpread.pages[0]!]
      : activeSpread.pages;

  const progressPercent = pageCount > 0 ? Math.round(((currentPage + 1) / pageCount) * 100) : 0;
  const isLightChrome = background !== 'dark';

  return (
    <div
      data-testid='comic-reader-view'
      className={clsx(
        'relative flex h-full w-full flex-col overflow-hidden select-none',
        BG_CLASSES[background],
      )}
    >
      {/* Top Floating Chrome */}
      <header
        className={clsx(
          'lumi-glass-surface absolute top-0 right-0 left-0 z-30 flex items-center justify-between gap-2 px-3 py-2 transition-all duration-200 sm:px-5',
          isLightChrome
            ? 'bg-base-100/85 text-base-content border-base-content/10 border-b backdrop-blur-xl'
            : 'border-b border-white/10 bg-zinc-900/80 text-zinc-100 backdrop-blur-xl',
          chromeVisible
            ? 'pointer-events-auto translate-y-0 opacity-100'
            : 'pointer-events-none -translate-y-full opacity-0',
        )}
        style={{
          paddingTop: `${Math.max(8, (appService?.hasSafeAreaInset ? gridInsets.top : 0) + 6)}px`,
        }}
      >
        <div className='flex min-w-0 items-center gap-2'>
          <button
            type='button'
            onClick={onGoToLibrary}
            aria-label={_('Go to Library')}
            title={_('Go to Library')}
            className='btn btn-ghost btn-sm btn-circle'
          >
            <MdArrowBack className='h-5 w-5' />
          </button>
          <span className='truncate text-sm font-semibold'>{book.title}</span>
        </div>

        <div className='flex shrink-0 items-center gap-1.5'>
          {/* Reading Mode Segmented Toggle */}
          <div className='flex items-center rounded-full bg-black/15 p-0.5 text-xs'>
            {(
              [
                { id: 'rtl', label: _('Manga RTL') },
                { id: 'ltr', label: _('LTR') },
                { id: 'webtoon', label: _('Webtoon') },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type='button'
                onClick={() => handleSelectMode(opt.id)}
                className={clsx(
                  'rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors',
                  mode === opt.id
                    ? 'bg-primary text-primary-content shadow-2xs'
                    : 'opacity-75 hover:opacity-100',
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Single / Double spread toggle (hidden in webtoon mode) */}
          {mode !== 'webtoon' && (
            <button
              type='button'
              onClick={handleToggleLayout}
              title={layout === 'double' ? _('Double Page') : _('Single Page')}
              aria-label={layout === 'double' ? _('Double Page') : _('Single Page')}
              className='btn btn-ghost btn-sm btn-circle'
            >
              {layout === 'double' ? (
                <TbColumns2 className='h-4 w-4' />
              ) : (
                <TbColumns1 className='h-4 w-4' />
              )}
            </button>
          )}

          {mode !== 'webtoon' && layout === 'double' && (
            <button
              type='button'
              onClick={handleToggleAloneFirstPage}
              title={_('Separate Cover Page')}
              aria-label={_('Separate Cover Page')}
              className={clsx(
                'btn btn-ghost btn-xs rounded-full px-2 text-[11px]',
                aloneFirstPage && 'bg-primary/20 text-primary',
              )}
            >
              <MdViewAgenda className='h-3.5 w-3.5' />
              <span className='hidden sm:inline'>{_('Cover')}</span>
            </button>
          )}

          {/* Background dot */}
          <button
            type='button'
            onClick={handleCycleBackground}
            title={_('Background Theme')}
            aria-label={_('Background Theme')}
            className='btn btn-ghost btn-sm btn-circle'
          >
            <span
              className={clsx(
                'h-4 w-4 rounded-full border border-current/40',
                background === 'dark'
                  ? 'bg-zinc-900'
                  : background === 'sepia'
                    ? 'bg-[#e8dcc2]'
                    : 'bg-white',
              )}
            />
          </button>

          {/* Return to Standard Foliate Reader */}
          <button
            type='button'
            onClick={() => onExitComicReader(currentPage, pageCount)}
            title={_('Standard Reader')}
            aria-label={_('Standard Reader')}
            className='btn btn-ghost btn-xs gap-1 rounded-full border border-current/15 px-2.5 text-[11px]'
          >
            <MdMenuBook className='h-3.5 w-3.5' />
            <span className='hidden md:inline'>{_('Standard Reader')}</span>
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      {loadError ? (
        <div className='flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center'>
          <p className='text-sm opacity-80'>{loadError}</p>
          <button
            type='button'
            onClick={() => onExitComicReader(currentPage, pageCount)}
            className='btn btn-primary btn-sm rounded-full'
          >
            {_('Switch to Standard Reader')}
          </button>
        </div>
      ) : !archive ? (
        <div className='flex flex-1 items-center justify-center'>
          <span className='loading loading-spinner loading-md opacity-70' />
        </div>
      ) : mode === 'webtoon' ? (
        <div
          ref={webtoonRef}
          onScroll={handleWebtoonScroll}
          onClick={() => setChromeVisible((v) => !v)}
          className='flex-1 overflow-y-auto overflow-x-hidden'
        >
          <div className='mx-auto flex w-full max-w-3xl flex-col items-center'>
            {Array.from({ length: pageCount }, (_, idx) => {
              const url = pageUrls[idx];
              if (Math.abs(idx - currentPage) <= PRELOAD_WINDOW + 3 && !url) {
                ensurePageLoaded(idx);
              }
              return (
                <div
                  key={idx}
                  ref={(el) => {
                    if (el) webtoonItemRefs.current.set(idx, el);
                    else webtoonItemRefs.current.delete(idx);
                  }}
                  className='flex min-h-[320px] w-full items-center justify-center'
                >
                  {url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={url}
                      alt={`${idx + 1}`}
                      onLoad={(e) => handleImageLoad(idx, e)}
                      className='h-auto w-full object-contain'
                    />
                  ) : (
                    <span className='text-xs opacity-40'>{idx + 1}</span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div
          ref={stageRef}
          className='relative flex flex-1 touch-none items-center justify-center overflow-hidden'
          onDoubleClick={() => {
            if (zoom > 1) resetZoom();
            else setZoom(2.2);
          }}
          onWheel={(e) => {
            if (!e.ctrlKey && !e.metaKey) return;
            e.preventDefault();
            const delta = e.deltaY < 0 ? 0.25 : -0.25;
            setZoom((z) => {
              const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number((z + delta).toFixed(2))));
              if (next <= 1) setPan({ x: 0, y: 0 });
              return next;
            });
          }}
          onTouchStart={(e) => {
            if (e.touches.length === 2) {
              const dx = e.touches[0]!.clientX - e.touches[1]!.clientX;
              const dy = e.touches[0]!.clientY - e.touches[1]!.clientY;
              pinchRef.current = { startDist: Math.hypot(dx, dy), startZoom: zoom };
              swipeTouchRef.current = null;
            } else if (e.touches.length === 1 && zoom <= 1) {
              swipeTouchRef.current = {
                x: e.touches[0]!.clientX,
                y: e.touches[0]!.clientY,
                at: Date.now(),
              };
            }
          }}
          onTouchMove={(e) => {
            if (e.touches.length === 2 && pinchRef.current) {
              const dx = e.touches[0]!.clientX - e.touches[1]!.clientX;
              const dy = e.touches[0]!.clientY - e.touches[1]!.clientY;
              const dist = Math.hypot(dx, dy);
              const next = Math.max(
                MIN_ZOOM,
                Math.min(
                  MAX_ZOOM,
                  (pinchRef.current.startZoom * dist) / Math.max(1, pinchRef.current.startDist),
                ),
              );
              setZoom(Number(next.toFixed(2)));
              if (next <= 1) setPan({ x: 0, y: 0 });
            }
          }}
          onTouchEnd={(e) => {
            if (e.touches.length < 2) pinchRef.current = null;
            const swipe = swipeTouchRef.current;
            swipeTouchRef.current = null;
            if (swipe && e.changedTouches.length === 1 && zoom <= 1) {
              const dx = e.changedTouches[0]!.clientX - swipe.x;
              const dy = e.changedTouches[0]!.clientY - swipe.y;
              if (
                Math.abs(dx) > 48 &&
                Math.abs(dx) > Math.abs(dy) * 1.4 &&
                Date.now() - swipe.at < 500
              ) {
                const goNext = mode === 'rtl' ? dx > 0 : dx < 0;
                if (goNext) stepNext();
                else stepPrev();
              }
            }
          }}
          onPointerDown={(e) => {
            if (zoom <= 1) {
              panDragRef.current = {
                active: false,
                pointerId: e.pointerId,
                startX: e.clientX,
                startY: e.clientY,
                originX: pan.x,
                originY: pan.y,
                moved: false,
              };
              return;
            }
            panDragRef.current = {
              active: true,
              pointerId: e.pointerId,
              startX: e.clientX,
              startY: e.clientY,
              originX: pan.x,
              originY: pan.y,
              moved: false,
            };
          }}
          onPointerMove={(e) => {
            const drag = panDragRef.current;
            if (!drag || drag.pointerId !== e.pointerId) return;
            const dx = e.clientX - drag.startX;
            const dy = e.clientY - drag.startY;
            if (Math.abs(dx) > 6 || Math.abs(dy) > 6) drag.moved = true;
            if (!drag.active) return;
            setPan({ x: drag.originX + dx, y: drag.originY + dy });
          }}
          onPointerUp={(e) => {
            const drag = panDragRef.current;
            panDragRef.current = null;
            if (!drag || drag.moved) return;
            handleStageTap(e.clientX);
          }}
        >
          <div
            className='flex h-full w-full items-center justify-center gap-1 p-2 transition-transform duration-100 ease-out'
            style={{
              transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
            }}
          >
            {displaySpreadPages.map((pageIdx) => {
              const url = pageUrls[pageIdx];
              return (
                <div
                  key={pageIdx}
                  className={clsx(
                    'flex h-full items-center justify-center overflow-hidden',
                    displaySpreadPages.length === 2 ? 'max-w-[49%] flex-1' : 'max-w-full flex-1',
                  )}
                >
                  {url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={url}
                      alt={`${pageIdx + 1}`}
                      draggable={false}
                      onLoad={(e) => handleImageLoad(pageIdx, e)}
                      className='max-h-full max-w-full object-contain'
                    />
                  ) : (
                    <span className='loading loading-spinner loading-sm opacity-50' />
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Bottom Floating Scrub & Zoom Bar */}
      <footer
        className={clsx(
          'lumi-glass-surface absolute right-0 bottom-0 left-0 z-30 flex flex-col gap-2 px-4 py-3 transition-all duration-200 sm:px-6',
          isLightChrome
            ? 'bg-base-100/85 text-base-content border-base-content/10 border-t backdrop-blur-xl'
            : 'border-t border-white/10 bg-zinc-900/80 text-zinc-100 backdrop-blur-xl',
          chromeVisible
            ? 'pointer-events-auto translate-y-0 opacity-100'
            : 'pointer-events-none translate-y-full opacity-0',
        )}
        style={{
          paddingBottom: `${Math.max(12, (appService?.hasSafeAreaInset ? gridInsets.bottom : 0) + 10)}px`,
        }}
      >
        <div className='mx-auto flex w-full max-w-3xl items-center gap-3'>
          <button
            type='button'
            onClick={mode === 'rtl' ? stepNext : stepPrev}
            aria-label={_('Previous Page')}
            className='btn btn-ghost btn-xs btn-circle'
          >
            <MdChevronLeft className='h-5 w-5' />
          </button>

          <input
            type='range'
            min={0}
            max={Math.max(0, pageCount - 1)}
            value={currentPage}
            dir={mode === 'rtl' ? 'rtl' : 'ltr'}
            aria-label={_('Page Progress')}
            onChange={(e) => jumpToPage(Number(e.target.value))}
            className='range range-xs range-primary flex-1'
          />

          <button
            type='button'
            onClick={mode === 'rtl' ? stepPrev : stepNext}
            aria-label={_('Next Page')}
            className='btn btn-ghost btn-xs btn-circle'
          >
            <MdChevronRight className='h-5 w-5' />
          </button>
        </div>

        <div className='mx-auto flex w-full max-w-3xl items-center justify-between text-xs opacity-80'>
          <span className='font-medium tabular-nums'>
            {pageCount > 0 ? `${currentPage + 1} / ${pageCount} · ${progressPercent}%` : '0 / 0'}
          </span>

          <div className='flex items-center gap-1'>
            <button
              type='button'
              onClick={() => {
                const next = Math.max(MIN_ZOOM, Number((zoom - 0.25).toFixed(2)));
                setZoom(next);
                if (next <= 1) setPan({ x: 0, y: 0 });
              }}
              aria-label={_('Zoom Out')}
              className='btn btn-ghost btn-xs btn-circle'
            >
              <MdZoomOut className='h-4 w-4' />
            </button>
            <button
              type='button'
              onClick={resetZoom}
              className='rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums hover:bg-white/10'
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type='button'
              onClick={() => setZoom((z) => Math.min(MAX_ZOOM, Number((z + 0.25).toFixed(2))))}
              aria-label={_('Zoom In')}
              className='btn btn-ghost btn-xs btn-circle'
            >
              <MdZoomIn className='h-4 w-4' />
            </button>
            {zoom > 1 && (
              <button
                type='button'
                onClick={resetZoom}
                aria-label={_('Reset Zoom')}
                className='btn btn-ghost btn-xs btn-circle'
              >
                <MdCloseFullscreen className='h-3.5 w-3.5' />
              </button>
            )}
          </div>
        </div>
      </footer>
    </div>
  );
};

export default ComicReaderView;
