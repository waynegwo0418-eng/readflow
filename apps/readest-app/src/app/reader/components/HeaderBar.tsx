import clsx from 'clsx';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowsVertical,
  Books,
  Minus,
  Moon,
  PauseCircle,
  PlayCircle,
  Plus,
  SlidersHorizontal,
  Sun,
  TextAa,
  TextAlignLeft,
} from '@/components/icons';

import { Insets } from '@/types/misc';
import { useEnv } from '@/context/EnvContext';
import { useThemeStore } from '@/store/themeStore';
import { useReaderStore } from '@/store/readerStore';
import { useBookData, useBookDataStore } from '@/store/bookDataStore';
import { useSidebarStore } from '@/store/sidebarStore';
import { useNotebookStore } from '@/store/notebookStore';
import { useTranslation } from '@/hooks/useTranslation';
import { useSettingsStore } from '@/store/settingsStore';
import { useTrafficLightStore } from '@/store/trafficLightStore';
import { useTrafficLight } from '@/hooks/useTrafficLight';
import { useResponsiveSize } from '@/hooks/useResponsiveSize';
import { useSpatialNavigation } from '@/app/reader/hooks/useSpatialNavigation';
import { useWindowFocusRestore } from '@/app/reader/hooks/useWindowFocusRestore';
import { getHighlightColorHex } from '../utils/annotatorUtil';
import { annotationToolQuickActions } from './annotator/AnnotationTools';
import { AnnotationToolType } from '@/types/annotator';
import { saveViewSettings } from '@/helpers/settings';
import { getHeaderTriggerHeight, getHorizontalInsetStyle } from '@/utils/insets';
import { getBookDataAttributes } from '@/utils/book';
import { eventDispatcher } from '@/utils/event';
import { getDirFromUILanguage } from '@/utils/rtl';
import { isForcedMobileLayout } from '../utils/mobileLayout';
import { HighlighterIcon } from '@/components/HighlighterIcon';
import Button from '@/components/Button';
import Dropdown from '@/components/Dropdown';
import ModalPortal from '@/components/ModalPortal';
import WindowButtons from '@/components/WindowButtons';
import QuickActionMenu from './annotator/QuickActionMenu';
import SidebarToggler from './SidebarToggler';
import BookmarkToggler from './BookmarkToggler';
import NotebookToggler from './NotebookToggler';
import TranslationToggler from './TranslationToggler';
import ViewMenu from './ViewMenu';
import SyncInfoDialog from './SyncInfoDialog';
import SenseGroupQuickSheet from './SenseGroupQuickSheet';
import { applyScrolledModeChange } from '../utils/scrolledMode';

interface HeaderBarProps {
  bookKey: string;
  bookTitle: string;
  isTopLeft: boolean;
  isHoveredAnim: boolean;
  gridInsets: Insets;
  screenInsets: Insets;
  onCloseBook: (bookKey: string) => void;
  onGoToLibrary: () => void;
  onDropdownOpenChange?: (isOpen: boolean) => void;
}

const HeaderBar: React.FC<HeaderBarProps> = ({
  bookKey,
  bookTitle,
  isTopLeft,
  isHoveredAnim,
  gridInsets,
  screenInsets,
  onCloseBook,
  onGoToLibrary,
  onDropdownOpenChange,
}) => {
  const _ = useTranslation();
  const { envConfig, appService } = useEnv();
  const { settings } = useSettingsStore();
  const headerRef = useRef<HTMLDivElement>(null);
  const { isTrafficLightVisible } = useTrafficLight(headerRef);
  const { trafficLightInFullscreen, setTrafficLightVisibility } = useTrafficLightStore();
  const { bookKeys, hoveredBookKey } = useReaderStore();
  const { isDarkMode, systemUIVisible, statusBarHeight, isIPhoneDuo, setThemeColor, setThemeMode } =
    useThemeStore();
  const { isSideBarVisible, getIsSideBarVisible } = useSidebarStore();
  const { isNotebookVisible, getIsNotebookVisible } = useNotebookStore();
  // macOS draws the traffic lights at the window's top left, over the panel
  // on that edge: the sidebar, or the notebook in an RTL UI.
  const uiRtl = getDirFromUILanguage() === 'rtl';
  const isTopLeftPanelVisible = uiRtl ? isNotebookVisible : isSideBarVisible;
  const { getView, getViewSettings, getViewState, setViewSettings, setHoveredBookKey } =
    useReaderStore();
  const viewSettings = getViewSettings?.(bookKey);
  const viewState = getViewState?.(bookKey);
  const bookData = useBookData(bookKey);
  const autoScrollEnabled = !!viewState?.autoScrollEnabled;
  const isScrolledMode = !!viewSettings?.scrolled;
  const isReflowActive = !!viewSettings?.reflowMode && viewSettings.reflowMode !== 'original';
  // Readest Cloud's per-book stamps. Includes the PUSH stamps so this agrees
  // with the View menu's sync row, which has always counted them — otherwise
  // the row could read "Synced 2 minutes ago" while this dialog said "Never
  // synced" for the same book. Selected as one number: the config itself
  // changes on every progress save (updatedAt), which the header doesn't show.
  const nativeLastSyncedAt = useBookDataStore((s) => {
    const bookConfig = s.getConfig(bookKey);
    return (
      Math.max(
        bookConfig?.lastSyncedAtConfig || 0,
        bookConfig?.lastSyncedAtNotes || 0,
        bookConfig?.lastPushedAtConfig || 0,
        bookConfig?.lastPushedAtNotes || 0,
      ) || undefined
    );
  });

  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [isMetaHashDialogOpen, setIsMetaHashDialogOpen] = useState(false);
  const [isReflowSheetOpen, setIsReflowSheetOpen] = useState(false);
  const [headerWidth, setHeaderWidth] = useState(0);
  const [isNarrowViewport, setIsNarrowViewport] = useState(
    () => typeof window !== 'undefined' && window.innerWidth < 640,
  );
  const suppressHoverUntilRef = useRef(0);
  const view = getView(bookKey);
  const iconSize18 = useResponsiveSize(18);

  const docs = view?.renderer.getContents() ?? [];
  const pointerInDoc = docs.some(({ doc }) => doc?.body?.style.cursor === 'pointer');
  const isWindowFocusRestore = useWindowFocusRestore();

  const enableAnnotationQuickActions = viewSettings?.enableAnnotationQuickActions;
  const annotationQuickActionButton =
    annotationToolQuickActions.find(
      (button) => button.type === viewSettings?.annotationQuickAction,
    ) || annotationToolQuickActions[0]!;
  const annotationQuickAction = viewSettings?.annotationQuickAction;
  const AnnotationToolQuickActionIcon = annotationQuickActionButton.Icon;
  const highlightStyle = settings.globalReadSettings.highlightStyle;
  const highlightColor = settings.globalReadSettings.highlightStyles[highlightStyle];
  const highlightHexColor = getHighlightColorHex(settings, highlightColor);

  const handleToggleDropdown = (isOpen: boolean) => {
    setIsDropdownOpen(isOpen);
    onDropdownOpenChange?.(isOpen);
    if (!isOpen) setHoveredBookKey('');
  };

  const handleToggleScrolledMode = () => {
    if (!viewSettings || bookData?.isFixedLayout) return;
    applyScrolledModeChange({
      envConfig,
      bookKey,
      nextScrolled: !isScrolledMode,
      viewSettings,
      view: getView(bookKey),
      isFixedLayout: !!bookData?.isFixedLayout,
      setViewSettings,
    });
  };

  const handleToggleAutoScroll = () => {
    if (bookData?.isFixedLayout && !isScrolledMode) return;
    if (!autoScrollEnabled) {
      suppressHoverUntilRef.current = Date.now() + 450;
      setHoveredBookKey(null);
    }
    eventDispatcher.dispatch('autoscroll-toggle', { bookKey });
  };

  const handleAnnotationQuickActionSelect = (action: AnnotationToolType | null) => {
    if (viewSettings?.annotationQuickAction === action) action = null;
    saveViewSettings(envConfig, bookKey, 'annotationQuickAction', action, false, true);
  };

  useEffect(() => {
    if (!appService?.hasTrafficLight) return;

    if (hoveredBookKey === bookKey && isTopLeft) {
      setTrafficLightVisibility(true);
      return;
    }
    if (hoveredBookKey) return;
    // The hide is deferred so a pointer crossing from one hover target to the
    // next doesn't flash the buttons off. Cancel it on unmount: closing the
    // last book writes `hoveredBookKey = null` and then routes to the library,
    // so an uncancelled timer comes due after the library header has already
    // asked for the buttons and hides them there (#6222). `getIsSideBarVisible`
    // is why an open sidebar masked this — it short-circuits the same hide.
    const timeout = setTimeout(() => {
      if (!(getDirFromUILanguage() === 'rtl' ? getIsNotebookVisible() : getIsSideBarVisible())) {
        setTrafficLightVisibility(false);
      }
    }, 100);
    return () => clearTimeout(timeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appService, hoveredBookKey]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mql = window.matchMedia('(max-width: 639px)');
    const sync = () => setIsNarrowViewport(mql.matches);
    sync();
    mql.addEventListener?.('change', sync);
    return () => mql.removeEventListener?.('change', sync);
  }, []);

  useEffect(() => {
    const header = headerRef.current;
    if (!header) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setHeaderWidth(entry.contentRect.width);
    });
    observer.observe(header);
    return () => observer.disconnect();
  }, []);

  // Check if mouse is outside header area to avoid false positive event of MouseLeave when clicking inside header on Windows
  // The top edge itself counts as inside: a pointer pushed against the top of a
  // maximized window sits at y=0 and can't leave upward (#7015).
  const isMouseOutsideHeader = useCallback((clientX: number, clientY: number) => {
    if (!headerRef.current) return true;

    const rect = headerRef.current.getBoundingClientRect();
    return (
      clientX <= rect.left || clientX >= rect.right || clientY < rect.top || clientY >= rect.bottom
    );
  }, []);

  const isHeaderCompact = headerWidth > 0 && headerWidth < 350;
  const insets = isNarrowViewport ? screenInsets : gridInsets;
  const isHeaderVisible = hoveredBookKey === bookKey || isDropdownOpen;
  const isMobile = appService?.isMobile || isNarrowViewport;
  const forceMobileLayout = isForcedMobileLayout(appService?.isMobile, isIPhoneDuo);
  const triggerHeight = viewSettings ? getHeaderTriggerHeight(gridInsets.top, viewSettings) : 0;

  useSpatialNavigation(headerRef, isHeaderVisible);
  const trafficLightInHeader =
    appService?.hasTrafficLight && !trafficLightInFullscreen && !isTopLeftPanelVisible && isTopLeft;
  const windowButtonVisible =
    appService?.hasWindowBar && !isTrafficLightVisible && !trafficLightInHeader;

  return (
    <div
      className={clsx(
        // pointer-events-none: the wrapper is as tall as its safe-area
        // padding, so on notch devices its box covers the top inset strip and
        // swallowed long presses on text rendered there (#5429) — children
        // that take input restore pointer-events themselves.
        'pointer-events-none left-0 top-0 w-full',
        isHeaderVisible && 'bg-base-100',
        isNarrowViewport
          ? isDropdownOpen
            ? 'fixed z-[55]'
            : 'fixed z-20'
          : isDropdownOpen
            ? 'absolute z-[55]'
            : 'absolute',
      )}
      style={{
        paddingTop: appService?.hasSafeAreaInset ? `${insets.top}px` : '0px',
      }}
    >
      {/*
        Hover trigger area. Mobile has no hover and toggles the bars by tapping
        the page (usePagination), so this must not take pointer events there —
        it used to be a fixed 44px tall, the same as the default page-header
        margin, so with the page header off (compact 16px margin) it covered the
        first line of text and swallowed long presses on it (#5429). Mirrors the
        footer's trigger. Its height now tracks the content top on every
        platform, so the strip can never reach past where the text starts and
        block a selection (#4977).
      */}
      <div
        role='none'
        tabIndex={-1}
        className={clsx(
          'absolute top-0 z-10 w-full',
          isMobile || pointerInDoc ? 'pointer-events-none' : 'pointer-events-auto',
        )}
        style={{ height: `${triggerHeight}px` }}
        onClick={() => setHoveredBookKey(bookKey)}
        onMouseEnter={() => {
          if (!appService?.isMobile && Date.now() >= suppressHoverUntilRef.current) {
            setHoveredBookKey(bookKey);
          }
        }}
        onTouchStart={() => !appService?.isMobile && setHoveredBookKey(bookKey)}
        // A pointer that crosses the strip straight into the book never enters
        // the header, so the header's own mouseleave never comes (#6999).
        onMouseLeave={(e) => {
          if (!appService?.isMobile && isMouseOutsideHeader(e.clientX, e.clientY)) {
            setHoveredBookKey('');
          }
        }}
      />
      <div
        className={clsx(
          'bg-base-100 absolute left-0 right-0 top-0 z-10',
          appService?.hasRoundedWindow &&
            (uiRtl ? 'rounded-window-top-left' : 'rounded-window-top-right'),
          isHeaderVisible ? 'visible' : 'hidden',
        )}
        style={{
          height: systemUIVisible ? `${Math.max(insets.top, statusBarHeight)}px` : '0px',
        }}
      />
      <div
        ref={headerRef}
        role='banner'
        aria-label={_('Header Bar')}
        className={clsx(
          `header-bar bg-base-100 absolute top-0 flex h-11 w-full items-center`,
          // The desktop wrapper has no z-index, so at z-10 the open menu ties
          // with the page chrome rendered later (the footer's tap strip) and
          // loses where they overlap (#7966).
          // Sit above FoliateViewer loading spinner (z-[5]) and below Toast (z-[60]).
          isDropdownOpen ? 'z-[45]' : 'z-20',
          'not-eink:border-base-content/10 not-eink:border-b shadow-xs eink:border-b eink:border-base-content transition-[opacity,margin-top,transform] duration-250 ease-out',
          // The traffic lights sit on the left: the header's start, or its end
          // in an RTL UI.
          trafficLightInHeader && !uiRtl ? 'pl-20' : isSideBarVisible ? 'ps-4' : 'ps-4 sm:ps-1.5',
          trafficLightInHeader && uiRtl ? 'pl-20' : 'pe-4',
          appService?.hasRoundedWindow &&
            (uiRtl ? 'rounded-window-top-left' : 'rounded-window-top-right'),
          !isSideBarVisible &&
            appService?.hasRoundedWindow &&
            (uiRtl ? 'rounded-window-top-right' : 'rounded-window-top-left'),
          isHoveredAnim && 'hover-bar-anim',
          isHeaderVisible
            ? 'pointer-events-auto visible translate-y-0 opacity-100'
            : 'pointer-events-none -translate-y-2 opacity-0',
          isDropdownOpen && 'header-bar-pinned',
        )}
        style={{
          marginTop: systemUIVisible
            ? `${Math.max(insets.top, statusBarHeight)}px`
            : `${insets.top}px`,
          // iPhone Duo's status-bar strip reports as a large left/right inset
          // (#6307); clear it without losing the header's own ps-4/pr-4 padding.
          ...getHorizontalInsetStyle(insets, isIPhoneDuo, 16),
        }}
        onFocus={() =>
          !appService?.isMobile && !isWindowFocusRestore() && setHoveredBookKey(bookKey)
        }
        onMouseLeave={(e) => {
          if (!appService?.isMobile && isMouseOutsideHeader(e.clientX, e.clientY)) {
            setHoveredBookKey('');
          }
        }}
      >
        <div className='header-tools-start bg-base-100 sidebar-bookmark-toggler z-20 flex h-full min-w-0 items-center gap-x-4 pe-2 max-[350px]:gap-x-2'>
          {/* h-full so this scroller spans the whole bar: `overflow-x-auto`
              also clips vertically, and shrink-wrapped to the 32px icons it
              cut the buttons' touch halos back down to 32px (#5401). */}
          {/* no-scrollbar: the overlay scrollbar of `overflow-x-auto` owns a
              hit-test strip at the scroller's bottom edge on Android, which
              cut the touch halos short of the 44px target (#5401) —
              `scrollbar-width: none` alone does not remove that strip.
              px-1.5 reserves the 6px each 44px halo extends past its 32px
              button, so the halos do not create a draggable scroll range. */}
          <div className='no-scrollbar flex h-full min-w-0 items-center gap-x-4 overflow-x-auto px-1.5 max-[350px]:gap-x-2'>
            {/* Tablets keep the toggle top-left in every orientation, where
                it sits on desktop, so it is not mistaken for Go to Library
                (#7292). Phones are hidden by `sm:`; iPhone Duo keeps the
                phone bars, whose TOC tab opens this sidebar (#5634). */}
            {!isSideBarVisible && !(forceMobileLayout && isIPhoneDuo) && (
              <div className='hidden sm:flex'>
                <SidebarToggler bookKey={bookKey} />
              </div>
            )}
            <button
              title={_('Go to Library')}
              aria-label={_('Go to Library')}
              className='btn btn-ghost touch-target flex h-8 min-h-8 w-8 p-0 transition-transform duration-150 active:scale-95'
              onClick={onGoToLibrary}
            >
              <Books size={iconSize18} weight='regular' />
            </button>
            <BookmarkToggler bookKey={bookKey} />
            {!bookData?.isFixedLayout && (
              <>
                <Button
                  icon={
                    <ArrowsVertical
                      size={iconSize18}
                      className={clsx(isScrolledMode && 'text-primary')}
                    />
                  }
                  label={_('Scrolled Mode')}
                  className={clsx(isScrolledMode && 'bg-base-300/50')}
                  onClick={handleToggleScrolledMode}
                />
                <Button
                  icon={
                    <TextAlignLeft
                      size={iconSize18}
                      weight={isReflowActive ? 'duotone' : 'regular'}
                      className={clsx(isReflowActive && 'text-primary')}
                    />
                  }
                  label={_('Sense-Group Reflow')}
                  className={clsx(isReflowActive && 'bg-base-300/50')}
                  onClick={() => {
                    setHoveredBookKey('');
                    setIsReflowSheetOpen(true);
                  }}
                />
              </>
            )}
            <Button
              icon={
                autoScrollEnabled ? (
                  <PauseCircle size={iconSize18} weight='duotone' className='text-primary' />
                ) : (
                  <PlayCircle size={iconSize18} weight='regular' />
                )
              }
              label={_('Auto Scroll')}
              className={clsx(autoScrollEnabled && 'bg-base-300/50')}
              disabled={!!bookData?.isFixedLayout && !isScrolledMode}
              onClick={handleToggleAutoScroll}
            />
          </div>
          {enableAnnotationQuickActions && (
            <Dropdown
              label={
                annotationQuickAction
                  ? _('Disable Quick Action')
                  : _('Enable Quick Action on Selection')
              }
              className='exclude-title-bar-mousedown dropdown-bottom dropdown-center'
              menuClassName='relative!'
              buttonClassName={clsx(
                'btn btn-ghost h-8 min-h-8 w-8 p-0',
                viewSettings?.annotationQuickAction && 'bg-base-300/50',
              )}
              toggleButton={
                annotationQuickAction === 'highlight' || annotationQuickAction === null ? (
                  <HighlighterIcon
                    size={iconSize18}
                    tipColor={annotationQuickAction === null ? '#8F8F8F' : highlightHexColor}
                    tipStyle={{
                      opacity: annotationQuickAction === null ? 0.5 : 0.8,
                      mixBlendMode: isDarkMode ? 'screen' : 'multiply',
                    }}
                  />
                ) : (
                  <AnnotationToolQuickActionIcon size={iconSize18} />
                )
              }
              onToggle={handleToggleDropdown}
            >
              <QuickActionMenu
                bookKey={bookKey}
                selectedAction={viewSettings.annotationQuickAction}
                onActionSelect={handleAnnotationQuickActionSelect}
              />
            </Dropdown>
          )}
        </div>

        <div
          role='contentinfo'
          aria-label={_('Title') + ' - ' + bookTitle}
          className={clsx(
            'header-title z-15 bg-base-100 pointer-events-none hidden flex-1 items-center justify-center sm:flex',
            !windowButtonVisible && 'absolute inset-0',
            isHeaderCompact && 'hidden!',
          )}
          {...getBookDataAttributes(bookTitle, bookData?.book?.metadata)}
        >
          <div
            aria-hidden='true'
            className={clsx(
              'line-clamp-1 text-center text-xs font-semibold',
              !windowButtonVisible && 'max-w-[50%]',
            )}
          >
            {bookTitle}
          </div>
        </div>

        <div className='header-tools-end bg-base-100 z-20 ms-auto flex h-full min-w-max items-center gap-x-2 ps-2 sm:gap-x-3 max-[350px]:gap-x-1'>
          {/* Desktop 1-tap Appearance Quick Popover (Aa) */}
          <div className='hidden sm:flex'>
            <Dropdown
              label={_('Font & Appearance')}
              containerClassName='h-8'
              className='exclude-title-bar-mousedown dropdown-bottom dropdown-end'
              buttonClassName='btn btn-ghost h-8 min-h-8 w-8 p-0 mt-0 transition-transform duration-150 active:scale-95'
              toggleButton={<TextAa size={iconSize18} />}
              onToggle={handleToggleDropdown}
            >
              <div className='flex w-56 flex-col gap-3 p-1.5 font-sans'>
                <div className='flex items-center justify-between'>
                  <span className='text-base-content/70 text-xs font-semibold'>
                    {_('Font Size')}
                  </span>
                  <div className='flex items-center gap-1'>
                    <button
                      type='button'
                      aria-label={_('Decrease font size')}
                      className='btn btn-ghost btn-xs border-base-content/15 h-7 min-h-7 w-7 rounded-full border p-0 active:scale-95'
                      onClick={() => {
                        const cur = viewSettings?.defaultFontSize ?? 16;
                        void saveViewSettings(
                          envConfig,
                          bookKey,
                          'defaultFontSize',
                          Math.max(10, cur - 1),
                        );
                      }}
                    >
                      <Minus size={13} />
                    </button>
                    <span className='min-w-[2.5rem] text-center text-xs font-medium tabular-nums'>
                      {viewSettings?.defaultFontSize ?? 16}
                    </span>
                    <button
                      type='button'
                      aria-label={_('Increase font size')}
                      className='btn btn-ghost btn-xs border-base-content/15 h-7 min-h-7 w-7 rounded-full border p-0 active:scale-95'
                      onClick={() => {
                        const cur = viewSettings?.defaultFontSize ?? 16;
                        void saveViewSettings(
                          envConfig,
                          bookKey,
                          'defaultFontSize',
                          Math.min(48, cur + 1),
                        );
                      }}
                    >
                      <Plus size={13} />
                    </button>
                  </div>
                </div>
                <div className='flex items-center justify-between'>
                  <span className='text-base-content/70 text-xs font-semibold'>
                    {_('Line Height')}
                  </span>
                  <div className='flex items-center gap-1'>
                    <button
                      type='button'
                      aria-label={_('Decrease line height')}
                      className='btn btn-ghost btn-xs border-base-content/15 h-7 min-h-7 w-7 rounded-full border p-0 active:scale-95'
                      onClick={() => {
                        const cur = viewSettings?.lineHeight ?? 1.6;
                        const next = Math.max(1.0, Math.round((cur - 0.1) * 10) / 10);
                        void saveViewSettings(envConfig, bookKey, 'lineHeight', next);
                      }}
                    >
                      <Minus size={13} />
                    </button>
                    <span className='min-w-[2.5rem] text-center text-xs font-medium tabular-nums'>
                      {(viewSettings?.lineHeight ?? 1.6).toFixed(1)}
                    </span>
                    <button
                      type='button'
                      aria-label={_('Increase line height')}
                      className='btn btn-ghost btn-xs border-base-content/15 h-7 min-h-7 w-7 rounded-full border p-0 active:scale-95'
                      onClick={() => {
                        const cur = viewSettings?.lineHeight ?? 1.6;
                        const next = Math.min(3.0, Math.round((cur + 0.1) * 10) / 10);
                        void saveViewSettings(envConfig, bookKey, 'lineHeight', next);
                      }}
                    >
                      <Plus size={13} />
                    </button>
                  </div>
                </div>
                <div className='flex items-center justify-between gap-1.5 pt-0.5'>
                  {[
                    { name: 'default', bg: '#FAF7F0', fg: '#1F1B18', label: 'Paper' },
                    { name: 'sepia', bg: '#F1E8D0', fg: '#5B4636', label: 'Sepia' },
                    { name: 'grass', bg: '#D7DBBD', fg: '#232C16', label: 'Grass' },
                    { name: 'nord', bg: '#2E3440', fg: '#D8DEE9', label: 'Nord' },
                    { name: 'oled', bg: '#000000', fg: '#D2CFC7', label: 'OLED' },
                  ].map((sw) => (
                    <button
                      key={sw.name}
                      type='button'
                      title={_(sw.label)}
                      aria-label={_(sw.label)}
                      onClick={() => {
                        setThemeColor(sw.name);
                        if (sw.name === 'oled' || sw.name === 'nord') setThemeMode('dark');
                      }}
                      className='border-base-content/20 h-7 flex-1 rounded-lg border text-[10px] font-medium transition-transform active:scale-95'
                      style={{ backgroundColor: sw.bg, color: sw.fg }}
                    >
                      Aa
                    </button>
                  ))}
                </div>
              </div>
            </Dropdown>
          </div>
          {/* 1-tap Light / Dark toggle */}
          <button
            type='button'
            title={isDarkMode ? _('Light Mode') : _('Dark Mode')}
            aria-label={isDarkMode ? _('Light Mode') : _('Dark Mode')}
            data-testid='header-theme-mode-toggle'
            className='btn btn-ghost hidden h-8 min-h-8 w-8 p-0 transition-transform duration-150 active:scale-95 sm:flex'
            onClick={() => setThemeMode(isDarkMode ? 'light' : 'dark')}
          >
            {isDarkMode ? <Sun size={iconSize18} /> : <Moon size={iconSize18} />}
          </button>
          <TranslationToggler bookKey={bookKey} />
          <NotebookToggler bookKey={bookKey} />
          <Dropdown
            label={_('View Options')}
            containerClassName='h-8'
            className='exclude-title-bar-mousedown dropdown-bottom dropdown-end'
            buttonClassName='btn btn-ghost h-8 min-h-8 w-8 p-0 mt-0 transition-transform duration-150 active:scale-95'
            toggleButton={<SlidersHorizontal size={iconSize18} />}
            onToggle={handleToggleDropdown}
          >
            <ViewMenu
              bookKey={bookKey}
              onShowMetaHashDialog={() => setIsMetaHashDialogOpen(true)}
            />
          </Dropdown>
          {isMetaHashDialogOpen && (
            <ModalPortal showOverlay={false}>
              <SyncInfoDialog
                isOpen={isMetaHashDialogOpen}
                bookKey={bookKey}
                metadata={bookData?.bookDoc?.metadata ?? bookData?.book?.metadata}
                storedMetaHash={bookData?.book?.metaHash}
                nativeLastSyncedAt={nativeLastSyncedAt}
                onClose={() => setIsMetaHashDialogOpen(false)}
              />
            </ModalPortal>
          )}
          <SenseGroupQuickSheet
            isOpen={isReflowSheetOpen}
            bookKey={bookKey}
            onClose={() => setIsReflowSheetOpen(false)}
          />
          <WindowButtons
            className='window-buttons flex items-center'
            headerRef={headerRef}
            showMinimize={
              (bookKeys.length === 1 || bookKeys[bookKeys.length - 1] === bookKey) &&
              windowButtonVisible
            }
            showMaximize={
              (bookKeys.length === 1 || bookKeys[bookKeys.length - 1] === bookKey) &&
              windowButtonVisible
            }
            closeButtonLabel={_('Close Book')}
            onClose={() => {
              setHoveredBookKey(null);
              onCloseBook(bookKey);
            }}
          />
        </div>
      </div>
    </div>
  );
};

// Memoized: its props hold still while pages turn, so a turn's re-render of the
// book cell skips the header and its buttons.
export default React.memo(HeaderBar);
