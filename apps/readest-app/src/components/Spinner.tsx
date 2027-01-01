import clsx from 'clsx';
import React from 'react';
import { useThemeStore } from '@/store/themeStore';
import { useTranslation } from '@/hooks/useTranslation';

const Spinner: React.FC<{
  loading: boolean;
  className?: string;
}> = ({ loading, className }) => {
  const _ = useTranslation();
  const { safeAreaInsets, systemUIVisible, statusBarHeight } = useThemeStore();
  if (!loading) return null;

  return (
    <div
      className={clsx(
        'pointer-events-none absolute left-1/2 top-4 -translate-x-1/2 transform text-center',
      )}
      style={{
        paddingTop: `${Math.max(safeAreaInsets?.top || 0, systemUIVisible ? statusBarHeight : 0) + 64}px`,
      }}
      role='status'
    >
      <div
        className={clsx(
          'inline-flex items-center justify-center rounded-full border border-[var(--border-subtle)] px-4 py-2',
          'not-eink:rf-surface-glass not-eink:bg-[var(--surface-elevated)] eink:bg-base-100 eink:border-base-content not-eink:shadow-sm',
        )}
      >
        <span
          className={clsx(
            'loading loading-md text-primary eink:text-base-content not-eink:loading-dots eink:loading-spinner',
            className,
          )}
        ></span>
      </div>
      <span className='sr-only'>{_('Loading...')}</span>
    </div>
  );
};

export default Spinner;
