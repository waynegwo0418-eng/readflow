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
}));

vi.mock('@/context/EnvContext', () => ({
  useEnv: () => ({ appService: { hasSafeAreaInset: true, hasHaptics: true } }),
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

describe('AutoScrollControl mobile UX overhaul', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    h.hoveredBookKey = '';
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('does not let synthetic touch pointerenter lock hover open past the auto-hide timer', () => {
    const { container } = renderPill();
    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper.className).toContain('opacity-100');

    // Touch synthetic pointerenter must be ignored (only pointerType === 'mouse' locks hover).
    fireEvent.pointerEnter(wrapper, { pointerType: 'touch' });
    act(() => {
      vi.advanceTimersByTime(3600);
    });
    expect(wrapper.className).toContain('opacity-0');
    expect(wrapper.className).toContain('pointer-events-none');
  });

  it('resets the 3s hide timer when adjusting speed while scrolling', () => {
    const onAdjustSpeed = vi.fn();
    const { container } = renderPill({ onAdjustSpeed });
    const wrapper = container.firstElementChild as HTMLElement;

    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(wrapper.className).toContain('opacity-100');

    fireEvent.click(screen.getByRole('button', { name: 'Faster' }));
    expect(onAdjustSpeed).toHaveBeenCalledWith(1);

    // 2500ms after click -> still visible because hide timer reset to 3000ms.
    act(() => {
      vi.advanceTimersByTime(2500);
    });
    expect(wrapper.className).toContain('opacity-100');

    // 600ms more -> hides cleanly.
    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(wrapper.className).toContain('opacity-0');
  });

  it('provides a Show Toolbars button and reveals a clickable sleep micro-badge when hidden', () => {
    const { container } = renderPill({
      sleepTimerMinutes: 15,
      remainingSleepSeconds: 125,
    });
    const wrapper = container.firstElementChild as HTMLElement;

    // Auto-hide reveals the clickable sleep micro-badge
    act(() => {
      vi.advanceTimersByTime(3600);
    });
    expect(wrapper.className).toContain('opacity-0');

    const badge = container.querySelector('[data-autoscroll-sleep-badge="true"]') as HTMLElement;
    expect(badge).not.toBeNull();
    expect(badge.textContent).toContain('02:05');

    // Tapping badge wakes the full control pill
    fireEvent.click(badge);
    expect(wrapper.className).toContain('opacity-100');
    expect(container.querySelector('[data-autoscroll-sleep-badge="true"]')).toBeNull();

    // Tapping Show Toolbars calls setHoveredBookKey('book-1')
    fireEvent.click(screen.getByRole('button', { name: 'Show Toolbars' }));
    expect(h.setHoveredBookKey).toHaveBeenCalledWith('book-1');
  });
});
