'use client';

import React, { useEffect, useState } from 'react';
import {
  type BookHeroTransitionState,
  subscribeBookHeroTransition,
} from '@/utils/bookOpenTransition';

const BookOpenHeroOverlay: React.FC = () => {
  const [transition, setTransition] = useState<BookHeroTransitionState | null>(null);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    return subscribeBookHeroTransition((next) => {
      setTransition(next);
      if (!next) {
        setExpanded(false);
        return;
      }
      if (next.phase === 'expanding') {
        setExpanded(false);
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            setExpanded(true);
          });
        });
      }
    });
  }, []);

  if (!transition || typeof window === 'undefined') return null;

  const { rect, coverUrl, title, borderRadius, phase } = transition;
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  const aspect = rect.width / Math.max(rect.height, 1);
  const maxW = vw * 0.72;
  const maxH = vh * 0.76;
  const targetH = Math.min(maxH, maxW / Math.max(aspect, 0.4));
  const scale = Math.max(1.25, Math.min(3.4, targetH / Math.max(rect.height, 1)));
  const dx = vw / 2 - (rect.left + rect.width / 2);
  const dy = vh / 2 - (rect.top + rect.height / 2);

  const isFading = phase === 'fading';

  return (
    <div
      aria-hidden='true'
      data-testid='book-open-hero-overlay'
      className='pointer-events-none fixed inset-0 z-[9999] overflow-hidden'
    >
      <div
        className='bg-base-100 absolute inset-0 transition-opacity duration-200 ease-out'
        style={{ opacity: isFading ? 0 : expanded ? 0.92 : 0 }}
      />
      <div
        className='bg-base-200 absolute overflow-hidden shadow-2xl will-change-transform'
        style={{
          top: `${rect.top}px`,
          left: `${rect.left}px`,
          width: `${rect.width}px`,
          height: `${rect.height}px`,
          borderRadius: expanded ? '14px' : borderRadius,
          opacity: isFading ? 0 : 1,
          transform: expanded
            ? `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) scale(${scale.toFixed(3)})`
            : 'translate3d(0, 0, 0) scale(1)',
          transition:
            'transform 280ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms ease-out, border-radius 280ms ease-out',
        }}
      >
        {coverUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={coverUrl} alt='' className='h-full w-full object-cover' />
        ) : (
          <div className='bg-base-200 text-base-content/75 flex h-full w-full items-center justify-center p-2 text-center text-xs font-semibold'>
            <span className='line-clamp-3'>{title ?? ''}</span>
          </div>
        )}
      </div>
    </div>
  );
};

export default BookOpenHeroOverlay;
