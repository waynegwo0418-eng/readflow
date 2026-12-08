import clsx from 'clsx';
import React from 'react';
import {
  PiBooks,
  PiBooksFill,
  PiChartBar,
  PiChartBarFill,
  PiHouse,
  PiHouseFill,
} from 'react-icons/pi';
import { useEnv } from '@/context/EnvContext';
import { useTranslation } from '@/hooks/useTranslation';
import { useSettingsStore } from '@/store/settingsStore';
import { useThemeStore } from '@/store/themeStore';
import { triggerHaptic } from '@/utils/haptics';

export type MainTab = 'home' | 'library' | 'stats';

interface MainTabBarProps {
  activeTab: MainTab;
  onChange: (tab: MainTab) => void;
  hidden?: boolean;
}

const TABS: ReadonlyArray<{
  id: MainTab;
  labelKey: string;
  icon: React.ComponentType<{ className?: string }>;
  activeIcon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'home', labelKey: 'Home', icon: PiHouse, activeIcon: PiHouseFill },
  { id: 'library', labelKey: 'Library', icon: PiBooks, activeIcon: PiBooksFill },
  { id: 'stats', labelKey: 'Statistics', icon: PiChartBar, activeIcon: PiChartBarFill },
];

export const MainTabBar: React.FC<MainTabBarProps> = ({ activeTab, onChange, hidden = false }) => {
  const _ = useTranslation();
  const { appService } = useEnv();
  const { safeAreaInsets } = useThemeStore();
  const { settings } = useSettingsStore();
  const isEink = !!settings.globalViewSettings?.isEink;
  const [keyboardOpen, setKeyboardOpen] = React.useState(false);

  React.useEffect(() => {
    if (!appService?.isMobileApp || typeof window === 'undefined' || !window.visualViewport) return;
    const vv = window.visualViewport;
    const check = () => {
      setKeyboardOpen(vv.height < window.innerHeight * 0.75);
    };
    vv.addEventListener('resize', check);
    return () => vv.removeEventListener('resize', check);
  }, [appService?.isMobileApp]);

  if (hidden || keyboardOpen) return null;

  const activeIndex = Math.max(
    0,
    TABS.findIndex((t) => t.id === activeTab),
  );
  const bottomInset = appService?.hasSafeAreaInset ? (safeAreaInsets?.bottom ?? 0) : 0;

  return (
    <nav
      aria-label={_('Main Navigation')}
      data-testid='main-tab-bar'
      className='pointer-events-none fixed right-0 left-0 z-30 flex justify-center px-4'
      style={{ bottom: `${Math.max(12, bottomInset + 8)}px` }}
    >
      <div
        role='tablist'
        className={clsx(
          'pointer-events-auto relative grid grid-cols-3 rounded-full p-1',
          isEink
            ? 'bg-base-100 border-base-content border shadow-none'
            : 'bg-base-100/80 border-base-content/10 border shadow-lg backdrop-blur-xl',
        )}
        style={{ width: 'min(320px, calc(100vw - 2rem))' }}
      >
        {/* Sliding active pill indicator */}
        <span
          aria-hidden='true'
          className={clsx(
            'pointer-events-none absolute top-1 bottom-1 left-1 rounded-full',
            isEink
              ? 'bg-base-content'
              : 'bg-primary/14 transition-transform duration-250 ease-out will-change-transform',
          )}
          style={{
            width: 'calc((100% - 8px) / 3)',
            transform: `translate3d(${activeIndex * 100}%, 0, 0)`,
          }}
        />

        {TABS.map((tab) => {
          const active = tab.id === activeTab;
          const Icon = active ? tab.activeIcon : tab.icon;
          return (
            <button
              key={tab.id}
              type='button'
              role='tab'
              aria-selected={active}
              onClick={() => {
                if (tab.id !== activeTab) {
                  triggerHaptic('selection', appService?.hasHaptics);
                }
                onChange(tab.id);
              }}
              className={clsx(
                'relative z-10 flex h-11 touch-manipulation flex-col items-center justify-center gap-0.5 rounded-full text-[11px] font-semibold transition-colors',
                active
                  ? isEink
                    ? 'text-base-100'
                    : 'text-primary'
                  : 'text-base-content/65 hover:text-base-content',
              )}
            >
              <Icon className='h-5 w-5' />
              <span className='leading-none'>{_(tab.labelKey)}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};

export default MainTabBar;
