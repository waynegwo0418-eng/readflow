import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  impactFeedback: vi.fn(async () => null),
  selectionFeedback: vi.fn(async () => null),
  notificationFeedback: vi.fn(async () => null),
  settings: {
    hapticsEnabled: true,
    globalViewSettings: { isEink: false },
  } as { hapticsEnabled?: boolean; globalViewSettings?: { isEink?: boolean } },
}));

vi.mock('@tauri-apps/plugin-haptics', () => ({
  impactFeedback: mocks.impactFeedback,
  selectionFeedback: mocks.selectionFeedback,
  notificationFeedback: mocks.notificationFeedback,
}));

vi.mock('@/store/settingsStore', () => ({
  useSettingsStore: {
    getState: () => ({ settings: mocks.settings }),
  },
}));

import {
  isHapticsAllowed,
  resetHapticDebounceForTest,
  setRuntimeHapticsSupport,
  triggerHaptic,
} from '@/utils/haptics';

describe('context-aware haptics utility', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(1000);
    resetHapticDebounceForTest();
    setRuntimeHapticsSupport(false);
    mocks.settings = { hapticsEnabled: true, globalViewSettings: { isEink: false } };
  });

  afterEach(() => {
    setRuntimeHapticsSupport(false);
    vi.useRealTimers();
  });

  it('uses runtime haptic capability fallback when hasHaptics is omitted', () => {
    expect(isHapticsAllowed()).toBe(false);
    triggerHaptic('selection');
    expect(mocks.selectionFeedback).not.toHaveBeenCalled();

    setRuntimeHapticsSupport(true);
    expect(isHapticsAllowed()).toBe(true);
    triggerHaptic('selection');
    expect(mocks.selectionFeedback).toHaveBeenCalledTimes(1);

    setRuntimeHapticsSupport(false);
    expect(isHapticsAllowed()).toBe(false);
  });

  it('disables haptics when hardware is absent, user setting is off, or E-Ink mode is active', () => {
    expect(isHapticsAllowed(false)).toBe(false);
    expect(isHapticsAllowed(undefined)).toBe(false);
    expect(isHapticsAllowed(true)).toBe(true);

    mocks.settings = { hapticsEnabled: false, globalViewSettings: { isEink: false } };
    expect(isHapticsAllowed(true)).toBe(false);
    triggerHaptic('selection', true);
    expect(mocks.selectionFeedback).not.toHaveBeenCalled();

    mocks.settings = { hapticsEnabled: true, globalViewSettings: { isEink: true } };
    expect(isHapticsAllowed(true)).toBe(false);
    triggerHaptic('light', true);
    expect(mocks.impactFeedback).not.toHaveBeenCalled();
  });

  it('routes selection, impact, and notification feedback accurately', () => {
    triggerHaptic('selection', true);
    expect(mocks.selectionFeedback).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(50);
    triggerHaptic('light', true);
    expect(mocks.impactFeedback).toHaveBeenCalledWith('light');

    vi.advanceTimersByTime(50);
    triggerHaptic('medium', true);
    expect(mocks.impactFeedback).toHaveBeenCalledWith('medium');

    vi.advanceTimersByTime(50);
    triggerHaptic('warning', true);
    expect(mocks.notificationFeedback).toHaveBeenCalledWith('warning');
  });

  it('debounces rapid duplicate haptic calls within 35ms', () => {
    triggerHaptic('selection', true);
    vi.advanceTimersByTime(15);
    triggerHaptic('light', true);

    expect(mocks.selectionFeedback).toHaveBeenCalledTimes(1);
    expect(mocks.impactFeedback).not.toHaveBeenCalled();

    vi.advanceTimersByTime(25);
    triggerHaptic('light', true);
    expect(mocks.impactFeedback).toHaveBeenCalledWith('light');
  });
});
