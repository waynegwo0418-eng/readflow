import { create } from 'zustand';

export interface HeroRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface BookHeroTransition {
  bookHash: string;
  title: string;
  coverUrl: string | null;
  rect: HeroRect;
  phase: 'expanding' | 'revealing';
  direction?: 'open' | 'close';
  startedAt: number;
}

interface BookTransitionState {
  active: BookHeroTransition | null;
  startHeroTransition: (payload: {
    bookHash: string;
    title: string;
    coverUrl: string | null;
    rect: HeroRect;
    direction?: 'open' | 'close';
  }) => void;
  markReaderReady: (bookHash?: string) => void;
  cancelHeroTransition: () => void;
}

const SAFETY_CLEAR_MS = 1500;
const REVEAL_DURATION_MS = 260;

let safetyTimer: ReturnType<typeof setTimeout> | null = null;
let revealTimer: ReturnType<typeof setTimeout> | null = null;

const clearTimers = () => {
  if (safetyTimer) {
    clearTimeout(safetyTimer);
    safetyTimer = null;
  }
  if (revealTimer) {
    clearTimeout(revealTimer);
    revealTimer = null;
  }
};

const setHeroRootFlag = (enabled: boolean) => {
  if (typeof document === 'undefined') return;
  if (enabled) {
    document.documentElement.setAttribute('data-hero-transition', '1');
  } else {
    document.documentElement.removeAttribute('data-hero-transition');
  }
};

export const shouldSkipHeroTransition = (): boolean => {
  if (typeof window === 'undefined' || typeof document === 'undefined') return true;
  if (document.documentElement.dataset['eink'] === 'true') return true;
  return !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
};

export const captureBookCoverHero = (
  bookHash: string,
): { rect: HeroRect; coverUrl: string | null } | null => {
  if (typeof document === 'undefined' || typeof window === 'undefined') return null;
  const escaped =
    typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
      ? CSS.escape(bookHash)
      : bookHash.replace(/["\\]/g, '\\$&');
  const candidates = document.querySelectorAll<HTMLElement>(`[data-book-cover-hash="${escaped}"]`);
  const vw = window.innerWidth || 0;
  const vh = window.innerHeight || 0;
  for (const el of candidates) {
    if (el.offsetParent === null) continue;
    if (el.closest('[aria-hidden="true"]')) continue;
    const style = window.getComputedStyle(el);
    if (style.visibility === 'hidden' || style.display === 'none') continue;
    if (Number.parseFloat(style.opacity || '1') <= 0.05) continue;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    const intersects =
      r.right > 0 && r.bottom > 0 && (vw === 0 || r.left < vw) && (vh === 0 || r.top < vh);
    if (!intersects) continue;
    const img = el.querySelector('img');
    const coverUrl =
      img && img.complete && img.naturalWidth > 0 ? img.currentSrc || img.src || null : null;
    return {
      rect: {
        left: r.left,
        top: r.top,
        width: r.width,
        height: r.height,
      },
      coverUrl,
    };
  }
  return null;
};

export const useBookTransitionStore = create<BookTransitionState>((set, get) => ({
  active: null,
  startHeroTransition: (payload) => {
    clearTimers();
    if (shouldSkipHeroTransition()) {
      setHeroRootFlag(false);
      set({ active: null });
      return;
    }
    setHeroRootFlag(true);
    set({
      active: {
        ...payload,
        direction: payload.direction ?? 'open',
        phase: 'expanding',
        startedAt: Date.now(),
      },
    });
    safetyTimer = setTimeout(() => {
      safetyTimer = null;
      setHeroRootFlag(false);
      set({ active: null });
    }, SAFETY_CLEAR_MS);
  },
  markReaderReady: (bookHash) => {
    const current = get().active;
    if (!current) return;
    if (bookHash && current.bookHash !== bookHash) return;
    if (current.phase === 'revealing') return;
    if (safetyTimer) {
      clearTimeout(safetyTimer);
      safetyTimer = null;
    }
    set({
      active: {
        ...current,
        phase: 'revealing',
      },
    });
    revealTimer = setTimeout(() => {
      revealTimer = null;
      setHeroRootFlag(false);
      set({ active: null });
    }, REVEAL_DURATION_MS);
  },
  cancelHeroTransition: () => {
    clearTimers();
    setHeroRootFlag(false);
    set({ active: null });
  },
}));
