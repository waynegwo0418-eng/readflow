import clsx from 'clsx';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle, Info, Warning, X, XCircle } from '@/components/icons';
import { useTranslation } from '@/hooks/useTranslation';
import { useThemeStore } from '@/store/themeStore';
import { eventDispatcher } from '@/utils/event';
import { getHorizontalInsetStyle } from '@/utils/insets';

export type ToastType = 'info' | 'success' | 'warning' | 'error';

interface ToastItem {
  id: number;
  message: string;
  type: ToastType;
  timeout: number;
  className: string;
  replaceKey?: string;
  callback: (() => void) | null;
  action: { label: string; onAction: () => void } | null;
}

const TOP_BAR_HEIGHT = 44;
const TOAST_GAP = 16;
const TOAST_EDGE_GAP = 16;
const TOAST_SM_BREAKPOINT = 640;
const MAX_QUEUE_LENGTH = 3;
const DEFAULT_TOAST_TIMEOUT = 2000;
const ACTION_TOAST_TIMEOUT = 4500;
const EXIT_DURATION_MS = 220;

export const Toast = () => {
  const _ = useTranslation();
  const { safeAreaInsets, systemUIVisible, statusBarHeight, isIPhoneDuo } = useThemeStore();
  const [active, setActive] = useState<ToastItem | null>(null);
  const [isVisible, setIsVisible] = useState(false);
  const [isSmViewport, setIsSmViewport] = useState(
    () => typeof window !== 'undefined' && window.innerWidth >= TOAST_SM_BREAKPOINT,
  );
  const queueRef = useRef<ToastItem[]>([]);
  const activeRef = useRef<ToastItem | null>(null);
  const nextIdRef = useRef(1);
  const showTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dismissTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const callbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touchStartYRef = useRef<number | null>(null);

  const iconMap = {
    info: <Info size={18} weight='duotone' className='text-primary eink:text-base-content' />,
    success: (
      <CheckCircle
        size={18}
        weight='duotone'
        className='text-emerald-600 theme-dark:text-emerald-400 eink:text-base-content'
      />
    ),
    warning: (
      <Warning
        size={18}
        weight='duotone'
        className='text-amber-600 theme-dark:text-amber-400 eink:text-base-content'
      />
    ),
    error: <XCircle size={18} weight='duotone' className='text-error eink:text-base-content' />,
  };

  const clearTimers = () => {
    if (showTimerRef.current) clearTimeout(showTimerRef.current);
    if (dismissTimerRef.current) clearTimeout(dismissTimerRef.current);
    if (clearTimerRef.current) clearTimeout(clearTimerRef.current);
    if (callbackTimerRef.current) clearTimeout(callbackTimerRef.current);
    showTimerRef.current = null;
    dismissTimerRef.current = null;
    clearTimerRef.current = null;
    callbackTimerRef.current = null;
  };

  const advanceQueue = useCallback(() => {
    const next = queueRef.current.shift() ?? null;
    activeRef.current = next;
    setActive(next);
    if (!next) {
      setIsVisible(false);
      return;
    }
    showTimerRef.current = setTimeout(() => {
      setIsVisible(true);
      showTimerRef.current = null;
    }, 0);
    if (next.callback) {
      callbackTimerRef.current = setTimeout(() => {
        next.callback?.();
        callbackTimerRef.current = null;
      }, next.timeout);
    }
    dismissTimerRef.current = setTimeout(() => {
      setIsVisible(false);
      dismissTimerRef.current = null;
      clearTimerRef.current = setTimeout(() => {
        clearTimerRef.current = null;
        advanceQueue();
      }, EXIT_DURATION_MS);
    }, next.timeout);
  }, []);

  const handleDismiss = useCallback(() => {
    setIsVisible(false);
    if (dismissTimerRef.current) clearTimeout(dismissTimerRef.current);
    if (clearTimerRef.current) clearTimeout(clearTimerRef.current);
    dismissTimerRef.current = null;
    clearTimerRef.current = setTimeout(() => {
      clearTimerRef.current = null;
      advanceQueue();
    }, EXIT_DURATION_MS);
  }, [advanceQueue]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mql = window.matchMedia(`(min-width: ${TOAST_SM_BREAKPOINT}px)`);
    const sync = () => setIsSmViewport(mql.matches);
    sync();
    mql.addEventListener?.('change', sync);
    return () => mql.removeEventListener?.('change', sync);
  }, []);

  useEffect(() => {
    const handleShowToast = (event: CustomEvent) => {
      const {
        message,
        type = 'info',
        timeout,
        className = '',
        replaceKey,
        callback = null,
        actionLabel,
        onAction,
      } = event.detail ?? {};
      if (typeof message !== 'string' || !message) return;

      const action =
        typeof actionLabel === 'string' && typeof onAction === 'function'
          ? { label: actionLabel, onAction }
          : null;
      const defaultTimeout = action ? ACTION_TOAST_TIMEOUT : DEFAULT_TOAST_TIMEOUT;
      const nextItem: ToastItem = {
        id: nextIdRef.current++,
        message,
        type,
        timeout: typeof timeout === 'number' && timeout > 0 ? timeout : defaultTimeout,
        className,
        replaceKey: typeof replaceKey === 'string' && replaceKey ? replaceKey : undefined,
        callback: typeof callback === 'function' ? callback : null,
        action,
      };

      // Replace an active toast with the same key in place (e.g. rapid sleep-timer cycling).
      if (nextItem.replaceKey) {
        queueRef.current = queueRef.current.filter(
          (item) => item.replaceKey !== nextItem.replaceKey,
        );
        if (activeRef.current?.replaceKey === nextItem.replaceKey) {
          clearTimers();
          activeRef.current = nextItem;
          setActive(nextItem);
          setIsVisible(true);
          if (nextItem.callback) {
            callbackTimerRef.current = setTimeout(() => {
              nextItem.callback?.();
              callbackTimerRef.current = null;
            }, nextItem.timeout);
          }
          dismissTimerRef.current = setTimeout(() => {
            setIsVisible(false);
            dismissTimerRef.current = null;
            clearTimerRef.current = setTimeout(() => {
              clearTimerRef.current = null;
              advanceQueue();
            }, EXIT_DURATION_MS);
          }, nextItem.timeout);
          return;
        }
      }

      // Deduplicate identical consecutive messages.
      const last = queueRef.current[queueRef.current.length - 1] ?? activeRef.current;
      if (last && last.message === nextItem.message && last.type === nextItem.type) {
        return;
      }

      if (!activeRef.current) {
        clearTimers();
        queueRef.current = [nextItem];
        advanceQueue();
      } else {
        queueRef.current.push(nextItem);
        if (queueRef.current.length > MAX_QUEUE_LENGTH) {
          queueRef.current.shift();
        }
      }
    };

    eventDispatcher.on('toast', handleShowToast);
    return () => {
      eventDispatcher.off('toast', handleShowToast);
      clearTimers();
      queueRef.current = [];
      activeRef.current = null;
    };
  }, [advanceQueue]);

  if (!active) return null;

  const isTopAnchored = active.type === 'error' || active.type === 'warning';
  const lines = active.message.split('\n');

  return (
    <div
      role='status'
      aria-live='polite'
      data-capture-invalidating-overlay='true'
      className='pointer-events-none fixed inset-x-4 z-[130] flex justify-center sm:inset-x-auto sm:end-4'
      style={{
        top: isTopAnchored
          ? `${Math.max(safeAreaInsets?.top || 0, systemUIVisible ? statusBarHeight : 0) + TOP_BAR_HEIGHT + TOAST_GAP}px`
          : undefined,
        bottom: !isTopAnchored
          ? `calc(${safeAreaInsets?.bottom || 0}px + var(--reader-bottom-overlay-inset, calc(var(--rf-bottom-bar-height, 0px) + var(--now-playing-inset, 0px))) + 0.75rem)`
          : undefined,
        insetInlineEnd:
          isSmViewport && isIPhoneDuo
            ? getHorizontalInsetStyle(safeAreaInsets, isIPhoneDuo, TOAST_EDGE_GAP).paddingRight
            : undefined,
      }}
    >
      <div
        onTouchStart={(e) => {
          touchStartYRef.current = e.touches[0]?.clientY ?? null;
        }}
        onTouchEnd={(e) => {
          if (touchStartYRef.current === null) return;
          const dy =
            (e.changedTouches[0]?.clientY ?? touchStartYRef.current) - touchStartYRef.current;
          touchStartYRef.current = null;
          if ((isTopAnchored && dy < -24) || (!isTopAnchored && dy > 24)) {
            handleDismiss();
          }
        }}
        className={clsx(
          'alert pointer-events-auto flex min-h-0 max-w-[min(calc(100vw-2rem),26rem)] items-center gap-2.5 rounded-2xl border px-4 py-3',
          'not-eink:rf-surface-glass not-eink:bg-[var(--surface-elevated)]! not-eink:border-[var(--border-subtle)] not-eink:shadow-[var(--shadow-float)] text-base-content',
          'not-eink:transition-all not-eink:duration-200 not-eink:ease-out motion-reduce:transition-none',
          'eink:bg-base-100 eink:border-base-content eink:shadow-none',
          isVisible
            ? 'translate-y-0 opacity-100'
            : isTopAnchored
              ? '-translate-y-2 opacity-0'
              : 'translate-y-2 opacity-0',
        )}
      >
        <div className='shrink-0'>{iconMap[active.type]}</div>

        <span
          className={clsx(
            'max-h-[40vh] flex-1 overflow-y-auto font-sans text-sm font-medium leading-snug',
            'whitespace-normal break-words sm:max-w-80',
            active.className,
          )}
        >
          {lines.map((line, idx) => (
            <React.Fragment key={idx}>
              {line || <>&nbsp;</>}
              {idx < lines.length - 1 && <br />}
            </React.Fragment>
          ))}
        </span>

        {active.action && (
          <button
            type='button'
            onClick={() => {
              const fn = active.action!.onAction;
              handleDismiss();
              fn();
            }}
            className='bg-primary/12 text-primary hover:bg-primary/20 shrink-0 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors active:scale-95'
          >
            {active.action.label}
          </button>
        )}

        {(active.action || active.type === 'error' || active.type === 'warning') && (
          <button
            type='button'
            onClick={handleDismiss}
            className='text-base-content/55 hover:bg-base-200 hover:text-base-content shrink-0 rounded-lg p-1 transition-colors'
            aria-label={_('Dismiss')}
          >
            <X size={14} weight='bold' />
          </button>
        )}
      </div>
    </div>
  );
};
