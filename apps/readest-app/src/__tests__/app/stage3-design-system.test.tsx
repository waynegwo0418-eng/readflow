// @vitest-environment happy-dom
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { themes, themeVariables } from '@/styles/themes';
import { createTextureCSS } from '@/styles/textures';
import EmptyState, { LoadingSkeleton } from '@/components/EmptyState';
import { QUOTE_CARD_LAYOUTS } from '@/utils/quoteCardLayouts';
import type { Book } from '@/types/book';
import type { BookDoc } from '@/libs/document';

vi.mock('@/hooks/useTranslation', () => ({
  useTranslation: () => (s: string, p?: Record<string, unknown>) =>
    p ? s.replace(/\{\{(\w+)\}\}/g, (_m, k: string) => String(p[k] ?? '')) : s,
}));

vi.mock('@/context/EnvContext', () => ({
  useEnv: () => ({ appService: { isMobileApp: false, hasSafeAreaInset: false } }),
}));

vi.mock('@/store/themeStore', () => ({
  useThemeStore: () => ({ safeAreaInsets: { top: 0, right: 0, bottom: 0, left: 0 } }),
}));

vi.mock('@/store/settingsStore', () => ({
  useSettingsStore: () => ({ settings: { globalViewSettings: { isEink: false } } }),
}));

vi.mock('@/store/readerStore', async () => {
  const { getBookProgress } = await import('@/store/readerProgressStore');
  const state = {
    getView: () => undefined,
    getViewSettings: () => ({ isEink: false }),
    getProgress: (key: string) => getBookProgress(key),
  };
  return {
    useReaderStore: <R,>(selector?: (s: typeof state) => R) => (selector ? selector(state) : state),
  };
});

vi.mock('@/store/sidebarStore', () => ({
  useSidebarStore: () => ({ sideBarBookKey: 'book1', isSideBarVisible: true }),
}));

vi.mock('@/services/environment', () => ({
  getInitializedAppService: () => null,
  isTauriAppPlatform: () => false,
}));

vi.mock('@/app/reader/hooks/useTextTranslation', () => ({
  useTextTranslation: () => {},
}));

vi.mock('@/utils/misc', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/misc')>()),
  getLocale: () => 'en-US',
}));

vi.mock('next/image', () => ({
  __esModule: true,
  default: (props: Record<string, unknown>) => {
    // biome-ignore lint/a11y/useAltText: test mock
    return <img {...props} />;
  },
}));

import MainTabBar from '@/app/library/components/MainTabBar';
import TOCView from '@/app/reader/components/sidebar/TOCView';
import TTSChaptersView from '@/app/reader/components/tts/TTSChaptersView';
import ReadingMemoryView from '@/app/library/components/ReadingMemoryView';
import ReadingJournalView from '@/app/library/components/ReadingJournalView';
import BookCover from '@/components/BookCover';

afterEach(() => {
  cleanup();
  document.documentElement.dir = 'ltr';
});

describe('Stage 3 warm paper design system', () => {
  test('uses warm ivory default palette, separated OLED dark layers, and surface tokens', () => {
    const def = themes.find((t) => t.name === 'default')!;
    expect(def.colors.light['base-100'].toLowerCase()).toBe('#faf7f0');
    expect(def.colors.light.primary.toLowerCase()).toBe('#b85a34');

    const oled = themes.find((t) => t.name === 'oled')!;
    expect(oled.colors.dark['base-100']).toBe('#000000');
    expect(oled.colors.dark['base-200']).not.toBe('#000000');

    const vars = themeVariables(def.colors.light, 'light');
    expect(vars['--surface-canvas']).toBeTruthy();
    expect(vars['--surface-elevated']).toBeTruthy();
    expect(vars['--border-subtle']).toBeTruthy();
    expect(vars['--shadow-card']).toBeTruthy();
  });

  test('OLED texture suppression hides all ::before pseudo-elements', () => {
    const css = createTextureCSS({
      id: 'paper',
      name: 'Paper',
      url: '/images/paper-texture.png',
      loaded: true,
    });
    expect(css).toContain('[data-theme="oled-dark"] .sidebar-container::before');
    expect(css).toContain('[data-theme="oled-dark"] .notebook-container::before');
    expect(css).toContain('[data-theme="oled-dark"] .foliate-viewer::before');
    expect(css).toContain('[data-theme="oled-dark"] .footnote-popup::before');
  });

  test('EmptyState and LoadingSkeleton render cleanly with status semantics', () => {
    const actionClick = vi.fn();
    render(
      <EmptyState
        icon={<span>icon</span>}
        title='Nothing here'
        description='Try importing a book.'
        action={
          <button type='button' onClick={actionClick}>
            Import
          </button>
        }
      />,
    );
    expect(screen.getByText('Nothing here')).toBeTruthy();
    expect(screen.getByText('Try importing a book.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    expect(actionClick).toHaveBeenCalledOnce();

    render(<LoadingSkeleton variant='cards' rows={2} />);
    expect(screen.getByRole('status')).toBeTruthy();
  });

  test('MainTabBar renders 3 tabs and flips active pill direction in RTL', () => {
    document.documentElement.dir = 'rtl';
    const onChange = vi.fn();
    const { container } = render(<MainTabBar activeTab='stats' onChange={onChange} />);
    expect(screen.getAllByRole('tab')).toHaveLength(3);
    const pill = container.querySelector('[aria-hidden="true"]') as HTMLElement;
    expect(pill.style.transform).toContain('-200%');
    fireEvent.click(screen.getByRole('tab', { name: 'Library' }));
    expect(onChange).toHaveBeenCalledWith('library');
  });

  test('TOCView and TTSChaptersView render empty states instead of blank screens', () => {
    render(
      <TOCView
        bookKey='book1'
        bookDoc={{ sections: [], rendition: {} } as unknown as BookDoc}
        toc={[]}
      />,
    );
    expect(screen.getByText('No table of contents')).toBeTruthy();

    render(
      <TTSChaptersView
        downloads={{
          supported: true,
          refresh: vi.fn(),
          chapters: [],
          statusOf: () => 'none',
          items: [],
          itemFor: () => undefined,
          downloadChapter: vi.fn(),
          downloadAll: vi.fn(),
          cancelChapter: vi.fn(),
          cancelAll: vi.fn(),
          clearDownloads: vi.fn(),
          cacheBytes: 0,
          statuses: new Map(),
          clearing: false,
        }}
        activeSectionIndex={null}
        isEink={false}
      />,
    );
    expect(screen.getByText('No chapters available')).toBeTruthy();
  });

  test('ReadingMemoryView shows skeleton when loading and reset button when filtered empty', () => {
    const book = {
      hash: 'h1',
      title: 'Dune',
      author: 'Frank Herbert',
      format: 'epub',
      createdAt: 0,
      updatedAt: 0,
    } as unknown as Book;

    const { rerender } = render(<ReadingMemoryView memories={[]} onOpenBook={vi.fn()} loading />);
    expect(screen.getByRole('status')).toBeTruthy();

    rerender(
      <ReadingMemoryView
        memories={[
          {
            id: 'm1',
            bookHash: 'h1',
            bookTitle: 'Dune',
            bookAuthor: 'Frank Herbert',
            book,
            timestampMs: Date.now(),
            note: {
              id: 'n1',
              type: 'annotation',
              cfi: 'epubcfi(/6/2)',
              text: 'Fear is the mind-killer',
              note: '',
              createdAt: 0,
              updatedAt: 0,
            },
          },
        ]}
        onOpenBook={vi.fn()}
      />,
    );
    fireEvent.change(screen.getByPlaceholderText('Search highlights, notes, or books...'), {
      target: { value: 'zzzz-no-match' },
    });
    expect(screen.getByText('No matching reading memories found.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.getAllByText('Fear is the mind-killer').length).toBeGreaterThan(0);
  });

  test('ReadingJournalView differentiates filtered empty state with Show All action', () => {
    render(<ReadingJournalView books={[]} sessions={[]} memories={[]} onOpenBook={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Milestones' }));
    expect(screen.getByText('No entries in this category')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show All' }));
    expect(
      screen.getByText('No reading journal entries yet. Start reading to record your journey.'),
    ).toBeTruthy();
  });

  test('BookCover renders shimmer skeleton while image loads and removes it after load', () => {
    const book = {
      hash: 'cover-1',
      title: 'Warm Paper',
      author: 'ReadFlow',
      format: 'epub',
      coverImageUrl: 'https://example.com/warm.jpg',
      createdAt: 0,
      updatedAt: 0,
    } as unknown as Book;
    const { container } = render(<BookCover book={book} />);
    expect(container.querySelector('.rf-shimmer')).toBeTruthy();
    fireEvent.load(container.querySelector('img')!);
    expect(container.querySelector('.rf-shimmer')).toBeNull();
  });

  test('ReadFlow branding, manifest, and Android icon background are updated', () => {
    const layout = QUOTE_CARD_LAYOUTS.classic(
      {
        shape: 'square',
        text: 'Hello ReadFlow',
        fontFamily: 'serif',
        showBookInfo: true,
        qrUrl: 'https://example.com/q',
      } as never,
      (t) => t.length * 10,
    );
    const texts = layout.elements.flatMap((e) => (e.type === 'text' ? [e.text] : []));
    expect(texts).toContain('ReadFlow');
    expect(texts).not.toContain('Readest');

    const rootDir = path.resolve(process.cwd(), '../..');
    const manifestPath = path.join(rootDir, 'data/icons/readflow-manifest.json');
    expect(fs.existsSync(manifestPath)).toBe(true);
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as Record<string, string>;
    for (const key of ['default', 'android_bg', 'android_fg', 'android_monochrome']) {
      expect(fs.existsSync(path.join(rootDir, 'data/icons', manifest[key]!))).toBe(true);
    }

    const bgXml = fs.readFileSync(
      path.resolve(
        process.cwd(),
        'src-tauri/gen/android/app/src/main/res/drawable/ic_launcher_background.xml',
      ),
      'utf8',
    );
    expect(bgXml).not.toContain('#3DDC84');
    expect(bgXml.toUpperCase()).toContain('#FAF7F0');
  });
});
