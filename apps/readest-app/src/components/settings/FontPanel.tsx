import clsx from 'clsx';
import React, { useEffect, useState } from 'react';

import {
  CJK_EXCLUDE_PATTENS,
  CJK_FONTS_PATTENS,
  CJK_SANS_SERIF_FONTS,
  CJK_SERIF_FONTS,
  IOS_FONTS,
  LINUX_FONTS,
  MACOS_FONTS,
  MONOSPACE_FONTS,
  NON_FREE_FONTS,
  SANS_SERIF_FONTS,
  SERIF_FONTS,
  WINDOWS_FONTS,
} from '@/services/constants';
import { useEnv } from '@/context/EnvContext';
import { useReaderStore } from '@/store/readerStore';
import { useTranslation } from '@/hooks/useTranslation';
import { useSettingsStore } from '@/store/settingsStore';
import { useCustomFontStore } from '@/store/customFontStore';
import { getOSPlatform, isCJKEnv } from '@/utils/misc';
import { getSysFontsList } from '@/utils/bridge';
import { isCJKStr } from '@/utils/lang';
import { eventDispatcher } from '@/utils/event';
import { mountCustomFont } from '@/styles/fonts';
import {
  CLOUD_CJK_FONT_ALIASES,
  downloadMoonFontFile,
  fetchMoonFontCatalog,
  findMoonFontForAlias,
  isOnDemandCloudCJKFont,
} from '@/services/fontStore/moonFontStore';
import { isTauriAppPlatform } from '@/services/environment';
import { useResetViewSettings } from '@/hooks/useResetSettings';
import { saveViewSettings } from '@/helpers/settings';
import type { ViewSettings } from '@/types/book';
import { SettingsPanelPanelProp } from './SettingsDialog';
import {
  BoxedList,
  NavigationRow,
  SettingLabel,
  SettingsRow,
  SettingsSwitchRow,
} from './primitives';
import NumberInput from './NumberInput';
import FontDropdown from './FontDropDown';
import CustomFonts from './CustomFonts';
import { Toggle } from '../primitives/toggle';

const genCJKFontsList = (sysFonts: string[]) => {
  return Array.from(new Set([...sysFonts, ...CJK_SERIF_FONTS, ...CJK_SANS_SERIF_FONTS]))
    .filter((font) => CJK_FONTS_PATTENS.test(font) || isCJKStr(font))
    .filter((font) => !CJK_EXCLUDE_PATTENS.test(font))
    .sort((a, b) => a.localeCompare(b));
};

const isSymbolicFontName = (font: string) =>
  /emoji|icons|symbol|dingbats|ornaments|webdings|wingdings|miuiex/i.test(font);

interface FontFaceProps {
  className?: string;
  family: string;
  label: string;
  options: string[];
  moreOptions?: string[];
  selected: string;
  onSelect: (option: string) => void;
  'data-setting-id'?: string;
}

const handleFontFaceFont = (option: string, family: string) => {
  return `'${option}', ${family}`;
};

const filterNonFreeFonts = (font: string) => {
  return !['android', 'linux'].includes(getOSPlatform()) || !NON_FREE_FONTS.includes(font);
};

const FontFace = ({
  className,
  family,
  label,
  options,
  moreOptions,
  selected,
  onSelect,
  'data-setting-id': settingId,
}: FontFaceProps) => {
  const _ = useTranslation();
  return (
    <div
      className={clsx('flex h-14 items-center justify-between pe-4', className)}
      data-setting-id={settingId}
    >
      <SettingLabel className='min-w-10'>{label}</SettingLabel>
      <FontDropdown
        family={family}
        options={options.map((option) => ({ option, label: _(option) }))}
        moreOptions={moreOptions?.map((option) => ({ option, label: option })) ?? []}
        selected={selected}
        onSelect={onSelect}
        onGetFontFamily={handleFontFaceFont}
      />
    </div>
  );
};

const FontPanel: React.FC<SettingsPanelPanelProp> = ({ bookKey, onRegisterReset }) => {
  const _ = useTranslation();
  const { envConfig, appService } = useEnv();
  const { getView, getViewSettings } = useReaderStore();
  const { settings, fontPanelView, setFontPanelView } = useSettingsStore();
  const {
    fonts: allCustomFonts,
    addFont,
    loadFont,
    saveCustomFonts,
    getFontFamilies,
  } = useCustomFontStore();
  const viewSettings = getViewSettings(bookKey) || settings.globalViewSettings;
  const view = getView(bookKey);

  const fontFamilyOptions = [
    {
      option: 'Serif',
      label: _('Serif Font'),
    },
    {
      option: 'Sans-serif',
      label: _('Sans-Serif Font'),
    },
  ];

  const osPlatform = getOSPlatform();
  let defaultSysFonts: string[] = [];
  switch (osPlatform) {
    case 'macos':
      defaultSysFonts = MACOS_FONTS;
      break;
    case 'windows':
      defaultSysFonts = WINDOWS_FONTS;
      break;
    case 'linux':
      defaultSysFonts = LINUX_FONTS;
      break;
    case 'ios':
      defaultSysFonts = IOS_FONTS;
      break;
    case 'android':
      defaultSysFonts = [];
      break;
    default:
      break;
  }
  const [sysFonts, setSysFonts] = useState<string[]>(defaultSysFonts);
  const [defaultFont, setDefaultFont] = useState(viewSettings.defaultFont);
  const [defaultFontSize, setDefaultFontSize] = useState(viewSettings.defaultFontSize);
  const [minFontSize, setMinFontSize] = useState(viewSettings.minimumFontSize);
  const [overrideFont, setOverrideFont] = useState(viewSettings.overrideFont);
  const [defaultCJKFont, setDefaultCJKFont] = useState(viewSettings.defaultCJKFont);
  const [serifFont, setSerifFont] = useState(viewSettings.serifFont);
  const [sansSerifFont, setSansSerifFont] = useState(viewSettings.sansSerifFont);
  const [monospaceFont, setMonospaceFont] = useState(viewSettings.monospaceFont);
  const [ignorePublisherFonts, setIgnorePublisherFonts] = useState(
    viewSettings.ignorePublisherFonts ?? [],
  );
  const [fontWeight, setFontWeight] = useState(viewSettings.fontWeight);

  const [customFonts, setCustomFonts] = useState<string[]>(getFontFamilies());
  const [CJKFonts, setCJKFonts] = useState<string[]>(() => {
    return genCJKFontsList([...customFonts, ...sysFonts]);
  });

  const resetToDefaults = useResetViewSettings();

  const handleReset = () => {
    resetToDefaults({
      defaultFont: setDefaultFont,
      defaultFontSize: setDefaultFontSize,
      minimumFontSize: setMinFontSize,
      overrideFont: setOverrideFont,
      defaultCJKFont: setDefaultCJKFont,
      serifFont: setSerifFont,
      sansSerifFont: setSansSerifFont,
      monospaceFont: setMonospaceFont,
      ignorePublisherFonts: setIgnorePublisherFonts,
      fontWeight: setFontWeight,
    });
  };

  const handleManageCustomFonts = () => {
    setFontPanelView('custom-fonts');
  };

  const [downloadingCloudFont, setDownloadingCloudFont] = useState<string | null>(null);

  const isCJKFontChoice = (font: string) =>
    CJK_SERIF_FONTS.includes(font) || CJK_FONTS_PATTENS.test(font) || isCJKStr(font);

  const resolveAndApplyFontChoice = async (font: string, target: 'serif' | 'cjk') => {
    let resolvedFamily = font;
    if (isOnDemandCloudCJKFont(font)) {
      const aliasKeywords = (CLOUD_CJK_FONT_ALIASES[font] ?? [font]).map((k) => k.toLowerCase());
      const installedMatch = allCustomFonts.find((f) => {
        const hay = `${f.family || ''} ${f.name || ''}`.toLowerCase();
        return aliasKeywords.some((kw) => hay.includes(kw));
      });
      if (installedMatch) {
        resolvedFamily = installedMatch.family || installedMatch.name;
      } else if (!downloadingCloudFont) {
        setDownloadingCloudFont(font);
        eventDispatcher.dispatch('toast', {
          type: 'info',
          message: _('Downloading font "{{font}}" for offline use…', { font: _(font) }),
        });
        try {
          const catalog = await fetchMoonFontCatalog();
          const item = findMoonFontForAlias(font, catalog);
          if (!item) {
            throw new Error(
              _('Font "{{font}}" was not found in the font store', { font: _(font) }),
            );
          }
          const file = await downloadMoonFontFile(item);
          const fontInfo = await appService?.importFont(file);
          if (!fontInfo) {
            throw new Error(_('Failed to import font locally'));
          }
          const customFont = addFont(fontInfo.path, {
            name: fontInfo.name,
            family: fontInfo.family,
            style: fontInfo.style,
            weight: fontInfo.weight,
            variable: fontInfo.variable,
            contentId: fontInfo.contentId,
            bundleDir: fontInfo.bundleDir,
            byteSize: fontInfo.byteSize,
          });
          saveCustomFonts(envConfig);
          if (customFont && !customFont.error) {
            const loadedFont = await loadFont(envConfig, customFont.id);
            mountCustomFont(document, loadedFont);
            view?.renderer.getContents().forEach(({ doc }) => {
              if (doc) mountCustomFont(doc, loadedFont);
            });
            resolvedFamily = loadedFont.family || loadedFont.name || font;
          }
          eventDispatcher.dispatch('toast', {
            type: 'info',
            message: _('Font "{{font}}" cached offline and applied', { font: _(font) }),
          });
        } catch (err) {
          eventDispatcher.dispatch('toast', {
            type: 'error',
            message:
              err instanceof Error
                ? `下载字体失败：${err.message}`
                : `无法下载字体「${_(font)}」，请在联网状态重试`,
          });
          setDownloadingCloudFont(null);
          return;
        } finally {
          setDownloadingCloudFont(null);
        }
      }
    }

    if (target === 'serif') {
      setSerifFont(resolvedFamily);
      if (isCJKFontChoice(font)) {
        setDefaultCJKFont(resolvedFamily);
        setDefaultFont('Serif');
      }
    } else {
      setDefaultCJKFont(resolvedFamily);
    }
  };

  const handleBackToMain = () => {
    setFontPanelView('main-fonts');
  };

  useEffect(() => {
    onRegisterReset(handleReset);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appService]);

  useEffect(() => {
    setCJKFonts((prev) => {
      const newFonts = genCJKFontsList([...customFonts, ...sysFonts]);
      return prev.length !== newFonts.length ? newFonts : prev;
    });
  }, [customFonts, sysFonts]);

  useEffect(() => {
    setCustomFonts(getFontFamilies());
  }, [allCustomFonts, getFontFamilies]);

  useEffect(() => {
    setSerifFont(viewSettings.serifFont);
    setSansSerifFont(viewSettings.sansSerifFont);
    setMonospaceFont(viewSettings.monospaceFont);
  }, [viewSettings.serifFont, viewSettings.sansSerifFont, viewSettings.monospaceFont]);

  useEffect(() => {
    if (isTauriAppPlatform() && appService && !appService.isAndroidApp) {
      getSysFontsList().then((res) => {
        if (res.error || Object.keys(res.fonts).length === 0) {
          console.error('Failed to get system fonts list:', res.error);
          return;
        }
        const processedFonts: string[] = [];
        Object.entries(res.fonts).forEach(([fontName, fontFamily]) => {
          if (!fontName || isSymbolicFontName(fontName)) return;

          const fontsInFamily = Object.entries(res.fonts).filter(
            ([_, family]) => family === fontFamily,
          );

          if (fontsInFamily.length === 1) {
            processedFonts.push(fontFamily);
          } else {
            processedFonts.push(fontName);
          }
        });
        setSysFonts([...new Set(processedFonts)].sort((a, b) => a.localeCompare(b)));
      });
    }
  }, [appService]);

  useEffect(() => {
    if (defaultFont === viewSettings.defaultFont) return;
    saveViewSettings(envConfig, bookKey, 'defaultFont', defaultFont);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defaultFont]);

  useEffect(() => {
    if (defaultCJKFont === viewSettings.defaultCJKFont) return;
    saveViewSettings(envConfig, bookKey, 'defaultCJKFont', defaultCJKFont);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defaultCJKFont]);

  useEffect(() => {
    if (defaultFontSize === viewSettings.defaultFontSize) return;
    saveViewSettings(envConfig, bookKey, 'defaultFontSize', defaultFontSize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defaultFontSize]);

  useEffect(() => {
    if (minFontSize === viewSettings.minimumFontSize) return;
    saveViewSettings(envConfig, bookKey, 'minimumFontSize', minFontSize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [minFontSize]);

  useEffect(() => {
    if (fontWeight === viewSettings.fontWeight) return;
    saveViewSettings(envConfig, bookKey, 'fontWeight', fontWeight);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fontWeight]);

  useEffect(() => {
    if (serifFont === viewSettings.serifFont) return;
    saveViewSettings(envConfig, bookKey, 'serifFont', serifFont);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serifFont]);

  useEffect(() => {
    if (sansSerifFont === viewSettings.sansSerifFont) return;
    saveViewSettings(envConfig, bookKey, 'sansSerifFont', sansSerifFont);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sansSerifFont]);

  useEffect(() => {
    if (monospaceFont === viewSettings.monospaceFont) return;
    saveViewSettings(envConfig, bookKey, 'monospaceFont', monospaceFont);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [monospaceFont]);

  useEffect(() => {
    const prev = viewSettings.ignorePublisherFonts ?? [];
    if (
      ignorePublisherFonts.length === prev.length &&
      ignorePublisherFonts.every((f, i) => f === prev[i])
    ) {
      return;
    }
    saveViewSettings(envConfig, bookKey, 'ignorePublisherFonts', ignorePublisherFonts);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ignorePublisherFonts]);

  useEffect(() => {
    if (overrideFont === viewSettings.overrideFont) return;
    saveViewSettings(envConfig, bookKey, 'overrideFont', overrideFont);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overrideFont]);

  const handleFontFamilyFont = (option: string) => {
    switch (option) {
      case 'Serif':
        return `'${serifFont}', serif`;
      case 'Sans-serif':
        return `'${sansSerifFont}', sans-serif`;
      case 'Monospace':
        return `'${monospaceFont}', monospace`;
      default:
        return '';
    }
  };

  const ignorePublisherFontsRow = (
    family: ViewSettings['ignorePublisherFonts'][number],
    fontLabel: string,
  ) => (
    <SettingsSwitchRow
      label={
        <>
          {_('Ignore publisher font names')}
          <span className='sr-only'>: {fontLabel}</span>
        </>
      }
      checked={ignorePublisherFonts.includes(family)}
      onChange={() =>
        setIgnorePublisherFonts((families) =>
          families.includes(family) ? families.filter((f) => f !== family) : [...families, family],
        )
      }
      disabled={overrideFont}
      data-setting-id={`settings.font.ignorePublisherFonts.${family}`}
    />
  );

  if (fontPanelView === 'custom-fonts') {
    return (
      <div className='my-4 w-full'>
        <CustomFonts bookKey={bookKey} onBack={handleBackToMain} />
      </div>
    );
  }

  return (
    <div className='my-4 w-full space-y-6'>
      <label
        data-setting-id='settings.font.overrideBookFont'
        className='flex cursor-pointer items-center justify-between px-4'
      >
        <SettingLabel>{_('Override Book Font')}</SettingLabel>
        <Toggle checked={overrideFont} onChange={() => setOverrideFont(!overrideFont)} />
      </label>

      <BoxedList title={_('Font Size')}>
        <NumberInput
          label={_('Default Font Size')}
          value={defaultFontSize}
          onChange={setDefaultFontSize}
          min={minFontSize}
          max={120}
          data-setting-id='settings.font.defaultFontSize'
        />
        <NumberInput
          label={_('Minimum Font Size')}
          value={minFontSize}
          onChange={setMinFontSize}
          min={1}
          max={120}
          data-setting-id='settings.font.minimumFontSize'
        />
      </BoxedList>

      <BoxedList title={_('Font Weight')} data-setting-id='settings.font.fontWeight'>
        <NumberInput
          label={_('Font Weight')}
          value={fontWeight}
          onChange={setFontWeight}
          min={100}
          max={900}
          step={100}
        />
      </BoxedList>

      <BoxedList title={_('Preferred Font')}>
        <SettingsRow label={_('Font Category')} data-setting-id='settings.font.defaultFont'>
          <FontDropdown
            options={fontFamilyOptions}
            selected={defaultFont}
            onSelect={setDefaultFont}
            onGetFontFamily={handleFontFamilyFont}
          />
        </SettingsRow>
        {/* The faces live in one child so the card's divider only separates
            them from the category above. */}
        <div>
          <FontFace
            family='serif'
            label={_('Serif Font')}
            options={[
              ...customFonts,
              ...SERIF_FONTS.filter(filterNonFreeFonts),
              ...CJK_SERIF_FONTS,
            ]}
            moreOptions={sysFonts}
            selected={serifFont}
            onSelect={(opt) => void resolveAndApplyFontChoice(opt, 'serif')}
            data-setting-id='settings.font.serifFont'
          />
          {ignorePublisherFontsRow('serif', _('Serif Font'))}
          <FontFace
            family='sans-serif'
            label={_('Sans-Serif Font')}
            options={[
              ...customFonts,
              ...SANS_SERIF_FONTS.filter(filterNonFreeFonts),
              ...CJK_SANS_SERIF_FONTS,
            ]}
            moreOptions={sysFonts}
            selected={sansSerifFont}
            onSelect={setSansSerifFont}
            data-setting-id='settings.font.sansSerifFont'
          />
          {ignorePublisherFontsRow('sans-serif', _('Sans-Serif Font'))}
          <FontFace
            family='monospace'
            label={_('Monospace Font')}
            options={[...customFonts, ...MONOSPACE_FONTS]}
            moreOptions={sysFonts}
            selected={monospaceFont}
            onSelect={setMonospaceFont}
            data-setting-id='settings.font.monospaceFont'
          />
          {ignorePublisherFontsRow('monospace', _('Monospace Font'))}
        </div>
      </BoxedList>

      {(isCJKEnv() || view?.language.isCJK) && (
        <BoxedList title={_('CJK Font')}>
          <FontFace
            family='serif'
            label={_('CJK Font')}
            options={CJKFonts}
            selected={defaultCJKFont}
            onSelect={(opt) => void resolveAndApplyFontChoice(opt, 'cjk')}
            data-setting-id='settings.font.cjkFont'
          />
        </BoxedList>
      )}

      <BoxedList title={_('Custom Fonts')} data-setting-id='settings.font.fonts'>
        <NavigationRow title={_('Manage Fonts')} onClick={handleManageCustomFonts} />
      </BoxedList>
    </div>
  );
};

export default FontPanel;
