/**
 * Authoritative English VSTF (Visual-Syntactic Text Formatting / LiveInk) Engine
 *
 * Grounded in Randall Walker et al.'s VSTF research (LiveInk, Visible Language / ETR&D),
 * Chafe (1994) intonation units (4–6 words), and Gee & Grosjean (1983) prosodic phrase
 * structure. Calibrated in English word counts and syntactic roles, completely independent
 * from CJK character widths.
 *
 * Zero regex lookbehinds for Safari <16.4 compatibility.
 */

import type { CascadeRhythm, SenseGroupChunk } from './senseGroupEngine';

export interface EnglishRhythmPreset {
  id: CascadeRhythm;
  minWords: number;
  maxWords: number;
  hardMaxWords: number;
}

export const ENGLISH_RHYTHM_PRESETS: Record<CascadeRhythm, EnglishRhythmPreset> = {
  balanced: { id: 'balanced', minWords: 3, maxWords: 5, hardMaxWords: 6 },
  relaxed: { id: 'relaxed', minWords: 4, maxWords: 7, hardMaxWords: 8 },
  wide: { id: 'wide', minWords: 6, maxWords: 9, hardMaxWords: 11 },
  expansive: { id: 'expansive', minWords: 8, maxWords: 12, hardMaxWords: 14 },
};

interface EnToken {
  start: number;
  end: number;
  text: string;
  trimmed: string;
  lowerClean: string;
  wordCount: number;
  visualWidth: number;
  endsWithStrongBreak: boolean;
  endsWithCommaBreak: boolean;
  endsWithPunct: boolean;
  startsWithClosingPunct: boolean;
  endsWithOpeningPunct: boolean;
  isCitation: boolean;
}

const CLOSING_PUNCT = new Set(',.!?;:”’)]>—…'.split(''));
const OPENING_PUNCT = new Set('“‘([<'.split(''));
const STRONG_BREAK_CHARS = new Set([';', ':', '—']);
const COMMA_BREAK_CHARS = new Set([',']);
const WORD_CHAR_RE = /[\p{L}\p{M}\p{N}]/u;

// Inseparable determiners / quantifiers binding RIGHT onto the noun head
const EN_DETERMINERS = new Set([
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
  'some',
  'any',
  'every',
  'each',
  'no',
  'such',
]);

// Auxiliaries / modals binding RIGHT onto main verb
const EN_AUXILIARIES = new Set([
  'is',
  'are',
  'was',
  'were',
  'be',
  'been',
  'being',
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
]);

// Subordinating conjunctions & relative pronouns -> strong VSTF clause split BEFORE them
const EN_SUBORDINATE_OPENERS = new Set([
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
  'wherever',
  'whether',
  'which',
  'who',
  'whom',
  'whose',
  'that',
  'whatever',
  'however',
  'therefore',
  'moreover',
  'furthermore',
  'nevertheless',
  'meanwhile',
  'instead',
]);

const EN_COORDINATING_CONJ = new Set(['and', 'but', 'or', 'nor', 'yet', 'so']);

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
  'throughout',
  'during',
  'before',
  'after',
  'under',
  'over',
  'above',
  'below',
  'between',
  'among',
  'without',
  'within',
  'against',
  'across',
  'despite',
  'toward',
  'towards',
  'beyond',
  'around',
  'upon',
]);

const EN_TINY_PRONOUNS = new Set(['it', 'him', 'her', 'them', 'me', 'us', 'you', 'this', 'that']);

const isCitationChunk = (text: string): boolean => {
  const s = text.trim();
  if (!s) return false;
  if (/^\[[0-9a-zA-Z]{1,4}\]$/.test(s)) return true;
  if (/^\([0-9]{1,3}\)$/.test(s)) return true;
  if (/^[¹²³⁴⁵⁶⁷⁸⁹⁰]+$/.test(s)) return true;
  return false;
};

const computeEnglishVisualWidth = (text: string): number => {
  let w = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    const code = text.charCodeAt(i);
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      w += 0.32;
    } else if (code >= 0x21 && code <= 0x7e) {
      w += 0.52;
    } else {
      w += 0.9;
    }
  }
  return w;
};

const stripEdgePunctLower = (s: string): string =>
  s
    .trim()
    .replace(/^[\s"'“‘(\[<]+/, '')
    .replace(/[\s"'”’)\]>.,!?;:—…]+$/, '')
    .toLowerCase();

function tokenizeEnglishWords(sentence: string): EnToken[] {
  const raw: Array<{ start: number; end: number; text: string }> = [];
  let i = 0;
  while (i < sentence.length) {
    const ch = sentence[i]!;
    if (/\s/.test(ch)) {
      let j = i + 1;
      while (j < sentence.length && /\s/.test(sentence[j]!)) j++;
      if (raw.length > 0) {
        const prev = raw[raw.length - 1]!;
        prev.end = j;
        prev.text = sentence.slice(prev.start, prev.end);
      }
      i = j;
      continue;
    }
    if (WORD_CHAR_RE.test(ch)) {
      let j = i + 1;
      while (j < sentence.length) {
        const cur = sentence[j]!;
        const next = sentence[j + 1] || '';
        if (WORD_CHAR_RE.test(cur)) {
          j++;
        } else if (
          (cur === "'" || cur === '’' || cur === '-' || cur === '.') &&
          WORD_CHAR_RE.test(next)
        ) {
          // Keep contractions, hyphenated compounds, and decimals whole
          j++;
        } else {
          break;
        }
      }
      raw.push({ start: i, end: j, text: sentence.slice(i, j) });
      i = j;
      continue;
    }

    // Citation like [1] or (2)
    if ((ch === '[' || ch === '(') && i + 2 < sentence.length) {
      const m = sentence.slice(i).match(/^(\[[0-9a-zA-Z]{1,4}\]|\([0-9]{1,3}\))/);
      if (m && m[1]) {
        const end = i + m[1].length;
        if (raw.length > 0) {
          const prev = raw[raw.length - 1]!;
          prev.end = end;
          prev.text = sentence.slice(prev.start, end);
        } else {
          raw.push({ start: i, end, text: m[1] });
        }
        i = end;
        continue;
      }
    }

    // Double dash -- or em-dash
    if (ch === '-' && sentence[i + 1] === '-') {
      if (raw.length > 0) {
        const prev = raw[raw.length - 1]!;
        prev.end = i + 2;
        prev.text = sentence.slice(prev.start, prev.end);
      } else {
        raw.push({ start: i, end: i + 2, text: '--' });
      }
      i += 2;
      continue;
    }

    // Closing or opening punct
    if (CLOSING_PUNCT.has(ch) && raw.length > 0) {
      const prev = raw[raw.length - 1]!;
      prev.end = i + 1;
      prev.text = sentence.slice(prev.start, prev.end);
    } else if (OPENING_PUNCT.has(ch)) {
      // Collect opening punct (and any leading em-dash like “—Wait) into next word if any
      let j = i + 1;
      while (
        j < sentence.length &&
        !/\s/.test(sentence[j]!) &&
        (sentence[j] === '—' || sentence[j] === '-' || !CLOSING_PUNCT.has(sentence[j]!))
      ) {
        if (WORD_CHAR_RE.test(sentence[j]!)) {
          while (
            j < sentence.length &&
            (WORD_CHAR_RE.test(sentence[j]!) ||
              sentence[j] === "'" ||
              sentence[j] === '’' ||
              sentence[j] === '-' ||
              (sentence[j] === '.' && WORD_CHAR_RE.test(sentence[j + 1] || '')))
          ) {
            j++;
          }
          break;
        }
        j++;
      }
      raw.push({ start: i, end: j, text: sentence.slice(i, j) });
      i = j;
      continue;
    } else {
      raw.push({ start: i, end: i + 1, text: ch });
    }
    i++;
  }

  return raw
    .filter((r) => r.text.trim().length > 0)
    .map((r) => {
      const trimmed = r.text.trim();
      const lastChar = trimmed[trimmed.length - 1] || '';
      const firstChar = trimmed[0] || '';
      const lowerClean = stripEdgePunctLower(trimmed);
      return {
        start: r.start,
        end: r.end,
        text: r.text,
        trimmed,
        lowerClean,
        wordCount: lowerClean ? 1 : 0,
        visualWidth: computeEnglishVisualWidth(r.text),
        endsWithStrongBreak:
          !(trimmed.length <= 2 && OPENING_PUNCT.has(firstChar)) &&
          (STRONG_BREAK_CHARS.has(lastChar) || trimmed.endsWith('--') || trimmed.endsWith('—')),
        endsWithCommaBreak: COMMA_BREAK_CHARS.has(lastChar),
        endsWithPunct: CLOSING_PUNCT.has(lastChar),
        startsWithClosingPunct: CLOSING_PUNCT.has(firstChar) || isCitationChunk(trimmed),
        endsWithOpeningPunct: OPENING_PUNCT.has(lastChar),
        isCitation: isCitationChunk(trimmed),
      };
    });
}

function scoreEnglishBoundary(
  tokens: EnToken[],
  breakIdx: number,
  leftWords: number,
  preset: EnglishRhythmPreset,
): number {
  const prev = tokens[breakIdx - 1]!;
  const cur = tokens[breakIdx]!;

  if (cur.startsWithClosingPunct || cur.isCitation || prev.endsWithOpeningPunct) {
    return -10000;
  }

  let score = 0;

  // 1. Punctuation boundaries (highest prosodic weight)
  if (prev.endsWithStrongBreak) {
    score += 180;
  } else if (prev.endsWithCommaBreak) {
    score += leftWords >= 2 ? 140 : 40;
  }

  // 2. Hard glue protection: NEVER tear determiners, auxiliaries, or prep+pronoun
  if (!prev.endsWithPunct && EN_DETERMINERS.has(prev.lowerClean)) {
    score -= 140;
  }
  if (!prev.endsWithPunct && EN_AUXILIARIES.has(prev.lowerClean)) {
    score -= 115;
  }
  if (!prev.endsWithPunct && prev.lowerClean === 'of') {
    score -= 80;
  }

  // 3. VSTF clause & phrase openers (break BEFORE them)
  if (EN_SUBORDINATE_OPENERS.has(cur.lowerClean)) {
    score += leftWords >= 2 ? 85 : 25;
  } else if (EN_COORDINATING_CONJ.has(cur.lowerClean)) {
    score += leftWords >= 2 ? 75 : 20;
  } else if (EN_PREP_OPENERS.has(cur.lowerClean)) {
    const nextTok = tokens[breakIdx + 1];
    if (nextTok && EN_TINY_PRONOUNS.has(nextTok.lowerClean)) {
      // Keep "to me" / "with it" glued together inside the previous phrase
      score -= 35;
    } else if (leftWords >= 2) {
      score += 55;
    }
  } else if (cur.lowerClean === 'to') {
    const nextTok = tokens[breakIdx + 1];
    if (nextTok && EN_TINY_PRONOUNS.has(nextTok.lowerClean)) {
      score -= 40;
    } else if (leftWords >= Math.max(2, preset.minWords - 1)) {
      score += 42;
    } else {
      score -= 25;
    }
  }

  return score;
}

export function segmentEnglishVstfDP(
  sentence: string,
  rhythm: CascadeRhythm,
  viewportChars?: number,
): SenseGroupChunk[] {
  const trimmedSent = sentence.trim();
  if (!trimmedSent) return [];

  const preset = ENGLISH_RHYTHM_PRESETS[rhythm] || ENGLISH_RHYTHM_PRESETS.balanced;
  const tokens = tokenizeEnglishWords(sentence);
  const n = tokens.length;
  if (n <= 1) {
    return [{ start: 0, end: sentence.length, text: sentence, indentLevel: 0 }];
  }

  const prefixWords: number[] = new Array(n + 1).fill(0);
  const prefixWidth: number[] = new Array(n + 1).fill(0);
  for (let i = 0; i < n; i++) {
    prefixWords[i + 1] = prefixWords[i]! + tokens[i]!.wordCount;
    prefixWidth[i + 1] = prefixWidth[i]! + tokens[i]!.visualWidth;
  }

  const totalWords = prefixWords[n]!;
  const totalWidth = prefixWidth[n]!;
  const safeViewport =
    typeof viewportChars === 'number' && viewportChars >= 8 ? viewportChars : Infinity;

  // Indent-aware visual width limit (prevents secondary soft-wrap on mobile screens)
  const baseWidthCap = Number.isFinite(safeViewport) ? Math.max(10, safeViewport - 0.8) : Infinity;
  const indentedWidthCap = Number.isFinite(safeViewport)
    ? Math.max(9.5, safeViewport - 2.1 - 0.8)
    : Infinity;

  if (totalWords <= preset.maxWords && totalWidth <= baseWidthCap) {
    return [{ start: 0, end: sentence.length, text: sentence, indentLevel: 0 }];
  }

  const idealWords = (preset.minWords + preset.maxWords) / 2;
  const INF = 1e12;
  const dp = new Array<number>(n + 1).fill(INF);
  const prevChoice = new Array<number>(n + 1).fill(-1);
  const segWords = new Array<number>(n + 1).fill(0);
  dp[0] = 0;

  for (let j = 1; j <= n; j++) {
    for (let i = j - 1; i >= 0; i--) {
      if (dp[i]! >= INF) continue;

      const words = prefixWords[j]! - prefixWords[i]!;
      const width = prefixWidth[j]! - prefixWidth[i]!;
      const isSingle = j === i + 1;
      const widthCap = i === 0 ? baseWidthCap : indentedWidthCap;

      if (j < n && (words > preset.hardMaxWords || width > widthCap) && !isSingle) {
        break;
      }

      const startBonus = i === 0 ? 0 : scoreEnglishBoundary(tokens, i, segWords[i]!, preset);
      if (startBonus <= -5000 && !isSingle) {
        continue;
      }

      const isLast = j === n;
      let cost = 0;

      if (width > widthCap) {
        cost += 650 + (width - widthCap) ** 2 * 35;
      }
      if (words > preset.hardMaxWords) {
        cost += 400 + (words - preset.hardMaxWords) ** 2 * 40;
      } else if (words > preset.maxWords) {
        cost += (words - preset.maxWords) ** 2 * 18;
      } else if (words < preset.minWords) {
        if (isLast) {
          cost += (preset.minWords - words) ** 2 * 2.5;
          if (words <= 1 && totalWords >= preset.minWords + 1) {
            cost += 260;
          } else if (words === 2 && totalWords >= preset.maxWords + 2) {
            cost += 55;
          }
        } else {
          cost += (preset.minWords - words) ** 2 * 14;
          if (words <= 1) cost += 220;
        }
      } else {
        cost += (words - idealWords) ** 2 * 2.2;
      }

      const endBreakBonus = j < n ? -scoreEnglishBoundary(tokens, j, words, preset) : 0;
      const candidateCost = dp[i]! + cost + endBreakBonus - (i > 0 ? startBonus * 0.28 : 0);

      if (candidateCost < dp[j]!) {
        dp[j] = candidateCost;
        prevChoice[j] = i;
        segWords[j] = words;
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

  // Compute VSTF hierarchical syntactic indentation with smart rebound
  const chunks: SenseGroupChunk[] = [];
  let curIndent: 0 | 1 | 2 = 0;

  for (let idx = 0; idx < ranges.length; idx++) {
    const { tokStart } = ranges[idx]!;
    const firstTok = tokens[tokStart]!;
    const isLastGroup = idx === ranges.length - 1;
    const spanStart = idx === 0 ? 0 : firstTok.start;
    const spanEnd = isLastGroup ? sentence.length : tokens[ranges[idx + 1]!.tokStart]!.start;

    if (idx === 0) {
      curIndent = 0;
    } else {
      const prevLast = tokens[ranges[idx - 1]!.tokEnd - 1]!;
      const headLower = firstTok.lowerClean;
      if (
        prevLast.endsWithStrongBreak ||
        headLower === 'but' ||
        headLower === 'yet' ||
        headLower === 'however' ||
        headLower === 'therefore' ||
        headLower === 'meanwhile' ||
        headLower === 'instead'
      ) {
        curIndent = 0;
      } else if (EN_COORDINATING_CONJ.has(headLower) && prevLast.endsWithCommaBreak) {
        curIndent = 0;
      } else if (EN_SUBORDINATE_OPENERS.has(headLower) || EN_PREP_OPENERS.has(headLower)) {
        curIndent = Math.min(2, Math.max(1, curIndent + 1)) as 0 | 1 | 2;
      } else if (prevLast.endsWithCommaBreak && curIndent === 2) {
        curIndent = 1;
      } else {
        curIndent = Math.min(2, curIndent + 1) as 0 | 1 | 2;
      }
    }

    chunks.push({
      start: spanStart,
      end: spanEnd,
      text: sentence.slice(spanStart, spanEnd),
      indentLevel: curIndent,
    });
  }

  return chunks;
}
