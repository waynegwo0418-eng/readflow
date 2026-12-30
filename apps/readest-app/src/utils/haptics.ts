import {
  impactFeedback,
  notificationFeedback,
  selectionFeedback,
} from '@tauri-apps/plugin-haptics';
import { isTauriAppPlatform } from '@/services/environment';

const MIN_COOLDOWN_MS = 45;
let lastHapticAt = 0;

const canTriggerHaptics = (hasHaptics?: boolean): boolean => {
  if (typeof window === 'undefined') return false;
  if (hasHaptics === false) return false;
  if (hasHaptics === undefined && !isTauriAppPlatform()) return false;
  const now = Date.now();
  if (now - lastHapticAt < MIN_COOLDOWN_MS) return false;
  lastHapticAt = now;
  return true;
};

const safeRun = (fn: () => Promise<unknown> | unknown): void => {
  try {
    void Promise.resolve(fn()).catch(() => {});
  } catch {
    // Haptics are strictly best-effort and must never break UI actions.
  }
};

export const hapticTap = (hasHaptics?: boolean): void => {
  if (!canTriggerHaptics(hasHaptics)) return;
  safeRun(() => impactFeedback('light'));
};

export const hapticMedium = (hasHaptics?: boolean): void => {
  if (!canTriggerHaptics(hasHaptics)) return;
  safeRun(() => impactFeedback('medium'));
};

export const hapticSelection = (hasHaptics?: boolean): void => {
  if (!canTriggerHaptics(hasHaptics)) return;
  safeRun(() => selectionFeedback());
};

export const hapticSuccess = (hasHaptics?: boolean): void => {
  if (!canTriggerHaptics(hasHaptics)) return;
  safeRun(() => notificationFeedback('success'));
};

export const hapticWarning = (hasHaptics?: boolean): void => {
  if (!canTriggerHaptics(hasHaptics)) return;
  safeRun(() => notificationFeedback('warning'));
};

export const hapticError = (hasHaptics?: boolean): void => {
  if (!canTriggerHaptics(hasHaptics)) return;
  safeRun(() => notificationFeedback('error'));
};

/** Test-only helper to reset the cooldown window cleanly. */
export const resetHapticCooldownForTests = (): void => {
  lastHapticAt = 0;
};
