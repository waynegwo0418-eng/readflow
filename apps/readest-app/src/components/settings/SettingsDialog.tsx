import clsx from 'clsx';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useEnv } from '@/context/EnvContext';
import { useSettingsStore } from '@/store/settingsStore';
import { useTranslation } from '@/hooks/useTranslation';
import { useCommandPalette } from '@/components/command-palette';
import {
  CaretLeft,
  CaretRight,
  DotsThreeVertical,
  HandTap,
  MagnifyingGlass,
  Palette,
  Robot,
  ShareNetwork,
  Sliders,
  SpeakerHigh,
  TextAa,
  Translate,
  Wheelchair,
  X,
} from '@/components/icons';
import { getDirFromUILanguage } from '@/utils/rtl';
import { getCommandPaletteShortcut } from '@/services/environment';
import FontPanel from './FontPanel';
import LayoutPanel from './LayoutPanel';
import ThemePanel from './ThemePanel';
import IntegrationsPanel from './IntegrationsPanel';
import Dropdown from '@/components/Dropdown';
import Dialog from '@/components/Dialog';
import DialogMenu from './DialogMenu';
import ControlPanel from './ControlPanel';
import LangPanel from './LangPanel';
import MiscPanel from './MiscPanel';
import AIPanel from './AIPanel';
import TTSPanel from './TTSPanel';
import {
  SettingsSubPageBackScope,
  stepBackSettingsSubPage,
  trackSettingsScroll,
} from './settingsSubPageBack';

export type SettingsPanelType =
  | 'Font'
  | 'Layout'
  | 'Theme'
  | 'Control'
  | 'TTS'
  | 'Language'
  | 'AI'
  | 'Integrations'
  | 'Custom';
export type SettingsPanelPanelProp = {
  bookKey: string;
  onRegisterReset: (resetFn: () => void) => void;
};

// Where Settings was left, kept for this app run only so reopening the dialog
// returns to the same spot on the same panel.
let savedScroll: { panel: SettingsPanelType; top: number } | null = null;

// Test-only reset for the module-level runtime cache.
export const resetSettingsScrollPosition = () => {
  savedScroll = null;
};

type TabConfig = {
  tab: SettingsPanelType;
  icon: React.ElementType;
  label: string;
  disabled?: boolean;
};

const SettingsDialog: React.FC<{ bookKey: string }> = ({ bookKey }) => {
  const _ = useTranslation();
  const { appService } = useEnv();
  const [isRtl] = useState(() => getDirFromUILanguage() === 'rtl');
  const tabsRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [showAllTabLabels, setShowAllTabLabels] = useState(false);
  const [canScrollTabsForward, setCanScrollTabsForward] = useState(false);
  const {
    settings,
    setFontPanelView,
    setSettingsDialogOpen,
    activeSettingsItemId,
    setActiveSettingsItemId,
    requestedPanel,
    setRequestedPanel,
  } = useSettingsStore();
  const { open: openCommandPalette } = useCommandPalette();

  const handleOpenCommandPalette = () => {
    openCommandPalette();
    setSettingsDialogOpen(false);
  };

  const tabConfig = [
    {
      tab: 'Font',
      icon: TextAa,
      label: _('Font'),
    },
    {
      tab: 'Layout',
      icon: Sliders,
      label: _('Layout'),
    },
    {
      tab: 'Theme',
      icon: Palette,
      label: _('Theme'),
    },
    {
      tab: 'Control',
      icon: HandTap,
      label: _('Behavior'),
    },
    {
      tab: 'Language',
      icon: Translate,
      label: _('Language'),
    },
    {
      tab: 'Integrations',
      icon: ShareNetwork,
      label: _('Integrations'),
    },
    {
      tab: 'AI',
      icon: Robot,
      label: _('AI Assistant'),
      disabled: process.env.NODE_ENV === 'production',
    },
    {
      tab: 'TTS',
      icon: SpeakerHigh,
      label: _('TTS'),
      disabled: !settings?.showTTSButton,
    },
    {
      tab: 'Custom',
      icon: Wheelchair,
      label: _('Custom'),
    },
  ] as TabConfig[];

  const [activePanel, setActivePanel] = useState<SettingsPanelType>(() => {
    // Deep-link: if a caller asked for a specific panel before opening the
    // dialog, honor that for the initial state. The store-clear lives in
    // a useEffect below so we never call a zustand setter during render
    // (would warn "Cannot update a component while rendering another").
    if (requestedPanel && tabConfig.some((tab) => tab.tab === requestedPanel && !tab.disabled)) {
      return requestedPanel as SettingsPanelType;
    }
    const lastPanel = localStorage.getItem('lastConfigPanel');
    if (lastPanel && tabConfig.some((tab) => tab.tab === lastPanel && !tab.disabled)) {
      return lastPanel as SettingsPanelType;
    }
    return 'Font' as SettingsPanelType;
  });

  useLayoutEffect(() => {
    const panel = panelRef.current;
    const scroller = panel?.closest<HTMLElement>('[data-overlayscrollbars-contents]');
    if (!panel || !scroller) return;
    // Cleanup records the panel being left, so only a fresh open of the same
    // panel restores; switching tabs starts the new panel at the top.
    const top = savedScroll?.panel === activePanel ? savedScroll.top : 0;

    // OverlayScrollbars initializes deferred, so on open the scroller cannot
    // take a position yet. Hide the panel until it becomes the viewport.
    let observer: MutationObserver | null = null;
    const apply = () => {
      if (!scroller.hasAttribute('data-overlayscrollbars-viewport')) return false;
      scroller.scrollTop = top;
      panel.style.visibility = '';
      observer?.disconnect();
      observer = null;
      return true;
    };
    if (!apply() && top) {
      panel.style.visibility = 'hidden';
      observer = new MutationObserver(apply);
      observer.observe(scroller, { attributeFilter: ['data-overlayscrollbars-viewport'] });
    }
    const untrackSubPages = trackSettingsScroll(scroller);

    return () => {
      untrackSubPages();
      if (observer) observer.disconnect();
      else savedScroll = { panel: activePanel, top: scroller.scrollTop };
      panel.style.visibility = '';
    };
  }, [activePanel]);

  // Android WebView does not rubber-band nested scrollers. Move only the
  // Settings content at its edges; the header and sheet stay in place.
  useEffect(() => {
    const panel = panelRef.current;
    if (!panel || !appService?.isAndroidApp) return;
    let pull: { x: number; y: number; edge: number; viewport: HTMLElement } | null = null;

    const finish = () => {
      pull = null;
      panel.style.transition = 'transform 0.3s cubic-bezier(0.22, 1, 0.36, 1)';
      panel.style.transform = '';
    };
    const start = (event: TouchEvent) => {
      finish();
      if (
        event.touches.length !== 1 ||
        document.documentElement.dataset['eink'] === 'true' ||
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
      )
        return;
      const target = event.target as HTMLElement;
      if (target.closest('input, textarea, select, [contenteditable]')) return;
      // A nested scroller keeps its own gestures.
      for (let el: HTMLElement | null = target; el && el !== panel; el = el.parentElement) {
        const style = getComputedStyle(el);
        if (
          (el.scrollHeight > el.clientHeight && /auto|scroll/.test(style.overflowY)) ||
          (el.scrollWidth > el.clientWidth && /auto|scroll/.test(style.overflowX))
        )
          return;
      }
      const viewport = panel.closest<HTMLElement>('[data-overlayscrollbars-viewport]');
      if (!viewport || viewport.scrollHeight <= viewport.clientHeight) return;
      const edge =
        viewport.scrollTop <= 0
          ? 1
          : viewport.scrollTop >= viewport.scrollHeight - viewport.clientHeight - 1
            ? -1
            : 0;
      if (!edge) return;
      const touch = event.touches[0]!;
      pull = { x: touch.clientX, y: touch.clientY, edge, viewport };
    };
    const move = (event: TouchEvent) => {
      if (!pull) return;
      if (event.touches.length !== 1) {
        finish();
        return;
      }
      const touch = event.touches[0]!;
      const dx = touch.clientX - pull.x;
      const dy = touch.clientY - pull.y;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 8) return;
      if (Math.abs(dx) > Math.abs(dy) || dy * pull.edge <= 0) {
        finish();
        return;
      }
      const { viewport, edge } = pull;
      if (
        edge === 1
          ? viewport.scrollTop > 0
          : viewport.scrollTop < viewport.scrollHeight - viewport.clientHeight - 1
      ) {
        finish();
        return;
      }
      if (event.cancelable) event.preventDefault();
      const offset = edge * 96 * (1 - Math.exp((-0.35 * Math.abs(dy)) / 96));
      panel.style.transition = 'none';
      panel.style.transform = `translateY(${offset}px)`;
    };
    panel.addEventListener('touchstart', start, { passive: true });
    panel.addEventListener('touchmove', move, { passive: false });
    panel.addEventListener('touchend', finish);
    panel.addEventListener('touchcancel', finish);
    return () => {
      panel.removeEventListener('touchstart', start);
      panel.removeEventListener('touchmove', move);
      panel.removeEventListener('touchend', finish);
      panel.removeEventListener('touchcancel', finish);
      panel.style.transition = '';
      panel.style.transform = '';
    };
  }, [appService?.isAndroidApp, activePanel]);

  // Clear the deep-link request after the initial render has consumed it,
  // so the next dialog open doesn't stick on the same panel. Effect runs
  // once on mount; subsequent callers must call setRequestedPanel before
  // opening the dialog again.
  useEffect(() => {
    if (requestedPanel) setRequestedPanel(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSetActivePanel = (tab: SettingsPanelType) => {
    setActivePanel(tab);
    setFontPanelView('main-fonts');
    localStorage.setItem('lastConfigPanel', tab);
  };

  // sync localStorage and fontPanelView when activePanel changes
  const activePanelRef = useRef(activePanel);
  useEffect(() => {
    if (activePanelRef.current !== activePanel) {
      activePanelRef.current = activePanel;
      setFontPanelView('main-fonts');
      localStorage.setItem('lastConfigPanel', activePanel);
    }
  }, [activePanel, setFontPanelView]);

  const [resetFunctions, setResetFunctions] = useState<
    Record<SettingsPanelType, (() => void) | null>
  >({
    Font: null,
    Layout: null,
    Theme: null,
    Control: null,
    TTS: null,
    Language: null,
    AI: null,
    Integrations: null,
    Custom: null,
  });

  const registerResetFunction = (panel: SettingsPanelType, resetFn: () => void) => {
    setResetFunctions((prev) => ({ ...prev, [panel]: resetFn }));
  };

  const handleResetCurrentPanel = () => {
    const resetFn = resetFunctions[activePanel];
    if (resetFn) {
      resetFn();
    }
  };

  const handleClose = () => {
    setSettingsDialogOpen(false);
  };

  // Escape, Android Back and the mobile back arrow leave one level at a time:
  // a sub-page (Manage Fonts, Voice Library, an integrations form…) steps back
  // to the panel it was opened from, and only the panel itself closes the
  // dialog. See settingsSubPageBack.tsx.
  const handleBack = () => {
    if (stepBackSettingsSubPage()) return;
    handleClose();
  };

  useEffect(() => {
    if (activePanel === 'TTS' && !settings?.showTTSButton) {
      setActivePanel('Control');
    }
  }, [activePanel, settings?.showTTSButton]);

  // handle activeSettingsItemId: switch to correct panel and scroll to item
  useEffect(() => {
    if (!activeSettingsItemId) return;

    // parse panel from item id (format: settings.panel.itemName)
    const parts = activeSettingsItemId.split('.');
    if (parts.length >= 2) {
      const panelMap: Record<string, SettingsPanelType> = {
        font: 'Font',
        layout: 'Layout',
        theme: 'Theme',
        color: 'Theme',
        control: 'Control',
        tts: 'TTS',
        language: 'Language',
        ai: 'AI',
        integrations: 'Integrations',
        custom: 'Custom',
      };
      const panelKey = parts[1]?.toLowerCase();
      const targetPanel = panelMap[panelKey || ''];
      const isDisabled = tabConfig.find((t) => t.tab === targetPanel)?.disabled;
      if (targetPanel && !isDisabled && targetPanel !== activePanel) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- panel switch based on external navigation is intended
        setActivePanel(targetPanel);
      }
    }

    // scroll to item after panel renders
    const timeoutId = setTimeout(() => {
      const element = panelRef.current?.querySelector(
        `[data-setting-id="${activeSettingsItemId}"]`,
      );
      if (element) {
        element.scrollIntoView({ behavior: 'smooth', block: 'center' });
        element.classList.add('settings-highlight');
        setTimeout(() => element.classList.remove('settings-highlight'), 2000);
      }
      setActiveSettingsItemId(null);
    }, 100);

    return () => clearTimeout(timeoutId);
  }, [activeSettingsItemId, activePanel, setActiveSettingsItemId]);

  useEffect(() => {
    setFontPanelView('main-fonts');

    const container = tabsRef.current;
    if (!container) return;

    const checkButtonWidths = () => {
      const threshold = (container.clientWidth - 64) / tabConfig.filter((t) => !t.disabled).length;
      const hideLabel = Array.from(container.querySelectorAll('button')).some((button) => {
        const labelSpan = button.querySelector('span');
        const labelText = labelSpan?.textContent || '';
        const clone = button.cloneNode(true) as HTMLButtonElement;
        clone.style.position = 'absolute';
        clone.style.visibility = 'hidden';
        clone.style.width = 'auto';
        const cloneSpan = clone.querySelector('span');
        if (cloneSpan) {
          cloneSpan.classList.remove('hidden');
          cloneSpan.textContent = labelText;
        }
        document.body.appendChild(clone);
        const fullWidth = clone.scrollWidth;
        document.body.removeChild(clone);
        return fullWidth > threshold;
      });
      setShowAllTabLabels(!hideLabel);
    };

    // |scrollLeft| (Math.abs) handles RTL, where modern browsers use 0 → -max
    // for scrolling toward the visual-leading end of the strip.
    const updateScrollState = () => {
      const overflow = container.scrollWidth - container.clientWidth;
      const scrolled = Math.abs(container.scrollLeft);
      setCanScrollTabsForward(overflow > 1 && scrolled < overflow - 1);
    };

    const recompute = () => {
      checkButtonWidths();
      updateScrollState();
    };

    recompute();

    const resizeObserver = new ResizeObserver(recompute);
    resizeObserver.observe(container);
    const mutationObserver = new MutationObserver(recompute);
    mutationObserver.observe(container, {
      subtree: true,
      characterData: true,
    });
    container.addEventListener('scroll', updateScrollState, { passive: true });

    return () => {
      resizeObserver.disconnect();
      mutationObserver.disconnect();
      container.removeEventListener('scroll', updateScrollState);
    };
  }, [setFontPanelView, settings?.showTTSButton]);

  const handleScrollTabsForward = () => {
    const container = tabsRef.current;
    if (!container) return;
    const amount = container.clientWidth * 0.7;
    container.scrollBy({ left: isRtl ? -amount : amount, behavior: 'smooth' });
  };

  const currentPanel = tabConfig.find((tab) => tab.tab === activePanel);

  const windowControls = (
    <div className='flex h-full items-center justify-end gap-x-2'>
      <button
        onClick={handleOpenCommandPalette}
        aria-label={_('Search Settings')}
        title={`${_('Search Settings')} (${getCommandPaletteShortcut()})`}
        className='btn btn-ghost flex h-8 min-h-8 w-8 items-center justify-center p-0'
      >
        <MagnifyingGlass size={18} />
      </button>
      <Dropdown
        label={_('Settings Menu')}
        className='dropdown-bottom dropdown-end'
        buttonClassName='btn btn-ghost h-8 min-h-8 w-8 p-0 flex items-center justify-center'
        toggleButton={<DotsThreeVertical size={18} weight='bold' />}
      >
        <DialogMenu
          bookKey={bookKey}
          activePanel={activePanel}
          onReset={resetFunctions[activePanel] ? handleResetCurrentPanel : undefined}
          resetLabel={
            currentPanel ? _('Reset {{settings}}', { settings: currentPanel.label }) : undefined
          }
        />
      </Dropdown>
      <button
        onClick={handleClose}
        aria-label={_('Close')}
        className={
          'bg-base-300/65 eink:bg-transparent btn btn-ghost btn-circle hidden h-7 min-h-7 w-7 p-0 sm:flex'
        }
      >
        <X size={16} />
      </button>
    </div>
  );

  return (
    <Dialog
      isOpen={true}
      onClose={handleClose}
      // Back steps out of a sub-page before it closes the dialog.
      onBack={handleBack}
      // Settings sits in the overlay z-index scale (see ModalPortal.tsx) above
      // the RSVP immersive overlay (z-100) so dictionary management opened from
      // inside RSVP shows on top instead of behind it (#3235), and below the
      // modal layer (z-120) so a modal opened from inside Settings (e.g. Add
      // OPDS Catalog) renders on top. !important beats the Dialog's hardcoded z-50.
      className='modal-open z-[110]!'
      bgClassName={bookKey ? 'sm:bg-black/20!' : 'sm:bg-black/50!'}
      boxClassName={clsx(
        'sm:min-w-[520px] overflow-hidden not-eink:bg-base-200',
        appService?.isMobile && 'sm:max-w-[90%] sm:w-3/4',
      )}
      snapHeight={appService?.isMobile ? 0.7 : undefined}
      // Settings panels can be tall (Layout / Color especially); native
      // scrollbars vanish on Android/iOS webviews, so use OverlayScrollbars
      // to keep a visible, theme-aware track on every platform.
      useOverlayScroll
      header={
        <div className='flex w-full flex-col items-center'>
          <div className='-mt-2 flex w-full items-center justify-center pb-2 sm:hidden'>
            <button
              tabIndex={-1}
              aria-label={_('Back')}
              onClick={handleBack}
              className={
                'btn btn-ghost btn-circle absolute start-3 flex h-8 min-h-8 w-8 hover:bg-transparent focus:outline-hidden'
              }
            >
              <CaretLeft size={18} className='rtl:-scale-x-100' />
            </button>
            <div className='tab-title flex text-base font-semibold'>
              {currentPanel?.label || ''}
            </div>
            <div className='absolute end-3'>{windowControls}</div>
          </div>
          <div className='flex w-full flex-row items-center justify-between'>
            <div
              ref={tabsRef}
              role='group'
              aria-label={_('Settings Panels') + ' - ' + (currentPanel?.label || '')}
              className={clsx(
                'dialog-tabs flex h-11 w-full items-center gap-1 overflow-x-auto px-1 sm:h-10 sm:px-0',
              )}
              style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
            >
              {tabConfig
                .filter((t) => !t.disabled)
                .map(({ tab, icon: Icon, label }) => {
                  const isActiveTab = activePanel === tab;
                  return (
                    <button
                      key={tab}
                      type='button'
                      data-tab={tab}
                      tabIndex={0}
                      title={label}
                      aria-label={label}
                      aria-current={isActiveTab ? 'true' : undefined}
                      className={clsx(
                        'btn btn-ghost text-base-content h-10 min-h-10 flex-1 shrink-0 justify-center rounded-xl px-1.5 sm:btn-sm sm:h-8 sm:min-h-8 sm:flex-none sm:gap-1.5 sm:rounded-lg sm:px-2.5',
                        isActiveTab
                          ? 'bg-primary/14 text-primary sm:btn-active sm:text-base-content eink-bordered font-semibold'
                          : 'text-base-content/65 hover:text-base-content',
                      )}
                      onClick={() => handleSetActivePanel(tab)}
                    >
                      <Icon
                        size={20}
                        weight={isActiveTab ? 'duotone' : 'regular'}
                        className='me-0 shrink-0'
                      />
                      <span
                        className={clsx(
                          'hidden sm:inline',
                          !(showAllTabLabels || isActiveTab) && 'hidden!',
                        )}
                      >
                        {label}
                      </span>
                    </button>
                  );
                })}
            </div>
            {canScrollTabsForward && (
              <button
                type='button'
                onClick={handleScrollTabsForward}
                aria-label={_('Scroll tabs')}
                title={_('Scroll tabs')}
                tabIndex={-1}
                className='btn btn-ghost btn-circle flex h-8 min-h-8 w-8 shrink-0 items-center justify-center p-0'
              >
                <CaretRight size={18} className='rtl:-scale-x-100' />
              </button>
            )}
            <div className='hidden sm:flex'>{windowControls}</div>
          </div>
        </div>
      }
    >
      <SettingsSubPageBackScope>
        <div
          ref={panelRef}
          role='group'
          aria-label={`${_(currentPanel?.label || '')} - ${_('Settings')}`}
        >
          {activePanel === 'Font' && (
            <FontPanel
              bookKey={bookKey}
              onRegisterReset={(fn) => registerResetFunction('Font', fn)}
            />
          )}
          {activePanel === 'Layout' && (
            <LayoutPanel
              bookKey={bookKey}
              onRegisterReset={(fn) => registerResetFunction('Layout', fn)}
            />
          )}
          {activePanel === 'Theme' && (
            <ThemePanel
              bookKey={bookKey}
              onRegisterReset={(fn) => registerResetFunction('Theme', fn)}
            />
          )}
          {activePanel === 'Control' && (
            <ControlPanel
              bookKey={bookKey}
              onRegisterReset={(fn) => registerResetFunction('Control', fn)}
            />
          )}
          {activePanel === 'TTS' && (
            <TTSPanel
              bookKey={bookKey}
              onRegisterReset={(fn) => registerResetFunction('TTS', fn)}
            />
          )}
          {activePanel === 'Language' && (
            <LangPanel
              bookKey={bookKey}
              onRegisterReset={(fn) => registerResetFunction('Language', fn)}
            />
          )}
          {activePanel === 'AI' && <AIPanel />}
          {activePanel === 'Integrations' && <IntegrationsPanel />}
          {activePanel === 'Custom' && (
            <MiscPanel
              bookKey={bookKey}
              onRegisterReset={(fn) => registerResetFunction('Custom', fn)}
            />
          )}
        </div>
      </SettingsSubPageBackScope>
    </Dialog>
  );
};

export default SettingsDialog;
