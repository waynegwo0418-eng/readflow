import { splitSentencesBilingual } from '@/services/transformers/senseGroupEngine';

const PROSE_BLOCK_SELECTOR = 'p, li, blockquote, dd';
const NESTED_BLOCK_SELECTOR = 'p, li, blockquote, div, table, pre, ul, ol, h1, h2, h3, h4, h5, h6';
const MAX_HIT_DISTANCE_PX = 24;

interface TextNodeOffset {
  node: Text;
  start: number;
  end: number;
}

function caretFromPoint(
  doc: Document,
  x: number,
  y: number,
): { node: Node; offset: number } | null {
  const anyDoc = doc as Document & {
    caretRangeFromPoint?: (px: number, py: number) => Range | null;
    caretPositionFromPoint?: (
      px: number,
      py: number,
    ) => { offsetNode: Node; offset: number } | null;
  };

  if (typeof anyDoc.caretRangeFromPoint === 'function') {
    const r = anyDoc.caretRangeFromPoint(x, y);
    if (r) return { node: r.startContainer, offset: r.startOffset };
  }

  if (typeof anyDoc.caretPositionFromPoint === 'function') {
    const pos = anyDoc.caretPositionFromPoint(x, y);
    if (pos) return { node: pos.offsetNode, offset: pos.offset };
  }

  return null;
}

function isZeroRect(r: DOMRect | undefined): boolean {
  return !r || (r.left === 0 && r.right === 0 && r.top === 0 && r.bottom === 0);
}

function distanceToRect(rect: DOMRect, x: number, y: number): number {
  const dx = x < rect.left ? rect.left - x : x > rect.right ? x - rect.right : 0;
  const dy = y < rect.top ? rect.top - y : y > rect.bottom ? y - rect.bottom : 0;
  return Math.hypot(dx, dy);
}

function hasMeasuredRect(el: Element): boolean {
  if (typeof el.getBoundingClientRect !== 'function') return false;
  const r = el.getBoundingClientRect();
  return !isZeroRect(r) && (r.width > 0 || r.height > 0);
}

function distanceToElementRects(el: Element, x: number, y: number): number {
  const rects = typeof el.getClientRects === 'function' ? Array.from(el.getClientRects()) : [];
  if (rects.length > 0) {
    let best = Infinity;
    for (const r of rects) {
      if (isZeroRect(r)) continue;
      best = Math.min(best, distanceToRect(r, x, y));
    }
    if (Number.isFinite(best)) return best;
  }
  if (typeof el.getBoundingClientRect === 'function') {
    const b = el.getBoundingClientRect();
    if (!isZeroRect(b)) return distanceToRect(b, x, y);
  }
  return Infinity;
}

function findNearestReflowSentence(doc: Document, x: number, y: number): Element | null {
  const el = doc.elementFromPoint?.(x, y);
  const direct = el?.closest?.('.rf-sent');
  if (direct) {
    if (!hasMeasuredRect(direct) || distanceToElementRects(direct, x, y) <= MAX_HIT_DISTANCE_PX) {
      return direct;
    }
    return null;
  }

  const para = el?.closest?.('[data-rf-orig-para="1"]') ?? el?.closest?.(PROSE_BLOCK_SELECTOR);
  const candidates = para
    ? Array.from(para.querySelectorAll('.rf-sent'))
    : Array.from(doc.querySelectorAll('.rf-sent'));
  if (candidates.length === 0) return null;

  let bestEl: Element | null = null;
  let bestDist = MAX_HIT_DISTANCE_PX;
  for (const sent of candidates) {
    if (!hasMeasuredRect(sent)) continue;
    const dist = distanceToElementRects(sent, x, y);
    if (dist <= bestDist) {
      bestDist = dist;
      bestEl = sent;
    }
  }
  return bestEl;
}

function findNearestLeafBlock(node: Node): Element | null {
  const startEl = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
  if (!startEl) return null;
  const prose = startEl.closest(PROSE_BLOCK_SELECTOR);
  if (prose && !prose.querySelector(NESTED_BLOCK_SELECTOR)) {
    return prose;
  }
  const div = startEl.closest('div');
  if (div && !div.querySelector(NESTED_BLOCK_SELECTOR)) {
    return div;
  }
  return prose || startEl;
}

function collectTextNodesWithOffsets(
  doc: Document,
  root: Element,
): { plainText: string; nodes: TextNodeOffset[] } {
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => {
      const parent = n.parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      const tag = parent.tagName.toLowerCase();
      if (tag === 'script' || tag === 'style' || tag === 'rt' || tag === 'rp') {
        return NodeFilter.FILTER_REJECT;
      }
      if (parent.closest?.('[cfi-inert]')) {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  const nodes: TextNodeOffset[] = [];
  let plainText = '';
  let cur: Node | null;
  while ((cur = walker.nextNode())) {
    const txt = cur as Text;
    const len = txt.data.length;
    if (len === 0) continue;
    const start = plainText.length;
    plainText += txt.data;
    nodes.push({ node: txt, start, end: start + len });
  }
  return { plainText, nodes };
}

function findClosestOffsetByPoint(
  doc: Document,
  nodes: TextNodeOffset[],
  x: number,
  y: number,
): number | null {
  let bestDist = Infinity;
  let bestItem: TextNodeOffset | null = null;
  let bestMidRatio = 0;

  for (const item of nodes) {
    if (!item.node.data.trim()) continue;
    const r = doc.createRange();
    r.selectNodeContents(item.node);
    const rects = typeof r.getClientRects === 'function' ? Array.from(r.getClientRects()) : [];
    for (const rect of rects) {
      if (isZeroRect(rect)) continue;
      const dist = distanceToRect(rect, x, y);
      if (dist < bestDist) {
        bestDist = dist;
        bestItem = item;
        const w = Math.max(1, rect.width);
        bestMidRatio = Math.min(1, Math.max(0, (x - rect.left) / w));
      }
    }
  }

  if (!bestItem || bestDist > MAX_HIT_DISTANCE_PX) return null;
  const len = bestItem.end - bestItem.start;
  return bestItem.start + Math.round(len * bestMidRatio);
}

function offsetInBlock(
  doc: Document,
  nodes: TextNodeOffset[],
  targetNode: Node,
  targetOffset: number,
  x: number,
  y: number,
): number | null {
  if (targetNode.nodeType === Node.TEXT_NODE) {
    const hit = nodes.find((n) => n.node === targetNode);
    if (hit) {
      return Math.min(hit.end, hit.start + Math.max(0, targetOffset));
    }
  }
  const byPoint = findClosestOffsetByPoint(doc, nodes, x, y);
  if (byPoint !== null) return byPoint;

  if (targetNode.nodeType === Node.ELEMENT_NODE) {
    const child =
      targetNode.childNodes[targetOffset] || targetNode.childNodes[Math.max(0, targetOffset - 1)];
    if (child) {
      const hit = nodes.find((n) => child === n.node || child.contains(n.node));
      if (hit) return hit.start;
    }
  }
  return null;
}

function buildRangeFromOffsets(
  doc: Document,
  nodes: TextNodeOffset[],
  sliceStart: number,
  sliceEnd: number,
): Range | null {
  let startNode: Text | null = null;
  let startOff = 0;
  let endNode: Text | null = null;
  let endOff = 0;

  for (const item of nodes) {
    if (!startNode && item.end > sliceStart) {
      startNode = item.node;
      startOff = Math.max(0, sliceStart - item.start);
    }
    if (item.start < sliceEnd) {
      endNode = item.node;
      endOff = Math.min(item.node.data.length, sliceEnd - item.start);
    }
  }

  if (!startNode || !endNode) return null;
  const range = doc.createRange();
  range.setStart(startNode, startOff);
  range.setEnd(endNode, endOff);
  return range;
}

function trimContainerToTextRange(doc: Document, container: Element): Range | null {
  const { plainText, nodes } = collectTextNodesWithOffsets(doc, container);
  if (nodes.length === 0 || !plainText) return null;
  let sStart = 0;
  let sEnd = plainText.length;
  while (sStart < sEnd && /\s/.test(plainText[sStart]!)) sStart++;
  while (sEnd > sStart && /\s/.test(plainText[sEnd - 1]!)) sEnd--;
  if (sEnd <= sStart) return null;
  return buildRangeFromOffsets(doc, nodes, sStart, sEnd);
}

function probeCaret(doc: Document, x: number, y: number): { node: Node; offset: number } | null {
  const direct = caretFromPoint(doc, x, y);
  if (direct && direct.node.nodeType === Node.TEXT_NODE) return direct;
  const offsets: Array<[number, number]> = [
    [-6, 0],
    [6, 0],
    [0, -6],
    [0, 6],
    [-12, 0],
    [12, 0],
  ];
  for (const [dx, dy] of offsets) {
    const probed = caretFromPoint(doc, x + dx, y + dy);
    if (probed && probed.node.nodeType === Node.TEXT_NODE) return probed;
  }
  return direct;
}

function isRangeCloseToPoint(range: Range, x: number, y: number): boolean {
  const rects =
    typeof range.getClientRects === 'function' ? Array.from(range.getClientRects()) : [];
  if (rects.length === 0) return true;
  let hasMeasured = false;
  let bestDist = Infinity;
  for (const rect of rects) {
    if (isZeroRect(rect)) continue;
    hasMeasured = true;
    bestDist = Math.min(bestDist, distanceToRect(rect, x, y));
  }
  if (!hasMeasured) return true;
  return bestDist <= MAX_HIT_DISTANCE_PX + 4;
}

/**
 * Resolves a full sentence DOM Range from a double-click / double-tap coordinate
 * inside a chapter document, supporting both reflowed (.rf-sent) and original layouts.
 * Always anchors Range endpoints onto real visible Text nodes (never cfi-skip elements).
 */
export function getSentenceRangeAtPoint(
  doc: Document,
  x: number,
  y: number,
  lang?: string,
): Range | null {
  const sentContainer = findNearestReflowSentence(doc, x, y);
  if (sentContainer) {
    const textRange = trimContainerToTextRange(doc, sentContainer);
    if (textRange && textRange.toString().trim().length > 0) {
      return textRange;
    }
  }

  const caret = probeCaret(doc, x, y);
  if (!caret) return null;

  const block = findNearestLeafBlock(caret.node);
  if (!block) return null;

  const { plainText, nodes } = collectTextNodesWithOffsets(doc, block);
  if (!plainText.trim() || nodes.length === 0) return null;

  const charOffset = offsetInBlock(doc, nodes, caret.node, caret.offset, x, y);
  if (charOffset === null) return null;

  const sentences = splitSentencesBilingual(plainText, lang);
  if (sentences.length === 0) return null;

  const hitSentence =
    sentences.find((s) => charOffset >= s.start && charOffset < s.end) ??
    sentences.find((s) => charOffset === s.end);
  if (!hitSentence) return null;

  // Trim leading/trailing whitespace so CFI and highlight stay crisp
  let sStart = hitSentence.start;
  let sEnd = hitSentence.end;
  while (sStart < sEnd && /\s/.test(plainText[sStart]!)) sStart++;
  while (sEnd > sStart && /\s/.test(plainText[sEnd - 1]!)) sEnd--;
  // When Intl.Segmenter glued the previous sentence's closing CJK/ASCII quote/bracket
  // onto the start of the next sentence, strip that stray closer so the second
  // sentence doesn't inherit a leading closer.
  while (sStart < sEnd && /[”’」』》）"'\]\)]/.test(plainText[sStart]!)) sStart++;
  while (sStart < sEnd && /\s/.test(plainText[sStart]!)) sStart++;
  // Conversely, include trailing closing quotes/brackets that immediately follow
  // terminal punctuation of this sentence so quoted sentences highlight completely.
  while (sEnd < plainText.length && /[”’」』》）"'\]\)]/.test(plainText[sEnd]!)) sEnd++;
  if (sEnd <= sStart) return null;

  const range = buildRangeFromOffsets(doc, nodes, sStart, sEnd);
  if (!range || !isRangeCloseToPoint(range, x, y)) return null;
  return range;
}
