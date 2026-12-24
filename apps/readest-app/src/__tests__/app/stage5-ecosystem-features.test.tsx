// @vitest-environment happy-dom
import { bookDataStoreHooks } from '@/__tests__/helpers/book-data-store-mock';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BooknoteGroup, ProofreadRule, ViewSettings } from '@/types/book';

const mockSaveViewSettings = vi.hoisted(() => vi.fn(async () => {}));
const mockRecreateViewer = vi.hoisted(() => vi.fn());

const h = vi.hoisted(() => ({
  viewSettings: {
    reflowMode: 'original',
    cascadeRhythm: 'balanced',
    cascadeIndent: true,
    paraMarkerStyle: 'bar',
    doubleClickSaveQuote: false,
  } as Partial<ViewSettings>,
  bookData: {
    book: { hash: 'b1', title: 'Warm Paper', author: 'ReadFlow', format: 'EPUB' },
    isFixedLayout: false,
  } as Record<string, unknown>,
}));

vi.mock('@/hooks/useTranslation', () => ({
  useTranslation: () => (key: string) => key,
}));

vi.mock('@/context/EnvContext', () => ({
  useEnv: () => ({ envConfig: {}, appService: { exists: async () => false } }),
}));

vi.mock('@/helpers/settings', () => ({
  saveViewSettings: mockSaveViewSettings,
}));

vi.mock('@/store/settingsStore', () => ({
  useSettingsStore: () => ({ settings: {} }),
}));

vi.mock('@/store/bookDataStore', () => ({
  ...bookDataStoreHooks(() => ({ getBookData: () => h.bookData })),
}));

vi.mock('@/store/readerStore', () => ({
  useReaderStore: (selector?: (s: unknown) => unknown) => {
    const state = {
      getViewSettings: () => h.viewSettings,
      recreateViewer: mockRecreateViewer,
    };
    return selector ? selector(state) : state;
  },
}));

vi.mock('@/services/annotation/context', () => ({
  getAnnotationContexts: vi.fn(async () => ({})),
}));

vi.mock('@/components/BottomSheet', () => ({
  __esModule: true,
  default: ({
    isOpen,
    title,
    children,
  }: {
    isOpen: boolean;
    title?: string;
    children: React.ReactNode;
  }) =>
    isOpen ? (
      <div role='dialog' aria-label={title}>
        {children}
      </div>
    ) : null,
}));

vi.mock('@/components/Dialog', () => ({
  __esModule: true,
  default: ({
    isOpen,
    title,
    children,
  }: {
    isOpen: boolean;
    title?: string;
    children: React.ReactNode;
  }) =>
    isOpen ? (
      <div role='dialog' aria-label={title}>
        {children}
      </div>
    ) : null,
}));

import SenseGroupQuickSheet, {
  buildReflowPreviewSegments,
} from '@/app/reader/components/SenseGroupQuickSheet';
import {
  CLEANUP_PRESET_PACKS,
  applyCleanupRulesPreview,
  filterNewPresetRules,
} from '@/services/transformers/cleanupPresets';
import { buildAnkiTsvExport } from '@/utils/noteExportPresets';
import ExportMarkdownDialog from '@/app/reader/components/annotator/ExportMarkdownDialog';
import { buildSpoilerFreeRecapPrompts } from '@/services/ai/recapPrompts';

const sampleGroups: Record<string, BooknoteGroup> = {
  'ch1.xhtml': {
    id: 0,
    href: 'ch1.xhtml',
    label: 'Chapter 1',
    booknotes: [
      {
        id: 'n1',
        type: 'annotation',
        cfi: 'epubcfi(/6/2!/4/2,/1:0,/1:12)',
        text: 'A quiet\tjourney\nacross words',
        note: 'Key insight\nLine 2',
        page: 12,
        style: 'highlight',
        color: 'yellow',
        createdAt: 1700000000000,
        updatedAt: 1700000000000,
      },
    ],
  },
};

describe('Stage 5 ecosystem features', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.viewSettings = {
      reflowMode: 'original',
      cascadeRhythm: 'balanced',
      cascadeIndent: true,
      paraMarkerStyle: 'bar',
      doubleClickSaveQuote: false,
    };
  });

  afterEach(() => {
    cleanup();
  });

  it('builds distinct preview segments across reflow modes and cascade rhythms', () => {
    const orig = buildReflowPreviewSegments('original', 'balanced');
    const sent = buildReflowPreviewSegments('sentence', 'balanced');
    const bal = buildReflowPreviewSegments('cascade', 'balanced');
    const exp = buildReflowPreviewSegments('cascade', 'expansive');

    expect(orig).toHaveLength(2);
    expect(sent.length).toBeGreaterThan(orig.length);
    expect(bal.length).toBeGreaterThan(exp.length);
    expect(bal.some((s) => s.indentLevel > 0)).toBe(true);
  });

  it('reloads viewer on reflowMode change but saves indent/marker instantly without reload', async () => {
    const { rerender } = render(<SenseGroupQuickSheet isOpen bookKey='b1' onClose={vi.fn()} />);
    expect(screen.getByTestId('reflow-live-preview')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Sense-Group Cascade' }));
    await vi.waitFor(() => {
      expect(mockSaveViewSettings).toHaveBeenCalledWith(
        {},
        'b1',
        'reflowMode',
        'cascade',
        false,
        false,
      );
      expect(mockRecreateViewer).toHaveBeenCalledTimes(1);
    });

    vi.clearAllMocks();
    h.viewSettings = {
      ...h.viewSettings,
      reflowMode: 'cascade',
      cascadeIndent: true,
      paraMarkerStyle: 'bar',
    };
    rerender(<SenseGroupQuickSheet isOpen bookKey='b1' onClose={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'Leading Subtle Dot' }));
    expect(mockSaveViewSettings).toHaveBeenCalledWith({}, 'b1', 'paraMarkerStyle', 'dot');
    expect(mockRecreateViewer).not.toHaveBeenCalled();

    fireEvent.click(screen.getByLabelText('Cascade Indentation'));
    expect(mockSaveViewSettings).toHaveBeenCalledWith({}, 'b1', 'cascadeIndent', false);
    expect(mockRecreateViewer).not.toHaveBeenCalled();
  });

  it('applies cleanup preset rules accurately, handles invalid regex, and deduplicates idempotently', () => {
    const allRules = CLEANUP_PRESET_PACKS.flatMap((p) => p.rules);
    const noisy = 'PS：明天加更！\n正文内容（笔趣阁最新章节）求月票！！！   \u200B测试......';
    const preview = applyCleanupRulesPreview(noisy, allRules);

    expect(preview.error).toBeUndefined();
    expect(preview.matchCount).toBeGreaterThanOrEqual(5);
    expect(preview.result).not.toContain('PS：');
    expect(preview.result).not.toContain('笔趣阁');
    expect(preview.result).not.toContain('求月票');
    expect(preview.result).not.toContain('\u200B');
    expect(preview.result).toContain('……');

    const bad = applyCleanupRulesPreview('hello', [
      { pattern: '[unclosed', replacement: '', isRegex: true, caseSensitive: true },
    ]);
    expect(bad.error).toBeTruthy();
    expect(bad.matchCount).toBe(0);

    const webPack = CLEANUP_PRESET_PACKS[0]!;
    const existing: ProofreadRule[] = [
      {
        id: 'r1',
        scope: 'book',
        pattern: webPack.rules[0]!.pattern,
        replacement: webPack.rules[0]!.replacement,
        isRegex: true,
        enabled: true,
        order: 0,
      },
      {
        id: 'r2',
        scope: 'book',
        pattern: webPack.rules[1]!.pattern,
        replacement: webPack.rules[1]!.replacement,
        isRegex: true,
        enabled: true,
        order: 1,
        deletedAt: 123456,
      },
    ];
    const pending = filterNewPresetRules(webPack, existing);
    expect(pending).toHaveLength(1);
    expect(pending[0]!.pattern).toBe(webPack.rules[1]!.pattern);
  });

  it('exports valid Anki TSV and switches Obsidian preset inside ExportMarkdownDialog', () => {
    const tsv = buildAnkiTsvExport({
      bookTitle: 'Warm Paper 101',
      bookAuthor: 'Author',
      groups: Object.values(sampleGroups),
    });
    const cols = tsv.split('\t');
    expect(cols).toHaveLength(3);
    expect(cols[0]).toBe('A quiet journey<br>across words');
    expect(cols[1]).toContain('Key insight<br>Line 2');
    expect(cols[1]).toContain('Warm Paper 101 — Chapter 1 (p.12)');
    expect(cols[2]).toBe('readflow Warm_Paper_101');

    render(
      <ExportMarkdownDialog
        bookKey='b1'
        isOpen
        bookHash='h1'
        bookTitle='Warm Paper 101'
        bookAuthor='Author'
        bookFormat='EPUB'
        booknoteGroups={sampleGroups}
        onCancel={vi.fn()}
        onExport={vi.fn()}
      />,
    );

    const obsidianBtn = screen.getByRole('button', { name: 'Obsidian' });
    fireEvent.click(obsidianBtn);
    expect(obsidianBtn.getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(screen.getByRole('checkbox', { name: 'Show Source' }));
    const sourceText = document.querySelector('.whitespace-pre-wrap')?.textContent ?? '';
    expect(sourceText).toContain('title: "Warm Paper 101"');
    expect(sourceText).toContain('> [!quote]');

    fireEvent.click(screen.getByRole('button', { name: 'Anki (TSV)' }));
    const tsvText = document.querySelector('.whitespace-pre-wrap')?.textContent ?? '';
    expect(tsvText).toContain('\t');
    expect(tsvText).toContain('readflow Warm_Paper_101');
  });

  it('builds spoiler-free recap prompts anchored to currentPage in English and Chinese', () => {
    const en = buildSpoilerFreeRecapPrompts({ bookTitle: 'Dune', currentPage: 42 });
    expect(en.map((p) => p.id)).toEqual(['story-so-far', 'character-map', 'key-themes']);
    for (const item of en) {
      expect(item.prompt).toContain('Dune');
      expect(item.prompt).toContain('page 42');
      expect(item.prompt).toMatch(/Do NOT/i);
    }

    const zh = buildSpoilerFreeRecapPrompts({
      bookTitle: '三体',
      currentPage: 88,
      isChineseLocale: true,
    });
    expect(zh).toHaveLength(3);
    for (const item of zh) {
      expect(item.prompt).toContain('三体');
      expect(item.prompt).toContain('第 88 页');
      expect(item.prompt).toMatch(/严禁/);
    }
  });
});
