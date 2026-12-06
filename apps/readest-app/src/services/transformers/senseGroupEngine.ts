export type ReflowMode = 'original' | 'sentence' | 'cascade';
export type CascadeRhythm = 'balanced' | 'relaxed' | 'wide' | 'expansive';

export interface RhythmPreset {
  id: CascadeRhythm;
  label: string;
  hint: string;
  targetMin: number;
  targetMax: number;
  hardMax: number;
}

/**
 * 4-tier cascade rhythm presets (deleted the narrow first 3 tiers from old ReadFlow,
 * retained 适中 / 舒展 / 长行, and appended wider 宽幅 tier). Units are CJK visual widths (vw).
 */
export const RHYTHM_PRESETS: Record<CascadeRhythm, RhythmPreset> = {
  balanced: {
    id: 'balanced',
    label: '适中',
    hint: '14–19字',
    targetMin: 13,
    targetMax: 19,
    hardMax: 20,
  },
  relaxed: {
    id: 'relaxed',
    label: '舒展',
    hint: '18–23字',
    targetMin: 17,
    targetMax: 23,
    hardMax: 25,
  },
  wide: {
    id: 'wide',
    label: '长行',
    hint: '22–28字',
    targetMin: 22,
    targetMax: 28,
    hardMax: 30,
  },
  expansive: {
    id: 'expansive',
    label: '宽幅',
    hint: '28–35字',
    targetMin: 28,
    targetMax: 35,
    hardMax: 38,
  },
};

export const RHYTHM_ORDER: CascadeRhythm[] = ['balanced', 'relaxed', 'wide', 'expansive'];

export interface SentenceSpan {
  start: number;
  end: number;
  text: string;
}

export interface SenseGroupChunk {
  start: number;
  end: number;
  text: string;
  indentLevel: 0 | 1 | 2;
}

interface AtomicToken {
  start: number;
  end: number;
  text: string;
  trimmed: string;
  lower: string;
  width: number;
  isCitation: boolean;
  endsWithStrongBreak: boolean;
  endsWithCommaBreak: boolean;
  startsWithClosingPunct: boolean;
  endsWithOpeningPunct: boolean;
}

const CJK_FULL_PUNCT = new Set('，。！？；：、（）《》「」『』“”’‘—…·【】〔〕〈〉'.split(''));
const CLOSING_PUNCT = new Set('，。！？；：、,.!?;:”’」』）)]》】〕〉…—~～'.split(''));
const OPENING_PUNCT = new Set('“‘「『（([《【〔〈'.split(''));
const STRONG_BREAK_CHARS = new Set(['；', ';', '：', ':', '—']);
const COMMA_BREAK_CHARS = new Set(['，', ',', '、']);

const ENGLISH_ABBREVIATIONS = new Set([
  'dr.',
  'mr.',
  'mrs.',
  'ms.',
  'prof.',
  'sr.',
  'jr.',
  'st.',
  'vs.',
  'etc.',
  'e.g.',
  'i.e.',
  'fig.',
  'no.',
  'vol.',
  'ch.',
  'pp.',
  'inc.',
  'ltd.',
  'co.',
  'u.s.',
  'u.s.a.',
  'u.k.',
]);

const CN_DISCOURSE_OPENERS = new Set([
  '但是',
  '然而',
  '不过',
  '虽然',
  '尽管',
  '因为',
  '所以',
  '因此',
  '如果',
  '只要',
  '即使',
  '而且',
  '并且',
  '或者',
  '于是',
  '从而',
  '以便',
  '以免',
  '甚至',
  '对于',
  '关于',
  '按照',
  '根据',
  '通过',
  '沿着',
  '为了',
  '除了',
  '相比',
]);

const CN_TEMPORAL_SUFFIXES = new Set(['的时候', '时候', '之后', '之前', '以来', '以后', '以前']);

const CN_GLUE_LEFT = new Set([
  '的',
  '地',
  '得',
  '之',
  '所',
  '不',
  '没',
  '没有',
  '别',
  '未',
  '很',
  '太',
  '最',
  '更',
  '非常',
]);

const CN_CLASSIFIERS = new Set(
  '个位名条张件本页句段章种次遍回天年岁月周小时分秒米克斤元块句'.split(''),
);

const EN_CLAUSE_OPENERS = new Set([
  'and',
  'but',
  'or',
  'nor',
  'yet',
  'so',
  'because',
  'although',
  'though',
  'while',
  'whereas',
  'since',
  'unless',
  'until',
  'if',
  'when',
  'whenever',
  'where',
  'whether',
  'which',
  'that',
  'who',
  'whom',
  'whose',
  'however',
  'therefore',
  'moreover',
]);

const EN_PREP_OPENERS = new Set([
  'in',
  'on',
  'at',
  'for',
  'with',
  'by',
  'from',
  'about',
  'into',
  'through',
  'during',
  'before',
  'after',
  'under',
  'between',
  'without',
  'within',
  'against',
  'across',
  'to',
]);

const EN_TINY_PRONOUNS = new Set(['it', 'him', 'her', 'them', 'me', 'us', 'you', 'this', 'that']);

const EN_GLUE_LEFT = new Set([
  'the',
  'a',
  'an',
  'this',
  'that',
  'these',
  'those',
  'my',
  'your',
  'his',
  'her',
  'its',
  'our',
  'their',
  'is',
  'are',
  'was',
  'were',
  'be',
  'been',
  'am',
  'has',
  'have',
  'had',
  'will',
  'would',
  'can',
  'could',
  'should',
  'may',
  'might',
  'must',
  'do',
  'does',
  'did',
  'not',
  'no',
  'to',
  'of',
]);

const hasCJK = (text: string): boolean => /[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/.test(text);

const isAsciiSpace = (ch: string): boolean =>
  ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r';

const isCitationChunk = (text: string): boolean => {
  const s = text.trim();
  if (!s) return false;
  if (/^\[[0-9a-zA-Z]{1,4}\]$/.test(s)) return true;
  if (/^\([0-9]{1,3}\)$/.test(s)) return true;
  if (/^[\u2460-\u2473]$/.test(s)) return true; // ①..⑳
  if (/^[¹²³⁴⁵⁶⁷⁸⁹⁰]+$/.test(s)) return true;
  return false;
};

/**
 * Compute unified visual width (vw) across Chinese, English, and mixed text.
 * CJK ideographs = 1.0, fullwidth punct = 0.85, ASCII printable = 0.52, whitespace = 0.38.
 */
export function computeVisualWidth(text: string): number {
  let width = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    const ch = text[i]!;
    if (isAsciiSpace(ch)) {
      width += 0.38;
    } else if (code >= 0x21 && code <= 0x7e) {
      width += 0.52;
    } else if (CJK_FULL_PUNCT.has(ch)) {
      width += 0.85;
    } else {
      width += 1.0;
    }
  }
  return width;
}

const getSegmenterLocale = (text: string, lang?: string): string => {
  if (lang && typeof lang === 'string' && lang.trim()) return lang;
  return hasCJK(text) ? 'zh-CN' : 'en';
};

const endsWithAbbreviationOrDecimal = (segment: string, nextSegment: string): boolean => {
  const s = segment.trimEnd();
  if (!s) return false;
  const lastSpace = Math.max(s.lastIndexOf(' '), s.lastIndexOf('\n'), s.lastIndexOf('\t'));
  const tail = (lastSpace >= 0 ? s.slice(lastSpace + 1) : s).toLowerCase();
  if (ENGLISH_ABBREVIATIONS.has(tail)) return true;
  // Single initial such as "J." followed by a capitalized surname
  if (/^[a-z]\.$/.test(tail) && /^\s*[A-Z]/.test(nextSegment)) return true;
  // Broken decimal such as "3." + "14"
  if (/[0-9]\.$/.test(tail) && /^[0-9]/.test(nextSegment.trimStart())) return true;
  return false;
};

const startsWithGluedClosingOrCitation = (segment: string): boolean => {
  const trimmed = segment.trim();
  if (!trimmed) return true;
  if (isCitationChunk(trimmed)) return true;
  // Starts with closing quote/bracket or citation prefix like "[1] ..." or "”..."
  if (/^[”’」』）)\]>》]+/.test(trimmed)) {
    const rest = trimmed.replace(/^[”’」』）)\]>》\s]+/, '');
    if (!rest || isCitationChunk(rest)) return true;
  }
  if (/^(\[[0-9a-zA-Z]{1,4}\]|\([0-9]{1,3}\)|[\u2460-\u2473])\s*$/.test(trimmed)) return true;
  return false;
};

const isShortDialogueAttribution = (prevText: string, nextText: string): boolean => {
  const p = prevText.trimEnd();
  if (!/[”’」』"']$/.test(p)) return false;
  const n = nextText.trim();
  if (n.length === 0 || n.length > 8) return false;
  return /(?:说|道|问|笑|叹|答|喊|叫|想|补|接)[。！!？?]*$/.test(n);
};

/**
 * Split paragraph plain text into exact bilingual sentences while protecting abbreviations,
 * decimals, closing quotes, and inline citations like [1] so citations never stand alone.
 */
export function splitSentencesBilingual(text: string, lang?: string): SentenceSpan[] {
  if (!text || !text.trim()) return [];
  const locale = getSegmenterLocale(text, lang);
  const rawSpans: SentenceSpan[] = [];

  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    const seg = new Intl.Segmenter(locale, { granularity: 'sentence' });
    for (const part of seg.segment(text)) {
      if (part.segment) {
        rawSpans.push({
          start: part.index,
          end: part.index + part.segment.length,
          text: part.segment,
        });
      }
    }
  } else {
    // Fallback without regex lookbehind
    let start = 0;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i]!;
      const isEndPunct = ch === '。' || ch === '！' || ch === '？' || ch === '!' || ch === '?';
      const isEnPeriod = ch === '.' && (i === text.length - 1 || /\s/.test(text[i + 1]!));
      if (isEndPunct || isEnPeriod) {
        let j = i + 1;
        while (j < text.length && /[”’」』）)\]\s]/.test(text[j]!)) j++;
        rawSpans.push({ start, end: j, text: text.slice(start, j) });
        start = j;
        i = j - 1;
      }
    }
    if (start < text.length) {
      rawSpans.push({ start, end: text.length, text: text.slice(start) });
    }
  }

  // Merge protected splits
  const merged: SentenceSpan[] = [];
  for (const span of rawSpans) {
    if (merged.length === 0) {
      merged.push({ ...span });
      continue;
    }
    const prev = merged[merged.length - 1]!;
    const shouldMerge =
      !span.text.trim() ||
      startsWithGluedClosingOrCitation(span.text) ||
      endsWithAbbreviationOrDecimal(prev.text, span.text) ||
      isShortDialogueAttribution(prev.text, span.text);

    if (shouldMerge) {
      prev.end = span.end;
      prev.text = text.slice(prev.start, prev.end);
    } else {
      merged.push({ ...span });
    }
  }

  // Attach leading inline citation tags (including Intl.Segmenter splits between '[' and '1]') onto prev sentence
  for (let i = 1; i < merged.length; i++) {
    const prev = merged[i - 1]!;
    const cur = merged[i]!;
    const prevEndsOpenBracket = prev.text.endsWith('[') || prev.text.endsWith('(');
    const citMatch = prevEndsOpenBracket
      ? cur.text.match(/^([0-9a-zA-Z]{1,4}[\])]\s*)/)
      : cur.text.match(/^(\s*(?:\[[0-9a-zA-Z]{1,4}\]|\([0-9]{1,3}\)|[\u2460-\u2473])+)/);
    if (citMatch && citMatch[1]) {
      const citLen = citMatch[1].length;
      prev.end += citLen;
      prev.text = text.slice(prev.start, prev.end);
      cur.start += citLen;
      cur.text = text.slice(cur.start, cur.end);
    }
    // Shift trailing opening quote/title/paren left on prev after sentence end onto start of cur
    const openMatch = prev.text.match(/([“‘「『《（]+)\s*$/);
    if (openMatch && openMatch[1]) {
      const shiftLen = openMatch[0].length;
      if (shiftLen < prev.text.length) {
        prev.end -= shiftLen;
        prev.text = text.slice(prev.start, prev.end);
        cur.start -= shiftLen;
        cur.text = text.slice(cur.start, cur.end);
      }
    }
  }

  return merged.filter((s) => s.text.trim().length > 0);
}

function makeAtomicToken(text: string, start: number, end: number): AtomicToken {
  const trimmed = text.trim();
  const lastChar = trimmed.length > 0 ? trimmed[trimmed.length - 1]! : '';
  const firstChar = trimmed.length > 0 ? trimmed[0]! : '';
  return {
    start,
    end,
    text,
    trimmed,
    lower: trimmed.toLowerCase(),
    width: computeVisualWidth(text),
    isCitation: isCitationChunk(trimmed),
    endsWithStrongBreak: STRONG_BREAK_CHARS.has(lastChar) || trimmed.endsWith('——'),
    endsWithCommaBreak: COMMA_BREAK_CHARS.has(lastChar),
    startsWithClosingPunct: CLOSING_PUNCT.has(firstChar) || isCitationChunk(trimmed),
    endsWithOpeningPunct: OPENING_PUNCT.has(lastChar),
  };
}

function tokenizeAtomicUnits(sentence: string, hardMax: number, lang?: string): AtomicToken[] {
  const locale = getSegmenterLocale(sentence, lang);
  const raw: Array<{ start: number; end: number; text: string }> = [];

  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    const wordSeg = new Intl.Segmenter(locale, { granularity: 'word' });
    for (const seg of wordSeg.segment(sentence)) {
      if (seg.segment) {
        raw.push({ start: seg.index, end: seg.index + seg.segment.length, text: seg.segment });
      }
    }
  } else {
    let i = 0;
    while (i < sentence.length) {
      if (/[a-zA-Z0-9']/.test(sentence[i]!)) {
        let j = i + 1;
        while (j < sentence.length && /[a-zA-Z0-9'-]/.test(sentence[j]!)) j++;
        raw.push({ start: i, end: j, text: sentence.slice(i, j) });
        i = j;
      } else {
        raw.push({ start: i, end: i + 1, text: sentence[i]! });
        i++;
      }
    }
  }

  // Pass 1: absorb pure-whitespace tokens onto the preceding token (or following if leading)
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

  // Pass 2: merge bracketed citations [1], (1), decimals 3.14, hyphenated words, short 《...》 titles
  const coalesced: Array<{ start: number; end: number; text: string }> = [];
  for (let i = 0; i < noWs.length; i++) {
    const cur = noWs[i]!;
    const trimmed = cur.text.trim();

    // Merge inline citation like "[" + "1" + "]" or "(" + "1" + ")"
    if (
      (trimmed === '[' || trimmed === '(') &&
      i + 2 < noWs.length &&
      /^[0-9a-zA-Z]{1,4}$/.test(noWs[i + 1]!.text.trim()) &&
      (noWs[i + 2]!.text.trim() === ']' || noWs[i + 2]!.text.trim() === ')')
    ) {
      const end = noWs[i + 2]!.end;
      const comb = { start: cur.start, end, text: sentence.slice(cur.start, end) };
      if (coalesced.length > 0 && isCitationChunk(comb.text)) {
        const prev = coalesced[coalesced.length - 1]!;
        prev.end = comb.end;
        prev.text = sentence.slice(prev.start, prev.end);
      } else {
        coalesced.push(comb);
      }
      i += 2;
      continue;
    }

    // Merge short paired book title 《...》 or “...”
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
        if (computeVisualWidth(spanText) <= hardMax * 0.65) {
          coalesced.push({ start: cur.start, end: noWs[matchIdx]!.end, text: spanText });
          i = matchIdx;
          continue;
        }
      }
    }

    // Merge decimal or hyphenated compound: prev ends with digit + "." or "-" without trailing space
    if (
      coalesced.length > 0 &&
      trimmed === '.' &&
      i + 1 < noWs.length &&
      /^[0-9]+$/.test(coalesced[coalesced.length - 1]!.text) &&
      /^[0-9]+/.test(noWs[i + 1]!.text.trim())
    ) {
      const prev = coalesced[coalesced.length - 1]!;
      prev.end = noWs[i + 1]!.end;
      prev.text = sentence.slice(prev.start, prev.end);
      i += 1;
      continue;
    }

    // Merge numeral + Chinese classifier (e.g. "10" + "年", "三" + "个")
    if (
      coalesced.length > 0 &&
      trimmed.length === 1 &&
      CN_CLASSIFIERS.has(trimmed) &&
      /^[0-9一二三四五六七八九十百千万两几第]+$/.test(coalesced[coalesced.length - 1]!.text.trim())
    ) {
      const prev = coalesced[coalesced.length - 1]!;
      prev.end = cur.end;
      prev.text = sentence.slice(prev.start, prev.end);
      continue;
    }

    // Merge closing punctuation / citation onto previous token
    if (
      coalesced.length > 0 &&
      (CLOSING_PUNCT.has(trimmed) || isCitationChunk(trimmed) || /^[-']$/.test(trimmed))
    ) {
      const prev = coalesced[coalesced.length - 1]!;
      prev.end = cur.end;
      prev.text = sentence.slice(prev.start, prev.end);
      continue;
    }

    // Merge opening punctuation onto following token
    if (OPENING_PUNCT.has(trimmed) && i + 1 < noWs.length) {
      const next = noWs[i + 1]!;
      coalesced.push({
        start: cur.start,
        end: next.end,
        text: sentence.slice(cur.start, next.end),
      });
      i += 1;
      continue;
    }

    coalesced.push(cur);
  }

  return coalesced.map((c) => makeAtomicToken(c.text, c.start, c.end));
}

function scoreBoundary(
  tokens: AtomicToken[],
  breakIdx: number,
  leftLineWidth: number,
  preset: RhythmPreset,
): number {
  const prev = tokens[breakIdx - 1]!;
  const cur = tokens[breakIdx]!;

  if (cur.startsWithClosingPunct || cur.isCitation || prev.endsWithOpeningPunct) {
    return -10000;
  }

  let score = 0;

  if (prev.endsWithStrongBreak) {
    score += 110;
  } else if (prev.endsWithCommaBreak) {
    score += leftLineWidth >= 4.5 ? 75 : 20;
  }

  if (CN_DISCOURSE_OPENERS.has(cur.trimmed)) {
    score += 50;
  }
  if (CN_TEMPORAL_SUFFIXES.has(prev.trimmed)) {
    score += 45;
  }

  if (EN_CLAUSE_OPENERS.has(cur.lower)) {
    score += 50;
  } else if (EN_PREP_OPENERS.has(cur.lower)) {
    const nextTok = tokens[breakIdx + 1];
    if (nextTok && EN_TINY_PRONOUNS.has(nextTok.lower)) {
      score -= 25;
    } else if (cur.lower === 'to' && leftLineWidth < preset.targetMin * 0.6) {
      score -= 20;
    } else {
      score += 38;
    }
  }

  if (EN_GLUE_LEFT.has(prev.lower)) {
    score -= 75;
  }
  if (CN_GLUE_LEFT.has(prev.trimmed)) {
    score -= 65;
  }

  return score;
}

/**
 * Dynamically segments a single sentence into syntactically cohesive sense-group lines
 * with Knuth-Plass-inspired global line balance and orphan-tail protection.
 */
export function segmentSenseGroupsDP(
  sentence: string,
  rhythm: CascadeRhythm = 'balanced',
  lang?: string,
): SenseGroupChunk[] {
  const preset = RHYTHM_PRESETS[rhythm] || RHYTHM_PRESETS.balanced;
  const totalWidth = computeVisualWidth(sentence.trim());
  if (!sentence.trim()) return [];
  if (totalWidth <= preset.targetMax) {
    return [{ start: 0, end: sentence.length, text: sentence, indentLevel: 0 }];
  }

  const tokens = tokenizeAtomicUnits(sentence, preset.hardMax, lang);
  const n = tokens.length;
  if (n <= 1) {
    return [{ start: 0, end: sentence.length, text: sentence, indentLevel: 0 }];
  }

  // Prefix visual widths
  const prefixW: number[] = new Array(n + 1).fill(0);
  for (let i = 0; i < n; i++) {
    prefixW[i + 1] = prefixW[i]! + tokens[i]!.width;
  }

  const ideal = (preset.targetMin + preset.targetMax) / 2;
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

      if (j < n && rawWidth > preset.hardMax && !isSingleToken) {
        break;
      }

      const boundaryBonus = i === 0 ? 0 : scoreBoundary(tokens, i, lineWidths[i]!, preset);
      if (boundaryBonus <= -5000 && !isSingleToken) {
        continue;
      }

      const isLast = j === n;
      let widthCost = 0;

      if (rawWidth > preset.hardMax) {
        widthCost = 400 + (rawWidth - preset.hardMax) ** 2 * 25;
      } else if (rawWidth > preset.targetMax) {
        widthCost = (rawWidth - preset.targetMax) ** 2 * 8.0;
      } else if (rawWidth < preset.targetMin) {
        if (isLast) {
          // Soft penalty near sentence end, but strong orphan guard for < 4.5 vw tails
          widthCost = (preset.targetMin - rawWidth) ** 2 * 1.1;
          if (rawWidth < 4.5 && totalWidth > preset.targetMin) {
            widthCost += 220 + (4.5 - rawWidth) * 35;
          }
        } else {
          widthCost = (preset.targetMin - rawWidth) ** 2 * 4.5;
          if (rawWidth < 4.0) widthCost += 150;
        }
      } else {
        widthCost = (rawWidth - ideal) ** 2 * 1.2;
      }

      const prevW = lineWidths[i]!;
      const raggedPenalty = prevW > 0 && !isLast ? (rawWidth - prevW) ** 2 * 0.45 : 0;

      const endReward = isLast && rawWidth >= 5.5 ? -12 : 0;
      const endBreakBonus = j < n ? -scoreBoundary(tokens, j, rawWidth, preset) : 0;

      // Combine transition cost (boundary reward measured at start of line i vs end of i is symmetric;
      // reward clean breaks at j when line ends cleanly before next line)
      const candidateCost =
        dp[i]! +
        widthCost +
        raggedPenalty +
        endBreakBonus +
        endReward -
        (i > 0 ? boundaryBonus * 0.25 : 0);

      if (candidateCost < dp[j]!) {
        dp[j] = candidateCost;
        prevChoice[j] = i;
        lineWidths[j] = rawWidth;
      }
    }
  }

  // Fallback if dp didn't reach n (should not happen due to single-token escape)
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
    const startOffset = firstTok.start;
    const endOffset = lastTok.end;

    if (idx === 0) {
      curIndent = 0;
    } else {
      const prevLastTok = tokens[ranges[idx - 1]!.tokEnd - 1]!;
      if (prevLastTok.endsWithStrongBreak) {
        curIndent = 0;
      } else {
        curIndent = Math.min(2, curIndent + 1) as 0 | 1 | 2;
      }
    }

    chunks.push({
      start: startOffset,
      end: endOffset,
      text: sentence.slice(startOffset, endOffset),
      indentLevel: curIndent,
    });
  }

  return chunks;
}
