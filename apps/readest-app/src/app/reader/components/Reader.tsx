'use client';

import clsx from 'clsx';
import * as React from 'react';
import { useEffect, useRef, Suspense } from 'react';
import { useRouter } from 'next/navigation';

import { useEnv } from '@/context/EnvContext';
import { useTheme } from '@/hooks/useTheme';
import { useLibrary } from '@/hooks/useLibrary';
import { useThemeStore } from '@/store/themeStore';
import { useReaderStore } from '@/store/readerStore';
import { useSidebarStore } from '@/store/sidebarStore';
import { useNotebookStore } from '@/store/notebookStore';
import { useSettingsStore } from '@/store/settingsStore';
import { useDeviceControlStore } from '@/store/deviceStore';
import { useBookTransitionStore } from '@/store/bookTransitionStore';
import { useScreenWakeLock } from '@/hooks/useScreenWakeLock';
import { useScreenBrightness } from '@/app/reader/hooks/useScreenBrightness';
import { useTransferQueue } from '@/hooks/useTransferQueue';
import { useReplicaPull } from '@/hooks/useReplicaPull';
import { eventDispatcher } from '@/utils/event';
import { interceptWindowOpen } from '@/utils/open';
import { mountAdditionalFonts } from '@/styles/fonts';
import { isTauriAppPlatform } from '@/services/environment';
import { getSysFontsList, setSystemUIVisibility } from '@/utils/bridge';
import { AboutWindow } from '@/components/AboutWindow';
import ReadingStatsDialog from '@/components/stats/ReadingStatsDialog';
import { VocabularyDialog } from '@/components/vocabulary/VocabularyDialog';
import { KeyboardShortcutsHelp } from '@/components/KeyboardShortcutsHelp';
import { ProofreadRulesManager } from './ProofreadRules';
import { Toast } from '@/components/Toast';
import { getLocale } from '@/utils/misc';
import { initDayjs } from '@/utils/time';
import ReaderContent from './ReaderContent';

/*
Z-Index Layering Guide:
---------------------------------
99 – Window Border (Linux only)
     • Ensures the border stays on top of all UI elements.
50 – Loading Progress / Toast Notifications / Dialogs / Popups
     • Includes Settings, About, Updater, KOSync dialogs and Annotation popups.
45 – Sidebar / Notebook (Unpinned)
     • Floats above the content but below global dialogs.
40 – TTS Bar
     • Mini controls for TTS playback on top of the TTS Control.
30 – TTS Control
     • Persistent TTS icon/panel.
20 – Menu / Sidebar / Notebook (Pinned)
     • Docked navigation or note views.
10 – Headerbar / Footbar / Ribbon
     • Top toolbar, bottom footbar and ribbon elements.
 0 – Base Content
     • Main reading area or background content.
*/

const Reader: React.FC<{ ids?: string }> = ({ ids }) => {
  const router = useRouter();
  const { appService } = useEnv();
  const { settings } = useSettingsStore();
  const { libraryLoaded } = useLibrary();
  const { hoveredBookKey } = useReaderStore();
  const { showSystemUI, dismissSystemUI } = useThemeStore();
  const { acquireBackKeyInterception, releaseBackKeyInterception } = useDeviceControlStore();
  const { isSideBarPinned, getIsSideBarVisible, setSideBarVisible } = useSidebarStore();
  const { isNotebookPinned, getIsNotebookVisible, setNotebookVisible } = useNotebookStore();
  const { isDarkMode, systemUIAlwaysHidden, isRoundedWindow } = useThemeStore();

  const { onUpdateInsets } = useTheme({
    systemUIVisible: settings.alwaysShowStatusBar,
    appThemeColor: 'base-100',
    themeScope: 'reader',
  });
  useScreenWakeLock(settings.screenWakeLock, appService?.hasWindow, appService?.isIOSApp);
  useScreenBrightness();
  useTransferQueue(libraryLoaded, 5000);
  // Reader needs dictionaries for word-lookup, fonts for rendering, and
  // textures for the page background. Mounted here (not in the app-
  // router page wrapper) so the web pages-router entry at
  // `pages/reader/[ids].tsx` also gets the pull. Module-scoped dedup
  // means navigating between library and reader doesn't re-pull.
  useReplicaPull({ kinds: ['dictionary', 'font', 'texture'] });

  useEffect(() => {
    mountAdditionalFonts(document);
    interceptWindowOpen();
    if (isTauriAppPlatform()) {
      setTimeout(getSysFontsList, 3000);
    }
    initDayjs(getLocale());
  }, []);

  const backStateRef = useRef({
    isSideBarPinned,
    isNotebookPinned,
    getIsSideBarVisible,
    getIsNotebookVisible,
    setSideBarVisible,
    setNotebookVisible,
  });
  backStateRef.current = {
    isSideBarPinned,
    isNotebookPinned,
    getIsSideBarVisible,
    getIsNotebookVisible,
    setSideBarVisible,
    setNotebookVisible,
  };

  useEffect(() => {
    if (!appService?.isAndroidApp) return;
    acquireBackKeyInterception();
    return () => {
      releaseBackKeyInterception();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appService?.isAndroidApp]);

  useEffect(() => {
    if (!appService?.isAndroidApp) return;
    const onBackKey = (event: CustomEvent) => {
      if (event.detail.keyName !== 'Back') return false;
      const { hoveredBookKey: hovered, setHoveredBookKey: setHovered } = useReaderStore.getState();
      const s = backStateRef.current;
      if (hovered) {
        setHovered('');
        (document.activeElement as HTMLElement)?.blur();
      } else if (s.getIsSideBarVisible() && !s.isSideBarPinned) {
        s.setSideBarVisible(false);
      } else if (s.getIsNotebookVisible() && !s.isNotebookPinned) {
        s.setNotebookVisible(false);
      } else {
        void eventDispatcher.dispatch('close-reader', {
          onClose: () => {
            if (window.history.length > 1) router.back();
            else router.replace('/library');
          },
        });
      }
      return true;
    };
    // Register ONCE on mount so LIFO dispatch never jumps above open Dialog/BottomSheet
    // modals after Sidebar or Notebook toggles.
    eventDispatcher.onSync('native-key-down', onBackKey);
    return () => {
      eventDispatcher.offSync('native-key-down', onBackKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appService?.isAndroidApp]);

  useEffect(() => {
    if (!appService?.isMobileApp) return;
    const systemUIVisible = !!hoveredBookKey || settings.alwaysShowStatusBar;
    const visible = !!(systemUIVisible && !systemUIAlwaysHidden);
    setSystemUIVisibility({ visible, darkMode: isDarkMode }).then(() => {
      // iPhone Duo's status bar carries a side inset of its own (its strip):
      // re-read it so the toolbar chrome clears the strip. Other devices never
      // re-read here.
      if (useThemeStore.getState().isIPhoneDuo) onUpdateInsets();
    });
    if (visible) {
      showSystemUI();
    } else {
      dismissSystemUI();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hoveredBookKey]);

  useEffect(() => {
    if (!libraryLoaded || !settings.globalReadSettings) return;
    // FoliateViewer triggers markReaderReady once view init finishes; this
    // fallback guarantees the overlay clears even if loading stalls or errors.
    const fallbackTimer = setTimeout(() => {
      useBookTransitionStore.getState().markReaderReady();
    }, 900);
    return () => {
      clearTimeout(fallbackTimer);
    };
  }, [libraryLoaded, settings.globalReadSettings]);

  const isWebPwa = appService?.appPlatform === 'web' && appService.hasSafeAreaInset;

  return libraryLoaded && settings.globalReadSettings ? (
    <div
      className={clsx(
        'reader-page bg-base-100 text-base-content full-height select-none overflow-hidden',
        isWebPwa && 'fixed inset-0',
        appService?.hasRoundedWindow && isRoundedWindow && 'window-border rounded-window',
      )}
    >
      <Suspense
        fallback={<div className={clsx('full-height bg-base-100', isWebPwa && 'fixed inset-0')} />}
      >
        <ReaderContent ids={ids} settings={settings} />
        <AboutWindow />
        <ReadingStatsDialog />
        <VocabularyDialog />
        <KeyboardShortcutsHelp />
        <ProofreadRulesManager />
        <Toast />
      </Suspense>
    </div>
  ) : (
    <div className={clsx('full-height bg-base-100', isWebPwa && 'fixed inset-0')}></div>
  );
};

export default Reader;
