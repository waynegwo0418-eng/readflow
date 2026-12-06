/**
 * Authoritative Chinese Clause-First Sense-Group Engine
 *
 * Designed specifically for Modern Chinese paratactic (意合) & Topic-Comment prose:
 * 1. Clause-First Preservation: Natural Chinese punctuation clauses (，；：——) stay intact
 *    whenever they fit the rhythm preset and device line width.
 * 2. Syntactic Dependency Coalescing: Strictly protects 的/地/得/之 noun phrases on BOTH
 *    sides, locks derivative suffixes (度/性/化/所/感), forbids conjunctions (和/与/以及/并)
 *    from dangling at line-end, and binds prepositional/numeral frames cleanly.
 * 3. Semantic Tree Indentation: Strong breaks & discourse turn markers rebound to 0; sibling
 *    comma clauses stay aligned at 1; only internal sub-splits and extending conjunctions
 *    step inward to 2 — with compact 0.85em / 1.6em visual indentation.
 *
 * Zero regex lookbehinds for Safari <16.4 compatibility.
 */

import type { CascadeRhythm, SenseGroupChunk } from './senseGroupEngine';

export interface ChineseRhythmPreset {
  id: CascadeRhythm;
  clauseSplitThreshold: number;
  targetMin: number;
  targetMax: number;
  hardMax: number;
  mergeShortClausesMax: number;
}

export const CHINESE_RHYTHM_PRESETS: Record<CascadeRhythm, ChineseRhythmPreset> = {
  balanced: {
    id: 'balanced',
    clauseSplitThreshold: 14,
    targetMin: 7,
    targetMax: 13,
    hardMax: 15,
    mergeShortClausesMax: 0,
  },
  relaxed: {
    id: 'relaxed',
    clauseSplitThreshold: 18,
    targetMin: 9,
    targetMax: 16,
    hardMax: 19,
    mergeShortClausesMax: 0,
  },
  wide: {
    id: 'wide',
    clauseSplitThreshold: 24,
    targetMin: 13,
    targetMax: 22,
    hardMax: 25,
    mergeShortClausesMax: 15,
  },
  expansive: {
    id: 'expansive',
    clauseSplitThreshold: 32,
    targetMin: 18,
    targetMax: 30,
    hardMax: 34,
    mergeShortClausesMax: 22,
  },
};

interface PunctClause {
  start: number;
  end: number;
  text: string;
  width: number;
  endsWithStrongBreak: boolean;
  endsWithCommaBreak: boolean;
  isStrongTurnHead: boolean;
  isExtendingHead: boolean;
}

interface ProsodyUnit {
  start: number;
  end: number;
  text: string;
  trimmed: string;
  clean: string;
  width: number;
  charCount: number;
  endsWithPunct: boolean;
  endsWithDe: boolean;
  isPostCliticOrSuffix: boolean;
  isPreGlue: boolean;
  isConjunctionOpener: boolean;
  isPhraseOpener: boolean;
  startsWithClosingPunct: boolean;
  endsWithOpeningPunct: boolean;
  isCitation: boolean;
}

const CJK_CHAR_RE = /[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/;
const CJK_FULL_PUNCT = new Set('，。！？；：、（）《》「」『』“”’‘—…·【】〔〕〈〉'.split(''));
const CLOSING_PUNCT = new Set('，。！？；：、,.!?;:”’」』）)]》】〕〉…—~～'.split(''));
const OPENING_PUNCT = new Set('“‘「『（([《【〔〈'.split(''));
const STRONG_BREAK_CHARS = new Set(['；', ';', '：', ':', '—']);
const COMMA_BREAK_CHARS = new Set(['，', ',']);
const NON_EXTENDING_LIST_SEP = new Set(['、']);

// Post-clitics & derivative suffixes that MUST stay glued to the preceding word
const CN_POST_CLITICS = new Set(
  '的 地 得 之 了 着 过 们 等 中 上 下 里 内 外 前 后 时 吗 呢 吧 啊 呀 哇 啦 去'.split(' '),
);
const CN_DERIV_SUFFIXES = new Set(
  '度 性 化 者 员 所 感 力 率 观 法 学 式 体 品 型 器 室'.split(' '),
);
const CN_CLASSIFIERS = new Set(
  '个 位 名 条 张 件 本 页 句 段 章 种 次 遍 回 天 年 岁 月 周 小 时 分 秒 米 克 斤 元 块 项'.split(
    ' ',
  ),
);

// Words that must NOT trail at line-end because they tightly introduce the following constituent
const CN_PRE_GLUE = new Set([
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
  '非常',
  '更加',
  '极其',
  '仅仅',
  '只',
  '已经',
  '可以',
  '能够',
  '某项',
  '某种',
  '一些',
  '这些',
  '那些',
  '多少',
]);

// Conjunctions that MUST lead the next chunk rather than trailing at the previous chunk's end
const CN_CONJ_OPENERS = new Set([
  '和',
  '与',
  '及',
  '以及',
  '或',
  '或者',
  '并',
  '并且',
  '并以此',
  '而',
  '而且',
  '从而',
  '以便',
  '以免',
  '但',
  '但是',
  '然而',
  '不过',
  '相反',
  '却',
  '因此',
  '所以',
  '于是',
]);

// High-value Chinese syntactic phrase openers inside long non-punctuated clauses
const CN_PHRASE_OPENERS = new Set([
  '在于',
  '通过',
  '为了',
  '关于',
  '对于',
  '按照',
  '根据',
  '沿着',
  '除了',
  '相比',
  '相比于',
  '往年',
  '如果',
  '只要',
  '即使',
  '即便',
  '虽然',
  '尽管',
  '甚至',
  '同时',
]);

// Discourse turn markers that reset clause indentation back to 0
const CN_TURN_REBOUND_PREFIXES = [
  '但是',
  '然而',
  '相反',
  '不过',
  '于是',
  '因此',
  '所以',
  '另一方面',
  '其实',
  '事实上',
  '同时',
  '总而言之',
  '但',
];

const CN_EXTENDING_PREFIXES = [
  '并以此',
  '并且',
  '而且',
  '以及',
  '从而',
  '以便',
  '以免',
  '甚至',
  '并',
];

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

const isSingleCJKChar = (s: string): boolean => s.length === 1 && CJK_CHAR_RE.test(s);

function getLineCapForIndent(indent: 0 | 1 | 2, presetCap: number, safeViewport: number): number {
  if (!Number.isFinite(safeViewport)) return presetCap;
  const indentEm = indent === 2 ? 1.6 : indent === 1 ? 0.85 : 0;
  return Math.max(7.5, Math.min(presetCap, safeViewport - indentEm - 0.35));
}

/**
 * Stage 1: Split sentence by authoritative Chinese clause punctuation (，；：——),
 * preserving closing quotes/citations on the left clause and optionally merging
 * ultra-short comma clauses under wide/expansive rhythms.
 */
function splitIntoPunctClauses(
  sentence: string,
  preset: ChineseRhythmPreset,
  safeViewport: number,
): PunctClause[] {
  const raw: Array<{ start: number; end: number; strong: boolean; comma: boolean }> = [];
  let start = 0;

  for (let i = 0; i < sentence.length; i++) {
    const ch = sentence[i]!;
    const isDash = ch === '—' && sentence[i + 1] === '—';
    const isStrong = STRONG_BREAK_CHARS.has(ch) || isDash;
    const isComma = COMMA_BREAK_CHARS.has(ch);
    if (!isStrong && !isComma) continue;
    if (NON_EXTENDING_LIST_SEP.has(ch)) continue;

    // Skip ASCII comma inside numbers like 1,000
    if (
      ch === ',' &&
      i > 0 &&
      /[0-9]/.test(sentence[i - 1]!) &&
      /[0-9]/.test(sentence[i + 1] || '')
    ) {
      continue;
    }

    let j = isDash ? i + 2 : i + 1;
    // Absorb trailing closing quotes, brackets, inline citations, and whitespace
    while (j < sentence.length) {
      const next = sentence[j]!;
      if (/[”’」』）)\]>》\s]/.test(next)) {
        j++;
        continue;
      }
      if (next === '[' || next === '(') {
        const rest = sentence.slice(j);
        const m = rest.match(/^(\[[0-9a-zA-Z]{1,4}\]|\([0-9]{1,3}\))/);
        if (m && m[1]) {
          j += m[1].length;
          continue;
        }
      }
      break;
    }

    if (j > start) {
      raw.push({ start, end: j, strong: isStrong, comma: isComma });
      start = j;
      i = j - 1;
    }
  }

  if (start < sentence.length) {
    raw.push({ start, end: sentence.length, strong: false, comma: false });
  }

  const makeClause = (s: number, e: number, strong: boolean, comma: boolean): PunctClause => {
    const text = sentence.slice(s, e);
    const cleanHead = text.trimStart().replace(/^[“‘「『《（([【]+/, '');
    return {
      start: s,
      end: e,
      text,
      width: computeWidth(text.trim()),
      endsWithStrongBreak: strong,
      endsWithCommaBreak: comma,
      isStrongTurnHead: CN_TURN_REBOUND_PREFIXES.some((p) => cleanHead.startsWith(p)),
      isExtendingHead: CN_EXTENDING_PREFIXES.some((p) => cleanHead.startsWith(p)),
    };
  };

  let clauses = raw
    .filter((r) => sentence.slice(r.start, r.end).trim().length > 0)
    .map((r) => makeClause(r.start, r.end, r.strong, r.comma));

  // Optional gentle coalescing of tiny comma clauses for wide/expansive presets
  if (preset.mergeShortClausesMax > 0 && clauses.length > 1) {
    const merged: PunctClause[] = [];
    const maxMergeCap = Number.isFinite(safeViewport)
      ? Math.min(preset.mergeShortClausesMax, safeViewport - 1.2)
      : preset.mergeShortClausesMax;

    for (const c of clauses) {
      if (merged.length === 0) {
        merged.push(c);
        continue;
      }
      const prev = merged[merged.length - 1]!;
      const combWidth = computeWidth(sentence.slice(prev.start, c.end).trim());
      if (
        !prev.endsWithStrongBreak &&
        !c.isStrongTurnHead &&
        combWidth <= maxMergeCap &&
        prev.width <= 9
      ) {
        merged[merged.length - 1] = makeClause(
          prev.start,
          c.end,
          c.endsWithStrongBreak,
          c.endsWithCommaBreak,
        );
      } else {
        merged.push(c);
      }
    }
    clauses = merged;
  }

  return clauses;
}

/**
 * Tokenize a single oversized clause with Chinese dependency coalescing.
 */
function tokenizeClauseDependencyUnits(clause: string, maxCap: number): ProsodyUnit[] {
  const raw: Array<{ start: number; end: number; text: string }> = [];

  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    const wordSeg = new Intl.Segmenter('zh-CN', { granularity: 'word' });
    for (const seg of wordSeg.segment(clause)) {
      if (seg.segment) {
        raw.push({ start: seg.index, end: seg.index + seg.segment.length, text: seg.segment });
      }
    }
  } else {
    for (let i = 0; i < clause.length; i++) {
      raw.push({ start: i, end: i + 1, text: clause[i]! });
    }
  }

  // Pass 1: absorb whitespace onto preceding token
  const noWs: Array<{ start: number; end: number; text: string }> = [];
  for (const r of raw) {
    if (!r.text.trim()) {
      if (noWs.length > 0) {
        const prev = noWs[noWs.length - 1]!;
        prev.end = r.end;
        prev.text = clause.slice(prev.start, prev.end);
      }
      continue;
    }
    if (noWs.length === 0 && r.start > 0) {
      noWs.push({ start: 0, end: r.end, text: clause.slice(0, r.end) });
    } else {
      noWs.push({ ...r });
    }
  }

  // Pass 2: fuse citations, decimals, paired titles, classifiers, post-clitics, derivative suffixes, closing/opening punct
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
      const comb = { start: cur.start, end, text: clause.slice(cur.start, end) };
      if (pass2.length > 0 && isCitationChunk(comb.text)) {
        const prev = pass2[pass2.length - 1]!;
        prev.end = comb.end;
        prev.text = clause.slice(prev.start, prev.end);
      } else {
        pass2.push(comb);
      }
      i += 2;
      continue;
    }

    // Paired book title 《...》 or short “...”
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
        const spanText = clause.slice(cur.start, noWs[matchIdx]!.end);
        if (computeWidth(spanText) <= maxCap * 0.7) {
          pass2.push({ start: cur.start, end: noWs[matchIdx]!.end, text: spanText });
          i = matchIdx;
          continue;
        }
      }
    }

    // Decimal or · middot name like 保罗·扎克 (absorb full surname after ·)
    if (pass2.length > 0 && (trimmed === '.' || trimmed === '·') && i + 1 < noWs.length) {
      const prev = pass2[pass2.length - 1]!;
      let endIdx = i + 1;
      if (trimmed === '·') {
        while (
          endIdx + 1 < noWs.length &&
          noWs[endIdx]!.text.trim().length <= 1 &&
          !CLOSING_PUNCT.has(noWs[endIdx + 1]!.text.trim()) &&
          !CN_POST_CLITICS.has(noWs[endIdx + 1]!.text.trim()) &&
          clause.slice(prev.start, noWs[endIdx + 1]!.end).length <= 8
        ) {
          endIdx += 1;
        }
      }
      prev.end = noWs[endIdx]!.end;
      prev.text = clause.slice(prev.start, prev.end);
      i = endIdx;
      continue;
    }

    // Numeral + classifier
    if (
      pass2.length > 0 &&
      trimmed.length === 1 &&
      CN_CLASSIFIERS.has(trimmed) &&
      /^[0-9一二三四五六七八九十百千万两几第]+$/.test(pass2[pass2.length - 1]!.text.trim())
    ) {
      const prev = pass2[pass2.length - 1]!;
      prev.end = cur.end;
      prev.text = clause.slice(prev.start, prev.end);
      continue;
    }

    // Post-clitics & derivative suffixes ("的", "度", "性", "所", "们"...) ALWAYS attach left
    if (pass2.length > 0 && (CN_POST_CLITICS.has(trimmed) || CN_DERIV_SUFFIXES.has(trimmed))) {
      const prev = pass2[pass2.length - 1]!;
      const prevLast = prev.text.trim().slice(-1);
      if (!CLOSING_PUNCT.has(prevLast) && !OPENING_PUNCT.has(prevLast)) {
        prev.end = cur.end;
        prev.text = clause.slice(prev.start, prev.end);
        continue;
      }
    }

    // Closing punct / citation attaches left
    if (
      pass2.length > 0 &&
      (CLOSING_PUNCT.has(trimmed) || isCitationChunk(trimmed) || /^[-']$/.test(trimmed))
    ) {
      const prev = pass2[pass2.length - 1]!;
      prev.end = cur.end;
      prev.text = clause.slice(prev.start, prev.end);
      continue;
    }

    // Opening punct attaches right
    if (OPENING_PUNCT.has(trimmed) && i + 1 < noWs.length) {
      const next = noWs[i + 1]!;
      pass2.push({
        start: cur.start,
        end: next.end,
        text: clause.slice(cur.start, next.end),
      });
      i += 1;
      continue;
    }

    pass2.push(cur);
  }

  // Pass 3: Bind pre-glue prepositions/determiners & isolated 1-char prefixes cleanly forward
  // Note: NEVER merge a CN_CONJ_OPENERS word ("并", "和", "以及") forward if it has 2+ chars or is '并' before verb?
  // Wait: Keep '并' separate from verb ONLY as an opener; '并' stays with its OWN line as start!
  const fused: Array<{ start: number; end: number; text: string }> = [];
  for (let i = 0; i < pass2.length; i++) {
    const cur = pass2[i]!;
    const trimmed = cur.text.trim();
    const lastCh = trimmed.slice(-1);
    const hasEndPunct = CLOSING_PUNCT.has(lastCh);

    // Repair 2-char prefix+single-char split (e.g. "来改" + "变")
    if (
      !hasEndPunct &&
      i + 1 < pass2.length &&
      isSingleCJKChar(pass2[i + 1]!.text.replace(/[，。！？；：、“”’‘（）《》,.!?;:]+$/g, '')) &&
      trimmed.length === 2 &&
      (CN_PRE_GLUE.has(trimmed[0]!) || trimmed[0] === '来' || trimmed[0] === '去')
    ) {
      const next = pass2[i + 1]!;
      fused.push({ start: cur.start, end: next.end, text: clause.slice(cur.start, next.end) });
      i += 1;
      continue;
    }

    // Bind determiners / quantifiers / negation / short modifiers right (never break "没有 / 多少" or "某项 / 事业")
    if (
      !hasEndPunct &&
      i + 1 < pass2.length &&
      (CN_PRE_GLUE.has(trimmed) || trimmed.endsWith('没有')) &&
      !CN_CONJ_OPENERS.has(trimmed)
    ) {
      const next = pass2[i + 1]!;
      const merged = clause.slice(cur.start, next.end);
      if (computeWidth(merged) <= maxCap * 0.72) {
        pass2[i + 1] = { start: cur.start, end: next.end, text: merged };
        continue;
      }
    }

    // Protect "定语的 + 中心语" (e.g. "保罗·扎克的" + "研究所", "人们的" + "神经系统", "他们的" + "慷慨程度")
    // when combined width is compact enough (<= 11 chars), keep it atomic so no split tears 的's noun phrase!
    if (
      !hasEndPunct &&
      i + 1 < pass2.length &&
      (trimmed.endsWith('的') || trimmed.endsWith('之')) &&
      trimmed.length <= 7
    ) {
      const next = pass2[i + 1]!;
      const merged = clause.slice(cur.start, next.end);
      if (computeWidth(merged) <= Math.min(11, maxCap * 0.78)) {
        pass2[i + 1] = { start: cur.start, end: next.end, text: merged };
        continue;
      }
    }

    fused.push(cur);
  }

  return fused.map((u) => {
    const trimmed = u.text.trim();
    const lastChar = trimmed[trimmed.length - 1] || '';
    const firstChar = trimmed[0] || '';
    const clean = trimmed.replace(/[，。！？；：、,.!?;:”’」』）)]+$/g, '');
    return {
      start: u.start,
      end: u.end,
      text: u.text,
      trimmed,
      clean,
      width: computeWidth(u.text),
      charCount: clean.length,
      endsWithPunct: CLOSING_PUNCT.has(lastChar),
      endsWithDe: !CLOSING_PUNCT.has(lastChar) && /[的得地之]$/.test(clean),
      isPostCliticOrSuffix: CN_POST_CLITICS.has(clean) || CN_DERIV_SUFFIXES.has(clean),
      isPreGlue:
        CN_PRE_GLUE.has(clean) || clean.endsWith('没有') || clean === '以' || clean === '为',
      isConjunctionOpener: CN_CONJ_OPENERS.has(clean),
      isPhraseOpener: CN_PHRASE_OPENERS.has(clean) || clean === '来' || clean.endsWith('已经'),
      startsWithClosingPunct: CLOSING_PUNCT.has(firstChar) || isCitationChunk(trimmed),
      endsWithOpeningPunct: OPENING_PUNCT.has(lastChar),
      isCitation: isCitationChunk(trimmed),
    };
  });
}

function scoreIntraClauseBoundary(
  tokens: ProsodyUnit[],
  breakIdx: number,
  leftWidth: number,
): number {
  const prev = tokens[breakIdx - 1]!;
  const cur = tokens[breakIdx]!;

  if (cur.startsWithClosingPunct || cur.isCitation || prev.endsWithOpeningPunct) {
    return -10000;
  }

  let score = 0;

  // Iron rules against tearing
  if (prev.endsWithDe) score -= 240;
  if (prev.isConjunctionOpener) score -= 260;
  if (prev.isPreGlue) score -= 180;
  if (cur.isPostCliticOrSuffix) score -= 240;
  if (prev.charCount <= 1 || cur.charCount <= 1) {
    // Allow '并' or '来' opener only when it leads a multi-char verb/phrase or is a real conj
    if (!(cur.clean === '并' || cur.clean === '来' || cur.clean === '而')) {
      score -= 130;
    }
  }

  // Positive Chinese syntactic boundary rewards
  if (cur.clean === '在于') {
    score += leftWidth >= 4.5 ? 120 : 40;
  } else if (cur.isConjunctionOpener) {
    score += leftWidth >= 5.0 ? 115 : 25;
  } else if (cur.clean === '来' || cur.clean.startsWith('已经')) {
    score += leftWidth >= 5.0 ? 95 : -20;
  } else if (cur.isPhraseOpener) {
    score += leftWidth >= 4.5 ? 85 : 15;
  }
  if (prev.clean.endsWith('往年') || prev.clean.endsWith('方面')) {
    score += 75;
  }

  // Penalize splitting right inside a tiny prefix
  if (leftWidth < 5.0) {
    score -= 60;
  }

  return score;
}

/**
 * Split one oversized punctuation clause into clean phrase sub-lines using DP.
 */
function splitLongChineseClause(
  clauseText: string,
  baseOffset: number,
  firstLineCap: number,
  contLineCap: number,
  preset: ChineseRhythmPreset,
): Array<{ start: number; end: number; isSubCont: boolean }> {
  const tokens = tokenizeClauseDependencyUnits(clauseText, contLineCap);
  const n = tokens.length;
  if (n <= 1) {
    return [{ start: baseOffset, end: baseOffset + clauseText.length, isSubCont: false }];
  }

  const prefixW: number[] = new Array(n + 1).fill(0);
  for (let i = 0; i < n; i++) {
    prefixW[i + 1] = prefixW[i]! + tokens[i]!.width;
  }

  const totalWidth = prefixW[n]!;
  const idealFirst = Math.min(preset.targetMax, firstLineCap) * 0.82;
  const idealCont = Math.min(preset.targetMax, contLineCap) * 0.8;

  const INF = 1e12;
  const dp = new Array<number>(n + 1).fill(INF);
  const prevChoice = new Array<number>(n + 1).fill(-1);
  const lineWidths = new Array<number>(n + 1).fill(0);
  dp[0] = 0;

  for (let j = 1; j <= n; j++) {
    for (let i = j - 1; i >= 0; i--) {
      if (dp[i]! >= INF) continue;

      const rawWidth = prefixW[j]! - prefixW[i]!;
      const isSingle = j === i + 1;
      const lineCap = i === 0 ? firstLineCap : contLineCap;
      const effMin = Math.max(5.5, Math.min(preset.targetMin, lineCap - 2.5));
      const ideal = i === 0 ? idealFirst : idealCont;

      if (j < n && rawWidth > lineCap && !isSingle) {
        break;
      }

      const startBonus = i === 0 ? 0 : scoreIntraClauseBoundary(tokens, i, lineWidths[i]!);
      if (startBonus <= -5000 && !isSingle) {
        continue;
      }

      const isLast = j === n;
      let widthCost = 0;
      if (rawWidth > lineCap) {
        widthCost = 800 + (rawWidth - lineCap) ** 2 * 60;
      } else if (rawWidth < effMin) {
        if (isLast) {
          widthCost = (effMin - rawWidth) ** 2 * 1.1;
          if (rawWidth < 4.5 && totalWidth > effMin + 2) {
            widthCost += 260 + (4.5 - rawWidth) * 45;
          }
        } else {
          widthCost = (effMin - rawWidth) ** 2 * 5.0;
          if (rawWidth < 5.0) widthCost += 200;
        }
      } else {
        widthCost = (rawWidth - ideal) ** 2 * 1.1;
      }

      const endBreakCost = j < n ? -scoreIntraClauseBoundary(tokens, j, rawWidth) : 0;
      const candidateCost = dp[i]! + widthCost + endBreakCost - (i > 0 ? startBonus * 0.3 : 0);

      if (candidateCost < dp[j]!) {
        dp[j] = candidateCost;
        prevChoice[j] = i;
        lineWidths[j] = rawWidth;
      }
    }
  }

  if (prevChoice[n] === -1) {
    return [{ start: baseOffset, end: baseOffset + clauseText.length, isSubCont: false }];
  }

  const ranges: Array<{ tokStart: number; tokEnd: number }> = [];
  let cur = n;
  while (cur > 0) {
    const start = prevChoice[cur]!;
    ranges.push({ tokStart: start, tokEnd: cur });
    cur = start;
  }
  ranges.reverse();

  return ranges.map((r, idx) => ({
    start: baseOffset + tokens[r.tokStart]!.start,
    end: baseOffset + tokens[r.tokEnd - 1]!.end,
    isSubCont: idx > 0,
  }));
}

export function segmentChineseProsodyDP(
  sentence: string,
  rhythm: CascadeRhythm = 'balanced',
  viewportChars?: number,
): SenseGroupChunk[] {
  const trimmedSent = sentence.trim();
  if (!trimmedSent) return [];

  const preset = CHINESE_RHYTHM_PRESETS[rhythm] || CHINESE_RHYTHM_PRESETS.balanced;
  const safeViewport =
    typeof viewportChars === 'number' && viewportChars >= 8 ? viewportChars : Infinity;

  const cap0 = getLineCapForIndent(0, preset.hardMax, safeViewport);
  const totalWidth = computeWidth(trimmedSent);
  if (totalWidth <= Math.min(preset.clauseSplitThreshold, cap0)) {
    return [{ start: 0, end: sentence.length, text: sentence, indentLevel: 0 }];
  }

  const clauses = splitIntoPunctClauses(sentence, preset, safeViewport);
  const chunks: SenseGroupChunk[] = [];
  let prevClauseIndent: 0 | 1 | 2 = 0;

  for (let cIdx = 0; cIdx < clauses.length; cIdx++) {
    const clause = clauses[cIdx]!;
    const prevClause = cIdx > 0 ? clauses[cIdx - 1]! : null;

    let curClauseIndent: 0 | 1 | 2;
    if (cIdx === 0) {
      curClauseIndent = 0;
    } else if (prevClause?.endsWithStrongBreak || clause.isStrongTurnHead) {
      curClauseIndent = 0;
    } else if (clause.isExtendingHead) {
      curClauseIndent =
        prevClause && prevClauseIndent >= 1 && !prevClause.endsWithStrongBreak ? 2 : 1;
    } else {
      curClauseIndent = 1;
    }
    prevClauseIndent = curClauseIndent;

    const firstLineCap = getLineCapForIndent(curClauseIndent, preset.hardMax, safeViewport);
    const subIndent = Math.min(2, curClauseIndent + 1) as 0 | 1 | 2;
    const contLineCap = getLineCapForIndent(subIndent, preset.hardMax, safeViewport);

    // Stage 1 preservation: keep intact comma/semicolon clause whole whenever it fits!
    const preserveThreshold = Math.min(preset.clauseSplitThreshold, firstLineCap);
    if (clause.width <= preserveThreshold) {
      chunks.push({
        start: clause.start,
        end: clause.end,
        text: clause.text,
        indentLevel: curClauseIndent,
      });
      continue;
    }

    // Stage 2: split only oversized clauses into syntactic phrase sub-lines
    const subSpans = splitLongChineseClause(
      clause.text,
      clause.start,
      firstLineCap,
      contLineCap,
      preset,
    );

    for (let sIdx = 0; sIdx < subSpans.length; sIdx++) {
      const span = subSpans[sIdx]!;
      const indent: 0 | 1 | 2 = sIdx === 0 ? curClauseIndent : subIndent;
      chunks.push({
        start: span.start,
        end: span.end,
        text: sentence.slice(span.start, span.end),
        indentLevel: indent,
      });
    }
  }

  return chunks;
}
