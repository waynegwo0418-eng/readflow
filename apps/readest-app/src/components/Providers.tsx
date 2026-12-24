'use client';

import '@/utils/polyfill';
import i18n from '@/i18n/i18n';
import { useEffect } from 'react';
import { MotionConfig } from 'motion/react';
import { IconContext } from 'react-icons';
import { AuthProvider } from '@/context/AuthContext';
import { useEnv } from '@/context/EnvContext';
import WindowResizeHandles from '@/components/WindowResizeHandles';
import WindowOutline from '@/components/WindowOutline';
import { CSPostHogProvider, initPostHog } from '@/context/PHContext';
import { SyncProvider } from '@/context/SyncContext';
import { initSystemThemeListener, loadDataTheme } from '@/store/themeStore';
import { useSettingsStore } from '@/store/settingsStore';
import { useCustomTextureStore } from '@/store/customTextureStore';
import { useSafeAreaInsets } from '@/hooks/useSafeAreaInsets';
import { useSettingsSync } from '@/hooks/useSettingsSync';
import { useSystemSelectionMenu } from '@/hooks/useSystemSelectionMenu';
import { useDefaultIconSize } from '@/hooks/useResponsiveSize';
import { useBackgroundTexture } from '@/hooks/useBackgroundTexture';
import { useEinkMode } from '@/hooks/useEinkMode';
import { getLocale } from '@/utils/misc';
import { getDirFromLanguage } from '@/utils/rtl';
import { getAndroidPatchedViewportContent } from '@/utils/viewport';
import { optOutTelemetry } from '@/utils/telemetry';
import { getLibraryViewSettings } from '@/helpers/settings';
import { DropdownProvider } from '@/context/DropdownContext';
import { CommandPaletteProvider, CommandPalette } from '@/components/command-palette';
import BookOpenTransitionOverlay from '@/components/BookOpenTransitionOverlay';
import AtmosphereOverlay from '@/components/AtmosphereOverlay';
import AppLockScreen from '@/components/AppLockScreen';
import CarMediaLibraryBridge from '@/components/CarMediaLibraryBridge';
import AppLockDialog from '@/components/settings/AppLockDialog';
import PassphrasePrompt from '@/components/PassphrasePrompt';
import { upgradeToKeychainIfAvailable } from '@/libs/crypto/passphrase';
import { cryptoSession } from '@/libs/crypto/session';
import { useAppLockStore } from '@/store/appLockStore';
import { initSettingsSync } from '@/services/sync/replicaSettingsSync';

const Providers = ({ children }: { children: React.ReactNode }) => {
  const { envConfig, appService } = useEnv();
  const { applyUILanguage } = useSettingsStore();
  const { applyBackgroundTexture } = useBackgroundTexture();
  const { applyEinkMode } = useEinkMode();
  const {
    isInitialized: isLockInitialized,
    isUnlocked,
    initialize: initializeAppLock,
  } = useAppLockStore();
  const iconSize = useDefaultIconSize();
  useSafeAreaInsets(); // Initialize safe area insets
  useSettingsSync(); // Adopt global settings broadcast by other windows (#4580)
  useSystemSelectionMenu(); // Let iOS copy selected app text (#8045)

  useEffect(() => {
    const handlerLanguageChanged = (lng: string) => {
      // getDirFromLanguage gives 'auto' for LTR languages; the root needs a
      // fixed 'ltr', or the first strong character on the page picks it.
      const dir = getDirFromLanguage(lng) === 'rtl' ? 'rtl' : 'ltr';
      document.documentElement.lang = lng;
      document.documentElement.dir = dir;
      document.documentElement.classList.toggle('ui-rtl', dir === 'rtl');
    };

    const locale = getLocale();
    handlerLanguageChanged(locale);
    i18n.on('languageChanged', handlerLanguageChanged);
    return () => {
      i18n.off('languageChanged', handlerLanguageChanged);
    };
  }, []);

  useEffect(() => {
    loadDataTheme();
    if (!appService) return;

    const cleanupThemeListener = initSystemThemeListener(appService);
    let cancelled = false;
    let themedEmitted = false;
    const emitWindowThemed = () => {
      if (cancelled || themedEmitted) return;
      themedEmitted = true;
      import('@tauri-apps/api/event')
        .then(({ emit }) => emit('window-themed').catch(() => {}))
        .catch(() => {});
      if (appService.hasWindow) {
        import('@tauri-apps/api/window')
          .then(async ({ getCurrentWindow }) => {
            const win = getCurrentWindow();
            if (win.label !== 'main') {
              await win.show().catch(() => {});
              await win.setFocus().catch(() => {});
            }
          })
          .catch(() => {});
      }
    };
    // Windows: the main window is created hidden and mapped once `window-themed`
    // fires (see lib.rs). Waiting for `initializeAppLock` avoids mapping a blank
    // `display: none` shell; the safety timer caps worst-case boot latency.
    const safetyTimer = setTimeout(emitWindowThemed, 400);

    appService.loadSettings().then(async (settings) => {
      if (cancelled) return;
      const globalViewSettings = settings.globalViewSettings;
      optOutTelemetry();
      initPostHog();
      applyUILanguage(globalViewSettings.uiLanguage);
      // Seed the customTextureStore with the disk-loaded textures (preserving
      // their saved ids) so the boot-time applyBackgroundTexture below can
      // resolve a custom textureId. Without this, the store is empty until
      // ThemePanel or the replica-pull seed runs — and the in-hook addTexture
      // fallback re-derives the id from name, which mismatches whenever the
      // saved id wasn't computed from the current name (legacy imports,
      // cross-device sync, name-based id collisions).
      if (settings.customTextures?.length) {
        useCustomTextureStore.getState().setTextures(settings.customTextures);
      }
      // The app boots onto the library, so apply the library background
      // (which inherits the reader/global texture until decoupled). The
      // reader re-applies its own texture when a book opens (issue #4743).
      applyBackgroundTexture(envConfig, getLibraryViewSettings(settings));
      if (globalViewSettings.isEink) {
        applyEinkMode(true);
      }
      // Initialize the app-lock gate from on-disk settings. Until
      // this runs, the gate renders nothing — guarantees the
      // library can't flash on screen before the lock screen does.
      initializeAppLock({
        enabled: !!settings.pinCodeEnabled,
        hash: settings.pinCodeHash,
        salt: settings.pinCodeSalt,
        biometricUnlockEnabled: !!settings.biometricUnlockEnabled,
      });
      // Subscribe the bundled-settings publisher to settingsStore
      // changes, AFTER priming the publish snapshot from the just-
      // loaded disk settings. Without this priming, the very first
      // setSettings(disk_default) at boot (typically from library
      // page's initLibrary) would diff every whitelisted field
      // against `undefined`, treat them all as "new", and push the
      // local defaults to the server with a fresh HLC — overwriting
      // the cross-device authoritative values another device set.
      // Idempotent — safe to call on remount.
      initSettingsSync(settings);

      clearTimeout(safetyTimer);
      const painted = new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      });
      Promise.race([painted, new Promise<void>((r) => setTimeout(r, 60))]).then(emitWindowThemed);
    });

    return () => {
      cancelled = true;
      clearTimeout(safetyTimer);
      cleanupThemeListener?.();
    };
  }, [
    envConfig,
    appService,
    applyUILanguage,
    applyBackgroundTexture,
    applyEinkMode,
    initializeAppLock,
  ]);

  // Sync-passphrase boot path: upgrade the passphrase store from
  // ephemeral to OS keychain on Tauri (probe is async — must run after
  // the platform check resolves), then attempt a silent unlock from
  // the saved passphrase. Failures are silent — the gate prompts on
  // first encrypted-field operation if we couldn't restore.
  useEffect(() => {
    void (async () => {
      await upgradeToKeychainIfAvailable();
      await cryptoSession.tryRestoreFromStore();
    })();
  }, []);

  useEffect(() => {
    const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    if (!meta) return;
    const updated = getAndroidPatchedViewportContent(navigator.userAgent, meta.content);
    if (updated) meta.content = updated;
  }, []);

  // Make sure appService is available in all children components
  if (!appService) return;

  // App-lock gate. While the lock store is uninitialized we render
  // nothing — without this guard the library would flash on screen
  // for a few hundred ms before `loadSettings` resolved and let the
  // lock store decide whether to lock.
  const showAppLockScreen = isLockInitialized && !isUnlocked;
  const appShellHidden = !isLockInitialized || !isUnlocked;

  return (
    <CSPostHogProvider>
      <CarMediaLibraryBridge />
      <AuthProvider>
        <IconContext.Provider value={{ size: `${iconSize}px` }}>
          <SyncProvider>
            <DropdownProvider>
              <CommandPaletteProvider>
                <MotionConfig reducedMotion='user'>
                  <div
                    aria-hidden={appShellHidden}
                    style={appShellHidden ? { display: 'none' } : undefined}
                  >
                    {children}
                    <CommandPalette />
                    <BookOpenTransitionOverlay />
                    <AtmosphereOverlay />
                    <PassphrasePrompt />
                    <WindowResizeHandles />
                  </div>
                  <AppLockDialog />
                  {showAppLockScreen && <AppLockScreen />}
                  <WindowOutline />
                </MotionConfig>
              </CommandPaletteProvider>
            </DropdownProvider>
          </SyncProvider>
        </IconContext.Provider>
      </AuthProvider>
    </CSPostHogProvider>
  );
};

export default Providers;
