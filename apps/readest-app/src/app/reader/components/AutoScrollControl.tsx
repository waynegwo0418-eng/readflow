'use client';

import clsx from 'clsx';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { MdAdd, MdBedtime, MdClose, MdPause, MdPlayArrow, MdRemove, MdTune } from 'react-icons/md';
import { Insets } from '@/types/misc';
import { useEnv } from '@/context/EnvContext';
import { useReaderStore } from '@/store/readerStore';
import { useResponsiveSize } from '@/hooks/useResponsiveSize';
import { useTranslation } from '@/hooks/useTranslation';
import { triggerHaptic } from '@/utils/haptics';
import { MAX_AUTO_SCROLL_SPEED, MIN_AUTO_SCROLL_SPEED } from '@/services/constants';

const INITIAL_SHOW_DURATION = 3000;
const HIDE_DELAY = 2000;

interface AutoScrollControlProps {
  bookKey: string;
  paused: boolean;
  speed: number;
  sleepTimerMinutes?: number | null;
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

// The Auto Scroll session pill (#4998): speed −/+ around the current
// percentage, pause/resume, sleep timer, and exit. Shows briefly (3s) when
// Auto Scroll starts and opens when paused; gently fades out 2s after
// interaction or mouse leave so it stays unobtrusive during reading.
const AutoScrollControl: React.FC<AutoScrollControlProps> = ({
  bookKey,
  paused,
  speed,
  sleepTimerMinutes = null,
  remainingSleepSeconds = null,
  onCycleSleepTimer,
  onTogglePause,
  onAdjustSpeed,
  onStop,
  gridInsets,
}) => {
  const _ = useTranslation();
  const { appService } = useEnv();
  const { hoveredBookKey, setHoveredBookKey } = useReaderStore();
  const iconSize = useResponsiveSize(15);
  const isMobile = !!(appService?.isMobile || appService?.isMobileApp);

  const [isBarVisible, setIsBarVisible] = useState(true);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isHoveredRef = useRef(false);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const wasPausedRef = useRef(paused);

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

  const bumpInteraction = useCallback(() => {
    setIsBarVisible(true);
    if (!pausedRef.current) {
      startHideTimer(HIDE_DELAY);
    }
  }, [startHideTimer]);

  useEffect(() => {
    const resumedFromPause = wasPausedRef.current && !paused;
    wasPausedRef.current = paused;
    if (paused) {
      clearHideTimer();
      setIsBarVisible(true);
    } else {
      startHideTimer(resumedFromPause ? HIDE_DELAY : INITIAL_SHOW_DURATION);
    }
    return clearHideTimer;
  }, [paused, startHideTimer, clearHideTimer]);

  const isVisible = isBarVisible && hoveredBookKey !== bookKey;
  const bottomOffsetPx = Math.max(16, (appService?.hasSafeAreaInset ? gridInsets.bottom : 0) + 12);

  const buttonClass = clsx(
    'flex touch-manipulation items-center justify-center rounded-full p-1',
    'transition-all duration-200 ease-out',
    'not-eink:hover:bg-base-300/70 active:scale-90',
  );

  return (
    <div
      className={clsx(
        // `absolute` so the pill centers on the book's grid cell rather than
        // the viewport: with a pinned sidebar (or a split view) the reading
        // column is off the window center and the pill must stay under the
        // text it controls.
        'absolute left-1/2 z-50 max-w-[calc(100%-1rem)] -translate-x-1/2',
        'transition-[opacity,transform] duration-300 ease-out',
        isVisible
          ? 'pointer-events-auto translate-y-0 scale-100 opacity-100'
          : 'pointer-events-none translate-y-2 scale-95 opacity-0',
      )}
      style={{ bottom: `${bottomOffsetPx}px` }}
      onPointerEnter={(e) => {
        if (e.pointerType !== 'mouse') return;
        if (!isBarVisible && !pausedRef.current) return;
        isHoveredRef.current = true;
        clearHideTimer();
        setIsBarVisible(true);
      }}
      onPointerLeave={(e) => {
        if (e.pointerType !== 'mouse') return;
        isHoveredRef.current = false;
        startHideTimer(HIDE_DELAY);
      }}
      onPointerDown={(e) => {
        e.stopPropagation();
        bumpInteraction();
      }}
      onTouchStart={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <div
        data-autoscroll-pill='true'
        className={clsx(
          'text-base-content/90 flex items-center gap-0.5 rounded-full px-2 py-1',
          'not-eink:bg-base-200/75 not-eink:hover:bg-base-200/92 eink-bordered',
          'not-eink:border-base-content/10 not-eink:border',
          'shadow-sm backdrop-blur-md transition-colors duration-200',
        )}
      >
        <button
          type='button'
          onClick={() => {
            bumpInteraction();
            onAdjustSpeed(-1);
          }}
          disabled={speed <= MIN_AUTO_SCROLL_SPEED}
          className={clsx(buttonClass, speed <= MIN_AUTO_SCROLL_SPEED && 'opacity-30')}
          title={_('Slower')}
          aria-label={_('Slower')}
        >
          <MdRemove size={iconSize} />
        </button>

        <div className='flex min-w-[2.6rem] items-center justify-center'>
          <span className='text-xs font-medium tabular-nums'>{speed}%</span>
        </div>

        <button
          type='button'
          onClick={() => {
            bumpInteraction();
            onAdjustSpeed(1);
          }}
          disabled={speed >= MAX_AUTO_SCROLL_SPEED}
          className={clsx(buttonClass, speed >= MAX_AUTO_SCROLL_SPEED && 'opacity-30')}
          title={_('Faster')}
          aria-label={_('Faster')}
        >
          <MdAdd size={iconSize} />
        </button>

        <div className='bg-base-content/10 mx-0.5 h-3.5 w-px' />

        <button
          type='button'
          onClick={() => {
            bumpInteraction();
            onTogglePause();
          }}
          className={buttonClass}
          title={paused ? _('Play') : _('Pause')}
          aria-label={paused ? _('Play') : _('Pause')}
        >
          {paused ? <MdPlayArrow size={iconSize} /> : <MdPause size={iconSize} />}
        </button>

        {onCycleSleepTimer && (
          <>
            <div className='bg-base-content/10 mx-0.5 h-3.5 w-px' />
            <button
              type='button'
              onClick={() => {
                bumpInteraction();
                onCycleSleepTimer();
              }}
              className={clsx(
                buttonClass,
                'gap-1 px-1.5',
                sleepTimerMinutes ? 'text-primary' : 'text-base-content/80',
              )}
              title={
                sleepTimerMinutes
                  ? _('Sleep timer: {{minutes}} min', { minutes: sleepTimerMinutes })
                  : _('Sleep Timer')
              }
              aria-label={_('Sleep Timer')}
            >
              <MdBedtime size={iconSize} />
              {remainingSleepSeconds !== null && (
                <span className='text-xs font-medium tabular-nums'>
                  {formatCountdown(remainingSleepSeconds)}
                </span>
              )}
            </button>
          </>
        )}

        <div className='bg-base-content/10 mx-0.5 h-3.5 w-px' />

        {isMobile && (
          <button
            type='button'
            onClick={() => {
              triggerHaptic('light', appService?.hasHaptics);
              setHoveredBookKey?.(bookKey);
            }}
            className={buttonClass}
            title={_('Show Toolbars')}
            aria-label={_('Show Toolbars')}
          >
            <MdTune size={iconSize} />
          </button>
        )}

        <button
          type='button'
          onClick={onStop}
          className={buttonClass}
          title={_('Exit Auto Scroll')}
          aria-label={_('Exit Auto Scroll')}
        >
          <MdClose size={iconSize} />
        </button>
      </div>
    </div>
  );
};

export default AutoScrollControl;
