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

const INITIAL_SHOW_DURATION = 3500;
const HIDE_DELAY = 3000;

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
// percentage, pause/resume, and exit. Fades away while scrolling so the mode
// stays immersive; any mouse movement or pausing (tap on the page) brings it
// back. Same floating-pill chassis as ParagraphBar.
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
  const iconSize = useResponsiveSize(18);

  const [isBarVisible, setIsBarVisible] = useState(true);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isHoveredRef = useRef(false);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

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
    if (paused) {
      clearHideTimer();
      setIsBarVisible(true);
    } else {
      startHideTimer(INITIAL_SHOW_DURATION);
    }
    return clearHideTimer;
  }, [paused, startHideTimer, clearHideTimer]);

  useEffect(() => {
    let lastMoveTime = 0;
    const handleMouseMove = () => {
      const now = Date.now();
      if (now - lastMoveTime < 100) return;
      lastMoveTime = now;
      setIsBarVisible(true);
      startHideTimer();
    };
    window.addEventListener('mousemove', handleMouseMove, { passive: true });
    return () => window.removeEventListener('mousemove', handleMouseMove);
  }, [startHideTimer]);

  const isVisible = isBarVisible && hoveredBookKey !== bookKey;
  const bottomOffsetPx = Math.max(16, (appService?.hasSafeAreaInset ? gridInsets.bottom : 0) + 12);

  const buttonClass = clsx(
    'flex touch-manipulation items-center justify-center rounded-full p-1.5',
    'transition-all duration-200 ease-out',
    'not-eink:hover:bg-base-200 active:scale-90',
  );

  return (
    <>
      <div
        className={clsx(
          // `absolute` so the pill centers on the book's grid cell rather than
          // the viewport: with a pinned sidebar (or a split view) the reading
          // column is off the window center and the pill must stay under the
          // text it controls.
          'absolute left-1/2 z-50 max-w-[calc(100%-1rem)] -translate-x-1/2',
          'transition-[opacity,filter,transform] duration-200 ease-out',
          isVisible
            ? 'pointer-events-auto translate-y-0 scale-100 opacity-100 blur-0'
            : 'pointer-events-none translate-y-4 scale-90 opacity-0 blur-xs',
        )}
        style={{ bottom: `${bottomOffsetPx}px` }}
        onPointerEnter={(e) => {
          if (e.pointerType !== 'mouse') return;
          isHoveredRef.current = true;
          clearHideTimer();
          setIsBarVisible(true);
        }}
        onPointerLeave={(e) => {
          if (e.pointerType !== 'mouse') return;
          isHoveredRef.current = false;
          startHideTimer();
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
            'text-base-content flex items-center gap-1 rounded-full px-3 py-1.5 max-[360px]:gap-0.5 max-[360px]:px-2',
            'not-eink:bg-base-300 eink-bordered',
            'not-eink:border-base-content/10 not-eink:border',
            'shadow-xs backdrop-blur-md',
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

          <div className='flex min-w-[3.5rem] items-center justify-center max-[360px]:min-w-[2.75rem]'>
            <span className='text-sm font-medium tabular-nums'>{speed}%</span>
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

          <div className='bg-base-content/10 mx-1 h-4 w-px' />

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
              <div className='bg-base-content/10 mx-1 h-4 w-px' />
              <button
                type='button'
                onClick={() => {
                  bumpInteraction();
                  onCycleSleepTimer();
                }}
                className={clsx(
                  buttonClass,
                  'gap-1 px-2',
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

          <div className='bg-base-content/10 mx-1 h-4 w-px' />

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

      {!isVisible && hoveredBookKey !== bookKey && remainingSleepSeconds !== null && (
        <button
          type='button'
          data-autoscroll-sleep-badge='true'
          onPointerDown={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            triggerHaptic('light', appService?.hasHaptics);
            bumpInteraction();
          }}
          style={{ bottom: `${bottomOffsetPx}px` }}
          className={clsx(
            'text-base-content/90 not-eink:bg-base-300/85 not-eink:border-base-content/10 not-eink:border eink-bordered',
            'absolute right-4 z-50 flex touch-manipulation items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium shadow-xs backdrop-blur-md active:scale-95',
          )}
          title={_('Sleep Timer')}
          aria-label={_('Sleep Timer')}
        >
          <MdBedtime size={14} className='text-primary' />
          <span className='tabular-nums'>{formatCountdown(remainingSleepSeconds)}</span>
        </button>
      )}
    </>
  );
};

export default AutoScrollControl;
