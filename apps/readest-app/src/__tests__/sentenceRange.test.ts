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
    expect(range!.startContainer.nodeType).toBe(Node.TEXT_NODE);
    expect(range!.endContainer.nodeType).toBe(Node.TEXT_NODE);
  });

  test('anchors .rf-sent range strictly on visible Text nodes rather than cfi-skip element wrapper', () => {
    const doc = new DOMParser().parseFromString(
      `<html><body>
        <p data-rf-orig-para="1">
          <span class="rf-sent" cfi-skip=""><span class="rf-chunk" cfi-skip="">  第一句内容。</span></span>
        </p>
      </body></html>`,
      'text/html',
    );
    const sent = doc.querySelector('.rf-sent')!;
    (doc as unknown as { elementFromPoint?: () => Element | null }).elementFromPoint = () => sent;

    const range = getSentenceRangeAtPoint(doc, 10, 10, 'zh-CN');
    expect(range).not.toBeNull();
    expect(range!.startContainer.nodeType).toBe(Node.TEXT_NODE);
    expect(range!.endContainer.nodeType).toBe(Node.TEXT_NODE);
    expect(range!.toString()).toBe('第一句内容。');
  });

  test('returns null instead of first sentence when tapping blank space far from measured rects', () => {
    const doc = new DOMParser().parseFromString(
      `<html><body>
        <p id="p1">First sentence. Second sentence.</p>
      </body></html>`,
      'text/html',
    );
    const p = doc.getElementById('p1')!;
    const textNode = p.firstChild as Text;
    p.getBoundingClientRect = () =>
      ({ left: 20, top: 20, right: 200, bottom: 40, width: 180, height: 20 }) as DOMRect;
    (doc as unknown as { elementFromPoint?: () => Element | null }).elementFromPoint = () => p;
    (doc as unknown as { caretRangeFromPoint?: () => Range }).caretRangeFromPoint = () => {
      const r = doc.createRange();
      r.setStart(p, 0);
      r.collapse(true);
      return r;
    };
    const origCreateRange = doc.createRange.bind(doc);
    doc.createRange = () => {
      const r = origCreateRange();
      r.getClientRects = () =>
        [
          { left: 20, top: 20, right: 200, bottom: 40, width: 180, height: 20 } as DOMRect,
        ] as unknown as DOMRectList;
      return r;
    };
    expect(textNode.data).toContain('First sentence.');

    // Tap 150px below the paragraph: must NOT fall back to the first sentence.
    const range = getSentenceRangeAtPoint(doc, 100, 190, 'en');
    expect(range).toBeNull();
  });

  test('includes trailing closing CJK quotes without leaking them into the adjacent quoted sentence', () => {
    const doc = new DOMParser().parseFromString(
      `<html><body>
        <p id="p1">“爸爸妈妈都在晚上，我只是想读个书而已。”“第二句独立完整。”</p>
      </body></html>`,
      'text/html',
    );
    const p = doc.getElementById('p1')!;
    const textNode = p.firstChild as Text;
    (doc as unknown as { elementFromPoint?: () => Element | null }).elementFromPoint = () => p;

    // Double-tap first sentence
    (doc as unknown as { caretRangeFromPoint?: () => Range }).caretRangeFromPoint = () => {
      const r = doc.createRange();
      r.setStart(textNode, 10);
      r.collapse(true);
      return r;
    };
    const r1 = getSentenceRangeAtPoint(doc, 20, 20, 'zh-CN');
    expect(r1).not.toBeNull();
    expect(r1!.toString()).toBe('“爸爸妈妈都在晚上，我只是想读个书而已。”');

    // Double-tap second sentence: must NOT inherit leading ” from the first sentence
    (doc as unknown as { caretRangeFromPoint?: () => Range }).caretRangeFromPoint = () => {
      const r = doc.createRange();
      r.setStart(textNode, 26);
      r.collapse(true);
      return r;
    };
    const r2 = getSentenceRangeAtPoint(doc, 20, 20, 'zh-CN');
    expect(r2).not.toBeNull();
    expect(r2!.toString()).toBe('“第二句独立完整。”');
  });
});
