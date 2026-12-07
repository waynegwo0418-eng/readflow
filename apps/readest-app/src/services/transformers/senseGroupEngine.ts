import { segmentChineseProsodyDP } from './chineseProsodyEngine';
import { segmentEnglishVstfDP } from './englishVstfEngine';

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

const CJK_FULL_PUNCT = new Set('，。！？；：、（）《》「」『』“”’‘—…·【】〔〕〈〉'.split(''));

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
  if (hasCJK(text)) return 'zh-CN';
  if (/[a-zA-Z]{2,}/.test(text)) return 'en';
  if (lang && typeof lang === 'string' && lang.trim()) return lang;
  return 'en';
};

/**
 * Determine whether a sentence/paragraph should be processed by the Chinese prosody engine
 * or the English VSTF syntactic engine. Actual text script takes priority over book metadata
 * so Chinese-UI users reading English books are always routed to English VSTF.
 */
export function detectParagraphScript(text: string, bookLang?: string): 'zh' | 'en' {
  let cjkCount = 0;
  let latinCount = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3400 && code <= 0x4dbf) ||
      (code >= 0xf900 && code <= 0xfaff)
    ) {
      cjkCount++;
    } else if ((code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a)) {
      latinCount++;
    }
  }
  const letters = cjkCount + latinCount;
  if (letters > 0) {
    if (cjkCount / letters >= 0.15) return 'zh';
    if (latinCount / letters >= 0.5) return 'en';
  }
  if (bookLang && /^zh/i.test(bookLang.trim())) return 'zh';
  return 'en';
}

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

const sentenceSegmenterCache = new Map<string, Intl.Segmenter>();

const getSentenceSegmenter = (locale: string): Intl.Segmenter | null => {
  if (typeof Intl === 'undefined' || typeof Intl.Segmenter !== 'function') return null;
  let cached = sentenceSegmenterCache.get(locale);
  if (!cached) {
    cached = new Intl.Segmenter(locale, { granularity: 'sentence' });
    sentenceSegmenterCache.set(locale, cached);
  }
  return cached;
};

/**
 * Split paragraph plain text into exact bilingual sentences while protecting abbreviations,
 * decimals, closing quotes, and inline citations like [1] so citations never stand alone.
 */
export function splitSentencesBilingual(text: string, lang?: string): SentenceSpan[] {
  if (!text || !text.trim()) return [];
  const locale = getSegmenterLocale(text, lang);
  const rawSpans: SentenceSpan[] = [];
  const seg = getSentenceSegmenter(locale);

  if (seg) {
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

/**
 * Dynamically segments a single sentence into syntactically cohesive sense-group lines.
 * Routes Chinese/mixed-CJK sentences to Chinese Prosody DP and English/Latin sentences
 * to English VSTF (Visual-Syntactic Text Formatting), enforcing mobile viewport capacity.
 */
export function segmentSenseGroupsDP(
  sentence: string,
  rhythm: CascadeRhythm = 'balanced',
  lang?: string,
  viewportChars?: number,
): SenseGroupChunk[] {
  if (!sentence.trim()) return [];
  const script = detectParagraphScript(sentence, lang);
  if (script === 'zh') {
    return segmentChineseProsodyDP(sentence, rhythm, viewportChars);
  }
  return segmentEnglishVstfDP(sentence, rhythm, viewportChars);
}
