// @vitest-environment happy-dom
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { createWheelGestureDetector } from '@/app/reader/utils/wheelGesture';
import {
  createTurnGestureIntent,
  shouldClaimTurnGesture,
} from '@/app/reader/utils/turnGestureArena';
import {
  dispatchTouchInterceptors,
  registerTouchInterceptor,
} from '@/app/reader/hooks/useTouchInterceptor';
import { eventDispatcher } from '@/utils/event';
import type { ViewSettings } from '@/types/book';
import type { FoliateView } from '@/types/view';

const BOOK_KEY = 'stage2-book';

const h = vi.hoisted(() => ({
  bookKey: 'stage2-book',
  viewSettings: { scrolled: true, autoScrollSpeed: 100, autoScrollRunning: false } as Record<
    string,
    unknown
  >,
  setAutoScrollEnabled: vi.fn(),
  setHoveredBookKey: vi.fn(),
  saveViewSettings: vi.fn(),
  applyPageTurnAttributes: vi.fn(),
}));

vi.mock('@/store/readerStore', () => {
  const state = {
    hoveredBookKey: null as string | null,
    viewStates: { [h.bookKey]: { inited: true, previewMode: false } },
    getViewSettings: () => h.viewSettings,
    getViewState: () => ({ inited: true, previewMode: false }),
    setAutoScrollEnabled: h.setAutoScrollEnabled,
    setHoveredBookKey: h.setHoveredBookKey,
  };
  const useReaderStore = (selector?: (s: typeof state) => unknown) =>
    selector ? selector(state) : state;
  useReaderStore.getState = () => ({ hoveredBookKey: null });
  return { useReaderStore };
});

vi.mock('@/context/EnvContext', () => ({
  useEnv: () => ({ envConfig: {}, appService: undefined }),
}));

vi.mock('@/hooks/useTranslation', () => ({
  useTranslation: () => (s: string) => s,
}));

vi.mock('@/helpers/settings', () => ({
  saveViewSettings: h.saveViewSettings,
}));

vi.mock('@/app/reader/hooks/useCapturedTurn', () => ({
  applyPageTurnAttributes: h.applyPageTurnAttributes,
}));

vi.mock('@/utils/style', () => ({
  getStyles: () => '',
}));

vi.mock('@/hooks/useDuoPose', () => ({
  getCurrentRendererLayout: () => ({ maxInlineSize: 720 }),
}));

import { useAutoScroll } from '@/app/reader/hooks/useAutoScroll';
import { applyScrolledModeChange } from '@/app/reader/utils/scrolledMode';

describe('Stage 2 scroll engine & gesture arbitration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.viewSettings = { scrolled: true, autoScrollSpeed: 100, autoScrollRunning: false };
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  test.each([
    1.25, 1.5,
  ])('desktop useAutoScroll tracks quantized scrollTop cleanly at %sx DPR', async (dpr) => {
    vi.useFakeTimers();
    let rawScrollTop = 0;
    const frames: FrameRequestCallback[] = [];
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      frames.push(cb);
      return frames.length;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
    Object.defineProperty(window, 'devicePixelRatio', { value: dpr, configurable: true });

    const renderer = {
      scrolled: true,
      scrollProp: 'scrollTop' as const,
      get containerPosition() {
        return rawScrollTop;
      },
      set containerPosition(v: number) {
        rawScrollTop = Math.round(v * dpr) / dpr;
      },
      atEnd: false,
      subpixelOffset: 0,
      toggleAttribute: vi.fn(),
      removeAttribute: vi.fn(),
      setAttribute: vi.fn(),
    };
    const viewRef = {
      current: {
        next: vi.fn(),
        prev: vi.fn(),
        renderer,
      },
    } as unknown as React.RefObject<FoliateView | null>;

    renderHook(() => useAutoScroll(BOOK_KEY, viewRef));
    await act(async () => {
      await eventDispatcher.dispatch('autoscroll-toggle', { bookKey: BOOK_KEY });
    });

    const visualPositions: number[] = [];
    for (let i = 1; i <= 24; i++) {
      now = i * 50;
      const cb = frames.shift();
      if (cb) {
        act(() => cb(now));
      }
      expect(renderer.subpixelOffset).toBeGreaterThanOrEqual(0);
      expect(renderer.subpixelOffset).toBeLessThanOrEqual(1);
      visualPositions.push(renderer.containerPosition + renderer.subpixelOffset);
    }

    for (let i = 1; i < visualPositions.length; i++) {
      expect(visualPositions[i]!).toBeGreaterThanOrEqual(visualPositions[i - 1]! - 1e-6);
    }
    expect(visualPositions.at(-1)!).toBeGreaterThan(visualPositions[0]!);
    expect(viewRef.current!.next).not.toHaveBeenCalled();
  });

  test('wheelGesture allows rapid discrete mouse ticks while suppressing momentum & native scroll', () => {
    const detector = createWheelGestureDetector({ threshold: 30, idleResetMs: 200 });

    // Discrete Windows pixel notches spaced 100ms apart
    expect(detector.feed({ deltaX: 0, deltaY: 120, deltaMode: 0, timeStamp: 0 })).not.toBeNull();
    expect(detector.feed({ deltaX: 0, deltaY: 120, deltaMode: 0, timeStamp: 100 })).not.toBeNull();
    expect(detector.feed({ deltaX: 0, deltaY: 120, deltaMode: 0, timeStamp: 200 })).not.toBeNull();

    // Discrete line-mode notches spaced 80ms apart
    detector.reset();
    expect(detector.feed({ deltaX: 0, deltaY: 3, deltaMode: 1, timeStamp: 0 })).not.toBeNull();
    expect(detector.feed({ deltaX: 0, deltaY: 3, deltaMode: 1, timeStamp: 80 })).not.toBeNull();

    // Trackpad momentum stream at 16ms intervals remains suppressed
    detector.reset();
    expect(detector.feed({ deltaX: 0, deltaY: 40, deltaMode: 0, timeStamp: 0 })).not.toBeNull();
    expect(detector.feed({ deltaX: 0, deltaY: 35, deltaMode: 0, timeStamp: 16 })).toBeNull();
    expect(detector.feed({ deltaX: 0, deltaY: 35, deltaMode: 0, timeStamp: 32 })).toBeNull();

    // Native scroll suppression is not bypassed by discrete wheel notches
    detector.suppress(1000);
    expect(detector.feed({ deltaX: 0, deltaY: 120, deltaMode: 0, timeStamp: 1100 })).toBeNull();
  });

  test('shouldClaimTurnGesture edgeFastPath rejects 2px wobble and claims >=6px', () => {
    const intent = createTurnGestureIntent(1, false, 0);
    expect(shouldClaimTurnGesture(intent, { deltaX: 2, deltaY: 0, deltaT: 16 }, 24)).toBe(false);
    expect(shouldClaimTurnGesture(intent, { deltaX: 6, deltaY: 0, deltaT: 32 }, 24)).toBe(true);
  });

  test('dispatchTouchInterceptors notifies lower-priority interceptors with cancel on consumption', () => {
    const phasesHigh: string[] = [];
    const phasesLow: string[] = [];
    const offHigh = registerTouchInterceptor(
      'stage2-high',
      (_bk, detail) => {
        phasesHigh.push(detail.phase);
        return detail.phase === 'end';
      },
      10,
    );
    const offLow = registerTouchInterceptor(
      'stage2-low',
      (_bk, detail) => {
        phasesLow.push(detail.phase);
        return false;
      },
      1,
    );
    try {
      const base = {
        touch: { screenX: 100, screenY: 100 },
        touchStart: { screenX: 50, screenY: 100 },
        deltaX: 50,
        deltaY: 0,
        deltaT: 80,
      };
      expect(dispatchTouchInterceptors(BOOK_KEY, { ...base, phase: 'end' })).toBe(true);
      expect(phasesHigh).toEqual(['end']);
      expect(phasesLow).toEqual(['cancel']);

      phasesHigh.length = 0;
      phasesLow.length = 0;
      dispatchTouchInterceptors(BOOK_KEY, { ...base, phase: 'cancel' });
      expect(phasesHigh).toEqual(['cancel']);
      expect(phasesLow).toEqual(['cancel']);
    } finally {
      offHigh();
      offLow();
    }
  });

  test('iframeEventHandlers edge rapid double-tap emits two single-clicks and skips stale longHold', async () => {
    vi.resetModules();
    vi.useFakeTimers();
    const postSpy = vi.spyOn(window, 'postMessage').mockImplementation(() => {});
    const { handleClick, handleTouchStart, handleTouchEnd } = await import(
      '@/app/reader/utils/iframeEventHandlers'
    );
    const doubleClickDisabled = { current: false };
    Object.defineProperty(window, 'innerWidth', { value: 400, configurable: true });

    const makeEdgeClick = () =>
      ({
        button: 0,
        detail: 1,
        pointerType: 'touch',
        screenX: 20,
        screenY: 200,
        clientX: 20,
        clientY: 200,
        offsetX: 20,
        offsetY: 200,
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
        metaKey: false,
        target: null,
        currentTarget: document,
        preventDefault: vi.fn(),
        stopImmediatePropagation: vi.fn(),
      }) as unknown as MouseEvent;

    const touch = { clientX: 20, clientY: 200, screenX: 20, screenY: 200 } as Touch;
    const touchEvt = (touches: Touch[], changed: Touch[]) =>
      ({
        touches: touches as unknown as TouchList,
        changedTouches: changed as unknown as TouchList,
        timeStamp: 0,
        preventDefault: vi.fn(),
      }) as unknown as TouchEvent;

    handleTouchStart(BOOK_KEY, touchEvt([touch], [touch]));
    handleTouchEnd(BOOK_KEY, touchEvt([], [touch]));
    handleClick(BOOK_KEY, doubleClickDisabled, false, false, makeEdgeClick());

    vi.advanceTimersByTime(100);
    handleTouchStart(BOOK_KEY, touchEvt([touch], [touch]));
    handleTouchEnd(BOOK_KEY, touchEvt([], [touch]));
    handleClick(BOOK_KEY, doubleClickDisabled, false, false, makeEdgeClick());

    const types = postSpy.mock.calls.map((c) => (c[0] as { type?: string }).type);
    expect(types.filter((t) => t === 'iframe-single-click')).toHaveLength(2);
    expect(types).not.toContain('iframe-double-click');

    // A click with no preceding mousedown must not be treated as a long hold.
    postSpy.mockClear();
    handleClick(BOOK_KEY, doubleClickDisabled, false, false, {
      ...makeEdgeClick(),
      pointerType: 'mouse',
      screenX: 200,
      clientX: 200,
    } as unknown as MouseEvent);
    vi.advanceTimersByTime(400);
    expect(postSpy.mock.calls.map((c) => (c[0] as { type?: string }).type)).toContain(
      'iframe-single-click',
    );
  });

  test('applyScrolledModeChange does not mutate input viewSettings', () => {
    const input = {
      scrolled: true,
      webtoonMode: true,
      marginTopPx: 20,
      marginRightPx: 20,
      marginBottomPx: 20,
      marginLeftPx: 20,
    } as ViewSettings;
    const setViewSettings = vi.fn();
    const renderer = {
      setAttribute: vi.fn(),
      setStyles: vi.fn(),
    };
    const updated = applyScrolledModeChange({
      envConfig: {} as never,
      bookKey: BOOK_KEY,
      nextScrolled: false,
      viewSettings: input,
      view: { renderer } as unknown as FoliateView,
      isFixedLayout: false,
      setViewSettings,
    });

    expect(input.scrolled).toBe(true);
    expect(input.webtoonMode).toBe(true);
    expect(updated.scrolled).toBe(false);
    expect(updated.webtoonMode).toBe(false);
    expect(setViewSettings).toHaveBeenCalledWith(BOOK_KEY, updated);
  });

  test('foliate-js autoscroll patch is UTF-8 without BOM and non-empty', () => {
    const patchPath = path.resolve(process.cwd(), '../../patches/foliate-js-autoscroll.patch');
    const buf = fs.readFileSync(patchPath);
    expect(buf.length).toBeGreaterThan(1000);
    expect(buf.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf]))).toBe(false);
    const text = buf.toString('utf8');
    expect(text).toContain('cancelActiveTouch');
    expect(text).toContain('notifyManualScroll');
    expect(text).toContain('LAYERED_EARLY_CLAIM_PX');
  });
});
