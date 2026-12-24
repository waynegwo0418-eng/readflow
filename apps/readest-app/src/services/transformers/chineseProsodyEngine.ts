/**
 * ReadFlow-v1.5 Chinese Semantic Breath Cascade Engine (1:1 Port)
 *
 * Ported directly from ReadFlow-v1.5 (`src/core/nlp/breath-cascade.ts` & `punct-utils.ts`):
 * 1. Invisible-character & punctuation normalization (`\u200B`, `\uFEFF`, `\u2060`, etc.)
 * 2. Clause punctuation segmentation with quote/parenthesis/title depth protection,
 *    short lead-in forward merging (`<= 4.8`), and short comma-clause coalescing (`<= 14.5`).
 * 3. Three-pass atomic token gluing (brackets/titles/short quotes, year-parentheses &
 *    numeral+unit, consecutive non-pivot single CJK characters) so proper nouns & compounds
 *    are never torn apart.
 * 4. Strict midpoint-balanced grammar pivot gate (`PIVOT_BEFORE` / `、` / `PIVOT_AFTER`)
 *    with hard `>= 5` visual char bounds; keeps phrases whole if no legal pivot exists.
 * 5. Calm `0 -> 1 -> 2` visual cascade indentation shelf (`level 0` sentence start,
 *    `level 1` punctuation clauses, `level 2` syntax sub-splits).
 *
 * Zero regex lookbehinds for Safari <16.4 compatibility.
 */

import type { CascadeRhythm, SenseGroupChunk } from './senseGroupEngine';

export type CascadeSplitStrategy = 'syntax' | 'punctuation';

export interface BreathLine {
  text: string;
  start: number;
  end: number;
  level: 0 | 1 | 2;
}

export interface BreathCascadeOptions {
  maxVisualLen?: number;
  strategy?: CascadeSplitStrategy;
}

export const CHINESE_RHYTHM_CAPS: Record<CascadeRhythm, number> = {
  balanced: 19,
  relaxed: 23,
  wide: 28,
  expansive: 35,
};

// All common invisible control / zero-width / soft-hyphen chars that JS `\s` / `.trim()` leave intact
const INVISIBLE_CHARS_RE = /(?:[\u200B-\u200F\u2028-\u202F\u2060-\u206F\uFEFF\u00AD]|\u034F)/g;
const SINGLE_INVISIBLE_CHAR_RE = /(?:[\u200B-\u200F\u2028-\u202F\u2060-\u206F\uFEFF\u00AD]|\u034F)/;

export const CLOSING_OR_TERMINAL_CHAR_RE = /[”’」』）)》】"'＂＇〞〟‟﹂﹄。．｡！？!?，,、；;：:…]/;

const CLOSING_PUNCT =
  /^(?:[”’"'』」》】）\]\)。！？!?；;：:，,、…—]+|\[\d{1,3}\]|【\d{1,3}】|[①-⑳㉑-㉟])/;
const TRAILING_PUNCT_ONLY =
  /^(?:[”’"'』」》】）\]\)。！？!?；;：:，,、…—\s]|\[\d{1,3}\]|【\d{1,3}】|[①-⑳㉑-㉟])+$/;
const SINGLE_CJK_RE = /^[\u4e00-\u9fff]$/;
const NUM_PREFIX_RE = /^(?:[0-9]+(?:\.[0-9]+)?|[一二三四五六七八九十百千万亿两几每第]+)$/;
const NUM_UNIT_RE =
  /^(?:年|月|日|天|岁|次|个|条|件|位|名|人|回|章|节|卷|本|页|层|步|分|秒|元|两|里|丈|尺|寸|斤|世纪|年代|元年|余|多)$/;

/**
 * High-confidence Chinese syntactic pivots (breaking BEFORE these aligns with natural
 * subject-predicate / adverbial pauses while strictly avoiding proper-noun tearing).
 */
const PIVOT_BEFORE = new Set([
  '是',
  '就是',
  '正是',
  '不是',
  '也是',
  '却是',
  '便是',
  '还是',
  '都是',
  '乃是',
  '把',
  '被',
  '将',
  '向',
  '从',
  '对',
  '对于',
  '给',
  '为',
  '为了',
  '由于',
  '关于',
  '按照',
  '通过',
  '在',
  '于',
  '与',
  '同',
  '跟',
  '而',
  '而且',
  '并',
  '并且',
  '却',
  '就',
  '才',
  '便',
  '也',
  '都',
  '还',
  '又',
  '再',
  '甚至',
  '或者',
  '还是',
  '但',
  '但是',
  '不过',
  '然而',
  '可是',
  '只是',
  '所以',
  '因此',
  '于是',
  '因为',
  '如果',
  '只要',
  '虽然',
  '即使',
  '无论',
  '尽管',
  '可以',
  '能够',
  '应该',
  '必须',
  '需要',
  '已经',
  '正在',
  '终于',
  '立刻',
  '突然',
  '逐渐',
  '开始',
  '继续',
  '准备',
  '决定',
  '试图',
  '企图',
  '正式',
  '连忙',
  '赶紧',
  '觉得',
  '认为',
  '希望',
  '发现',
  '知道',
  '以为',
  '相信',
  '明白',
  '记得',
  '看到',
  '听到',
  '感到',
  '问道',
  '说道',
  '告诉',
  '决定',
  '那些',
  '这些',
  '那个',
  '这个',
  '这样',
  '那样',
  '所有',
  '一切',
]);

/** Function particles safe to break AFTER when separating long modifiers from heads. */
const PIVOT_AFTER = new Set(['的', '地', '得', '了', '着', '过', '时', '后', '中', '里']);

/** Discourse reset markers (never coalesced backward into the preceding clause). */
const CLAUSE_RESET_RE =
  /^(?:但是|可是|然而|不过|但|却|所以|因此|于是|因而|其实|事实上|而且|并且|此外|另外|同时|因为|由于|如果|假如|要是|只要|虽然|尽管|即使|哪怕|我觉得|我认为|我希望|我以为|我想|他说|她说|换句话说|也就是说|总之|归根结底)/;

interface WordSegment {
  text: string;
  start: number;
  end: number;
  atomic?: boolean;
}

let cachedSegmenter: Intl.Segmenter | null | undefined;

export function stripInvisibleChars(str: string): string {
  return str.replace(INVISIBLE_CHARS_RE, '');
}

export function normalizeChineseText(str: string): string {
  return stripInvisibleChars(str)
    .replace(/\s+/g, ' ')
    .replace(/\s+([。．｡！？!?；;，,、：:”’」』）)》】"'＂＇〞〟‟﹂﹄])/g, '$1')
    .replace(/([“‘「『（(《【〝﹁﹃])\s+/g, '$1')
    .trim();
}

function getZhSegmenter(): Intl.Segmenter | null {
  if (cachedSegmenter !== undefined) return cachedSegmenter;
  try {
    if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
      cachedSegmenter = new Intl.Segmenter('zh-CN', { granularity: 'word' });
      return cachedSegmenter;
    }
  } catch {
    // fallback below
  }
  cachedSegmenter = null;
  return null;
}

function segmentWords(clause: string): WordSegment[] {
  const seg = getZhSegmenter();
  if (seg) {
    const out: WordSegment[] = [];
    for (const part of seg.segment(clause)) {
      out.push({
        text: part.segment,
        start: part.index,
        end: part.index + part.segment.length,
      });
    }
    return out;
  }

  const out: WordSegment[] = [];
  const re = /[A-Za-z0-9]+(?:[.'-][A-Za-z0-9]+)*|[\u4e00-\u9fff]+|[^\u4e00-\u9fffA-Za-z0-9]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(clause)) !== null) {
    out.push({ text: m[0], start: m.index, end: m.index + m[0].length });
  }
  return out;
}

/**
 * 3-pass atomic token gluing layer:
 * 1. Lock brackets (...) / （...） / 《...》 / 【...】 and short quotes “...” (<= 14 chars).
 * 2. Glue adjacent year-parentheses & numeral + classifier/time-unit expressions.
 * 3. Glue consecutive non-pivot single CJK characters (preventing proper-noun/compound splits).
 */
function glueAtomicTokens(rawWords: WordSegment[]): WordSegment[] {
  if (rawWords.length <= 1) return rawWords;

  const closeMap: Record<string, string> = {
    '（': '）',
    '(': ')',
    '《': '》',
    '【': '】',
    '“': '”',
    '『': '』',
    '「': '」',
  };

  // Pass 1: brackets, book titles, and short quotes
  const bracketGlued: WordSegment[] = [];
  let i = 0;
  while (i < rawWords.length) {
    const cur = rawWords[i]!;
    const ch = cur.text;
    const expectedClose = closeMap[ch];

    if (expectedClose) {
      let j = i + 1;
      let accText = cur.text;
      let foundClose = false;
      const isQuote = ch === '“' || ch === '『' || ch === '「';
      const maxGlueLen = isQuote ? 14 : 18;
      while (j < rawWords.length) {
        accText += rawWords[j]!.text;
        if (rawWords[j]!.text.includes(expectedClose)) {
          foundClose = true;
          break;
        }
        if (accText.length > maxGlueLen) break;
        j++;
      }
      if (foundClose && accText.length <= maxGlueLen) {
        bracketGlued.push({
          text: accText,
          start: cur.start,
          end: rawWords[j]!.end,
          atomic: true,
        });
        i = j + 1;
        continue;
      }
    }

    bracketGlued.push({ ...cur });
    i++;
  }

  // Pass 2: year parentheses + numeral-unit gluing
  const numGlued: WordSegment[] = [];
  for (const tok of bracketGlued) {
    const prev = numGlued[numGlued.length - 1];
    if (prev) {
      if (/^[（(]\d{2,4}[)）]$/.test(tok.text)) {
        prev.text += tok.text;
        prev.end = tok.end;
        prev.atomic = true;
        continue;
      }
      if (
        /[)）]$/.test(prev.text) &&
        /^(?:[一二三四五六七八九十正腊冬春夏秋初]+[月日]?|\d+月)$/.test(tok.text)
      ) {
        prev.text += tok.text;
        prev.end = tok.end;
        prev.atomic = true;
        continue;
      }
      if (NUM_PREFIX_RE.test(prev.text) && NUM_UNIT_RE.test(tok.text)) {
        prev.text += tok.text;
        prev.end = tok.end;
        prev.atomic = true;
        continue;
      }
    }
    numGlued.push({ ...tok });
  }

  // Pass 3: glue consecutive non-pivot single CJK characters
  const out: WordSegment[] = [];
  const isSingleSolid = (s: string) =>
    SINGLE_CJK_RE.test(s) && !PIVOT_BEFORE.has(s) && !PIVOT_AFTER.has(s);

  for (const tok of numGlued) {
    const prev = out[out.length - 1];
    if (
      prev &&
      !prev.atomic &&
      !tok.atomic &&
      isSingleSolid(tok.text) &&
      (isSingleSolid(prev.text) ||
        (prev.text.length <= 3 &&
          /^[\u4e00-\u9fff]+$/.test(prev.text) &&
          !PIVOT_BEFORE.has(prev.text) &&
          !PIVOT_AFTER.has(prev.text)))
    ) {
      prev.text += tok.text;
      prev.end = tok.end;
      continue;
    }

    out.push({ ...tok });
  }

  return out;
}

/**
 * Visual character length (`v1.5` weightings: CJK/fullwidth = 1, whitespace = 0.35, ASCII = 0.55).
 */
function visualLength(s: string): number {
  let len = 0;
  for (const ch of s) {
    if (/[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/.test(ch)) len += 1;
    else if (/\s/.test(ch)) len += 0.35;
    else len += 0.55;
  }
  return len;
}

/**
 * Step 1: Split by natural Chinese internal punctuation (`，；：——……`) while protecting
 * quotes/parentheses, forward-merging short lead-ins (`<= 4.8`), and keeping short adjacent
 * comma clauses together (`<= Math.min(14.5, maxVisualLen - 2)`).
 */
function splitByClausePunctuation(
  text: string,
  maxVisualLen: number,
): Array<{ start: number; end: number }> {
  const raw: Array<{ start: number; end: number }> = [];
  let segStart = 0;
  let quoteDepth = 0;
  let parenDepth = 0;
  let quoteStartIdx = -1;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;

    if (ch === '“' || ch === '『' || ch === '「') {
      if (quoteDepth === 0) quoteStartIdx = i;
      quoteDepth++;
      continue;
    }
    if (ch === '”' || ch === '』' || ch === '」') {
      quoteDepth = Math.max(0, quoteDepth - 1);
      if (quoteDepth === 0) quoteStartIdx = -1;
      continue;
    }
    if (ch === '（' || ch === '(' || ch === '《' || ch === '【') {
      parenDepth++;
      continue;
    }
    if (ch === '）' || ch === ')' || ch === '》' || ch === '】') {
      parenDepth = Math.max(0, parenDepth - 1);
      continue;
    }

    if (parenDepth > 0) continue;

    const insideShortQuote = quoteDepth > 0 && quoteStartIdx !== -1 && i - quoteStartIdx < 12;
    if (insideShortQuote) continue;

    let breakEnd = -1;
    if (ch === '，' || ch === '；' || ch === '：') {
      if (ch === '：' && i + 1 < text.length && /[“『「"']/.test(text[i + 1]!)) {
        const prefixLen = visualLength(text.slice(segStart, i + 1));
        if (prefixLen >= 8) {
          breakEnd = i + 1;
        }
      } else {
        breakEnd = i + 1;
      }
    } else if ((ch === '—' && text[i + 1] === '—') || (ch === '…' && text[i + 1] === '…')) {
      let j = i + 2;
      while (j < text.length && text[j] === ch) j++;
      breakEnd = j;
      i = j - 1;
    }

    if (breakEnd !== -1) {
      while (breakEnd < text.length && /[”’"'』」》】）\]\)]/.test(text[breakEnd]!)) {
        breakEnd++;
      }
      if (breakEnd > segStart) {
        raw.push({ start: segStart, end: breakEnd });
        segStart = breakEnd;
        i = breakEnd - 1;
      }
    }
  }

  if (segStart < text.length) {
    raw.push({ start: segStart, end: text.length });
  }

  if (raw.length <= 1) return raw;

  // Rule 1: re-attach orphan punctuation-only fragments to the previous segment
  const cleaned: Array<{ start: number; end: number }> = [];
  for (const item of raw) {
    const piece = text.slice(item.start, item.end);
    if (cleaned.length > 0 && TRAILING_PUNCT_ONLY.test(piece)) {
      cleaned[cleaned.length - 1]!.end = item.end;
    } else {
      cleaned.push({ ...item });
    }
  }

  // Rule 2: forward-merge ultra-short lead-ins (`<= 4.8`, e.g. "相反，", "然而，", "其实，")
  const mergedForward: Array<{ start: number; end: number }> = [];
  for (let i = 0; i < cleaned.length; i++) {
    const cur = cleaned[i]!;
    const curStr = text.slice(cur.start, cur.end);
    const vLen = visualLength(curStr);
    const isShortLeadIn = vLen <= 4.8 && i < cleaned.length - 1 && !/[；：]$/.test(curStr);
    if (isShortLeadIn) {
      cleaned[i + 1] = { start: cur.start, end: cleaned[i + 1]!.end };
      continue;
    }
    mergedForward.push(cur);
  }

  // Rule 3: coalesce adjacent short comma clauses within limit unless discourse resets
  const mergeLimit = Math.min(14.5, maxVisualLen - 2);
  const balanced: Array<{ start: number; end: number }> = [];
  for (const seg of mergedForward) {
    if (balanced.length === 0) {
      balanced.push({ ...seg });
      continue;
    }
    const prev = balanced[balanced.length - 1]!;
    const prevText = text.slice(prev.start, prev.end);
    const curText = text.slice(seg.start, seg.end);
    const combinedLen = visualLength(prevText) + visualLength(curText);

    const prevEndsHard = /[；：—…]$/.test(prevText);
    const curStartsReset = CLAUSE_RESET_RE.test(curText);

    if (
      !prevEndsHard &&
      !curStartsReset &&
      (combinedLen <= mergeLimit || (visualLength(curText) <= 4.2 && combinedLen <= maxVisualLen))
    ) {
      prev.end = seg.end;
    } else {
      balanced.push({ ...seg });
    }
  }

  return balanced;
}

/**
 * Step 2: Strict midpoint-balanced syntax pivot splitter for oversized non-punctuated clauses.
 * Only splits at high-confidence Chinese grammar pivots; keeps phrase intact if none exist.
 */
function splitLongClauseBySyntax(
  fullText: string,
  start: number,
  end: number,
  maxVisualLen = 19,
): Array<{ start: number; end: number; isSubSplit: boolean }> {
  const clause = fullText.slice(start, end);
  const totalVLen = visualLength(clause);
  if (totalVLen <= maxVisualLen) {
    return [{ start, end, isSubSplit: false }];
  }

  const words = glueAtomicTokens(segmentWords(clause));
  if (words.length <= 2) {
    return [{ start, end, isSubSplit: false }];
  }

  const idealMid = totalVLen / 2;
  let bestWordIdx = -1;
  let bestScore = -Infinity;

  let leftVLen = 0;
  let quoteDepth = 0;
  let parenDepth = 0;

  for (let i = 0; i < words.length - 1; i++) {
    const w = words[i]!;
    for (const ch of w.text) {
      if (ch === '“' || ch === '『' || ch === '「') quoteDepth++;
      else if (ch === '”' || ch === '』' || ch === '」') quoteDepth = Math.max(0, quoteDepth - 1);
      else if (ch === '（' || ch === '(' || ch === '《' || ch === '【') parenDepth++;
      else if (ch === '）' || ch === ')' || ch === '》' || ch === '】')
        parenDepth = Math.max(0, parenDepth - 1);
    }

    leftVLen += visualLength(w.text);
    const rightVLen = totalVLen - leftVLen;
    const nextW = words[i + 1]!;

    if (parenDepth > 0 || quoteDepth > 0) continue;
    if (CLOSING_PUNCT.test(nextW.text)) continue;
    if (leftVLen < 5 || rightVLen < 5) continue;
    if (PIVOT_BEFORE.has(w.text)) continue;
    if (PIVOT_AFTER.has(nextW.text)) continue;

    let pivotBonus = 0;
    if (PIVOT_BEFORE.has(nextW.text)) {
      pivotBonus = 14;
    } else if (w.text === '、') {
      pivotBonus = 11;
    } else if (PIVOT_AFTER.has(w.text)) {
      if (!SINGLE_CJK_RE.test(nextW.text)) {
        pivotBonus = 9;
      }
    }

    if (pivotBonus === 0) continue;

    let score = pivotBonus + (10 - Math.abs(leftVLen - idealMid) * 0.85);
    if (leftVLen >= 6 && leftVLen <= maxVisualLen && rightVLen >= 6 && rightVLen <= maxVisualLen) {
      score += 3;
    }

    if (score > bestScore) {
      bestScore = score;
      bestWordIdx = i;
    }
  }

  if (bestWordIdx === -1) {
    return [{ start, end, isSubSplit: false }];
  }

  const splitOffset = start + words[bestWordIdx]!.end;
  const leftParts = splitLongClauseBySyntax(fullText, start, splitOffset, maxVisualLen);
  const rightParts = splitLongClauseBySyntax(fullText, splitOffset, end, maxVisualLen).map(
    (p, idx) => ({
      ...p,
      isSubSplit: idx === 0 ? true : p.isSubSplit,
    }),
  );

  return [...leftParts, ...rightParts];
}

export function splitSentenceIntoBreathLines(
  rawText: string,
  maxVisualLenOrOpts: number | BreathCascadeOptions = 19,
): BreathLine[] {
  const text = stripInvisibleChars(rawText);
  if (!text) return [];

  const opts: BreathCascadeOptions =
    typeof maxVisualLenOrOpts === 'number'
      ? { maxVisualLen: maxVisualLenOrOpts, strategy: 'syntax' }
      : maxVisualLenOrOpts;

  const clampedMax = Math.max(8, Math.min(35, opts.maxVisualLen ?? 19));
  const strategy: CascadeSplitStrategy = opts.strategy ?? 'syntax';
  const shortSentenceLimit = Math.max(7, Math.min(30, clampedMax - 1.5));

  if (visualLength(text) <= shortSentenceLimit) {
    return [{ text, start: 0, end: text.length, level: 0 }];
  }

  const clauses = splitByClausePunctuation(text, clampedMax);
  const out: BreathLine[] = [];

  for (let cIdx = 0; cIdx < clauses.length; cIdx++) {
    const clause = clauses[cIdx]!;
    const subParts =
      strategy === 'punctuation'
        ? [{ start: clause.start, end: clause.end, isSubSplit: false }]
        : splitLongClauseBySyntax(text, clause.start, clause.end, clampedMax);

    for (let sIdx = 0; sIdx < subParts.length; sIdx++) {
      const part = subParts[sIdx]!;
      const partText = text.slice(part.start, part.end);
      if (!partText) continue;

      let level: 0 | 1 | 2;
      if (out.length === 0) {
        level = 0;
      } else if (CLAUSE_RESET_RE.test(partText)) {
        // Keep discourse pivots inside the calm 0->1->2 staircase by rebounding to level 1.
        level = 1;
      } else if (sIdx > 0 || part.isSubSplit) {
        const prevLevel = out[out.length - 1]!.level;
        level = prevLevel === 0 ? 1 : 2;
      } else {
        level = 1;
      }

      out.push({
        text: partText,
        start: part.start,
        end: part.end,
        level,
      });
    }
  }

  return out.length > 0 ? out : [{ text, start: 0, end: text.length, level: 0 }];
}

/**
 * Maps BreathLine spans produced from invisible-stripped text back to exact, contiguous
 * `[start, end)` offsets in `originalSentence` so DOM inline node slicing preserves all tags
 * and every character cleanly without loss or duplication.
 */
export function alignBreathLinesToOriginalSpans(
  originalSentence: string,
  lines: BreathLine[],
): SenseGroupChunk[] {
  if (!originalSentence) return [];
  if (lines.length === 0) {
    return [{ start: 0, end: originalSentence.length, text: originalSentence, indentLevel: 0 }];
  }

  const cleanToOrig: number[] = [];
  for (let i = 0; i < originalSentence.length; i++) {
    if (!SINGLE_INVISIBLE_CHAR_RE.test(originalSentence[i]!)) {
      cleanToOrig.push(i);
    }
  }

  const chunks: SenseGroupChunk[] = [];
  let cursor = 0;

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx]!;
    const isLast = idx === lines.length - 1;
    let origEnd: number;

    if (isLast) {
      origEnd = originalSentence.length;
    } else {
      const nextCleanStart = lines[idx + 1]!.start;
      origEnd =
        nextCleanStart >= 0 && nextCleanStart < cleanToOrig.length
          ? Math.max(cursor, cleanToOrig[nextCleanStart]!)
          : originalSentence.length;
    }

    if (origEnd > cursor) {
      chunks.push({
        start: cursor,
        end: origEnd,
        text: originalSentence.slice(cursor, origEnd),
        indentLevel: chunks.length === 0 ? 0 : line.level,
      });
      cursor = origEnd;
    }
  }

  if (cursor < originalSentence.length) {
    if (chunks.length > 0) {
      const last = chunks[chunks.length - 1]!;
      last.end = originalSentence.length;
      last.text = originalSentence.slice(last.start, last.end);
    } else {
      chunks.push({
        start: 0,
        end: originalSentence.length,
        text: originalSentence,
        indentLevel: 0,
      });
    }
  }

  if (chunks.length > 0) {
    chunks[0]!.indentLevel = 0;
  }

  return chunks;
}

export function segmentChineseProsodyDP(
  sentence: string,
  rhythm: CascadeRhythm = 'balanced',
  viewportChars?: number,
): SenseGroupChunk[] {
  if (!sentence.trim()) return [];

  const tierCap = CHINESE_RHYTHM_CAPS[rhythm] || CHINESE_RHYTHM_CAPS.balanced;
  const maxVisualLen =
    typeof viewportChars === 'number' && Number.isFinite(viewportChars) && viewportChars >= 8
      ? Math.max(8, Math.min(tierCap, Math.floor((viewportChars - 2.35) / 1.04)))
      : tierCap;

  const breathLines = splitSentenceIntoBreathLines(sentence, {
    maxVisualLen,
    strategy: 'syntax',
  });

  return alignBreathLinesToOriginalSpans(sentence, breathLines);
}
