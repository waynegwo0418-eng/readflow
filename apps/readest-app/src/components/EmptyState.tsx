'use client';

import clsx from 'clsx';
import React from 'react';

interface EmptyStateProps {
  icon: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
  compact?: boolean;
  className?: string;
  testId?: string;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon,
  title,
  description,
  action,
  compact = false,
  className,
  testId,
}) => {
  return (
    <div
      data-testid={testId}
      className={clsx(
        'flex flex-col items-center justify-center text-center',
        compact ? 'px-4 py-8' : 'px-6 py-12',
        className,
      )}
    >
      <div
        aria-hidden='true'
        className={clsx(
          'bg-primary/10 text-primary ring-primary/15 flex items-center justify-center rounded-2xl ring-1',
          'eink:border-base-content eink:border eink:bg-transparent eink:ring-0',
          compact ? 'h-11 w-11' : 'h-14 w-14',
        )}
      >
        {icon}
      </div>
      <p
        className={clsx(
          'text-base-content font-semibold tracking-tight',
          compact ? 'mt-3 text-sm' : 'mt-4 text-base',
        )}
      >
        {title}
      </p>
      {description && (
        <p
          className={clsx(
            'text-base-content/60 max-w-xs leading-relaxed',
            compact ? 'mt-1 text-xs' : 'mt-1.5 text-sm',
          )}
        >
          {description}
        </p>
      )}
      {action && <div className={compact ? 'mt-3.5' : 'mt-5'}>{action}</div>}
    </div>
  );
};

interface LoadingSkeletonProps {
  rows?: number;
  variant?: 'cards' | 'rows' | 'panel';
  label?: string;
  className?: string;
}

export const LoadingSkeleton: React.FC<LoadingSkeletonProps> = ({
  rows = 3,
  variant = 'rows',
  label = 'Loading',
  className,
}) => {
  if (variant === 'panel') {
    return (
      <div role='status' aria-label={label} className={clsx('flex flex-col gap-4 py-2', className)}>
        <div className='rf-shimmer bg-base-200/80 h-28 w-full rounded-2xl' />
        <div className='grid grid-cols-2 gap-3'>
          <div className='rf-shimmer bg-base-200/80 h-20 rounded-2xl' />
          <div className='rf-shimmer bg-base-200/80 h-20 rounded-2xl' />
        </div>
        <div className='rf-shimmer bg-base-200/80 h-40 w-full rounded-2xl' />
      </div>
    );
  }

  if (variant === 'cards') {
    return (
      <div role='status' aria-label={label} className={clsx('flex flex-col gap-3', className)}>
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className='rf-card flex flex-col gap-2.5 rounded-2xl p-4' aria-hidden='true'>
            <div className='rf-shimmer bg-base-200/80 h-3.5 w-3/4 rounded-md' />
            <div className='rf-shimmer bg-base-200/80 h-3.5 w-full rounded-md' />
            <div className='rf-shimmer bg-base-200/80 h-3 w-1/3 rounded-md' />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div role='status' aria-label={label} className={clsx('flex flex-col gap-2.5 py-2', className)}>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className='flex items-center gap-3 px-1' aria-hidden='true'>
          <div className='rf-shimmer bg-base-200/80 h-9 w-9 shrink-0 rounded-xl' />
          <div className='flex flex-1 flex-col gap-1.5'>
            <div className='rf-shimmer bg-base-200/80 h-3.5 w-2/3 rounded-md' />
            <div className='rf-shimmer bg-base-200/80 h-3 w-1/3 rounded-md' />
          </div>
        </div>
      ))}
    </div>
  );
};

export default EmptyState;
