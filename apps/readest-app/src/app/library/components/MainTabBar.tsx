import clsx from 'clsx';
import React from 'react';
import { Books, ChartBar, House } from '@/components/icons';
import { useEnv } from '@/context/EnvContext';
import { useTranslation } from '@/hooks/useTranslation';
import { useSettingsStore } from '@/store/settingsStore';
import { useThemeStore } from '@/store/themeStore';
import { hapticSelection } from '@/utils/haptics';

export type MainTab = 'home' | 'library' | 'stats';

interface MainTabBarProps {
  activeTab: MainTab;
  onChange: (tab: MainTab) => void;
  hidden?: boolean;
}

const TABS: ReadonlyArray<{
  id: MainTab;
  labelKey: string;
  icon: React.ComponentType<{
    size?: number;
    weight?: 'regular' | 'duotone' | 'fill';
    className?: string;
  }>;
}> = [
  { id: 'home', labelKey: 'Home', icon: House },
  { id: 'library', labelKey: 'Library', icon: Books },
  { id: 'stats', labelKey: 'Statistics', icon: ChartBar },
];

const isEditableElement = (el: EventTarget | null): boolean => {
  if (!(el instanceof HTMLElement)) return false;
  const tag = el.tagName;
  if (tag === 'TEXTAREA') return true;
  if (tag === 'INPUT') {
    const type = (el as HTMLInputElement).type;
    return !['checkbox', 'radio', 'range', 'button', 'submit', 'reset', 'file', 'color'].includes(
      type,
    );
  }
  return el.isContentEditable;
};

export const MainTabBar: React.FC<MainTabBarProps> = ({ activeTab, onChange, hidden = false }) => {
  const _ = useTranslation();
  const { appService } = useEnv();
  const { safeAreaInsets } = useThemeStore();
  const { settings } = useSettingsStore();
  const isEink = !!settings.globalViewSettings?.isEink;
  const [keyboardOpen, setKeyboardOpen] = React.useState(false);

  React.useEffect(() => {
    if (!appService?.isMobileApp || typeof window === 'undefined') return;
    // Track baseline height per orientation because `interactive-widget=resizes-content`
    // shrinks `window.innerHeight` alongside `visualViewport.height` on Android.
    let baselineHeight = Math.max(window.innerHeight, window.visualViewport?.height ?? 0);
    let focusedEditable = isEditableElement(document.activeElement);

    const updateKeyboardState = () => {
      const currentHeight = window.visualViewport?.height ?? window.innerHeight;
      if (!focusedEditable && currentHeight > baselineHeight) {
        baselineHeight = currentHeight;
      }
      const heightShrunk = baselineHeight > 0 && currentHeight < baselineHeight * 0.78;
      setKeyboardOpen(heightShrunk || (focusedEditable && currentHeight < baselineHeight * 0.92));
    };

    let orientTimer: ReturnType<typeof setTimeout> | null = null;
    let blurTimer: ReturnType<typeof setTimeout> | null = null;

    const handleOrientation = () => {
      if (orientTimer) clearTimeout(orientTimer);
      orientTimer = setTimeout(() => {
        orientTimer = null;
        baselineHeight = Math.max(window.innerHeight, window.visualViewport?.height ?? 0);
        updateKeyboardState();
      }, 250);
    };

    const handleFocusIn = (e: FocusEvent) => {
      if (isEditableElement(e.target)) {
        focusedEditable = true;
        updateKeyboardState();
      }
    };

    const handleFocusOut = () => {
      focusedEditable = false;
      if (blurTimer) clearTimeout(blurTimer);
      blurTimer = setTimeout(() => {
        blurTimer = null;
        updateKeyboardState();
      }, 120);
    };

    window.visualViewport?.addEventListener('resize', updateKeyboardState);
    window.addEventListener('resize', updateKeyboardState);
    window.addEventListener('orientationchange', handleOrientation);
    document.addEventListener('focusin', handleFocusIn);
    document.addEventListener('focusout', handleFocusOut);

    return () => {
      if (orientTimer) clearTimeout(orientTimer);
      if (blurTimer) clearTimeout(blurTimer);
      window.visualViewport?.removeEventListener('resize', updateKeyboardState);
      window.removeEventListener('resize', updateKeyboardState);
      window.removeEventListener('orientationchange', handleOrientation);
      document.removeEventListener('focusin', handleFocusIn);
      document.removeEventListener('focusout', handleFocusOut);
    };
  }, [appService?.isMobileApp]);

  if (hidden || keyboardOpen) return null;

  const bottomInset = appService?.hasSafeAreaInset ? (safeAreaInsets?.bottom ?? 0) : 0;

  return (
    <nav
      aria-label={_('Main Navigation')}
      data-testid='main-tab-bar'
      className={clsx(
        'rf-nav-bar shrink-0 select-none',
        isEink
          ? 'bg-base-100 border-base-content'
          : 'bg-[var(--surface-elevated)] border-[var(--border-subtle)]',
      )}
      style={{
        paddingBottom: bottomInset > 0 ? `${bottomInset}px` : undefined,
        paddingTop: appService?.hasTrafficLight ? '38px' : undefined,
      }}
    >
      {/* Brand header shown only on tablet rail / desktop sidebar */}
      <div className='rf-nav-brand' aria-hidden='true'>
        <img src='/icon-192.png' alt='' draggable={false} className='h-8 w-8 shrink-0 rounded-lg' />
        <span className='rf-nav-brand-text text-base-content'>ReadFlow</span>
      </div>

      <div role='tablist' className='rf-nav-items flex'>
        {TABS.map((tab) => {
          const active = tab.id === activeTab;
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type='button'
              role='tab'
              aria-selected={active}
              aria-label={_(tab.labelKey)}
              title={_(tab.labelKey)}
              onClick={() => {
                if (!active) hapticSelection(appService?.hasHaptics);
                onChange(tab.id);
              }}
              className={clsx(
                'rf-nav-item relative flex transition-colors duration-150 active:scale-[0.97]',
                active
                  ? isEink
                    ? 'bg-base-content text-base-100 font-semibold'
                    : 'text-primary md:bg-primary/12 font-semibold'
                  : 'text-base-content/60 hover:text-base-content md:hover:bg-base-200/70 font-medium',
              )}
            >
              <span className={clsx('rf-nav-icon-pill', active && !isEink && 'bg-primary/12')}>
                <Icon size={20} weight={active ? 'duotone' : 'regular'} />
              </span>
              <span className='rf-nav-label truncate'>{_(tab.labelKey)}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};

export default MainTabBar;
