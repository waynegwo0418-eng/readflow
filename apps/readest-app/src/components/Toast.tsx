import clsx from 'clsx';
import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle, Info, Warning, X, XCircle } from '@/components/icons';
import { useThemeStore } from '@/store/themeStore';
import { eventDispatcher } from '@/utils/event';
import { getHorizontalInsetStyle } from '@/utils/insets';

export type ToastType = 'info' | 'success' | 'warning' | 'error';

// The top bar a `toast-top` toast has to clear, plus the gap daisyUI 4 drew as
// `.toast` padding. daisyUI 5 moved that padding into the insets, which the
// `top` below overrides, so the toast carries the gap itself.
const TOP_BAR_HEIGHT = 44;
const TOAST_GAP = 16;
// daisyUI's `.toast-end` gap (`inset-inline-end: 1rem`), which the inline
// `right` below re-applies on top of the safe-area inset.
const TOAST_EDGE_GAP = 16;
// `sm:toast-end` is only active from Tailwind's `sm` breakpoint.
const TOAST_SM_BREAKPOINT = 640;

export const Toast = () => {
  const { safeAreaInsets, isIPhoneDuo } = useThemeStore();
  const [toastMessage, setToastMessage] = useState('');
  const [toastType, setToastType] = useState<ToastType>('info');
  const [toastTimeout, setToastTimeout] = useState(5000);
  const [toastId, setToastId] = useState(0);
  const [toastAction, setToastAction] = useState<{ label: string; onAction: () => void } | null>(
    null,
  );
  const [messageClass, setMessageClass] = useState('');
  const [isVisible, setIsVisible] = useState(false);
  const [isSmViewport, setIsSmViewport] = useState(
    () => typeof window !== 'undefined' && window.innerWidth >= TOAST_SM_BREAKPOINT,
  );
  const toastDismissTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastClearTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastShowTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastCallbackTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  const toastClassMap = {
    info: 'toast-info toast-center toast-middle',
    success: 'toast-success toast-top sm:toast-end toast-center',
    warning: 'toast-warning toast-top sm:toast-end toast-center',
    error: 'toast-error toast-top sm:toast-end toast-center',
  };

  const alertClassMap = {
    info: 'rf-card text-base-content',
    success: 'alert-success not-eink:from-emerald-600 not-eink:to-teal-600',
    warning: 'alert-warning not-eink:from-amber-600 not-eink:to-orange-600',
    error: 'alert-error not-eink:from-rose-600 not-eink:to-red-600',
  };

  const iconMap = {
    info: <Info size={20} weight='duotone' className='text-primary' />,
    success: <CheckCircle size={20} weight='duotone' />,
    warning: <Warning size={20} weight='duotone' />,
    error: <XCircle size={20} weight='duotone' />,
  };

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mql = window.matchMedia(`(min-width: ${TOAST_SM_BREAKPOINT}px)`);
    const sync = () => setIsSmViewport(mql.matches);
    sync();
    mql.addEventListener?.('change', sync);
    return () => mql.removeEventListener?.('change', sync);
  }, []);

  useEffect(() => {
    if (toastShowTimer.current) clearTimeout(toastShowTimer.current);
    if (toastMessage) {
      toastShowTimer.current = setTimeout(() => {
        setIsVisible(true);
      }, 0);
    }
    return () => {
      if (toastShowTimer.current) {
        clearTimeout(toastShowTimer.current);
        toastShowTimer.current = null;
      }
    };
  }, [toastMessage, toastId]);

  useEffect(() => {
    if (toastDismissTimeout.current) clearTimeout(toastDismissTimeout.current);
    if (toastClearTimeout.current) {
      clearTimeout(toastClearTimeout.current);
      toastClearTimeout.current = null;
    }
    if (toastMessage) {
      const timeout = setTimeout(() => {
        setIsVisible(false);
        toastClearTimeout.current = setTimeout(() => {
          setToastMessage('');
          setToastAction(null);
          toastClearTimeout.current = null;
        }, 300);
      }, toastTimeout);
      toastDismissTimeout.current = timeout;
      return () => {
        clearTimeout(timeout);
        if (toastClearTimeout.current) {
          clearTimeout(toastClearTimeout.current);
          toastClearTimeout.current = null;
        }
      };
    }
    return;
  }, [toastMessage, toastTimeout, toastId]);

  const handleShowToast = async (event: CustomEvent) => {
    const {
      message,
      type = 'info',
      timeout,
      className = '',
      callback = null,
      actionLabel,
      onAction,
    } = event.detail;
    if (toastClearTimeout.current) {
      clearTimeout(toastClearTimeout.current);
      toastClearTimeout.current = null;
    }
    if (toastCallbackTimeout.current) {
      clearTimeout(toastCallbackTimeout.current);
      toastCallbackTimeout.current = null;
    }
    const nextTimeout = typeof timeout === 'number' && timeout > 0 ? timeout : 5000;
    setToastMessage(message);
    setToastType(type);
    setToastTimeout(nextTimeout);
    setToastAction(
      typeof actionLabel === 'string' && typeof onAction === 'function'
        ? { label: actionLabel, onAction }
        : null,
    );
    setToastId((prev) => prev + 1);
    if (callback && typeof callback === 'function') {
      toastCallbackTimeout.current = setTimeout(() => callback(), nextTimeout);
    }
    setMessageClass(className);
  };

  useEffect(() => {
    eventDispatcher.on('toast', handleShowToast);
    return () => {
      eventDispatcher.off('toast', handleShowToast);
      if (toastDismissTimeout.current) clearTimeout(toastDismissTimeout.current);
      if (toastClearTimeout.current) clearTimeout(toastClearTimeout.current);
      if (toastCallbackTimeout.current) clearTimeout(toastCallbackTimeout.current);
    };
  }, []);

  const handleDismiss = () => {
    setIsVisible(false);
    if (toastDismissTimeout.current) clearTimeout(toastDismissTimeout.current);
    if (toastClearTimeout.current) clearTimeout(toastClearTimeout.current);
    toastClearTimeout.current = setTimeout(() => {
      setToastMessage('');
      setToastAction(null);
      toastClearTimeout.current = null;
    }, 300);
  };

  return (
    toastMessage && (
      <div
        role='status'
        aria-live='polite'
        data-capture-invalidating-overlay='true'
        // Keep daisyUI's content-sized width, but retain the desktop cap
        // without allowing it to override the mobile viewport gutters.
        className={clsx(
          'toast z-[130] max-w-[min(var(--breakpoint-sm),calc(100vw-2rem))] transition-all duration-300',
          toastClassMap[toastType],
          isVisible ? 'scale-100 opacity-100' : 'scale-95 opacity-0',
        )}
        style={{
          top: toastClassMap[toastType].includes('toast-top')
            ? `${(safeAreaInsets?.top || 0) + TOP_BAR_HEIGHT + TOAST_GAP}px`
            : undefined,
          // Keep a trailing toast clear of a right-side status strip (iPhone
          // Duo, #6307). Below `sm` the toast is centered, so leave `right`
          // unset there or it fights `toast-center`.
          right:
            toastClassMap[toastType].includes('toast-end') && isSmViewport
              ? getHorizontalInsetStyle(safeAreaInsets, isIPhoneDuo, TOAST_EDGE_GAP).paddingRight
              : undefined,
        }}
      >
        <div
          className={clsx(
            'alert flex items-center gap-3 shadow-2xl backdrop-blur-xs',
            'min-h-0 rounded-2xl px-5 py-4',
            toastType !== 'info' && 'not-eink:bg-linear-to-r border-0 text-white',
            alertClassMap[toastType],
            'eink:bg-base-100 eink:border eink:border-base-content',
          )}
        >
          {/* Icon */}
          <div className='shrink-0'>{iconMap[toastType]}</div>

          {/* Message */}
          <span
            className={clsx(
              'max-h-[50vh] flex-1 overflow-y-auto',
              'font-sans text-base font-medium leading-snug sm:text-sm',
              toastType === 'info'
                ? 'max-w-[60vw] truncate sm:max-w-[80vw]'
                : 'min-w-[60vw] max-w-[80vw] whitespace-normal break-words sm:min-w-40 sm:max-w-80',
              messageClass,
            )}
          >
            {toastMessage.split('\n').map((line, idx) => (
              <React.Fragment key={idx}>
                {line || <>&nbsp;</>}
                {idx < toastMessage.split('\n').length - 1 && <br />}
              </React.Fragment>
            ))}
          </span>

          {/* Action button (e.g. Undo) */}
          {toastAction && (
            <button
              type='button'
              onClick={() => {
                const fn = toastAction.onAction;
                handleDismiss();
                fn();
              }}
              className={clsx(
                'shrink-0 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors',
                toastType === 'info'
                  ? 'bg-primary/10 text-primary hover:bg-primary/20'
                  : 'bg-white/20 text-white hover:bg-white/30',
              )}
            >
              {toastAction.label}
            </button>
          )}

          {/* Close button */}
          <button
            type='button'
            onClick={handleDismiss}
            className={clsx(
              'shrink-0 rounded-lg p-1 transition-colors',
              toastType === 'info'
                ? toastAction
                  ? 'hover:bg-base-300'
                  : 'hover:bg-base-300 hidden'
                : 'hover:bg-white/20 active:bg-white/30',
            )}
            aria-label='Dismiss'
          >
            <X size={16} weight='bold' />
          </button>
        </div>
      </div>
    )
  );
};
