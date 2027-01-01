import clsx from 'clsx';
import React from 'react';
import { Info, Warning, WarningCircle } from '@/components/icons';
import { useTranslation } from '@/hooks/useTranslation';
import { useKeyDownActions } from '@/hooks/useKeyDownActions';

const Alert: React.FC<{
  title: string;
  message?: string;
  variant?: 'info' | 'warning' | 'danger';
  onCancel: () => void;
  onConfirm: () => void | Promise<void>;
  children?: React.ReactNode;
  confirmLabel?: string;
  confirmButtonClassName?: string;
}> = ({
  title,
  message,
  variant = 'info',
  onCancel,
  onConfirm,
  children,
  confirmLabel,
  confirmButtonClassName = 'btn-warning',
}) => {
  const _ = useTranslation();
  const [isProcessing, setIsProcessing] = React.useState(false);
  const divRef = useKeyDownActions({ onCancel, onConfirm });

  const icon =
    variant === 'danger' ? (
      <WarningCircle size={22} weight='duotone' className='text-error eink:text-base-content' />
    ) : variant === 'warning' ? (
      <Warning
        size={22}
        weight='duotone'
        className='text-amber-600 theme-dark:text-amber-400 eink:text-base-content'
      />
    ) : (
      <Info size={22} weight='duotone' className='text-primary eink:text-base-content' />
    );

  const handleConfirm = async () => {
    if (isProcessing) return;
    setIsProcessing(true);
    try {
      await onConfirm();
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className='z-[130] flex w-full justify-center px-4'>
      <div
        ref={divRef}
        role='alert'
        className={clsx(
          'rf-popup-enter flex flex-col gap-3',
          'not-eink:rf-surface-glass not-eink:bg-[var(--surface-elevated)] eink:bg-base-100 rounded-2xl border border-[var(--border-subtle)] eink:border-base-content p-5 shadow-[var(--shadow-float)]',
          'w-full max-w-md sm:max-w-lg md:max-w-xl',
        )}
      >
        <div className='labels flex items-start gap-3'>
          <span className='flex h-5 shrink-0 items-center'>{icon}</span>
          <div className='flex min-w-0 flex-col gap-1'>
            <h3 className='text-start text-sm font-semibold'>{title}</h3>
            {message && <div className='text-base-content/75 text-start text-sm'>{message}</div>}
          </div>
        </div>
        {children}
        <div className='buttons flex items-center justify-end gap-2'>
          <button
            type='button'
            className='btn btn-sm btn-ghost rounded-full px-4'
            onClick={onCancel}
          >
            {_('Cancel')}
          </button>
          <button
            type='button'
            disabled={isProcessing}
            className={clsx('btn btn-sm rounded-full px-5', confirmButtonClassName)}
            onClick={() => void handleConfirm()}
          >
            {isProcessing && <span className='loading loading-spinner loading-xs' />}
            {confirmLabel ?? _('Confirm')}
          </button>
        </div>
      </div>
    </div>
  );
};

export default Alert;
