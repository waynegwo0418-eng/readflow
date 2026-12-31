// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';

const hapticsMocks = vi.hoisted(() => ({
  impactFeedback: vi.fn().mockResolvedValue({ status: 'ok', data: null }),
  notificationFeedback: vi.fn().mockResolvedValue({ status: 'ok', data: null }),
  selectionFeedback: vi.fn().mockResolvedValue({ status: 'ok', data: null }),
}));

vi.mock('@tauri-apps/plugin-haptics', () => hapticsMocks);

vi.mock('@/store/themeStore', () => ({
  useThemeStore: () => ({
    safeAreaInsets: { top: 0, right: 0, bottom: 0, left: 0 },
    isIPhoneDuo: false,
  }),
}));

import {
  hapticError,
  hapticSelection,
  hapticSuccess,
  hapticTap,
  resetHapticCooldownForTests,
} from '@/utils/haptics';
import { Toast } from '@/components/Toast';
import { eventDispatcher } from '@/utils/event';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-30T12:00:00Z'));
  resetHapticCooldownForTests();
  hapticsMocks.impactFeedback.mockClear();
  hapticsMocks.notificationFeedback.mockClear();
  hapticsMocks.selectionFeedback.mockClear();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('haptics utility', () => {
  it('throttles rapid calls within 45ms cooldown and ignores disabled flag', () => {
    hapticTap(false);
    expect(hapticsMocks.impactFeedback).not.toHaveBeenCalled();

    hapticTap(true);
    hapticSelection(true);
    expect(hapticsMocks.impactFeedback).toHaveBeenCalledTimes(1);
    expect(hapticsMocks.selectionFeedback).not.toHaveBeenCalled();

    vi.advanceTimersByTime(60);
    hapticSuccess(true);
    expect(hapticsMocks.notificationFeedback).toHaveBeenCalledWith('success');
  });

  it('swallows rejected plugin promises without crashing', async () => {
    hapticsMocks.notificationFeedback.mockRejectedValueOnce(new Error('not supported'));
    expect(() => hapticError(true)).not.toThrow();
    await Promise.resolve();
  });
});

describe('Toast queue and surface', () => {
  it('queues distinct messages, deduplicates consecutive duplicates, and uses pointer-events-none wrapper', async () => {
    render(<Toast />);
    await act(async () => {
      await eventDispatcher.dispatch('toast', { type: 'info', message: 'First toast' });
      await eventDispatcher.dispatch('toast', { type: 'info', message: 'First toast' });
      await eventDispatcher.dispatch('toast', { type: 'error', message: 'Second toast' });
    });

    const status = screen.getByRole('status');
    expect(status.className).toContain('pointer-events-none');
    expect(status.className).not.toContain('toast-center');
    expect(status.className).toContain('inset-x-4');
    expect(status.style.bottom).not.toBe('');
    expect(status.querySelector('.alert')?.className).toContain('pointer-events-auto');
    expect(screen.getByText('First toast')).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(2300);
    });

    const secondStatus = screen.getByRole('status');
    expect(secondStatus.style.top).not.toBe('');
    expect(screen.getByText('Second toast')).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(2300);
    });

    expect(screen.queryByRole('status')).toBeNull();
  });
});
