import { type RefObject, useEffect } from 'react';
import Lenis from 'lenis';
import { useEnv } from '@/context/EnvContext';

export const shouldEnableDesktopSmoothScroll = (isMobileApp?: boolean): boolean => {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  if (isMobileApp) return false;
  if (document.documentElement.dataset['eink'] === 'true') return false;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return false;
  if (!window.matchMedia?.('(pointer: fine)').matches) return false;
  return true;
};

export const useDesktopSmoothScroll = (
  containerRef: RefObject<HTMLElement | null>,
  enabled = true,
): void => {
  const { appService } = useEnv();

  useEffect(() => {
    const wrapper = containerRef.current;
    if (!enabled || !wrapper || !shouldEnableDesktopSmoothScroll(appService?.isMobileApp)) {
      return;
    }
    const content = wrapper.firstElementChild as HTMLElement | null;
    if (!content) return;

    const lenis = new Lenis({
      wrapper,
      content,
      smoothWheel: true,
      syncTouch: false,
      lerp: 0.12,
      wheelMultiplier: 0.95,
      autoRaf: true,
    });

    return () => {
      lenis.destroy();
    };
  }, [containerRef, enabled, appService?.isMobileApp]);
};
