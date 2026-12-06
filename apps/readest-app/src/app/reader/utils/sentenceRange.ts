import { splitSentencesBilingual } from '@/services/transformers/senseGroupEngine';

const PROSE_BLOCK_SELECTOR = 'p, li, blockquote, dd';
const NESTED_BLOCK_SELECTOR = 'p, li, blockquote, div, table, pre, ul, ol, h1, h2, h3, h4, h5, h6';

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
): { plainText: string; nodes: Array<{ node: Text; start: number; end: number }> } {
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => {
      const parent = n.parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      const tag = parent.tagName.toLowerCase();
      if (tag === 'script' || tag === 'style' || tag === 'rt' || tag === 'rp') {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  const nodes: Array<{ node: Text; start: number; end: number }> = [];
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

function offsetInBlock(
  nodes: Array<{ node: Text; start: number; end: number }>,
  targetNode: Node,
  targetOffset: number,
): number | null {
  if (targetNode.nodeType === Node.TEXT_NODE) {
    const hit = nodes.find((n) => n.node === targetNode);
    if (hit) {
      return Math.min(hit.end, hit.start + Math.max(0, targetOffset));
    }
  }
  if (targetNode.nodeType === Node.ELEMENT_NODE) {
    const child = targetNode.childNodes[targetOffset] || targetNode.firstChild;
    if (child) {
      const hit = nodes.find((n) => child === n.node || child.contains(n.node));
      if (hit) return hit.start;
    }
  }
  return nodes.length > 0 ? nodes[0]!.start : null;
}

function buildRangeFromOffsets(
  doc: Document,
  nodes: Array<{ node: Text; start: number; end: number }>,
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

/**
 * Resolves a full sentence DOM Range from a double-click / double-tap coordinate
 * inside a chapter document, supporting both reflowed (.rf-sent) and original layouts.
 */
export function getSentenceRangeAtPoint(
  doc: Document,
  x: number,
  y: number,
  lang?: string,
): Range | null {
  const el = doc.elementFromPoint?.(x, y);
  const sentContainer = el?.closest?.('.rf-sent');
  if (sentContainer) {
    const range = doc.createRange();
    range.selectNodeContents(sentContainer);
    if (range.toString().trim().length > 0) {
      return range;
    }
  }

  const caret = caretFromPoint(doc, x, y);
  if (!caret) return null;

  const block = findNearestLeafBlock(caret.node);
  if (!block) return null;

  const { plainText, nodes } = collectTextNodesWithOffsets(doc, block);
  if (!plainText.trim() || nodes.length === 0) return null;

  const charOffset = offsetInBlock(nodes, caret.node, caret.offset);
  if (charOffset === null) return null;

  const sentences = splitSentencesBilingual(plainText, lang);
  if (sentences.length === 0) return null;

  const hitSentence =
    sentences.find((s) => charOffset >= s.start && charOffset <= s.end) || sentences[0]!;

  // Trim leading/trailing whitespace so CFI and highlight stay crisp
  let sStart = hitSentence.start;
  let sEnd = hitSentence.end;
  while (sStart < sEnd && /\s/.test(plainText[sStart]!)) sStart++;
  while (sEnd > sStart && /\s/.test(plainText[sEnd - 1]!)) sEnd--;
  if (sEnd <= sStart) return null;

  return buildRangeFromOffsets(doc, nodes, sStart, sEnd);
}
