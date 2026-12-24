// @vitest-environment happy-dom
import { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { SystemSettings } from '@/types/settings';
import type { DatabaseService } from '@/types/database';
import type { AppService, BaseDir, FileSystem, ResolvedPath } from '@/types/system';

const mockSettingsLoad = vi.hoisted(() => vi.fn());
const mockSettingsSave = vi.hoisted(() => vi.fn());
const mockLenisDestroy = vi.hoisted(() => vi.fn());
const mockLenisCtor = vi.hoisted(() => vi.fn());
const mockWebviewWindowCtor = vi.hoisted(() => vi.fn());

const mockEnvState = vi.hoisted(() => ({
  appService: {
    isMobileApp: false,
    isAndroidApp: false,
    hasSafeAreaInset: false,
    hasHaptics: false,
  } as Partial<AppService>,
}));

vi.mock('@/services/settingsService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/settingsService')>();
  return {
    ...actual,
    loadSettings: mockSettingsLoad,
    saveSettings: mockSettingsSave,
  };
});

vi.mock('lenis', () => ({
  default: class MockLenis {
    constructor(options: unknown) {
      mockLenisCtor(options);
    }
    destroy() {
      mockLenisDestroy();
    }
  },
}));

vi.mock('@tauri-apps/plugin-os', () => ({
  version: () => '10.0.22621',
  type: () => 'windows',
}));

vi.mock('@tauri-apps/api/webviewWindow', () => ({
  getAllWebviewWindows: async () => [{ label: 'main' }],
  WebviewWindow: class {
    constructor(label: string, options: Record<string, unknown>) {
      mockWebviewWindowCtor(label, options);
    }
    once() {}
    show() {
      return Promise.resolve();
    }
  },
}));

vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({ label: 'main' }),
  ScrollBarStyle: {},
}));

vi.mock('@tauri-apps/plugin-haptics', () => ({
  impactFeedback: vi.fn(async () => {}),
}));

vi.mock('@/context/EnvContext', () => ({
  useEnv: () => ({ appService: mockEnvState.appService }),
}));

vi.mock('@/hooks/useTranslation', () => ({
  useTranslation: () => (key: string) => key,
}));

import { BaseAppService } from '@/services/appService';
import { THEME_PRE_HYDRATION_SCRIPT } from '@/styles/themePreHydration';
import { loadBundledLocalCJKFontCss, rewriteBundledFontCss } from '@/styles/fonts';
import { showReaderWindow } from '@/utils/nav';
import { useBookTransitionStore } from '@/store/bookTransitionStore';
import BookOpenTransitionOverlay from '@/components/BookOpenTransitionOverlay';
import BottomSheet from '@/components/BottomSheet';
import {
  shouldEnableDesktopSmoothScroll,
  useDesktopSmoothScroll,
} from '@/hooks/useDesktopSmoothScroll';

class TestAppService extends BaseAppService {
  protected fs: FileSystem = {
    getPrefix: async () => '/mock',
    exists: async () => true,
  } as unknown as FileSystem;

  protected resolvePath(fp: string, base: BaseDir): ResolvedPath {
    return { baseDir: 0, basePrefix: async () => '/mock', base, fp: `${base}/${fp}` };
  }

  async init() {}
  async setCustomRootDir() {}
  async selectDirectory() {
    return '';
  }
  async selectFiles() {
    return [];
  }
  async saveFile() {
    return true;
  }
  async saveImageToGallery() {
    return true;
  }
  async ask() {
    return true;
  }
  async openDatabase(): Promise<DatabaseService> {
    throw new Error('not implemented');
  }
}

const makeSettings = (localBooksDir = '/books'): SystemSettings =>
  ({
    version: 1,
    localBooksDir,
    globalReadSettings: {},
    globalViewSettings: {},
  }) as unknown as SystemSettings;

const installMatchMedia = (matchesMap: Record<string, boolean> = {}) => {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: (query: string) => ({
      matches: !!matchesMap[query],
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  });
};

describe('Stage 4 boot, zero-flicker, motion, sheet & smooth scroll', () => {
  const origAnimate = HTMLElement.prototype.animate;

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    Object.defineProperty(HTMLElement.prototype, 'animate', {
      configurable: true,
      writable: true,
      value: undefined,
    });
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.removeAttribute('data-eink');
    document.documentElement.removeAttribute('data-hero-transition');
    document.documentElement.removeAttribute('data-prepaint-bg');
    document.documentElement.style.backgroundColor = '';
    document.documentElement.style.colorScheme = '';
    mockEnvState.appService = {
      isMobileApp: false,
      isAndroidApp: false,
      hasSafeAreaInset: false,
      hasHaptics: false,
    };
    installMatchMedia({ '(pointer: fine)': true });
    useBookTransitionStore.getState().cancelHeroTransition();
  });

  afterEach(() => {
    Object.defineProperty(HTMLElement.prototype, 'animate', {
      configurable: true,
      writable: true,
      value: origAnimate,
    });
    vi.useRealTimers();
    vi.restoreAllMocks();
    useBookTransitionStore.getState().cancelHeroTransition();
  });

  it('deduplicates concurrent loadSettings, isolates clones, updates on save, and invalidates', async () => {
    let resolveLoad!: (s: SystemSettings) => void;
    mockSettingsLoad.mockImplementationOnce(
      () =>
        new Promise<SystemSettings>((resolve) => {
          resolveLoad = resolve;
        }),
    );

    const svc = new TestAppService();
    const p1 = svc.loadSettings();
    const p2 = svc.loadSettings();
    const p3 = svc.loadSettings();
    resolveLoad(makeSettings('/initial'));
    const [s1, s2, s3] = await Promise.all([p1, p2, p3]);

    expect(mockSettingsLoad).toHaveBeenCalledTimes(1);
    expect(s1.localBooksDir).toBe('/initial');
    s1.localBooksDir = '/mutated';
    expect(s2.localBooksDir).toBe('/initial');
    expect(s3.localBooksDir).toBe('/initial');

    const cached = await svc.loadSettings();
    expect(mockSettingsLoad).toHaveBeenCalledTimes(1);
    expect(cached.localBooksDir).toBe('/initial');

    mockSettingsSave.mockResolvedValueOnce(undefined);
    await svc.saveSettings(makeSettings('/saved'));
    const afterSave = await svc.loadSettings();
    expect(mockSettingsLoad).toHaveBeenCalledTimes(1);
    expect(afterSave.localBooksDir).toBe('/saved');

    svc.invalidateSettingsCache();
    mockSettingsLoad.mockResolvedValueOnce(makeSettings('/reloaded'));
    const afterInvalidate = await svc.loadSettings();
    expect(mockSettingsLoad).toHaveBeenCalledTimes(2);
    expect(afterInvalidate.localBooksDir).toBe('/reloaded');
  });

  it('pre-hydration script paints warm paper default, oled-dark, and custom palette.bg', () => {
    const runScript = () => new Function(THEME_PRE_HYDRATION_SCRIPT)();

    localStorage.setItem('themeMode', 'light');
    localStorage.setItem('themeColor', 'default');
    runScript();
    expect(document.documentElement.getAttribute('data-theme')).toBe('default-light');
    expect(document.documentElement.style.backgroundColor.toLowerCase()).toMatch(
      /^(#faf7f0|rgb\(250,\s*247,\s*240\))$/,
    );
    expect(document.documentElement.dataset['prepaintBg']).toBe('1');

    localStorage.setItem('themeMode', 'dark');
    localStorage.setItem('themeColor', 'oled');
    runScript();
    expect(document.documentElement.getAttribute('data-theme')).toBe('oled-dark');
    expect(document.documentElement.style.backgroundColor.toLowerCase()).toMatch(
      /^(#000000|#000|rgb\(0,\s*0,\s*0\))$/,
    );

    localStorage.setItem('themeMode', 'light');
    localStorage.setItem('themeColor', 'my-paper');
    localStorage.setItem(
      'customThemes',
      JSON.stringify([
        {
          name: 'my-paper',
          colors: { light: { bg: '#f5ecd7' }, dark: { bg: '#1e1a16' } },
        },
      ]),
    );
    runScript();
    expect(document.documentElement.style.backgroundColor.toLowerCase()).toMatch(
      /^(#f5ecd7|rgb\(245,\s*236,\s*215\))$/,
    );
  });

  it('supports tauri:// origin for bundled local CJK fonts and preserves tauri:// URLs', async () => {
    const rewritten = rewriteBundledFontCss(
      `@font-face{src:url('tauri://localhost/x.woff2'),url('./a.woff2')}`,
      'tauri://localhost/fonts/lxgw-wenkai',
    );
    expect(rewritten).toContain(`url('tauri://localhost/x.woff2')`);
    expect(rewritten).toContain(`url('tauri://localhost/fonts/lxgw-wenkai/a.woff2')`);

    const origLocation = window.location;
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...origLocation, origin: 'tauri://localhost' },
    });
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      text: async () => `@font-face{src:url('./font.woff2')}`,
    } as Response);

    try {
      const css = await loadBundledLocalCJKFontCss();
      expect(fetchSpy).toHaveBeenCalled();
      expect(fetchSpy.mock.calls[0]?.[0]).toBe('tauri://localhost/fonts/lxgw-wenkai/result.css');
      expect(css).toContain('tauri://localhost/fonts/lxgw-wenkai/font.woff2');
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: origLocation });
    }
  });

  it('creates Windows reader windows hidden until themed while keeping Linux/macOS visible', async () => {
    await showReaderWindow(
      {
        isWindowsApp: true,
        isLinuxApp: false,
        isMacOSApp: false,
        osPlatform: 'windows',
      } as AppService,
      ['book-win'],
    );
    await showReaderWindow(
      {
        isWindowsApp: false,
        isLinuxApp: true,
        isMacOSApp: false,
        osPlatform: 'linux',
      } as AppService,
      ['book-lin'],
    );
    await showReaderWindow(
      {
        isWindowsApp: false,
        isLinuxApp: false,
        isMacOSApp: true,
        osPlatform: 'macos',
      } as AppService,
      ['book-mac'],
    );

    expect(mockWebviewWindowCtor).toHaveBeenNthCalledWith(
      1,
      expect.any(String),
      expect.objectContaining({ visible: false }),
    );
    expect(mockWebviewWindowCtor).toHaveBeenNthCalledWith(
      2,
      expect.any(String),
      expect.objectContaining({ visible: true }),
    );
    expect(mockWebviewWindowCtor).toHaveBeenNthCalledWith(
      3,
      expect.any(String),
      expect.objectContaining({ visible: true }),
    );
  });

  it('drives Hero book-open transition overlay phases and skips in E-ink mode', () => {
    vi.useFakeTimers();
    render(<BookOpenTransitionOverlay />);
    expect(screen.queryByTestId('book-hero-transition-overlay')).toBeNull();

    act(() => {
      useBookTransitionStore.getState().startHeroTransition({
        bookHash: 'b1',
        title: 'Warm Paper',
        coverUrl: null,
        rect: { left: 20, top: 40, width: 100, height: 145 },
      });
    });
    const overlay = screen.getByTestId('book-hero-transition-overlay');
    expect(overlay.getAttribute('data-phase')).toBe('expanding');
    expect(document.documentElement.getAttribute('data-hero-transition')).toBe('1');

    act(() => {
      useBookTransitionStore.getState().markReaderReady('b1');
    });
    expect(screen.getByTestId('book-hero-transition-overlay').getAttribute('data-phase')).toBe(
      'revealing',
    );

    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(useBookTransitionStore.getState().active).toBeNull();
    expect(document.documentElement.getAttribute('data-hero-transition')).toBeNull();

    document.documentElement.dataset['eink'] = 'true';
    act(() => {
      useBookTransitionStore.getState().startHeroTransition({
        bookHash: 'b2',
        title: 'E-Ink Book',
        coverUrl: null,
        rect: { left: 0, top: 0, width: 80, height: 120 },
      });
    });
    expect(useBookTransitionStore.getState().active).toBeNull();
  });

  it('renders Vaul BottomSheet title/content and invokes onClose via close button', () => {
    const onClose = vi.fn();
    render(
      <BottomSheet isOpen title='Sheet Title' description='Sheet Desc' onClose={onClose}>
        <div>Sheet Body</div>
      </BottomSheet>,
    );
    expect(screen.getByText('Sheet Title')).toBeTruthy();
    expect(screen.getByText('Sheet Body')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Close'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('enables Lenis smooth wheel only on desktop fine-pointer non-eink non-reduced-motion', () => {
    expect(shouldEnableDesktopSmoothScroll(false)).toBe(true);
    expect(shouldEnableDesktopSmoothScroll(true)).toBe(false);

    document.documentElement.dataset['eink'] = 'true';
    expect(shouldEnableDesktopSmoothScroll(false)).toBe(false);
    document.documentElement.removeAttribute('data-eink');

    installMatchMedia({ '(pointer: fine)': true, '(prefers-reduced-motion: reduce)': true });
    expect(shouldEnableDesktopSmoothScroll(false)).toBe(false);

    installMatchMedia({ '(pointer: fine)': true });
    const Demo = () => {
      const ref = useRef<HTMLDivElement>(null);
      useDesktopSmoothScroll(ref, true);
      return (
        <div ref={ref}>
          <div>Inner Content</div>
        </div>
      );
    };
    const { unmount } = render(<Demo />);
    expect(mockLenisCtor).toHaveBeenCalledTimes(1);
    unmount();
    expect(mockLenisDestroy).toHaveBeenCalledTimes(1);
  });
});
