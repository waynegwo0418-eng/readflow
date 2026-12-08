import { useSettingsStore } from '@/store/settingsStore';

export interface HeroRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export interface BookHeroTransitionState {
  bookHash: string;
  title?: string;
  coverUrl: string | null;
  rect: HeroRect;
  borderRadius: string;
  phase: 'expanding' | 'fading';
}

type Listener = (state: BookHeroTransitionState | null) => void;

let currentState: BookHeroTransitionState | null = null;
const listeners = new Set<Listener>();
let autoClearTimer: ReturnType<typeof setTimeout> | null = null;
let fadeTimer: ReturnType<typeof setTimeout> | null = null;

const emit = () => {
  for (const listener of listeners) {
    listener(currentState);
  }
};

const clearTimers = () => {
  if (autoClearTimer) {
    clearTimeout(autoClearTimer);
    autoClearTimer = null;
  }
  if (fadeTimer) {
    clearTimeout(fadeTimer);
    fadeTimer = null;
  }
};

export function clearBookHeroTransition(): void {
  clearTimers();
  if (!currentState) return;
  currentState = null;
  emit();
}

export function subscribeBookHeroTransition(listener: Listener): () => void {
  listeners.add(listener);
  listener(currentState);
  return () => {
    listeners.delete(listener);
  };
}

export function captureElementCoverRect(
  sourceEl: HTMLElement | null | undefined,
): { rect: HeroRect; coverUrl: string | null; borderRadius: string } | null {
  if (!sourceEl || typeof window === 'undefined') return null;
  const img = sourceEl.querySelector<HTMLImageElement>('img');
  const target = img && img.getBoundingClientRect().width >= 16 ? img : sourceEl;
  const box = target.getBoundingClientRect();
  if (box.width < 12 || box.height < 12) return null;

  const coverUrl = img ? img.currentSrc || img.src || null : null;
  const computed = window.getComputedStyle(target);
  const borderRadius = computed.borderRadius || '8px';

  return {
    rect: {
      top: box.top,
      left: box.left,
      width: box.width,
      height: box.height,
    },
    coverUrl,
    borderRadius,
  };
}

export function startBookHeroTransition(params: {
  bookHash: string;
  title?: string;
  sourceEl?: HTMLElement | null;
  skipForNewWindow?: boolean;
}): void {
  if (typeof window === 'undefined' || params.skipForNewWindow) return;

  const settings = useSettingsStore.getState?.()?.settings;
  if (settings?.bookOpenHeroTransition === false) return;
  if (settings?.globalViewSettings?.isEink) return;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

  const captured = captureElementCoverRect(params.sourceEl);
  if (!captured) return;

  clearTimers();
  currentState = {
    bookHash: params.bookHash,
    title: params.title,
    coverUrl: captured.coverUrl,
    rect: captured.rect,
    borderRadius: captured.borderRadius,
    phase: 'expanding',
  };
  emit();

  // Safety guarantee: never allow overlay to outlive 560ms even if navigation fails.
  autoClearTimer = setTimeout(() => {
    clearBookHeroTransition();
  }, 560);
}

export function markBookHeroReaderMounted(): void {
  if (!currentState || currentState.phase === 'fading') return;
  if (fadeTimer) return;
  fadeTimer = setTimeout(() => {
    fadeTimer = null;
    if (!currentState) return;
    currentState = { ...currentState, phase: 'fading' };
    emit();
    autoClearTimer = setTimeout(() => {
      clearBookHeroTransition();
    }, 220);
  }, 140);
}
