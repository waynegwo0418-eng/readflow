// @vitest-environment jsdom
import { describe, expect, test, vi } from 'vitest';
import type { BookNote } from '@/types/book';
import type { FoliateView } from '@/types/view';
import {
  addAnnotationWithFallback,
  findTextRangeAcrossNodes,
  goToBookNoteWithFallback,
} from '@/app/reader/utils/annotationReanchor';

describe('annotationReanchor', () => {
  test('matches phrase split across rf-sent and rf-chunk spans while skipping rt/cfi-inert', () => {
    const doc = new DOMParser().parseFromString(
      `<html xmlns="http://www.w3.org/1999/xhtml">
        <body>
          <p data-rf-orig-para="1">
            <span class="rf-sent" cfi-skip="">
              <span class="rf-chunk" cfi-skip="">真正的理解<ruby>源于<rt>yuányú</rt></ruby>反复的</span>
              <span class="rf-chunk" cfi-skip="">慢速咀嚼<span cfi-inert="">跳过此提示</span>与思考。</span>
            </span>
          </p>
        </body>
      </html>`,
      'application/xhtml+xml',
    );

    const range = findTextRangeAcrossNodes(doc, '源于反复的慢速咀嚼与思考');
    expect(range).not.toBeNull();
    expect(range?.toString().replace(/yuányú|跳过此提示/g, '')).toContain('源于');
    expect(range?.startContainer.textContent).toContain('源于');
    expect(range?.endContainer.textContent).toContain('与思考');
  });

  test('re-anchors legacy broken PC CFI by note.text and reports new CFI', async () => {
    const doc = new DOMParser().parseFromString(
      `<html xmlns="http://www.w3.org/1999/xhtml">
        <body>
          <p data-rf-orig-para="1">
            <span class="rf-sent" cfi-skip="">
              <span class="rf-chunk" cfi-skip="">这是一句跨越</span>
              <span class="rf-chunk" cfi-skip="">多端同步的高亮原文。</span>
            </span>
          </p>
        </body>
      </html>`,
      'application/xhtml+xml',
    );

    const healedCfi = 'epubcfi(/6/4!/4/2/1:0,/4/2/1:14)';
    const legacyNote: BookNote = {
      id: 'note-1',
      type: 'annotation',
      cfi: 'epubcfi(/6/4!/4/2/99:0,/4/2/99:5)',
      text: '这是一句跨越多端同步的高亮原文',
      note: '',
      style: 'highlight',
      color: 'yellow',
      createdAt: 1000,
      updatedAt: 1000,
    };

    const addAnnotation = vi.fn();
    const goTo = vi.fn().mockResolvedValue(undefined);
    const getCFI = vi.fn().mockReturnValue(healedCfi);
    const resolveNavigation = vi.fn().mockResolvedValue({
      index: 1,
      anchor: () => null, // broken CFI fails to resolve on target device
    });

    const view = {
      renderer: {
        getContents: () => [{ index: 1, doc }],
      },
      resolveNavigation,
      getCFI,
      addAnnotation,
      goTo,
    } as unknown as FoliateView;

    const onReanchored = vi.fn();
    await addAnnotationWithFallback(view, legacyNote, onReanchored);

    expect(getCFI).toHaveBeenCalledTimes(1);
    expect(addAnnotation).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'note-1',
        cfi: healedCfi,
        value: healedCfi,
      }),
    );
    expect(onReanchored).toHaveBeenCalledWith('note-1', healedCfi);

    await goToBookNoteWithFallback(
      view,
      legacyNote,
      { focus: true, step: 'booknotes' },
      onReanchored,
    );
    expect(goTo).toHaveBeenNthCalledWith(1, legacyNote.cfi, { focus: true, step: 'booknotes' });
    expect(goTo).toHaveBeenNthCalledWith(2, healedCfi, { focus: true, step: 'booknotes' });
  });

  test('does not persist a re-anchored CFI when the quote appears multiple times (ambiguous)', async () => {
    const doc = new DOMParser().parseFromString(
      `<html xmlns="http://www.w3.org/1999/xhtml">
        <body>
          <p>重复出现的短语在第一段。</p>
          <p>重复出现的短语在第二段。</p>
        </body>
      </html>`,
      'application/xhtml+xml',
    );
    const note: BookNote = {
      id: 'dup-note',
      type: 'annotation',
      cfi: 'epubcfi(/6/4!/4/2/99:0,/4/2/99:4)',
      text: '重复出现的短语',
      note: '',
      style: 'highlight',
      color: 'yellow',
      createdAt: 1000,
      updatedAt: 1000,
    };
    const addAnnotation = vi.fn();
    const getCFI = vi.fn().mockReturnValue('epubcfi(/6/4!/4/2/1:0,/4/2/1:7)');
    const view = {
      renderer: { getContents: () => [{ index: 1, doc }] },
      resolveNavigation: vi.fn().mockResolvedValue({ index: 1, anchor: () => null }),
      getCFI,
      addAnnotation,
      goTo: vi.fn().mockResolvedValue(undefined),
    } as unknown as FoliateView;

    const onReanchored = vi.fn();
    await addAnnotationWithFallback(view, note, onReanchored);
    expect(addAnnotation).toHaveBeenCalledWith(expect.objectContaining({ cfi: note.cfi }), true);
    expect(addAnnotation).toHaveBeenCalledWith(
      expect.objectContaining({ cfi: 'epubcfi(/6/4!/4/2/1:0,/4/2/1:7)' }),
    );
    expect(onReanchored).not.toHaveBeenCalled();
  });
});
