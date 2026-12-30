// @vitest-environment happy-dom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import {
  DEFAULT_BOOK_FONT,
  DEFAULT_BOOK_LANGUAGE,
  DEFAULT_BOOK_LAYOUT,
  DEFAULT_BOOK_STYLE,
  DEFAULT_VIEW_CONFIG,
} from '@/services/constants';
import type { ViewSettings } from '@/types/book';

const mocks = vi.hoisted(() => {
  const saveViewSettings = vi.fn().mockResolvedValue(undefined);
  const saveSysSettings = vi.fn().mockResolvedValue(undefined);
  const recreateViewer = vi.fn();
  const viewSettings = {} as ViewSettings;
  const env = {
    envConfig: {},
    appService: {
      isAndroidApp: false,
      hasAmbientLightSensor: false,
      hasHaptics: false,
      hasSafeAreaInset: false,
    },
  };
  const customFontState = {
    fonts: [],
    getFontFamilies: () => [],
    addFont: vi.fn(),
    loadFont: vi.fn(),
    saveCustomFonts: vi.fn(),
  };
  const customTextureState = {
    textures: [],
    addTexture: vi.fn(),
    loadTexture: vi.fn(),
    removeTexture: vi.fn(),
    loadCustomTextures: vi.fn(),
    saveCustomTextures: vi.fn(),
  };
  const atmosphereState = {
    spinDirection: null,
    shaking: false,
    toggle: vi.fn(),
    toggleWithShake: vi.fn(),
    activate: vi.fn(),
    deactivate: vi.fn(),
  };
  const themeState = {
    isDarkMode: false,
    systemIsDarkMode: false,
    ambientIsDarkMode: false,
    safeAreaInsets: { top: 0, bottom: 0, left: 0, right: 0 },
    getScopedTheme: () => ({ themeMode: 'auto' as const, themeColor: 'default' }),
    setScopedThemeMode: vi.fn(),
    setScopedThemeColor: vi.fn(),
    resetThemeScopes: vi.fn(),
    saveCustomTheme: vi.fn(),
  };
  const readerState = {
    bookKeys: ['book-1'],
    getView: () => null,
    getViewSettings: () => viewSettings,
    getGridInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
    setViewSettings: vi.fn(),
    recreateViewer,
  };
  const bookData = {
    book: {
      hash: 'book1',
      title: 'Sample Book',
      format: 'EPUB',
      primaryLanguage: 'en',
    },
    isFixedLayout: false,
    bookDoc: { metadata: { language: 'en' } },
  };
  const bookDataState = {
    getBookData: () => bookData,
    getConfig: () => ({ booknotes: [] }),
  };
  const settingsState = {
    settings: {
      globalViewSettings: viewSettings,
      globalReadSettings: {
        customHighlightColors: {
          red: '#f87171',
          yellow: '#facc15',
          green: '#4ade80',
          blue: '#60a5fa',
          violet: '#c084fc',
        },
        userHighlightColors: [],
        defaultHighlightLabels: {},
        highlightStyle: 'highlight',
        highlightStyles: {
          highlight: 'yellow',
          underline: 'red',
          squiggly: 'blue',
        },
      },
      showTTSButton: false,
    },
    setSettings: vi.fn(),
    saveSettings: vi.fn(),
  };
  const noop = vi.fn();
  const translate = (s: string) => s;
  const bgTexture = { applyBackgroundTexture: vi.fn() };
  const fileSelector = { selectFiles: vi.fn() };
  return {
    saveViewSettings,
    saveSysSettings,
    recreateViewer,
    viewSettings,
    env,
    customFontState,
    customTextureState,
    atmosphereState,
    themeState,
    readerState,
    bookData,
    bookDataState,
    settingsState,
    noop,
    translate,
    bgTexture,
    fileSelector,
  };
});

Object.assign(mocks.viewSettings, {
  ...DEFAULT_BOOK_FONT,
  ...DEFAULT_BOOK_LAYOUT,
  ...DEFAULT_BOOK_STYLE,
  ...DEFAULT_BOOK_LANGUAGE,
  ...DEFAULT_VIEW_CONFIG,
  reflowMode: 'original',
  cascadeRhythm: 'balanced',
  cascadeIndent: true,
  paraMarkerStyle: 'bar',
  doubleClickSaveQuote: false,
});

vi.mock('@/helpers/settings', () => ({
  saveViewSettings: (...args: unknown[]) => mocks.saveViewSettings(...args),
  saveSysSettings: (...args: unknown[]) => mocks.saveSysSettings(...args),
  getBackgroundTextureSettings: () => ({
    backgroundTextureId: 'none',
    backgroundOpacity: 0.6,
    backgroundSize: 'cover',
  }),
  getLibraryViewSettings: () => mocks.viewSettings,
}));

vi.mock('@/hooks/useTranslation', () => ({
  useTranslation: () => mocks.translate,
}));

vi.mock('@/context/EnvContext', () => ({
  useEnv: () => mocks.env,
}));

vi.mock('@/store/settingsStore', () => ({
  useSettingsStore: (selector?: (s: typeof mocks.settingsState) => unknown) =>
    typeof selector === 'function' ? selector(mocks.settingsState) : mocks.settingsState,
}));

vi.mock('@/store/readerStore', () => ({
  useReaderStore: Object.assign(
    (selector?: (s: typeof mocks.readerState) => unknown) =>
      typeof selector === 'function' ? selector(mocks.readerState) : mocks.readerState,
    { getState: () => mocks.readerState },
  ),
}));

vi.mock('@/store/bookDataStore', () => ({
  useBookDataStore: Object.assign(
    (selector?: (s: typeof mocks.bookDataState) => unknown) =>
      typeof selector === 'function' ? selector(mocks.bookDataState) : mocks.bookDataState,
    { getState: () => mocks.bookDataState },
  ),
  useBookData: () => mocks.bookData,
}));

vi.mock('@/store/themeStore', () => ({
  useThemeStore: (selector?: (s: typeof mocks.themeState) => unknown) =>
    typeof selector === 'function' ? selector(mocks.themeState) : mocks.themeState,
}));

vi.mock('@/store/sidebarStore', () => ({
  useSidebarStore: {
    getState: () => ({ getSearchNavState: () => ({ searchResults: [] }) }),
  },
}));

vi.mock('@/store/customFontStore', () => ({
  useCustomFontStore: () => mocks.customFontState,
}));

vi.mock('@/store/customTextureStore', () => ({
  useCustomTextureStore: () => mocks.customTextureState,
}));

vi.mock('@/store/atmosphereStore', () => ({
  useAtmosphereStore: () => mocks.atmosphereState,
}));

vi.mock('@/hooks/useBackgroundTexture', () => ({
  useBackgroundTexture: () => mocks.bgTexture,
}));

vi.mock('@/hooks/useFileSelector', () => ({
  useFileSelector: () => mocks.fileSelector,
}));

vi.mock('@/hooks/useResetSettings', () => ({
  useResetViewSettings: () => mocks.noop,
}));

vi.mock('@/components/BottomSheet', () => ({
  default: ({
    isOpen,
    children,
    title,
  }: {
    isOpen: boolean;
    children: React.ReactNode;
    title?: string;
  }) =>
    isOpen ? (
      <div role='dialog' aria-label={title}>
        {children}
      </div>
    ) : null,
}));

import FontPanel from '@/components/settings/FontPanel';
import LayoutPanel from '@/components/settings/LayoutPanel';
import ThemePanel from '@/components/settings/ThemePanel';
import SenseGroupQuickSheet from '@/app/reader/components/SenseGroupQuickSheet';

beforeEach(() => {
  mocks.saveViewSettings.mockClear();
  mocks.saveSysSettings.mockClear();
  mocks.recreateViewer.mockClear();
});

afterEach(() => {
  cleanup();
});

describe('Phase 3 settings zero-write mount guards', () => {
  it('FontPanel performs 0 saveViewSettings writes on mount', () => {
    render(<FontPanel bookKey='book-1' onRegisterReset={vi.fn()} />);
    expect(mocks.saveViewSettings).not.toHaveBeenCalled();
  });

  it('LayoutPanel performs 0 saveViewSettings writes on mount', () => {
    render(<LayoutPanel bookKey='book-1' onRegisterReset={vi.fn()} />);
    expect(mocks.saveViewSettings).not.toHaveBeenCalled();
  });

  it('ThemePanel performs 0 saveViewSettings writes on mount and exposes setting anchors', () => {
    const { container } = render(<ThemePanel bookKey='book-1' onRegisterReset={vi.fn()} />);
    expect(mocks.saveViewSettings).not.toHaveBeenCalled();
    expect(container.querySelector('[data-setting-id="settings.color.themeMode"]')).toBeTruthy();
    expect(container.querySelector('[data-setting-id="settings.color.themeColor"]')).toBeTruthy();
    expect(
      container.querySelector('[data-setting-id="settings.color.backgroundTexture"]'),
    ).toBeTruthy();
    expect(
      container.querySelector('[data-setting-id="settings.color.highlightColors"]'),
    ).toBeTruthy();
  });
});

describe('SenseGroupQuickSheet reactivity', () => {
  it('renders English preview for English books and switches reflow mode', async () => {
    render(<SenseGroupQuickSheet isOpen bookKey='book-1' onClose={vi.fn()} />);
    const preview = screen.getByTestId('reflow-live-preview');
    expect(preview.textContent).toContain('Reading is a quiet journey');

    fireEvent.click(screen.getByRole('button', { name: 'Sense-Group Cascade' }));
    expect(mocks.saveViewSettings).toHaveBeenCalledWith(
      mocks.env.envConfig,
      'book-1',
      'reflowMode',
      'cascade',
      false,
      false,
    );
  });
});
