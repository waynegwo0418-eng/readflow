import { describe, expect, test } from 'vitest';
import * as CFI from 'foliate-js/epubcfi.js';
import type { ViewSettings } from '@/types/book';
import { availableTransformers } from '@/services/transformers';
import {
  RHYTHM_ORDER,
  RHYTHM_PRESETS,
  computeVisualWidth,
  segmentSenseGroupsDP,
  splitSentencesBilingual,
} from '@/services/transformers/senseGroupEngine';
import {
  reflowChapterDocument,
  senseGroupReflowTransformer,
} from '@/services/transformers/senseGroupReflow';
import { getSenseGroupStyles, resolveParaMarkerStyle } from '@/utils/style';

describe('senseGroupEngine — 4-tier rhythm system', () => {
  test('exposes exact 4 rhythm tiers (old first 3 removed + wider 4th added)', () => {
    expect(RHYTHM_ORDER).toEqual(['balanced', 'relaxed', 'wide', 'expansive']);
    expect(RHYTHM_PRESETS.balanced.targetMax).toBe(19);
    expect(RHYTHM_PRESETS.relaxed.targetMax).toBe(23);
    expect(RHYTHM_PRESETS.wide.targetMax).toBe(28);
    expect(RHYTHM_PRESETS.expansive.targetMax).toBe(35);
    expect(RHYTHM_PRESETS.expansive.hardMax).toBeGreaterThan(RHYTHM_PRESETS.wide.hardMax);
  });

  test('computes unified visual width for CN, EN, and mixed text', () => {
    expect(computeVisualWidth('汉字')).toBeCloseTo(2.0, 2);
    expect(computeVisualWidth('word')).toBeCloseTo(2.08, 2);
  });
});

describe('senseGroupEngine — bilingual sentence splitting', () => {
  test('keeps inline citations [1] and closing quotes attached in Chinese', () => {
    const text = '系统架构必须保持稳定。[1]只有在此基础上，阅读体验才成立。“确实如此！”他说。';
    const sentences = splitSentencesBilingual(text, 'zh-CN');
    expect(sentences.length).toBe(3);
    expect(sentences[0]!.text).toContain('[1]');
    expect(sentences[0]!.text.trim()).toBe('系统架构必须保持稳定。[1]');
    expect(sentences[1]!.text.trim()).toBe('只有在此基础上，阅读体验才成立。');
    expect(sentences[2]!.text.trim()).toBe('“确实如此！”他说。');
  });

  test('preserves English abbreviations and decimals without false sentence breaks', () => {
    const text =
      'Dr. Smith arrived in the U.S.A. at 3.14 p.m. to test e.g. bilingual reflow. Everything worked smoothly!';
    const sentences = splitSentencesBilingual(text, 'en');
    expect(sentences.length).toBe(2);
    expect(sentences[0]!.text).toContain('Dr. Smith');
    expect(sentences[0]!.text).toContain('3.14');
    expect(sentences[0]!.text).toContain('e.g.');
    expect(sentences[1]!.text.trim()).toBe('Everything worked smoothly!');
  });
});

describe('senseGroupEngine — ReadFlow-v1.5 Chinese cascade & English VSTF', () => {
  test('Chinese prose keeps calm 0->1->2 staircase, atomic compounds, and zero orphan punct', () => {
    const sentence =
      '当夜色慢慢降临到这座安静的山城，远处的灯火逐一亮起，但是行人们却依然不紧不慢地走着；整个画面显得格外宁静。';
    const chunks = segmentSenseGroupsDP(sentence, 'balanced', 'zh-CN');
    expect(chunks.length).toBeGreaterThanOrEqual(3);

    // Every character preserved contiguously without dropping text
    expect(chunks.map((c) => c.text).join('')).toBe(sentence);

    // Last chunk should not be an ugly tiny 1-2 character orphan
    const lastWidth = computeVisualWidth(chunks[chunks.length - 1]!.text.trim());
    expect(lastWidth).toBeGreaterThanOrEqual(4.5);

    // First line is level 0, subsequent lines stay in calm 1..2 staircase
    expect(chunks[0]!.indentLevel).toBe(0);
    for (let i = 1; i < chunks.length; i++) {
      expect(chunks[i]!.indentLevel).toBeGreaterThanOrEqual(1);
      expect(chunks[i]!.indentLevel).toBeLessThanOrEqual(2);
    }

    // Should never leave closing punctuation at start of chunk
    for (const chunk of chunks) {
      const t = chunk.text.trim();
      expect(/^[，。；：、]/.test(t)).toBe(false);
    }
  });

  test('Chinese cascade protects parentheses, book titles, and short quotes', () => {
    const sentence =
      '他在《神经叙事学，第二卷》（2024年修订，全一册）中提出了“低唤醒，高频”的概念，以解释人类为何偏爱结构清晰的故事。';
    const chunks = segmentSenseGroupsDP(sentence, 'balanced', 'zh-CN');
    expect(chunks.map((c) => c.text).join('')).toBe(sentence);
    expect(chunks.some((c) => c.text.includes('《神经叙事学，第二卷》'))).toBe(true);
    expect(chunks.some((c) => c.text.includes('（2024年修订，全一册）'))).toBe(true);
    expect(chunks.some((c) => c.text.includes('“低唤醒，高频”'))).toBe(true);
  });

  test('English prose never splits after articles/auxiliaries like "the" or "has"', () => {
    const sentence =
      'The experienced engineer carefully reviewed the distributed architecture because an unexpected bottleneck had appeared during the peak evening traffic.';
    const chunks = segmentSenseGroupsDP(sentence, 'balanced', 'en');
    expect(chunks.length).toBeGreaterThanOrEqual(3);
    expect(chunks.map((c) => c.text).join('')).toBe(sentence);

    for (let i = 0; i < chunks.length - 1; i++) {
      const words = chunks[i]!.text.trim().split(/\s+/);
      const lastWord = (words[words.length - 1] || '').toLowerCase();
      expect(['the', 'a', 'an', 'had', 'has', 'is', 'was', 'of']).not.toContain(lastWord);
    }
  });

  test('Mixed CN-EN text balances visual width across 4 monotonic rhythm tiers', () => {
    const mixed =
      '在重构 Readest 的渲染管线时，我们利用 Intl.Segmenter 实现中英文词边界切分，并结合 Dynamic Programming 优化每一行的视觉平衡与呼吸感。';

    const avgWidths = RHYTHM_ORDER.map((rhythm) => {
      const chunks = segmentSenseGroupsDP(mixed, rhythm, 'zh-CN');
      const total = chunks.reduce((acc, c) => acc + computeVisualWidth(c.text.trim()), 0);
      return total / chunks.length;
    });

    expect(avgWidths[3]!).toBeGreaterThan(avgWidths[0]!);
    expect(avgWidths[1]!).toBeGreaterThanOrEqual(avgWidths[0]! * 0.9);
    expect(avgWidths[2]!).toBeGreaterThanOrEqual(avgWidths[1]! * 0.9);
  });
});

describe('senseGroupReflowTransformer — chapter HTML/XHTML preservation', () => {
  const sampleXhtml = `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" lang="zh-CN">
  <head><title>Test</title></head>
  <body>
    <h1>第一章</h1>
    <p>这是第一段的<strong>重点</strong>说明<sup><a href="#fn1">[1]</a></sup>，需要精确验证换行。</p>
    <p>第二段继续探讨 <em>English &amp; 中文</em> 混排下的断行节奏，确保在手机和桌面端都一样舒展自然。</p>
  </body>
</html>`;

  test('is registered in availableTransformers', () => {
    expect(availableTransformers.map((t) => t.name)).toContain('sense-group-reflow');
  });

  test('original mode leaves chapter content completely unchanged', async () => {
    const out = await senseGroupReflowTransformer.transform({
      bookKey: 'test',
      viewSettings: { reflowMode: 'original' } as ViewSettings,
      userLocale: 'zh-CN',
      isFixedLayout: false,
      content: sampleXhtml,
      transformers: ['sense-group-reflow'],
    });
    expect(out).toBe(sampleXhtml);
  });

  test('sentence and cascade modes preserve inline HTML tags, citations, and valid XHTML', async () => {
    const sentenceOut = await senseGroupReflowTransformer.transform({
      bookKey: 'test',
      viewSettings: { reflowMode: 'sentence', cascadeRhythm: 'balanced' } as ViewSettings,
      userLocale: 'zh-CN',
      isFixedLayout: false,
      content: sampleXhtml,
      transformers: ['sense-group-reflow'],
    });

    expect(sentenceOut).toContain('data-rf-orig-para="1"');
    expect(sentenceOut).toContain('class="rf-sent"');
    expect(sentenceOut).toContain('<strong');
    expect(sentenceOut).toContain('href="#fn1"');
    expect(sentenceOut).toContain('[1]');

    const cascadeOut = await senseGroupReflowTransformer.transform({
      bookKey: 'test',
      viewSettings: { reflowMode: 'cascade', cascadeRhythm: 'balanced' } as ViewSettings,
      userLocale: 'zh-CN',
      isFixedLayout: false,
      content: sampleXhtml,
      transformers: ['sense-group-reflow'],
    });

    expect(cascadeOut).toContain('class="rf-chunk"');
    expect(cascadeOut).toContain('data-rf-indent="0"');
    expect(cascadeOut).toContain('<em');

    // Re-parse as strict XHTML to guarantee zero unclosed/broken XML tags
    const reparsed = new DOMParser().parseFromString(cascadeOut, 'application/xhtml+xml');
    expect(reparsed.querySelector('parsererror')).toBeNull();
    // Heading must stay untouched
    expect(reparsed.querySelector('h1')?.getAttribute('data-rf-orig-para')).toBeNull();
  });

  test('Chinese v1.5 breath cascade: never splits 改变/保罗·扎克/慷慨度 and forward-merges 相反，', () => {
    const sent1 =
      '正像保罗·扎克的研究所发现的，获得更多捐赠的关键在于以故事为工具来改变人们的心智，提高他们的注意力和信任感，并以此来提升他们的慷慨程度。';
    const chunks1 = segmentSenseGroupsDP(sent1, 'relaxed', 'zh-CN', 18);
    expect(chunks1.map((c) => c.text).join('')).toBe(sent1);
    expect(chunks1.map((c) => c.text.trim())).toContain('正像保罗·扎克的研究所发现的，');
    expect(chunks1.map((c) => c.text.trim())).toContain('提高他们的注意力和信任感，');
    expect(chunks1.map((c) => c.text.trim())).toContain('并以此来提升他们的慷慨程度。');

    for (const chunk of chunks1) {
      const t = chunk.text.trim();
      expect(t.startsWith('的')).toBe(false);
      expect(t.endsWith('改')).toBe(false);
      expect(t).not.toBe('保罗·');
      expect(t).not.toBe('扎克的');
    }

    const sent2 =
      '我跟他们解释说，在逻辑、可信度以及演讲技巧等方面，相比于往年已经没有多少提升空间了，相反，我们可以通过故事来影响人们的神经系统，而后者正是人们互相联结，以及增进信任和慷慨度之根本所在。';
    const chunks2 = segmentSenseGroupsDP(sent2, 'relaxed', 'zh-CN', 18);
    expect(chunks2.map((c) => c.text).join('')).toBe(sent2);
    // "相反，" forward-merges into the following clause and sits at calm hanging level 1
    const oppChunk = chunks2.find((c) => c.text.trim().startsWith('相反，'));
    expect(oppChunk).toBeDefined();
    expect(oppChunk!.text.trim().length).toBeGreaterThan(4);
    expect(oppChunk!.indentLevel).toBe(1);
    expect(chunks2.some((c) => c.text.trim().startsWith('度'))).toBe(false);
    expect(chunks2.some((c) => c.text.trim().endsWith('以及'))).toBe(false);
  });

  test('Non-clipping paraMarkerStyle supports bar, divider, dot, and none without negative offsets', () => {
    expect(resolveParaMarkerStyle({ showParaMarker: true } as ViewSettings)).toBe('bar');
    expect(resolveParaMarkerStyle({ showParaMarker: false } as ViewSettings)).toBe('none');
    expect(
      resolveParaMarkerStyle({ paraMarkerStyle: 'divider', showParaMarker: true } as ViewSettings),
    ).toBe('divider');

    const barCss = getSenseGroupStyles({
      reflowMode: 'cascade',
      paraMarkerStyle: 'bar',
    } as ViewSettings);
    expect(barCss).toContain('[data-rf-orig-para="1"] > .rf-sent');
    expect(barCss).toContain('padding-inline-start: 0.78em !important');
    expect(barCss).toContain('[data-rf-orig-para="1"] > .rf-sent:first-child::before');
    expect(barCss).toContain('inset-inline-start: 0.14em');
    expect(barCss).not.toContain('inset-inline-start: -');
    expect(barCss).toContain('padding-inline-start: 1.25em');
    expect(barCss).toContain('padding-inline-start: 2.35em');
    expect(barCss).toContain('margin-block-end: 2px');

    const dividerCss = getSenseGroupStyles({
      reflowMode: 'cascade',
      paraMarkerStyle: 'divider',
    } as ViewSettings);
    expect(dividerCss).toContain('padding-block-start: 0.55em');
    expect(dividerCss).toContain('inline-size: 1.6em');
    expect(dividerCss).not.toContain('inset-inline-start: -');

    const dotCascadeCss = getSenseGroupStyles({
      reflowMode: 'cascade',
      paraMarkerStyle: 'dot',
    } as ViewSettings);
    expect(dotCascadeCss).toContain(
      '[data-rf-orig-para="1"] > .rf-sent:first-child > .rf-chunk:first-child::before',
    );
    expect(dotCascadeCss).toContain('content: "·"');

    const dotSentenceCss = getSenseGroupStyles({
      reflowMode: 'sentence',
      paraMarkerStyle: 'dot',
    } as ViewSettings);
    expect(dotSentenceCss).toContain('[data-rf-orig-para="1"] > .rf-sent:first-child::before');

    const noneCss = getSenseGroupStyles({
      reflowMode: 'cascade',
      paraMarkerStyle: 'none',
    } as ViewSettings);
    expect(noneCss).not.toContain('::before');
  });

  test('English VSTF reflows 9-word sentences even under Chinese userLocale and handles leaf <div> EPUBs', async () => {
    const enSent = 'The brain releases oxytocin when we hear an engaging story about real people.';
    const chunks = segmentSenseGroupsDP(enSent, 'balanced', 'en', 18);
    expect(chunks.length).toBeGreaterThanOrEqual(2);
    expect(chunks.map((c) => c.text).join('')).toBe(enSent);

    const enHtml = `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" lang="en">
  <body>
    <div class="calibre1">Stories shape how listeners understand complex ideas and feel genuine empathy toward strangers across the room.</div>
  </body>
</html>`;
    const out = await senseGroupReflowTransformer.transform({
      bookKey: 'en-test',
      viewSettings: { reflowMode: 'cascade', cascadeRhythm: 'balanced' } as ViewSettings,
      width: 390,
      userLocale: 'zh-CN',
      primaryLanguage: 'en',
      isFixedLayout: false,
      content: enHtml,
      transformers: ['sense-group-reflow'],
    });
    expect(out).toContain('data-rf-lang="en"');
    expect(out).toContain('class="rf-chunk"');
  });
});

describe('senseGroupReflow — cross-device CFI invariance', () => {
  const sampleHtml = `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml">
  <body>
    <p>第一段文字保持稳定。当人们在电脑上读到喜欢的<em>精彩句子段落</em>时，就会顺手画下来。</p>
    <p>系统架构必须可靠。只有在此基础上，双端同步划线才能够准确落到原文位置。</p>
  </body>
</html>`;

  const parseXhtml = (raw: string) => new DOMParser().parseFromString(raw, 'application/xhtml+xml');

  const findPhraseRange = (doc: Document, phrase: string): Range => {
    const walker = doc.createTreeWalker(doc.body!, NodeFilter.SHOW_TEXT);
    const segs: { node: Text; start: number; end: number }[] = [];
    let full = '';
    let n: Node | null;
    while ((n = walker.nextNode())) {
      const t = n as Text;
      segs.push({ node: t, start: full.length, end: full.length + t.data.length });
      full += t.data;
    }
    const idx = full.indexOf(phrase);
    expect(idx).toBeGreaterThanOrEqual(0);
    const end = idx + phrase.length;
    const s = segs.find((seg) => idx < seg.end)!;
    const e = segs.find((seg) => end <= seg.end)!;
    const range = doc.createRange();
    range.setStart(s.node, idx - s.start);
    range.setEnd(e.node, end - e.start);
    return range;
  };

  test('produces identical CFIs across original, sentence, wide PC cascade, and narrow mobile cascade', () => {
    const origDoc = parseXhtml(sampleHtml);
    const sentDoc = parseXhtml(sampleHtml);
    const pcDoc = parseXhtml(sampleHtml);
    const mobileDoc = parseXhtml(sampleHtml);

    reflowChapterDocument(sentDoc, 'sentence', 'balanced', 'zh-CN', 40);
    reflowChapterDocument(pcDoc, 'cascade', 'balanced', 'zh-CN', 56);
    reflowChapterDocument(mobileDoc, 'cascade', 'balanced', 'zh-CN', 18);

    // Every injected span carries cfi-skip
    for (const span of Array.from(pcDoc.querySelectorAll('.rf-sent, .rf-chunk'))) {
      expect(span.hasAttribute('cfi-skip')).toBe(true);
    }

    const phrase = '双端同步划线才能够准确落到原文位置';
    const origCfi = CFI.fromRange(findPhraseRange(origDoc, phrase));
    const sentCfi = CFI.fromRange(findPhraseRange(sentDoc, phrase));
    const pcCfi = CFI.fromRange(findPhraseRange(pcDoc, phrase));
    const mobileCfi = CFI.fromRange(findPhraseRange(mobileDoc, phrase));

    expect(sentCfi).toBe(origCfi);
    expect(pcCfi).toBe(origCfi);
    expect(mobileCfi).toBe(origCfi);

    // PC CFI resolves back cleanly on mobile DOM & original DOM
    const parsed = CFI.parse(pcCfi);
    const mobileResolved = CFI.toRange(mobileDoc, parsed);
    const origResolved = CFI.toRange(origDoc, parsed);
    expect(mobileResolved.toString()).toBe(phrase);
    expect(origResolved.toString()).toBe(phrase);
  });

  test('inline markup across sentences/chunks never nests <p>/<li> and preserves English spaces', () => {
    const richHtml = `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" lang="en">
  <body>
    <p><em>First sentence</em> stays clean inside inline tags. The <strong>second sentence</strong> builds genuine empathy and clear focus across paragraphs.</p>
    <ul><li><strong>Item one</strong> starts here. And <em>item two</em> follows cleanly with balanced cascade chunks.</li></ul>
  </body>
</html>`;
    const origDoc = parseXhtml(richHtml);
    const reflowDoc = parseXhtml(richHtml);

    reflowChapterDocument(reflowDoc, 'cascade', 'balanced', 'en', 28);

    expect(reflowDoc.querySelector('p p')).toBeNull();
    expect(reflowDoc.querySelector('li li')).toBeNull();
    expect(reflowDoc.body?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      origDoc.body?.textContent?.replace(/\s+/g, ' ').trim(),
    );

    const phrase = 'builds genuine empathy';
    expect(CFI.fromRange(findPhraseRange(reflowDoc, phrase))).toBe(
      CFI.fromRange(findPhraseRange(origDoc, phrase)),
    );
  });
});
