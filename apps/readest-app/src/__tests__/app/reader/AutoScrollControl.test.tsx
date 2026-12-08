// @vitest-environment happy-dom
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  hoveredBookKey: '',
  setHoveredBookKey: vi.fn((next: string) => {
    h.hoveredBookKey = next;
  }),
  triggerHaptic: vi.fn(),
  isMobile: true,
  isMobileApp: true,
}));

vi.mock('@/context/EnvContext', () => ({
  useEnv: () => ({
    appService: {
      hasSafeAreaInset: true,
      hasHaptics: true,
      isMobile: h.isMobile,
      isMobileApp: h.isMobileApp,
    },
  }),
}));
vi.mock('@/hooks/useTranslation', () => ({
  useTranslation: () => (s: string) => s,
}));
vi.mock('@/hooks/useResponsiveSize', () => ({
  useResponsiveSize: (n: number) => n,
}));
vi.mock('@/store/readerStore', () => ({
  useReaderStore: () => ({
    hoveredBookKey: h.hoveredBookKey,
    setHoveredBookKey: h.setHoveredBookKey,
  }),
}));
vi.mock('@/utils/haptics', () => ({
  triggerHaptic: h.triggerHaptic,
}));

import AutoScrollControl from '@/app/reader/components/AutoScrollControl';

const renderPill = (overrides: Partial<React.ComponentProps<typeof AutoScrollControl>> = {}) =>
  render(
    <AutoScrollControl
      bookKey='book-1'
      paused={false}
      speed={100}
      sleepTimerMinutes={null}
      remainingSleepSeconds={null}
      onCycleSleepTimer={vi.fn()}
      onTogglePause={vi.fn()}
      onAdjustSpeed={vi.fn()}
      onStop={vi.fn()}
      gridInsets={{ top: 0, right: 0, bottom: 24, left: 0 }}
      {...overrides}
    />,
  );

describe('AutoScrollControl mobile & desktop UX', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    h.hoveredBookKey = '';
    h.isMobile = true;
    h.isMobileApp = true;
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('shows initially for 3s, ignores touch hover locks, and does not wake on mousemove', () => {
    const { container } = renderPill();
    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper.className).toContain('opacity-100');

    // Touch synthetic pointerenter must be ignored (only pointerType === 'mouse' locks hover).
    fireEvent.pointerEnter(wrapper, { pointerType: 'touch' });
    act(() => {
      vi.advanceTimersByTime(2500);
    });
    expect(wrapper.className).toContain('opacity-100');

    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(wrapper.className).toContain('opacity-0');
    expect(wrapper.className).toContain('pointer-events-none');

    // Global mousemove must NOT wake the hidden pill.
    act(() => {
      window.dispatchEvent(new MouseEvent('mousemove'));
      vi.advanceTimersByTime(200);
    });
    expect(wrapper.className).toContain('opacity-0');
  });

  it('resets to a 2s soft fade-out when interacting with the pill', () => {
    const onAdjustSpeed = vi.fn();
    const { container } = renderPill({ onAdjustSpeed });
    const wrapper = container.firstElementChild as HTMLElement;

    act(() => {
      vi.advanceTimersByTime(2500);
    });
    expect(wrapper.className).toContain('opacity-100');

    fireEvent.click(screen.getByRole('button', { name: 'Faster' }));
    expect(onAdjustSpeed).toHaveBeenCalledWith(1);

    // 1500ms after click -> still visible because hide timer reset to 2000ms.
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    expect(wrapper.className).toContain('opacity-100');

    // 600ms more -> fades out cleanly after 2s.
    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(wrapper.className).toContain('opacity-0');
  });

  it('reveals pill when paused, hides 2s after resuming, and never renders sleep micro-badge', () => {
    const { container, rerender } = renderPill({
      paused: false,
      sleepTimerMinutes: 15,
      remainingSleepSeconds: 125,
    });
    const wrapper = container.firstElementChild as HTMLElement;

    act(() => {
      vi.advanceTimersByTime(3100);
    });
    expect(wrapper.className).toContain('opacity-0');
    expect(container.querySelector('[data-autoscroll-sleep-badge="true"]')).toBeNull();

    // User pauses -> pill pops open and stays visible while paused.
    rerender(
      <AutoScrollControl
        bookKey='book-1'
        paused={true}
        speed={100}
        sleepTimerMinutes={15}
        remainingSleepSeconds={125}
        onCycleSleepTimer={vi.fn()}
        onTogglePause={vi.fn()}
        onAdjustSpeed={vi.fn()}
        onStop={vi.fn()}
        gridInsets={{ top: 0, right: 0, bottom: 24, left: 0 }}
      />,
    );
    expect(wrapper.className).toContain('opacity-100');

    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(wrapper.className).toContain('opacity-100');

    // Resuming fades out gently after 2s.
    rerender(
      <AutoScrollControl
        bookKey='book-1'
        paused={false}
        speed={100}
        sleepTimerMinutes={15}
        remainingSleepSeconds={125}
        onCycleSleepTimer={vi.fn()}
        onTogglePause={vi.fn()}
        onAdjustSpeed={vi.fn()}
        onStop={vi.fn()}
        gridInsets={{ top: 0, right: 0, bottom: 24, left: 0 }}
      />,
    );
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    expect(wrapper.className).toContain('opacity-100');
    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(wrapper.className).toContain('opacity-0');
  });

  it('shows the Show Toolbars button only on mobile devices', () => {
    const { unmount } = renderPill();
    const mobileBtn = screen.getByRole('button', { name: 'Show Toolbars' });
    fireEvent.click(mobileBtn);
    expect(h.setHoveredBookKey).toHaveBeenCalledWith('book-1');
    unmount();

    h.isMobile = false;
    h.isMobileApp = false;
    renderPill();
    expect(screen.queryByRole('button', { name: 'Show Toolbars' })).toBeNull();
  });
});
