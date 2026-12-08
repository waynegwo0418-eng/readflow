import * as tauriHaptics from '@tauri-apps/plugin-haptics';
import { useSettingsStore } from '@/store/settingsStore';

export type HapticKind =
  | 'selection'
  | 'light'
  | 'medium'
  | 'heavy'
  | 'success'
  | 'warning'
  | 'error';

const HAPTIC_DEBOUNCE_MS = 35;
let lastHapticAt = 0;
let runtimeHasHaptics = false;

export function setRuntimeHapticsSupport(supported: boolean): void {
  runtimeHasHaptics = supported;
}

export function resetHapticDebounceForTest(): void {
  lastHapticAt = 0;
}

/**
 * Determine whether haptic feedback is permitted for the current runtime state:
 * requires native haptic hardware, explicit/default `hapticsEnabled !== false`,
 * and non-E-Ink mode.
 */
export function isHapticsAllowed(hasHaptics?: boolean): boolean {
  const supported = hasHaptics ?? runtimeHasHaptics;
  if (!supported) return false;
  const settings = useSettingsStore.getState?.()?.settings;
  if (settings?.hapticsEnabled === false) return false;
  if (settings?.globalViewSettings?.isEink) return false;
  return true;
}

/**
 * Fire context-aware tactile feedback with a short debounce so rapid button taps
 * never buzz continuously. Never throws in web or mocked test environments.
 */
export function triggerHaptic(kind: HapticKind, hasHaptics?: boolean): void {
  if (!isHapticsAllowed(hasHaptics)) return;
  const now = Date.now();
  if (now - lastHapticAt < HAPTIC_DEBOUNCE_MS) return;
  lastHapticAt = now;

  try {
    let op: Promise<unknown> | undefined;
    if (kind === 'selection') {
      op =
        typeof tauriHaptics.selectionFeedback === 'function'
          ? tauriHaptics.selectionFeedback()
          : tauriHaptics.impactFeedback?.('light');
    } else if (kind === 'light' || kind === 'medium' || kind === 'heavy') {
      op = tauriHaptics.impactFeedback?.(kind);
    } else {
      op =
        typeof tauriHaptics.notificationFeedback === 'function'
          ? tauriHaptics.notificationFeedback(kind)
          : tauriHaptics.impactFeedback?.(
              kind === 'warning' || kind === 'error' ? 'medium' : 'light',
            );
    }
    if (op && typeof op.catch === 'function') {
      void op.catch(() => {});
    }
  } catch {
    // Ignore haptic plugin failures on unsupported platforms or test stubs.
  }
}
