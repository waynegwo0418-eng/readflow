'use client';

import clsx from 'clsx';
import { AnimatePresence, motion } from 'motion/react';
import React from 'react';
import { useBookTransitionStore } from '@/store/bookTransitionStore';

export const BookOpenTransitionOverlay: React.FC = () => {
  const active = useBookTransitionStore((s) => s.active);

  const vw = typeof window !== 'undefined' ? window.innerWidth || 390 : 390;
  const vh = typeof window !== 'undefined' ? window.innerHeight || 844 : 844;
  const targetWidth = Math.min(vw * 0.62, 340);
  const targetHeight = Math.min(vh * 0.72, targetWidth * 1.46);
  const targetLeft = (vw - targetWidth) / 2;
  const targetTop = (vh - targetHeight) / 2;

  const isClosing = active?.direction === 'close';
  const sourceScaleX =
    active && targetWidth > 0 ? Math.max(0.05, active.rect.width / targetWidth) : 1;
  const sourceScaleY =
    active && targetHeight > 0 ? Math.max(0.05, active.rect.height / targetHeight) : 1;
  const sourceX = active ? active.rect.left - targetLeft : 0;
  const sourceY = active ? active.rect.top - targetTop : 0;

  return (
    <AnimatePresence>
      {active && (
        <div
          key={`hero-${active.bookHash}-${active.startedAt}`}
          data-testid='book-hero-transition-overlay'
          data-phase={active.phase}
          aria-hidden='true'
          className={clsx(
            'fixed inset-0 z-[120] overflow-hidden',
            (active.phase === 'revealing' || isClosing) && 'pointer-events-none',
          )}
        >
          <motion.div
            className='bg-base-100 absolute inset-0 will-change-[opacity]'
            initial={{ opacity: isClosing ? 0.5 : 0 }}
            animate={{ opacity: active.phase === 'revealing' || isClosing ? 0 : 0.96 }}
            exit={{ opacity: 0 }}
            transition={{
              duration: active.phase === 'revealing' ? 0.22 : 0.18,
              ease: [0.22, 1, 0.36, 1],
            }}
          />
          <motion.div
            className='fixed overflow-hidden rounded-[14px] shadow-2xl will-change-[transform,opacity]'
            style={{
              left: targetLeft,
              top: targetTop,
              width: targetWidth,
              height: targetHeight,
              transformOrigin: 'top left',
            }}
            initial={
              isClosing
                ? { x: 0, y: 0, scaleX: 1, scaleY: 1, opacity: 0.95 }
                : { x: sourceX, y: sourceY, scaleX: sourceScaleX, scaleY: sourceScaleY, opacity: 1 }
            }
            animate={
              isClosing
                ? { x: sourceX, y: sourceY, scaleX: sourceScaleX, scaleY: sourceScaleY, opacity: 0 }
                : active.phase === 'revealing'
                  ? { x: 0, y: 0, scaleX: 1.04, scaleY: 1.04, opacity: 0 }
                  : { x: 0, y: 0, scaleX: 1, scaleY: 1, opacity: 1 }
            }
            exit={{ opacity: 0 }}
            transition={
              active.phase === 'revealing' || isClosing
                ? { duration: 0.22, ease: [0.22, 1, 0.36, 1] }
                : { type: 'spring', stiffness: 320, damping: 32, mass: 0.9 }
            }
          >
            {active.coverUrl ? (
              <img
                src={active.coverUrl}
                alt=''
                draggable={false}
                className='h-full w-full object-cover'
              />
            ) : (
              <div className='bg-base-200 text-base-content flex h-full w-full items-center justify-center border border-[var(--border-subtle)] p-4 text-center font-serif text-base font-semibold'>
                <span className='line-clamp-4' dir='auto'>
                  {active.title}
                </span>
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};

export default BookOpenTransitionOverlay;
