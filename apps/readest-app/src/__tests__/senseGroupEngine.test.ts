import { describe, expect, test } from 'vitest';
import type { ViewSettings } from '@/types/book';
import { availableTransformers } from '@/services/transformers';
import {
  RHYTHM_ORDER,
  RHYTHM_PRESETS,
  computeVisualWidth,
  segmentSenseGroupsDP,
  splitSentencesBilingual,
} from '@/services/transformers/senseGroupEngine';
import { senseGroupReflowTransformer } from '@/services/transformers/senseGroupReflow';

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

describe('senseGroupEngine — scientific DP sense-group chunking', () => {
  test('Chinese prose avoids orphan tails, keeps discourse conj with right clause, and caps indent <= 2', () => {
    const sentence =
      '当夜色慢慢降临到这座安静的山城，远处的灯火逐一亮起，但是行人们却依然不紧不慢地走着；整个画面显得格外宁静。';
    const chunks = segmentSenseGroupsDP(sentence, 'balanced', 'zh-CN');
    expect(chunks.length).toBeGreaterThanOrEqual(3);

    // Every character preserved contiguously without dropping text
    expect(chunks.map((c) => c.text).join('')).toBe(sentence);

    // Last chunk should not be an ugly tiny 1-2 character orphan
    const lastWidth = computeVisualWidth(chunks[chunks.length - 1]!.text.trim());
    expect(lastWidth).toBeGreaterThanOrEqual(4.5);

    // Indent never exceeds 2 and resets after Chinese semicolon
    for (const chunk of chunks) {
      expect(chunk.indentLevel).toBeGreaterThanOrEqual(0);
      expect(chunk.indentLevel).toBeLessThanOrEqual(2);
    }
    const semiIdx = chunks.findIndex((c) => c.text.includes('；'));
    if (semiIdx >= 0 && semiIdx + 1 < chunks.length) {
      expect(chunks[semiIdx + 1]!.indentLevel).toBe(0);
    }

    // Should not isolate closing punctuation or split "但是" awkwardly at end of previous line
    for (const chunk of chunks) {
      const t = chunk.text.trim();
      expect(/^[，。；：、]/.test(t)).toBe(false);
    }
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

  test('Chinese screenshot regression: never splits 改变/的/慷慨度, keeps comma clauses intact, and rebounds 相反', () => {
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
      expect(t.endsWith('的')).toBe(false);
      expect(t.endsWith('改')).toBe(false);
      const indentEm = chunk.indentLevel === 2 ? 1.6 : chunk.indentLevel === 1 ? 0.85 : 0;
      expect(computeVisualWidth(t) + indentEm).toBeLessThanOrEqual(18.0);
    }

    const sent2 =
      '我跟他们解释说，在逻辑、可信度以及演讲技巧等方面，相比于往年已经没有多少提升空间了，相反，我们可以通过故事来影响人们的神经系统，而后者正是人们互相联结，以及增进信任和慷慨度之根本所在。';
    const chunks2 = segmentSenseGroupsDP(sent2, 'relaxed', 'zh-CN', 18);
    expect(chunks2.map((c) => c.text).join('')).toBe(sent2);
    const oppChunk = chunks2.find((c) => c.text.trim().startsWith('相反'));
    expect(oppChunk?.indentLevel).toBe(0);
    expect(chunks2.some((c) => c.text.trim().startsWith('度'))).toBe(false);
    expect(chunks2.some((c) => c.text.trim().endsWith('以及'))).toBe(false);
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
