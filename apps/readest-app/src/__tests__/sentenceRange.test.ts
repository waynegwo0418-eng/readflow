import { describe, expect, test } from 'vitest';
import { getSentenceRangeAtPoint } from '@/app/reader/utils/sentenceRange';

describe('sentenceRange — double-tap sentence resolution', () => {
  test('selects the entire .rf-sent element cleanly in reflowed mode', () => {
    const doc = new DOMParser().parseFromString(
      `<html><body>
        <p data-rf-orig-para="1">
          <span class="rf-sent" data-rf-sent-idx="0">第一句完整内容。[1]</span>
          <span class="rf-sent" data-rf-sent-idx="1">第二句待测内容。</span>
        </p>
      </body></html>`,
      'text/html',
    );

    const firstSent = doc.querySelector('.rf-sent[data-rf-sent-idx="0"]')!;
    (doc as unknown as { elementFromPoint?: () => Element | null }).elementFromPoint = () =>
      firstSent;

    const range = getSentenceRangeAtPoint(doc, 10, 10, 'zh-CN');
    expect(range).not.toBeNull();
    expect(range!.toString().trim()).toBe('第一句完整内容。[1]');
  });

  test('resolves full sentence range via caretRangeFromPoint in original layout mode', () => {
    const doc = new DOMParser().parseFromString(
      `<html><body>
        <p id="p1">Alpha sentence stays intact. <strong>Second bold</strong> sentence ends here.</p>
      </body></html>`,
      'text/html',
    );

    const strongText = doc.querySelector('strong')!.firstChild as Text;
    (doc as unknown as { elementFromPoint?: () => Element | null }).elementFromPoint = () =>
      doc.querySelector('strong');
    (doc as unknown as { caretRangeFromPoint?: () => Range }).caretRangeFromPoint = () => {
      const r = doc.createRange();
      r.setStart(strongText, 2);
      r.collapse(true);
      return r;
    };

    const range = getSentenceRangeAtPoint(doc, 25, 25, 'en');
    expect(range).not.toBeNull();
    expect(range!.toString()).toBe('Second bold sentence ends here.');
  });
});
