import clsx from 'clsx';
import React from 'react';
import { useEnv } from '@/context/EnvContext';
import { saveSysSettings } from '@/helpers/settings';
import { useTranslation } from '@/hooks/useTranslation';
import { useSettingsStore } from '@/store/settingsStore';
import type { MenuAnimationStyle, UiSurfaceStyle } from '@/types/settings';
import { Toggle } from '@/components/primitives/toggle';
import { SectionTitle, SettingLabel } from '../primitives';

const STYLE_CARDS: ReadonlyArray<{
  id: UiSurfaceStyle;
  labelKey: string;
  descKey: string;
}> = [
  {
    id: 'minimal',
    labelKey: 'Minimal Style',
    descKey: 'Clean, quiet contrast with crisp hairline borders',
  },
  {
    id: 'liquid-glass',
    labelKey: 'Liquid Glass',
    descKey: 'Translucent frosted glass layers with subtle reflections',
  },
  {
    id: 'material',
    labelKey: 'Material Tone',
    descKey: 'Warm layered surfaces with gentle tactile elevation',
  },
];

const UiAppearanceSection: React.FC = () => {
  const _ = useTranslation();
  const { envConfig } = useEnv();
  const { settings } = useSettingsStore();

  const isEink = !!settings?.globalViewSettings?.isEink;
  const uiStyle: UiSurfaceStyle = settings?.uiStyle ?? 'minimal';
  const liquidGlassOpacity = settings?.liquidGlassOpacity ?? 0.78;
  const liquidGlassOutline = settings?.liquidGlassOutline !== false;
  const menuAnimationStyle: MenuAnimationStyle = settings?.menuAnimationStyle ?? 'liquid';
  const bookOpenHeroTransition = settings?.bookOpenHeroTransition !== false;

  const updateSystemSetting = <K extends keyof typeof settings>(
    key: K,
    value: (typeof settings)[K],
  ) => {
    saveSysSettings(envConfig, key, value);
  };

  return (
    <div className='space-y-4'>
      <div className='flex items-center justify-between'>
        <SectionTitle>{_('Display & Appearance')}</SectionTitle>
      </div>

      {/* 3 Style Presets */}
      <div
        role='radiogroup'
        aria-label={_('Display Style')}
        className='grid grid-cols-3 gap-2.5 px-1'
      >
        {STYLE_CARDS.map((card) => {
          const active = uiStyle === card.id;
          return (
            <button
              key={card.id}
              type='button'
              role='radio'
              aria-checked={active}
              disabled={isEink}
              onClick={() => updateSystemSetting('uiStyle', card.id)}
              className={clsx(
                'flex flex-col items-start rounded-2xl border p-3 text-left transition-all',
                active
                  ? 'border-primary bg-primary/8 ring-primary/25 ring-1'
                  : 'border-base-content/12 bg-base-100/70 hover:border-base-content/25',
                isEink && 'cursor-not-allowed opacity-50',
              )}
            >
              {/* Visual Mini-Preview */}
              <div
                aria-hidden='true'
                className={clsx(
                  'mb-2 flex h-9 w-full items-center justify-center rounded-xl border',
                  card.id === 'minimal' && 'border-base-content/12 bg-base-100',
                  card.id === 'liquid-glass' &&
                    'border-white/35 bg-gradient-to-br from-sky-400/20 via-base-100/60 to-indigo-400/20 backdrop-blur-md',
                  card.id === 'material' && 'border-base-content/8 bg-base-200 shadow-xs',
                )}
              >
                <span className='bg-primary/60 h-2 w-8 rounded-full' />
              </div>
              <span className='text-base-content text-xs font-semibold leading-tight'>
                {_(card.labelKey)}
              </span>
              <span className='text-base-content/55 mt-1 line-clamp-2 text-[10px] leading-snug'>
                {_(card.descKey)}
              </span>
            </button>
          );
        })}
      </div>

      {/* Liquid Glass Parameters */}
      {uiStyle === 'liquid-glass' && !isEink && (
        <div className='border-base-content/10 bg-base-200/45 space-y-3 rounded-2xl border p-3.5'>
          <div className='flex items-center justify-between gap-3'>
            <SettingLabel>{_('Glass Transparency')}</SettingLabel>
            <div className='flex items-center gap-2.5'>
              <input
                type='range'
                min={50}
                max={95}
                step={1}
                aria-label={_('Glass Transparency')}
                value={Math.round(liquidGlassOpacity * 100)}
                onChange={(e) =>
                  updateSystemSetting('liquidGlassOpacity', Number(e.target.value) / 100)
                }
                className='range range-xs range-primary w-28 sm:w-36'
              />
              <span className='text-base-content/75 w-9 text-right text-xs tabular-nums'>
                {Math.round(liquidGlassOpacity * 100)}%
              </span>
            </div>
          </div>

          <label className='flex cursor-pointer items-center justify-between gap-3'>
            <SettingLabel>{_('Glass Specular Outline')}</SettingLabel>
            <Toggle
              checked={liquidGlassOutline}
              onChange={() => updateSystemSetting('liquidGlassOutline', !liquidGlassOutline)}
            />
          </label>
        </div>
      )}

      {/* Menu Animation Style */}
      <div className='flex items-center justify-between gap-3 px-4'>
        <SettingLabel>{_('Menu Animation')}</SettingLabel>
        <div
          role='radiogroup'
          aria-label={_('Menu Animation')}
          className='bg-base-200 border-base-content/10 grid grid-cols-2 rounded-full border p-0.5'
        >
          {(['liquid', 'normal'] as const).map((mode) => {
            const active = menuAnimationStyle === mode;
            return (
              <button
                key={mode}
                type='button'
                role='radio'
                aria-checked={active}
                disabled={isEink}
                onClick={() => updateSystemSetting('menuAnimationStyle', mode)}
                className={clsx(
                  'rounded-full px-3 py-1 text-xs font-medium transition-colors',
                  active
                    ? 'bg-primary text-primary-content shadow-2xs'
                    : 'text-base-content/70 hover:text-base-content',
                )}
              >
                {mode === 'liquid' ? _('Liquid Spring') : _('Normal')}
              </button>
            );
          })}
        </div>
      </div>

      {/* Hero Book Open Transition */}
      <label className='flex cursor-pointer items-center justify-between px-4'>
        <SettingLabel>{_('Book Open Hero Transition')}</SettingLabel>
        <Toggle
          checked={bookOpenHeroTransition}
          disabled={isEink}
          onChange={() => updateSystemSetting('bookOpenHeroTransition', !bookOpenHeroTransition)}
        />
      </label>
    </div>
  );
};

export default UiAppearanceSection;
