'use client';

import clsx from 'clsx';
import React, { ReactNode, useEffect, useRef } from 'react';
import { Drawer } from 'vaul';
import { hapticTap } from '@/utils/haptics';
import { X } from '@/components/icons';
import { useEnv } from '@/context/EnvContext';
import { useDeviceControlStore } from '@/store/deviceStore';
import { useThemeStore } from '@/store/themeStore';
import { useTranslation } from '@/hooks/useTranslation';
import { eventDispatcher } from '@/utils/event';

export interface BottomSheetProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  description?: string;
  children: ReactNode;
  snapPoints?: (number | string)[];
  dismissible?: boolean;
  showHandle?: boolean;
  className?: string;
  contentClassName?: string;
}

export const BottomSheet: React.FC<BottomSheetProps> = ({
  isOpen,
  onClose,
  title,
  description,
  children,
  snapPoints,
  dismissible = true,
  showHandle = true,
  className,
  contentClassName,
}) => {
  const _ = useTranslation();
  const { appService } = useEnv();
  const safeAreaInsets = useThemeStore((s) => s.safeAreaInsets);
  const { acquireBackKeyInterception, releaseBackKeyInterception } = useDeviceControlStore();
  const onCloseRef = useRef(onClose);
  const dismissibleRef = useRef(dismissible);
  onCloseRef.current = onClose;
  dismissibleRef.current = dismissible;

  useEffect(() => {
    if (!isOpen || !appService?.isAndroidApp) return;
    acquireBackKeyInterception();
    const handleBackKey = (event: CustomEvent) => {
      if (event.detail?.keyName === 'Back') {
        if (dismissibleRef.current) {
          onCloseRef.current();
        }
        return true;
      }
      return false;
    };
    eventDispatcher.onSync('native-key-down', handleBackKey);
    return () => {
      releaseBackKeyInterception();
      eventDispatcher.offSync('native-key-down', handleBackKey);
    };
  }, [isOpen, appService?.isAndroidApp, acquireBackKeyInterception, releaseBackKeyInterception]);

  const handleOpenChange = (open: boolean, fromButton = false) => {
    if (!open && dismissible) {
      // Only buzz on gesture/backdrop swipe-dismiss, not clicking the X close button.
      if (!fromButton && appService?.hasHaptics) {
        hapticTap(appService.hasHaptics);
      }
      onClose();
    }
  };

  return (
    <Drawer.Root
      open={isOpen}
      onOpenChange={handleOpenChange}
      dismissible={dismissible}
      snapPoints={snapPoints}
      shouldScaleBackground={false}
    >
      <Drawer.Portal>
        <Drawer.Overlay className='eink:bg-black/60 eink:backdrop-blur-none fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px]' />
        <Drawer.Content
          aria-describedby={description ? undefined : undefined}
          className={clsx(
            'bg-base-100 text-base-content fixed inset-x-0 bottom-0 z-50 flex max-h-[92dvh] flex-col rounded-t-2xl border-t border-[var(--border-subtle)] shadow-[var(--shadow-float)] outline-none',
            'eink:border-base-content eink:rounded-none eink:border-t-2 eink:shadow-none',
            className,
          )}
          style={{
            paddingBottom: appService?.hasSafeAreaInset
              ? `${Math.max(safeAreaInsets?.bottom ?? 0, 12)}px`
              : '12px',
          }}
        >
          {showHandle && (
            <div className='flex w-full shrink-0 justify-center pb-1 pt-2.5'>
              <Drawer.Handle className='bg-base-content/25! h-1.5! w-10! rounded-full!' />
            </div>
          )}

          {title ? (
            <div className='border-base-content/8 flex shrink-0 items-center justify-between border-b px-5 pb-3 pt-1'>
              <div>
                <Drawer.Title className='text-base font-bold leading-tight'>{title}</Drawer.Title>
                {description && (
                  <Drawer.Description className='text-base-content/60 mt-0.5 text-xs'>
                    {description}
                  </Drawer.Description>
                )}
              </div>
              {dismissible && (
                <button
                  type='button'
                  aria-label={_('Close')}
                  onClick={() => handleOpenChange(false, true)}
                  className='btn btn-ghost btn-circle btn-sm text-base-content/70 hover:text-base-content'
                >
                  <X size={18} />
                </button>
              )}
            </div>
          ) : (
            <>
              <Drawer.Title className='sr-only'>{_('Dialog')}</Drawer.Title>
              {description && (
                <Drawer.Description className='sr-only'>{description}</Drawer.Description>
              )}
            </>
          )}

          <div className={clsx('min-h-0 flex-1 overflow-y-auto px-5 pb-2 pt-3', contentClassName)}>
            {children}
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
};

export default BottomSheet;
