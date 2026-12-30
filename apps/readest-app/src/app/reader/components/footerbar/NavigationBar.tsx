import clsx from 'clsx';
import React from 'react';
import {
  GearSix,
  Headphones,
  ListBullets,
  Palette,
  SlidersHorizontal,
  TextAa,
} from '@/components/icons';
import { useEnv } from '@/context/EnvContext';
import { useReaderStore } from '@/store/readerStore';
import { useSettingsStore } from '@/store/settingsStore';
import { useTranslation } from '@/hooks/useTranslation';
import { useSidebarStore } from '@/store/sidebarStore';
import { useResponsiveSize } from '@/hooks/useResponsiveSize';
import Button from '@/components/Button';
import { Insets } from '@/types/misc';

interface NavigationBarProps {
  bookKey: string;
  actionTab: string;
  gridInsets: Insets;
  forceMobileLayout: boolean;
  // Keeps the row clear of iPhone Duo's side status strip (#6307).
  insetStyle?: React.CSSProperties;
  onSetActionTab: (tab: string) => void;
}

export const NavigationBar: React.FC<NavigationBarProps> = ({
  bookKey,
  actionTab,
  gridInsets,
  forceMobileLayout,
  insetStyle,
  onSetActionTab,
}) => {
  const isMobile = forceMobileLayout || window.innerWidth < 640 || window.innerHeight < 640;
  const _ = useTranslation();
  const { appService } = useEnv();
  const showTTSButton = useSettingsStore((s) => !!s.settings.showTTSButton);
  const { getViewState } = useReaderStore();
  const { isSideBarVisible, isSideBarPinned } = useSidebarStore();

  const viewState = getViewState(bookKey);
  const iconSize = useResponsiveSize(20);
  const navPadding = isMobile ? `${gridInsets.bottom * 0.33 + 12}px` : '0px';

  return (
    <div
      className={clsx(
        'not-eink:rf-surface-glass eink:bg-base-100 z-30 mt-auto flex w-full justify-between px-6 py-2.5',
        'not-eink:border-base-content/10 eink:border-base-content border-t',
        !forceMobileLayout && 'sm:hidden',
      )}
      style={{
        paddingBottom: appService?.isAndroidApp
          ? `calc(env(safe-area-inset-bottom) + 12px)`
          : navPadding,
        ...insetStyle,
      }}
    >
      {isSideBarVisible && isSideBarPinned ? null : (
        <Button
          label={_('Table of Contents')}
          icon={<ListBullets size={iconSize} />}
          onClick={() => onSetActionTab('toc')}
        />
      )}
      <Button
        label={_('Color')}
        icon={
          <Palette
            size={iconSize}
            weight={actionTab === 'color' ? 'duotone' : 'regular'}
            className={clsx(actionTab === 'color' && 'text-primary')}
          />
        }
        onClick={() => onSetActionTab('color')}
      />
      <Button
        label={_('Reading Progress')}
        icon={
          <SlidersHorizontal
            size={iconSize}
            weight={actionTab === 'progress' ? 'duotone' : 'regular'}
            className={clsx(actionTab === 'progress' && 'text-primary')}
          />
        }
        onClick={() => onSetActionTab('progress')}
      />
      <Button
        label={_('Font & Layout')}
        icon={
          <TextAa
            size={iconSize}
            weight={actionTab === 'font' ? 'duotone' : 'regular'}
            className={clsx(actionTab === 'font' && 'text-primary')}
          />
        }
        onClick={() => onSetActionTab('font')}
      />
      {showTTSButton && (
        <Button
          label={_('Speak')}
          icon={
            <Headphones
              size={iconSize}
              weight={viewState?.ttsEnabled ? 'duotone' : 'regular'}
              className={viewState?.ttsEnabled ? 'text-primary' : ''}
            />
          }
          onClick={() => onSetActionTab('tts')}
        />
      )}
      <Button
        label={_('Settings')}
        icon={<GearSix size={iconSize} />}
        onClick={() => onSetActionTab('settings')}
      />
    </div>
  );
};
