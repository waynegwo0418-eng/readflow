'use client';

import clsx from 'clsx';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Minus, Moon, Pause, Play, Plus, X } from '@/components/icons';
import { Insets } from '@/types/misc';
import { useEnv } from '@/context/EnvContext';
import { useReaderStore } from '@/store/readerStore';
import { useResponsiveSize } from '@/hooks/useResponsiveSize';
import { useTranslation } from '@/hooks/useTranslation';
import { MAX_AUTO_SCROLL_SPEED, MIN_AUTO_SCROLL_SPEED } from '@/services/constants';

const INITIAL_SHOW_DURATION = 3000;
const HIDE_DELAY = 2000;

interface AutoScrollControlProps {
  bookKey: string;
  paused: boolean;
  speed: number;
  sleepTimerMinutes?: number | null;
  sleepDeadline?: number | null;
  remainingSleepSeconds?: number | null;
  onCycleSleepTimer?: () => void;
  onTogglePause: () => void;
  onAdjustSpeed: (dir: 1 | -1) => void;
  onStop: () => void;
  gridInsets: Insets;
}

function formatCountdown(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

const SleepCountdown: React.FC<{ deadline: number; visible: boolean }> = ({
  deadline,
  visible,
}) => {
  const [secs, setSecs] = useState(() => Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
  useEffect(() => {
    setSecs(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
    if (!visible) return;
    const id = setInterval(() => {
      setSecs(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
    }, 1000);
    return () => clearInterval(id);
  }, [deadline, visible]);
  return <span className='text-xs font-medium tabular-nums'>{formatCountdown(secs)}</span>;
};

// The Auto Scroll session pill (#4998): speed −/+ around the current
// percentage, pause/resume, and exit. Fades away while scrolling so the mode
// stays immersive; any mouse movement or pausing (tap on the page) brings it
// back. Same floating-pill chassis as ParagraphBar.
const AutoScrollControl: React.FC<AutoScrollControlProps> = ({
  bookKey,
  paused,
  speed,
  sleepTimerMinutes = null,
  sleepDeadline = null,
  remainingSleepSeconds = null,
  onCycleSleepTimer,
  onTogglePause,
  onAdjustSpeed,
  onStop,
  gridInsets,
}) => {
  const _ = useTranslation();
  const { appService } = useEnv();
  const isMobile = !!(appService?.isMobileApp || appService?.isMobile);
  const { hoveredBookKey, bottomBarTab, viewStates } = useReaderStore();
  const isTtsActive = !!viewStates?.[bookKey]?.ttsEnabled;
  const isMobilePanelOpen = isMobile && hoveredBookKey === bookKey && !!bottomBarTab;
  const iconSize = useResponsiveSize(18);
  const effectiveIconSize = isMobile ? 18 : iconSize;

  const [isBarVisible, setIsBarVisible] = useState(true);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isHoveredRef = useRef(false);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const prevSpeedRef = useRef(speed);

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const startHideTimer = useCallback(
    (delay: number = HIDE_DELAY) => {
      clearHideTimer();
      hideTimerRef.current = setTimeout(() => {
        if (!isHoveredRef.current && !pausedRef.current) {
          setIsBarVisible(false);
        }
      }, delay);
    },
    [clearHideTimer],
  );

  useEffect(() => {
    if (paused) {
      clearHideTimer();
      setIsBarVisible(true);
    } else {
      startHideTimer(INITIAL_SHOW_DURATION);
    }
    return clearHideTimer;
  }, [paused, startHideTimer, clearHideTimer]);

  useEffect(() => {
    if (prevSpeedRef.current === speed) return;
    prevSpeedRef.current = speed;
    if (!isMobile && !pausedRef.current) {
      setIsBarVisible(true);
      startHideTimer();
    }
  }, [speed, isMobile, startHideTimer]);

  // Keep sleep timer & exit reachable whenever reader chrome is visible on mobile,
  // and tuck away when an expanded mobile footer panel (Font/Color/Progress) is open
  // so the pill never covers sliders.
  const isVisible =
    !isMobilePanelOpen && (isBarVisible || (isMobile && hoveredBookKey === bookKey));
  const isDesktopFooterShown = !isMobile && hoveredBookKey === bookKey;
  const bottomClass = isTtsActive
    ? isMobile && hoveredBookKey === bookKey
      ? 'bottom-36'
      : 'bottom-32'
    : isMobile && hoveredBookKey === bookKey
      ? 'bottom-20'
      : isDesktopFooterShown
        ? 'bottom-16'
        : 'bottom-11';

  // Publish active bottom overlay height so Toast floats cleanly above the pill.
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    if (!isVisible) {
      root.style.removeProperty('--reader-bottom-overlay-inset');
      return;
    }
    const insetPx = isTtsActive
      ? isMobile && hoveredBookKey === bookKey
        ? 196
        : 178
      : isMobile && hoveredBookKey === bookKey
        ? 124
        : isDesktopFooterShown
          ? 112
          : 92;
    root.style.setProperty('--reader-bottom-overlay-inset', `${insetPx}px`);
    return () => {
      root.style.removeProperty('--reader-bottom-overlay-inset');
    };
  }, [isVisible, isTtsActive, isMobile, hoveredBookKey, isDesktopFooterShown]);

  const buttonClass = clsx(
    'touch-target flex min-h-9 min-w-9 shrink-0 items-center justify-center rounded-full p-1.5',
    'transition-all duration-150 ease-out',
    'not-eink:hover:bg-base-200 active:scale-90',
  );

  return (
    <>
      {!isMobile && !isVisible && hoveredBookKey !== bookKey && (
        <div
          aria-hidden='true'
          className={clsx(
            'pointer-events-auto absolute left-1/2 z-[34] h-10 w-44 -translate-x-1/2',
            isTtsActive ? 'bottom-24' : 'bottom-2',
          )}
          onMouseEnter={() => {
            setIsBarVisible(true);
            startHideTimer();
          }}
        />
      )}
      <div
        className={clsx(
          // `absolute` so the pill centers on the book's grid cell rather than
          // the viewport: with a pinned sidebar (or a split view) the reading
          // column is off the window center and the pill must stay under the
          // text it controls. Keep z-[35] below TTSMiniPlayer (z-40) and
          // unpinned SideBar/Notebook (z-[45]).
          'absolute left-1/2 z-[35] max-w-[calc(100%-1rem)] -translate-x-1/2',
          bottomClass,
          'transition-[opacity,transform] duration-200 ease-out',
          isVisible
            ? 'pointer-events-auto translate-y-0 scale-100 opacity-100'
            : 'pointer-events-none translate-y-4 scale-95 opacity-0',
        )}
        style={{
          paddingBottom: appService?.hasSafeAreaInset ? `${gridInsets.bottom * 0.33}px` : 0,
        }}
        onPointerDown={
          isMobile
            ? () => {
                if (!pausedRef.current) startHideTimer();
              }
            : undefined
        }
        onTouchStart={
          isMobile
            ? () => {
                if (!pausedRef.current) startHideTimer();
              }
            : undefined
        }
        onMouseEnter={
          isMobile
            ? undefined
            : () => {
                isHoveredRef.current = true;
                clearHideTimer();
                setIsBarVisible(true);
              }
        }
        onMouseLeave={
          isMobile
            ? undefined
            : () => {
                isHoveredRef.current = false;
                startHideTimer();
              }
        }
      >
        <div
          data-autoscroll-pill='true'
          className={clsx(
            'text-base-content flex items-center gap-0.5 rounded-full px-2 py-1 sm:gap-1 sm:px-3 sm:py-1.5',
            'not-eink:bg-[var(--surface-elevated)] not-eink:border not-eink:border-[var(--border-subtle)] not-eink:shadow-lg eink-bordered eink:bg-base-100',
          )}
        >
          <button
            onClick={() => onAdjustSpeed(-1)}
            disabled={speed <= MIN_AUTO_SCROLL_SPEED}
            className={clsx(buttonClass, speed <= MIN_AUTO_SCROLL_SPEED && 'opacity-30')}
            title={_('Slower')}
            aria-label={_('Slower')}
          >
            <Minus size={effectiveIconSize} className='shrink-0' />
          </button>

          <div className='flex min-w-[2.75rem] shrink-0 items-center justify-center sm:min-w-[3.5rem]'>
            <span className='whitespace-nowrap text-xs font-medium tabular-nums sm:text-sm'>
              {speed}%
            </span>
          </div>

          <button
            onClick={() => onAdjustSpeed(1)}
            disabled={speed >= MAX_AUTO_SCROLL_SPEED}
            className={clsx(buttonClass, speed >= MAX_AUTO_SCROLL_SPEED && 'opacity-30')}
            title={_('Faster')}
            aria-label={_('Faster')}
          >
            <Plus size={effectiveIconSize} className='shrink-0' />
          </button>

          <div className='bg-base-content/10 mx-0.5 h-4 w-px shrink-0 sm:mx-1' />

          <button
            onClick={onTogglePause}
            className={buttonClass}
            title={paused ? _('Play') : _('Pause')}
            aria-label={paused ? _('Play') : _('Pause')}
          >
            {paused ? (
              <Play size={effectiveIconSize} weight='duotone' className='shrink-0' />
            ) : (
              <Pause size={effectiveIconSize} weight='duotone' className='shrink-0' />
            )}
          </button>

          {onCycleSleepTimer && (
            <>
              <div className='bg-base-content/10 mx-0.5 h-4 w-px shrink-0 sm:mx-1' />
              <button
                onClick={onCycleSleepTimer}
                className={clsx(
                  buttonClass,
                  'gap-1 whitespace-nowrap px-2',
                  sleepTimerMinutes ? 'text-primary' : 'text-base-content/80',
                )}
                title={
                  sleepTimerMinutes
                    ? _('Sleep timer: {{minutes}} min', { minutes: sleepTimerMinutes })
                    : _('Sleep Timer')
                }
                aria-label={_('Sleep Timer')}
              >
                <Moon
                  size={effectiveIconSize}
                  weight={sleepTimerMinutes ? 'duotone' : 'regular'}
                  className='shrink-0'
                />
                {sleepDeadline !== null ? (
                  <SleepCountdown deadline={sleepDeadline} visible={isVisible} />
                ) : (
                  remainingSleepSeconds !== null && (
                    <span className='text-xs font-medium tabular-nums'>
                      {formatCountdown(remainingSleepSeconds)}
                    </span>
                  )
                )}
              </button>
            </>
          )}

          <div className='bg-base-content/10 mx-0.5 h-4 w-px shrink-0 sm:mx-1' />

          <button
            onClick={onStop}
            className={buttonClass}
            title={_('Exit Auto Scroll')}
            aria-label={_('Exit Auto Scroll')}
          >
            <X size={effectiveIconSize} className='shrink-0' />
          </button>
        </div>
      </div>
    </>
  );
};

export default AutoScrollControl;
