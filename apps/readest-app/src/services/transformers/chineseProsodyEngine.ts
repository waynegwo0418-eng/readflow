/**
 * Authoritative Chinese Prosodic Sense-Group Engine
 *
 * Grounded in Feng Shengli's Chinese Prosodic Syntax (音步 -> 韵律词 -> 韵律短语)
 * combined with Chinese eye-movement perceptual span research (6–12 CJK chars)
 * and Knuth-Plass global line-balance optimization with strict mobile viewport awareness.
 *
 * All regexes avoid lookbehind assertions for Safari <16.4 compatibility.
 */

import type { RhythmPreset, SenseGroupChunk } from './senseGroupEngine';

interface AtomicUnit {
  start: number;
  end: number;
  text: string;
  trimmed: string;
  width: number;
  isCitation: boolean;
  endsWithStrongBreak: boolean;
  endsWithCommaBreak: boolean;
  endsWithPunct: boolean;
  startsWithClosingPunct: boolean;
  endsWithOpeningPunct: boolean;
  isPreClitic: boolean;
  isDiscourseOpener: boolean;
  charCount: number;
}

const CJK_CHAR_RE = /[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/;
const CJK_FULL_PUNCT = new Set('，。！？；：、（）《》「」『』“”’‘—…·【】〔〕〈〉'.split(''));
const CLOSING_PUNCT = new Set('，。！？；：、,.!?;:”’」』）)]》】〕〉…—~～'.split(''));
const OPENING_PUNCT = new Set('“‘「『（([《【〔〈'.split(''));
const STRONG_BREAK_CHARS = new Set(['；', ';', '：', ':', '—']);
const COMMA_BREAK_CHARS = new Set(['，', ',', '、']);

// Post-clitics that MUST attach to the preceding word and NEVER start a new line
const CN_POST_CLITICS = new Set(
  '的 地 得 之 了 着 过 们 等 中 上 下 里 内 外 前 后 时 吗 呢 吧 啊 呀 哇 啦 去'.split(' '),
);

// Measure words & temporal suffixes binding left onto numerals/verbs
const CN_CLASSIFIERS = new Set(
  '个 位 名 条 张 件 本 页 句 段 章 种 次 遍 回 天 年 岁 月 周 小 时 分 秒 米 克 斤 元 块'.split(
    ' ',
  ),
);
const CN_TEMPORAL_SUFFIXES = new Set([
  '的时候',
  '时候',
  '之后',
  '之前',
  '以来',
  '以后',
  '以前',
  '之中',
  '之间',
]);

// Pre-clitics / prepositions / demonstratives / light verbs / adverbs that MUST bind right onto the following word
const CN_PRE_CLITICS = new Set([
  '在',
  '把',
  '被',
  '将',
  '为',
  '向',
  '从',
  '以',
  '对',
  '让',
  '使',
  '令',
  '给',
  '于',
  '由',
  '按',
  '某',
  '该',
  '这',
  '那',
  '各',
  '每',
  '其',
  '本',
  '此',
  '不',
  '没',
  '没有',
  '别',
  '未',
  '很',
  '更',
  '最',
  '太',
  '来',
  '去',
  '能',
  '可',
  '会',
  '要',
  '所',
  '非常',
  '更加',
  '极其',
  '仅仅',
  '只',
  '已经',
  '可以',
  '能够',
  '通过',
  '关于',
  '对于',
  '为了',
  '按照',
  '根据',
  '沿着',
  '除了',
  '相比',
  '如何',
  '怎样',
  '什么',
  '某项',
  '某种',
  '一些',
  '这些',
  '那些',
  '所有',
  '人们',
  '他们',
  '我们',
  '自己',
]);

// High-priority prosodic/discourse clause openers (strong preferred break BEFORE them)
const CN_DISCOURSE_OPENERS = new Set([
  '但是',
  '但',
  '然而',
  '不过',
  '相反',
  '所以',
  '因此',
  '于是',
  '从而',
  '如果',
  '只要',
  '即使',
  '即便',
  '虽然',
  '尽管',
  '而且',
  '并且',
  '并以此',
  '或者',
  '以便',
  '以免',
  '甚至',
  '同时',
  '此外',
  '另外',
  '一方面',
  '另一方面',
  '其实',
  '事实上',
  '对于',
  '关于',
  '按照',
  '根据',
  '通过',
  '沿着',
  '为了',
  '除了',
  '相比',
  '在于',
]);

// Strong rebound openers that step cascade indentation back toward left
const CN_INDENT_REBOUND_OPENERS = new Set([
  '但是',
  '但',
  '然而',
  '不过',
  '相反',
  '于是',
  '因此',
  '所以',
  '同时',
  '另一方面',
  '其实',
  '事实上',
]);

const isCitationChunk = (text: string): boolean => {
  const s = text.trim();
  if (!s) return false;
  if (/^\[[0-9a-zA-Z]{1,4}\]$/.test(s)) return true;
  if (/^\([0-9]{1,3}\)$/.test(s)) return true;
  if (/^[\u2460-\u2473]$/.test(s)) return true;
  if (/^[¹²³⁴⁵⁶⁷⁸⁹⁰]+$/.test(s)) return true;
  return false;
};

const computeWidth = (text: string): number => {
  let width = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    const ch = text[i]!;
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      width += 0.35;
    } else if (code >= 0x21 && code <= 0x7e) {
      width += 0.52;
    } else if (CJK_FULL_PUNCT.has(ch)) {
      width += 0.85;
    } else {
      width += 1.0;
    }
  }
  return width;
};

const isPurePunct = (s: string): boolean => {
  if (!s) return false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (!CLOSING_PUNCT.has(ch) && !OPENING_PUNCT.has(ch)) return false;
  }
  return true;
};

const isSingleCJKContent = (s: string): boolean => {
  const t = s.trim();
  return t.length === 1 && CJK_CHAR_RE.test(t) && !isPurePunct(t);
};

function tokenizeChineseProsody(sentence: string, hardMax: number): AtomicUnit[] {
  const raw: Array<{ start: number; end: number; text: string }> = [];

  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    const wordSeg = new Intl.Segmenter('zh-CN', { granularity: 'word' });
    for (const seg of wordSeg.segment(sentence)) {
      if (seg.segment) {
        raw.push({ start: seg.index, end: seg.index + seg.segment.length, text: seg.segment });
      }
    }
  } else {
    for (let i = 0; i < sentence.length; i++) {
      raw.push({ start: i, end: i + 1, text: sentence[i]! });
    }
  }

  // Pass 1: absorb whitespace onto preceding token
  const noWs: Array<{ start: number; end: number; text: string }> = [];
  for (const r of raw) {
    if (!r.text.trim()) {
      if (noWs.length > 0) {
        const prev = noWs[noWs.length - 1]!;
        prev.end = r.end;
        prev.text = sentence.slice(prev.start, prev.end);
      }
      continue;
    }
    if (noWs.length === 0 && r.start > 0) {
      noWs.push({ start: 0, end: r.end, text: sentence.slice(0, r.end) });
    } else {
      noWs.push({ ...r });
    }
  }

  // Pass 2: fuse citations, decimals, paired short quotes/titles, numerals+classifiers, closing/opening punct
  const pass2: Array<{ start: number; end: number; text: string }> = [];
  for (let i = 0; i < noWs.length; i++) {
    const cur = noWs[i]!;
    const trimmed = cur.text.trim();

    // Citation [1], (1)
    if (
      (trimmed === '[' || trimmed === '(') &&
      i + 2 < noWs.length &&
      /^[0-9a-zA-Z]{1,4}$/.test(noWs[i + 1]!.text.trim()) &&
      (noWs[i + 2]!.text.trim() === ']' || noWs[i + 2]!.text.trim() === ')')
    ) {
      const end = noWs[i + 2]!.end;
      const comb = { start: cur.start, end, text: sentence.slice(cur.start, end) };
      if (pass2.length > 0 && isCitationChunk(comb.text)) {
        const prev = pass2[pass2.length - 1]!;
        prev.end = comb.end;
        prev.text = sentence.slice(prev.start, prev.end);
      } else {
        pass2.push(comb);
      }
      i += 2;
      continue;
    }

    // Paired book titles 《...》 or short “...”
    if (trimmed === '《' || trimmed === '“') {
      const closer = trimmed === '《' ? '》' : '”';
      let matchIdx = -1;
      for (let j = i + 1; j < noWs.length; j++) {
        if (noWs[j]!.text.trim() === closer) {
          matchIdx = j;
          break;
        }
      }
      if (matchIdx > i) {
        const spanText = sentence.slice(cur.start, noWs[matchIdx]!.end);
        if (computeWidth(spanText) <= hardMax * 0.65) {
          pass2.push({ start: cur.start, end: noWs[matchIdx]!.end, text: spanText });
          i = matchIdx;
          continue;
        }
      }
    }

    // Decimal
    if (
      pass2.length > 0 &&
      trimmed === '.' &&
      i + 1 < noWs.length &&
      /^[0-9]+$/.test(pass2[pass2.length - 1]!.text.trim()) &&
      /^[0-9]+/.test(noWs[i + 1]!.text.trim())
    ) {
      const prev = pass2[pass2.length - 1]!;
      prev.end = noWs[i + 1]!.end;
      prev.text = sentence.slice(prev.start, prev.end);
      i += 1;
      continue;
    }

    // Numeral + Chinese classifier
    if (
      pass2.length > 0 &&
      trimmed.length === 1 &&
      CN_CLASSIFIERS.has(trimmed) &&
      /^[0-9一二三四五六七八九十百千万两几第]+$/.test(pass2[pass2.length - 1]!.text.trim())
    ) {
      const prev = pass2[pass2.length - 1]!;
      prev.end = cur.end;
      prev.text = sentence.slice(prev.start, prev.end);
      continue;
    }

    // Post-clitic particles ("的", "了", "们", "地", "得"...) attach to left so they NEVER start a line
    if (pass2.length > 0 && CN_POST_CLITICS.has(trimmed)) {
      const prev = pass2[pass2.length - 1]!;
      const prevClean = prev.text.trim();
      // Only attach post-clitic left if prev does NOT end with punctuation
      const prevLast = prevClean.slice(-1);
      if (!CLOSING_PUNCT.has(prevLast) && !OPENING_PUNCT.has(prevLast)) {
        prev.end = cur.end;
        prev.text = sentence.slice(prev.start, prev.end);
        continue;
      }
    }

    // Closing punctuation or inline citation binds left
    if (
      pass2.length > 0 &&
      (CLOSING_PUNCT.has(trimmed) || isCitationChunk(trimmed) || /^[-']$/.test(trimmed))
    ) {
      const prev = pass2[pass2.length - 1]!;
      prev.end = cur.end;
      prev.text = sentence.slice(prev.start, prev.end);
      continue;
    }

    // Opening punctuation binds right
    if (OPENING_PUNCT.has(trimmed) && i + 1 < noWs.length) {
      const next = noWs[i + 1]!;
      pass2.push({
        start: cur.start,
        end: next.end,
        text: sentence.slice(cur.start, next.end),
      });
      i += 1;
      continue;
    }

    pass2.push(cur);
  }

  // Pass 3: Chinese Prosodic Foot / Pre-clitic Binding (prevents "来改/变", "为某项/事业", "来/影响")
  const fused: Array<{ start: number; end: number; text: string }> = [];
  for (let i = 0; i < pass2.length; i++) {
    const cur = pass2[i]!;
    const trimmed = cur.text.trim();
    const lastCh = trimmed.slice(-1);
    const curHasEndPunct = CLOSING_PUNCT.has(lastCh);

    // Fix Android ICU occasional split like "来改" + "变" where 2nd token is a 1-char CJK suffix
    // and first starts with pre-clitic prefix like 来/去/可/能/要/会
    if (
      !curHasEndPunct &&
      i + 1 < pass2.length &&
      isSingleCJKContent(pass2[i + 1]!.text.replace(/[，。！？；：、“”’‘（）《》,.!?;:]+$/g, '')) &&
      trimmed.length === 2 &&
      CN_PRE_CLITICS.has(trimmed[0]!)
    ) {
      const next = pass2[i + 1]!;
      fused.push({
        start: cur.start,
        end: next.end,
        text: sentence.slice(cur.start, next.end),
      });
      i += 1;
      continue;
    }

    // Pre-clitic / preposition / determiner ("为", "某项", "来", "在", "被", "把", "这", "那") binds right onto next token
    // unless cur itself is long enough to be a discourse opener or has punctuation
    if (
      !curHasEndPunct &&
      i + 1 < pass2.length &&
      CN_PRE_CLITICS.has(trimmed) &&
      !CN_DISCOURSE_OPENERS.has(trimmed)
    ) {
      const next = pass2[i + 1]!;
      const mergedText = sentence.slice(cur.start, next.end);
      if (computeWidth(mergedText) <= hardMax * 0.72) {
        // Replace next in-place by pushing merged lookahead cleanly via mutating pass2[i+1]
        pass2[i + 1] = { start: cur.start, end: next.end, text: mergedText };
        continue;
      }
    }

    // Prevent isolated 1-char CJK tokens (like "改" / "变" or "并" / "强") by fusing right if total <= 4 chars
    if (
      !curHasEndPunct &&
      i + 1 < pass2.length &&
      isSingleCJKContent(trimmed) &&
      CJK_CHAR_RE.test(pass2[i + 1]!.text.trim()[0] || '')
    ) {
      const next = pass2[i + 1]!;
      const mergedText = sentence.slice(cur.start, next.end);
      if (computeWidth(mergedText) <= hardMax * 0.65) {
        pass2[i + 1] = { start: cur.start, end: next.end, text: mergedText };
        continue;
      }
    }

    fused.push(cur);
  }

  return fused.map((u) => {
    const trimmed = u.text.trim();
    const lastChar = trimmed.length > 0 ? trimmed[trimmed.length - 1]! : '';
    const firstChar = trimmed.length > 0 ? trimmed[0]! : '';
    const cleanWord = trimmed.replace(/[，。！？；：、,.!?;:”’」』）)]+$/g, '');
    return {
      start: u.start,
      end: u.end,
      text: u.text,
      trimmed,
      width: computeWidth(u.text),
      isCitation: isCitationChunk(trimmed),
      endsWithStrongBreak: STRONG_BREAK_CHARS.has(lastChar) || trimmed.endsWith('——'),
      endsWithCommaBreak: COMMA_BREAK_CHARS.has(lastChar),
      endsWithPunct: CLOSING_PUNCT.has(lastChar),
      startsWithClosingPunct: CLOSING_PUNCT.has(firstChar) || isCitationChunk(trimmed),
      endsWithOpeningPunct: OPENING_PUNCT.has(lastChar),
      isPreClitic: CN_PRE_CLITICS.has(cleanWord),
      isDiscourseOpener: CN_DISCOURSE_OPENERS.has(cleanWord),
      charCount: cleanWord.length,
    };
  });
}

function scoreChineseBoundary(
  tokens: AtomicUnit[],
  breakIdx: number,
  leftWidth: number,
  targetMin: number,
): number {
  const prev = tokens[breakIdx - 1]!;
  const cur = tokens[breakIdx]!;

  if (cur.startsWithClosingPunct || cur.isCitation || prev.endsWithOpeningPunct) {
    return -10000;
  }

  let score = 0;

  // 1. Explicit prosodic punctuation boundaries are by far the cleanest Chinese break points
  if (prev.endsWithStrongBreak) {
    score += 170;
  } else if (prev.endsWithCommaBreak) {
    score += leftWidth >= 4.0 ? 135 : 35;
  }

  // 2. Discourse / clause openers after a non-tiny prefix
  if (cur.isDiscourseOpener && leftWidth >= 4.0) {
    score += 75;
  }

  // 3. Temporal boundary markers
  if (CN_TEMPORAL_SUFFIXES.has(prev.trimmed)) {
    score += 55;
  }

  // 4. Strongly avoid splitting right after a pre-clitic/modifier or leaving a 1-char orphan
  if (prev.isPreClitic && !prev.endsWithPunct) {
    score -= 110;
  }
  if (!prev.endsWithPunct && (prev.charCount <= 1 || cur.charCount <= 1)) {
    score -= 120;
  }

  // 5. Avoid unnecessary mid-clause cuts when no punctuation & left side is short
  if (
    !prev.endsWithPunct &&
    !cur.isDiscourseOpener &&
    leftWidth < Math.max(5.5, targetMin * 0.55)
  ) {
    score -= 40;
  }

  return score;
}

export function segmentChineseProsodyDP(
  sentence: string,
  preset: RhythmPreset,
  viewportChars?: number,
): SenseGroupChunk[] {
  const trimmedSent = sentence.trim();
  if (!trimmedSent) return [];

  const totalWidth = computeWidth(trimmedSent);
  const safeViewport =
    typeof viewportChars === 'number' && viewportChars >= 8 ? viewportChars : Infinity;

  // Indent=0 budget leaves a small 0.6 char breathing safety margin to guarantee zero soft-wrap
  const baseCap = Number.isFinite(safeViewport)
    ? Math.max(7.5, Math.min(preset.hardMax, safeViewport - 0.6))
    : preset.hardMax;
  const effTargetMax = Math.min(preset.targetMax, baseCap);
  const effTargetMin = Math.max(5.5, Math.min(preset.targetMin, effTargetMax - 3.0));

  // Keep sentence whole when it fits comfortably on one line under the chosen rhythm + viewport
  if (totalWidth <= effTargetMax) {
    return [{ start: 0, end: sentence.length, text: sentence, indentLevel: 0 }];
  }

  const tokens = tokenizeChineseProsody(sentence, baseCap);
  const n = tokens.length;
  if (n <= 1) {
    return [{ start: 0, end: sentence.length, text: sentence, indentLevel: 0 }];
  }

  const prefixW: number[] = new Array(n + 1).fill(0);
  for (let i = 0; i < n; i++) {
    prefixW[i + 1] = prefixW[i]! + tokens[i]!.width;
  }

  // Reserve modest indent safety margin (1.55 em average cascade allowance) when viewport is narrow
  const narrowIndentCap = Number.isFinite(safeViewport)
    ? Math.max(7.0, Math.min(preset.hardMax, safeViewport - 2.1 - 0.7))
    : preset.hardMax;

  const ideal = (effTargetMin + effTargetMax) / 2;
  const INF = 1e12;
  const dp = new Array<number>(n + 1).fill(INF);
  const prevChoice = new Array<number>(n + 1).fill(-1);
  const lineWidths = new Array<number>(n + 1).fill(0);
  dp[0] = 0;

  for (let j = 1; j <= n; j++) {
    for (let i = j - 1; i >= 0; i--) {
      if (dp[i]! >= INF) continue;

      const rawWidth = prefixW[j]! - prefixW[i]!;
      const isSingleToken = j === i + 1;
      const lineHardMax = i === 0 ? baseCap : narrowIndentCap;

      if (j < n && rawWidth > lineHardMax && !isSingleToken) {
        break;
      }

      const boundaryBonus =
        i === 0 ? 0 : scoreChineseBoundary(tokens, i, lineWidths[i]!, effTargetMin);
      if (boundaryBonus <= -5000 && !isSingleToken) {
        continue;
      }

      const isLast = j === n;
      const lineTargetMax = i === 0 ? effTargetMax : Math.min(effTargetMax, narrowIndentCap);
      const lineTargetMin = Math.max(5.0, Math.min(effTargetMin, lineTargetMax - 2.5));
      let widthCost = 0;

      if (rawWidth > lineHardMax) {
        widthCost = 700 + (rawWidth - lineHardMax) ** 2 * 45;
      } else if (rawWidth > lineTargetMax) {
        widthCost = (rawWidth - lineTargetMax) ** 2 * 10.0;
      } else if (rawWidth < lineTargetMin) {
        if (isLast) {
          widthCost = (lineTargetMin - rawWidth) ** 2 * 0.9;
          if (rawWidth < 4.5 && totalWidth > lineTargetMin) {
            widthCost += 240 + (4.5 - rawWidth) * 40;
          }
        } else {
          widthCost = (lineTargetMin - rawWidth) ** 2 * 4.2;
          if (rawWidth < 4.5) widthCost += 180;
        }
      } else {
        widthCost = (rawWidth - ideal) ** 2 * 1.1;
      }

      const prevW = lineWidths[i]!;
      const raggedPenalty = prevW > 0 && !isLast ? (rawWidth - prevW) ** 2 * 0.35 : 0;
      const endReward = isLast && rawWidth >= 5.0 ? -15 : 0;
      const endBreakBonus = j < n ? -scoreChineseBoundary(tokens, j, rawWidth, effTargetMin) : 0;

      const candidateCost =
        dp[i]! +
        widthCost +
        raggedPenalty +
        endBreakBonus +
        endReward -
        (i > 0 ? boundaryBonus * 0.28 : 0);

      if (candidateCost < dp[j]!) {
        dp[j] = candidateCost;
        prevChoice[j] = i;
        lineWidths[j] = rawWidth;
      }
    }
  }

  if (prevChoice[n] === -1) {
    return [{ start: 0, end: sentence.length, text: sentence, indentLevel: 0 }];
  }

  const ranges: Array<{ tokStart: number; tokEnd: number }> = [];
  let cur = n;
  while (cur > 0) {
    const start = prevChoice[cur]!;
    ranges.push({ tokStart: start, tokEnd: cur });
    cur = start;
  }
  ranges.reverse();

  const chunks: SenseGroupChunk[] = [];
  let curIndent: 0 | 1 | 2 = 0;

  for (let idx = 0; idx < ranges.length; idx++) {
    const { tokStart, tokEnd } = ranges[idx]!;
    const firstTok = tokens[tokStart]!;
    const lastTok = tokens[tokEnd - 1]!;
    const cleanHead = firstTok.trimmed.replace(/^[“‘「『《（([【]+/, '');

    if (idx === 0) {
      curIndent = 0;
    } else {
      const prevLastTok = tokens[ranges[idx - 1]!.tokEnd - 1]!;
      const headOpener = Array.from(CN_INDENT_REBOUND_OPENERS).some((op) =>
        cleanHead.startsWith(op),
      );
      if (prevLastTok.endsWithStrongBreak) {
        curIndent = 0;
      } else if (headOpener || (prevLastTok.endsWithCommaBreak && curIndent === 2)) {
        curIndent = 1;
      } else {
        curIndent = Math.min(2, curIndent + 1) as 0 | 1 | 2;
      }
    }

    chunks.push({
      start: firstTok.start,
      end: lastTok.end,
      text: sentence.slice(firstTok.start, lastTok.end),
      indentLevel: curIndent,
    });
  }

  return chunks;
}
