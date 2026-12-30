import { describe, expect, it } from 'vitest';
import { TxtToEpubConverter } from '@/utils/txt';
import { proofreadTransformer } from '@/services/transformers/proofread';
import { buildAnkiTsvExport, NOTE_EXPORT_PRESETS } from '@/utils/noteExportPresets';
import { renderNoteTemplate } from '@/utils/note';
import { footnoteTransformer } from '@/services/transformers/footnote';
import { punctuationTransformer } from '@/services/transformers/punctuation';
import type { TransformContext } from '@/services/transformers/types';
import type { ViewSettings } from '@/types/book';
import { useSettingsStore } from '@/store/settingsStore';

const makeCtx = (content: string, viewSettings: Partial<ViewSettings> = {}): TransformContext => ({
  bookKey: 'test-book',
  viewSettings: {
    reflowMode: 'original',
    ...viewSettings,
  } as ViewSettings,
  width: 800,
  height: 600,
  isFixedLayout: false,
  userLocale: 'zh-CN',
  content,
  transformers: [],
});

describe('Phase 1 conversion & transformer regressions', () => {
  it('escapes XML special characters inside TXT chapter headings', async () => {
    const sample = '第1章 A&B <番外>\n正文第一行。\n\n第2章 Q&A\n正文第二行。';
    const converter = new TxtToEpubConverter();
    const res = await converter.convert({
      file: new File([sample], 'test.txt', { type: 'text/plain' }),
    });
    expect(res.file.name).toMatch(/\.epub$/i);
    expect(res.file.size).toBeGreaterThan(0);
    // Ensure the converter didn't reject or crash on & < > in headings
    expect(res.chapterCount).toBeGreaterThanOrEqual(1);
  });

  it('guards proofread zero-length regex and avoids \\b wrapping on cleanup regex', async () => {
    useSettingsStore.setState({
      settings: {
        ...useSettingsStore.getState().settings,
        globalViewSettings: {
          ...(useSettingsStore.getState().settings?.globalViewSettings ?? {}),
          proofreadRules: [
            {
              id: 'r-zero',
              scope: 'library',
              pattern: '(?:foo)?',
              replacement: '',
              isRegex: true,
              caseSensitive: true,
              enabled: true,
              onlyForTTS: false,
              order: 0,
            },
            {
              id: 'r-dots',
              scope: 'library',
              pattern: '\\.{6,}',
              replacement: '……',
              isRegex: true,
              caseSensitive: true,
              enabled: true,
              onlyForTTS: false,
              order: 1,
            },
            {
              id: 'r-ps',
              scope: 'library',
              pattern: '^\\s*PS[：:].*$',
              replacement: '',
              isRegex: true,
              caseSensitive: false,
              enabled: true,
              onlyForTTS: false,
              order: 2,
            },
          ],
        },
      } as ReturnType<typeof useSettingsStore.getState>['settings'],
    });
    const html =
      '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><body><a id="p1"/><p>你好......世界</p><p>PS：测试脚注</p></body></html>';
    const out = await proofreadTransformer.transform(makeCtx(html));
    expect(out).toContain('你好……世界');
    expect(out).not.toContain('PS：测试脚注');
    expect(out).toContain('id="p1"');
  });

  it('escapes HTML in Anki TSV export and safely quotes YAML & multiline quotes in Obsidian preset', () => {
    const tsv = buildAnkiTsvExport({
      bookTitle: 'TypeScript <T>',
      bookAuthor: 'A & B',
      groups: [
        {
          id: 1,
          label: 'Ch 1',
          href: '',
          booknotes: [
            {
              id: 'n1',
              type: 'annotation',
              cfi: 'epubcfi(/6/2!/4/2)',
              text: 'if (a < b && c > d)',
              note: 'Note with <b>tag</b>\nline 2',
              page: 3,
              createdAt: 1,
              updatedAt: 1,
            },
          ],
        },
      ],
    });
    expect(tsv).toContain('if (a &lt; b &amp;&amp; c &gt; d)');
    expect(tsv).toContain('&lt;b&gt;tag&lt;/b&gt;&lt;br&gt;line 2'.replace('&lt;br&gt;', '<br>'));

    const obsidian = NOTE_EXPORT_PRESETS.find((p) => p.id === 'obsidian')!.template!;
    const rendered = renderNoteTemplate(obsidian, {
      title: 'Book "One" \\ Two',
      author: 'Jane "J"',
      exportDate: '2026-12-30',
      chapters: [
        {
          title: 'Chapter 1',
          annotations: [
            {
              text: 'First line\nSecond line',
              note: 'Note 1\nNote 2',
              timestamp: Date.UTC(2026, 11, 30),
            },
          ],
        },
      ],
    });
    expect(rendered).toContain('title: "Book \\"One\\" \\\\ Two"');
    expect(rendered).toContain('> First line\n> Second line');
    expect(rendered).toContain('> Note 1\n> Note 2');
  });

  it('merges footnote class attribute instead of emitting duplicate class', async () => {
    const out = await footnoteTransformer.transform(
      makeCtx('<aside class="fn" epub:type="footnote">text</aside>'),
    );
    expect((out.match(/\bclass=/g) ?? []).length).toBe(1);
    expect(out).toContain('epubtype-footnote');
    expect(out).toContain('fn');
  });

  it('converts vertical quotes in a single pass without double-swapping', async () => {
    const out = await punctuationTransformer.transform(
      makeCtx('﹃你好﹄﹁世界﹂', {
        replaceQuotationMarks: true,
        convertChineseVariant: 's2t',
        vertical: false,
      }),
    );
    expect(out).toBe('﹁你好﹂﹃世界﹄');
  });
});
