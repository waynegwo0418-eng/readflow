import type { Transformer } from './types';
import {
  type CascadeRhythm,
  detectParagraphScript,
  type ReflowMode,
  segmentSenseGroupsDP,
  splitSentencesBilingual,
} from './senseGroupEngine';
import { getOSPlatform } from '@/utils/misc';

const NESTED_BLOCK_SELECTOR =
  'p, div, ul, ol, li, blockquote, table, pre, h1, h2, h3, h4, h5, h6, section, article, aside, figure';

const SKIP_ANCESTOR_SELECTOR =
  'h1, h2, h3, h4, h5, h6, pre, code, table, figure, figcaption, svg, nav, math';

function getRubyBaseText(ruby: Element): string {
  let out = '';
  for (const child of Array.from(ruby.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      out += child.textContent || '';
    } else if (child.nodeType === Node.ELEMENT_NODE) {
      const tag = (child as Element).tagName.toLowerCase();
      if (tag !== 'rt' && tag !== 'rp') {
        out += getRubyBaseText(child as Element);
      }
    }
  }
  return out;
}

function collectPlainText(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return node.textContent || '';
  }
  if (node.nodeType !== Node.ELEMENT_NODE) {
    return '';
  }
  const el = node as Element;
  const tag = el.tagName.toLowerCase();
  if (tag === 'script' || tag === 'style') return '';
  if (tag === 'br') return ' ';
  if (tag === 'ruby') return getRubyBaseText(el);

  let text = '';
  for (const child of Array.from(el.childNodes)) {
    text += collectPlainText(child);
  }
  return text;
}

function nodeTextLength(node: Node): number {
  if (node.nodeType === Node.TEXT_NODE) {
    return (node.textContent || '').length;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) {
    return 0;
  }
  const el = node as Element;
  const tag = el.tagName.toLowerCase();
  if (tag === 'script' || tag === 'style') return 0;
  if (tag === 'br') return 1;
  if (tag === 'ruby') return getRubyBaseText(el).length;

  let len = 0;
  for (const child of Array.from(el.childNodes)) {
    len += nodeTextLength(child);
  }
  return len;
}

function cloneShallowElement(
  doc: Document,
  source: Element,
  seenIds: Set<string>,
  markCfiSkip = false,
): Element {
  const ns = source.namespaceURI;
  const el = ns
    ? doc.createElementNS(ns, source.localName || source.tagName.toLowerCase())
    : doc.createElement(source.tagName.toLowerCase());

  for (const attr of Array.from(source.attributes)) {
    if (attr.name === 'id') {
      if (seenIds.has(attr.value)) continue;
      seenIds.add(attr.value);
    }
    el.setAttribute(attr.name, attr.value);
  }
  if (markCfiSkip) {
    el.setAttribute('cfi-skip', '');
  }
  return el;
}

function sliceChildrenInto(
  doc: Document,
  parentNode: Element,
  sliceStart: number,
  sliceEnd: number,
  seenIds: Set<string>,
  splitSeen: WeakSet<Element>,
  targetParent: Node,
  includeTrailingEmpty = false,
): void {
  let cursor = 0;
  for (const child of Array.from(parentNode.childNodes)) {
    const childLen = nodeTextLength(child);
    sliceNodeInto(
      doc,
      child,
      cursor,
      sliceStart,
      sliceEnd,
      seenIds,
      splitSeen,
      targetParent,
      includeTrailingEmpty,
    );
    cursor += childLen;
  }
}

function sliceNodeInto(
  doc: Document,
  node: Node,
  absStart: number,
  sliceStart: number,
  sliceEnd: number,
  seenIds: Set<string>,
  splitSeen: WeakSet<Element>,
  targetParent: Node,
  includeTrailingEmpty = false,
): void {
  if (node.nodeType === Node.TEXT_NODE) {
    const data = node.textContent || '';
    const len = data.length;
    const localStart = Math.max(0, sliceStart - absStart);
    const localEnd = Math.min(len, sliceEnd - absStart);
    if (localEnd > localStart) {
      targetParent.appendChild(doc.createTextNode(data.slice(localStart, localEnd)));
    }
    return;
  }

  if (node.nodeType !== Node.ELEMENT_NODE) {
    return;
  }

  const el = node as Element;
  const tag = el.tagName.toLowerCase();
  if (tag === 'script' || tag === 'style') return;

  // Treat internal <br> in prose as a single whitespace during reflow
  if (tag === 'br') {
    if (absStart >= sliceStart && absStart < sliceEnd) {
      targetParent.appendChild(doc.createTextNode(' '));
    }
    return;
  }

  // Keep <ruby> whole, never dropping or duplicating a multi-char ruby if a slice boundary crosses it
  if (tag === 'ruby') {
    const baseLen = getRubyBaseText(el).length;
    if (
      baseLen > 0 &&
      absStart < sliceEnd &&
      absStart + baseLen > sliceStart &&
      !splitSeen.has(el)
    ) {
      splitSeen.add(el);
      targetParent.appendChild(doc.importNode(el, true));
    }
    return;
  }

  // Deep-clone inline <svg> so vector paths/glyphs are preserved intact
  if (tag === 'svg') {
    const inRange =
      absStart >= sliceStart &&
      (absStart < sliceEnd || (includeTrailingEmpty && absStart === sliceEnd));
    if (inRange && !splitSeen.has(el)) {
      splitSeen.add(el);
      targetParent.appendChild(doc.importNode(el, true));
    }
    return;
  }

  const totalLen = nodeTextLength(el);
  if (totalLen === 0) {
    // Preserve zero-width anchors/images cleanly in the containing slice without duplicating
    const inRange =
      absStart >= sliceStart &&
      (absStart < sliceEnd || (includeTrailingEmpty && absStart === sliceEnd));
    if (inRange && !splitSeen.has(el)) {
      splitSeen.add(el);
      if (el.children.length > 0) {
        const cloned = doc.importNode(el, true) as Element;
        const nodesWithId = [cloned, ...Array.from(cloned.querySelectorAll('[id]'))];
        for (const nodeWithId of nodesWithId) {
          const id = nodeWithId.getAttribute('id');
          if (!id) continue;
          if (seenIds.has(id)) {
            nodeWithId.removeAttribute('id');
          } else {
            seenIds.add(id);
          }
        }
        targetParent.appendChild(cloned);
      } else {
        targetParent.appendChild(cloneShallowElement(doc, el, seenIds, false));
      }
    }
    return;
  }

  if (
    sliceEnd < absStart ||
    (sliceEnd === absStart && !includeTrailingEmpty) ||
    sliceStart >= absStart + totalLen
  ) {
    return;
  }

  const isContinuation = splitSeen.has(el);
  const wrapper = cloneShallowElement(doc, el, seenIds, isContinuation);
  let cursor = absStart;
  for (const child of Array.from(el.childNodes)) {
    const childLen = nodeTextLength(child);
    sliceNodeInto(
      doc,
      child,
      cursor,
      sliceStart,
      sliceEnd,
      seenIds,
      splitSeen,
      wrapper,
      includeTrailingEmpty,
    );
    cursor += childLen;
  }

  if (wrapper.childNodes.length > 0) {
    splitSeen.add(el);
    targetParent.appendChild(wrapper);
  }
}

function createSpan(doc: Document, ns: string | null, className: string): Element {
  const el = ns ? doc.createElementNS(ns, 'span') : doc.createElement('span');
  el.setAttribute('class', className);
  // Make injected reflow spans transparent to epubcfi.js so CFIs remain identical
  // across Original, Sentence, and Cascade modes on any screen width.
  el.setAttribute('cfi-skip', '');
  return el;
}

function shouldSkipParagraph(el: Element): boolean {
  if (el.closest(SKIP_ANCESTOR_SELECTOR)) return true;
  if (el.childElementCount > 0 && el.querySelector(NESTED_BLOCK_SELECTOR)) return true;
  // Always skip paragraphs with inline <math> formulas; only skip <br> blocks
  // when they look like intentional poetry/lyrics/addresses (multiple short lines).
  if (el.childElementCount > 0 && el.querySelector('math')) return true;
  const plain = el.childElementCount === 0 ? el.textContent || '' : collectPlainText(el);
  if (!plain.trim()) return true;
  if (el.childElementCount > 0) {
    const brCount = el.querySelectorAll('br').length;
    if (brCount >= 3 && plain.trim().length / (brCount + 1) < 24) return true;
  }
  if (el.tagName.toLowerCase() === 'div' && plain.trim().length < 20) return true;
  return false;
}

export function reflowChapterDocument(
  doc: Document,
  mode: ReflowMode,
  rhythm: CascadeRhythm,
  lang?: string,
  viewportChars?: number,
): number {
  const root = doc.body || doc.documentElement;
  if (!root) return 0;

  const candidates = Array.from(root.querySelectorAll('p, li, div'));
  let sentIdx = 0;
  let transformedParas = 0;

  for (const el of candidates) {
    if (shouldSkipParagraph(el)) continue;

    const isPlainText = el.childElementCount === 0;
    const plainText = isPlainText ? el.textContent || '' : collectPlainText(el);
    const scriptLang = detectParagraphScript(plainText, lang);
    const sentences = splitSentencesBilingual(plainText, scriptLang);
    if (sentences.length === 0) continue;

    const snapshot = isPlainText ? null : (el.cloneNode(true) as Element);
    const seenIds = snapshot ? new Set<string>() : null;
    const splitSeen = snapshot ? new WeakSet<Element>() : null;
    const ns = el.namespaceURI;
    const frag = doc.createDocumentFragment();

    for (let sIdx = 0; sIdx < sentences.length; sIdx++) {
      const sSpan = sentences[sIdx]!;
      const isFirstSentence = sIdx === 0;
      const isLastSentence = sIdx === sentences.length - 1;
      const sentStart = isFirstSentence ? 0 : sentences[sIdx - 1]!.end;
      const sentEnd = isLastSentence ? plainText.length : sSpan.end;
      const sentEl = createSpan(doc, ns, 'rf-sent');
      sentEl.setAttribute('data-rf-sent-idx', String(sentIdx++));

      if (mode === 'sentence') {
        if (snapshot && seenIds && splitSeen) {
          sliceChildrenInto(
            doc,
            snapshot,
            sentStart,
            sentEnd,
            seenIds,
            splitSeen,
            sentEl,
            isLastSentence,
          );
        } else {
          const textSlice = plainText.slice(sentStart, sentEnd);
          if (textSlice) sentEl.appendChild(doc.createTextNode(textSlice));
        }
      } else {
        const chunks = segmentSenseGroupsDP(sSpan.text, rhythm, scriptLang, viewportChars);
        for (let cIdx = 0; cIdx < chunks.length; cIdx++) {
          const chunk = chunks[cIdx]!;
          const isFirstChunkInSent = cIdx === 0;
          const isLastChunkInPara = isLastSentence && cIdx === chunks.length - 1;
          const chunkStart = isFirstChunkInSent ? sentStart : sSpan.start + chunk.start;
          const chunkEnd = isLastChunkInPara ? plainText.length : sSpan.start + chunk.end;
          const chunkEl = createSpan(doc, ns, 'rf-chunk');
          chunkEl.setAttribute('data-rf-indent', String(chunk.indentLevel));
          if (snapshot && seenIds && splitSeen) {
            sliceChildrenInto(
              doc,
              snapshot,
              chunkStart,
              chunkEnd,
              seenIds,
              splitSeen,
              chunkEl,
              isLastChunkInPara,
            );
          } else {
            const chunkSlice = plainText.slice(chunkStart, chunkEnd);
            if (chunkSlice) chunkEl.appendChild(doc.createTextNode(chunkSlice));
          }
          if (chunkEl.childNodes.length > 0) {
            sentEl.appendChild(chunkEl);
          }
        }
      }

      if (sentEl.childNodes.length > 0) {
        frag.appendChild(sentEl);
      }
    }

    if (frag.childNodes.length > 0) {
      el.textContent = '';
      el.setAttribute('data-rf-orig-para', '1');
      el.setAttribute('data-rf-lang', scriptLang);
      el.appendChild(frag);
      transformedParas++;
    }
  }

  return transformedParas;
}

export function estimateViewportChars(
  ctxWidth?: number,
  fontSizePx = 16,
  marginLeftPx = 16,
  marginRightPx = 16,
  zoomLevel = 100,
  gapPercent = 5,
  maxColumnCount = 2,
  scrolled = false,
  maxInlineSize?: number,
  vertical = false,
  ctxHeight?: number,
): number | undefined {
  const axisSize = vertical && ctxHeight && ctxHeight > 0 ? ctxHeight : ctxWidth;
  if (!axisSize || axisSize <= 0) return undefined;
  const isMobile = ['ios', 'android'].includes(getOSPlatform()) || axisSize <= 640;
  const fontScale = isMobile ? 1.25 : 1;
  const zoomScale = (zoomLevel || 100) / 100;
  const effectiveFontPx = Math.max(10, fontSizePx * fontScale * zoomScale);
  const cols = !scrolled && axisSize >= 800 && maxColumnCount > 1 ? 2 : 1;
  const gapPx = cols === 2 ? (axisSize * (gapPercent || 0)) / 100 : 0;
  const rawColWidth =
    cols === 2
      ? Math.max(200, (axisSize - gapPx - marginLeftPx - marginRightPx) / 2)
      : Math.max(180, axisSize - marginLeftPx - marginRightPx);
  const colWidth =
    maxInlineSize && maxInlineSize > 0 ? Math.min(rawColWidth, maxInlineSize) : rawColWidth;
  return Math.max(8, colWidth / effectiveFontPx);
}

export const senseGroupReflowTransformer: Transformer = {
  name: 'sense-group-reflow',

  transform: async (ctx) => {
    const mode: ReflowMode = ctx.viewSettings.reflowMode || 'original';
    if (mode === 'original' || ctx.isFixedLayout) {
      return ctx.content;
    }

    const rhythm: CascadeRhythm = ctx.viewSettings.cascadeRhythm || 'balanced';
    const lang = ctx.primaryLanguage;
    const viewportChars = estimateViewportChars(
      ctx.width,
      ctx.viewSettings.defaultFontSize,
      ctx.viewSettings.marginLeftPx,
      ctx.viewSettings.marginRightPx,
      ctx.viewSettings.zoomLevel,
      ctx.viewSettings.gapPercent,
      ctx.viewSettings.maxColumnCount,
      !!ctx.viewSettings.scrolled,
      ctx.viewSettings.maxInlineSize,
      !!ctx.viewSettings.vertical,
      ctx.height,
    );

    const isXhtml =
      /^\s*<\?xml\b/i.test(ctx.content) ||
      /\bxmlns\s*=\s*["']http:\/\/www\.w3\.org\/1999\/xhtml["']/i.test(ctx.content);

    const parser = new DOMParser();
    let parsedAsHtml = !isXhtml;
    let doc = parser.parseFromString(ctx.content, isXhtml ? 'application/xhtml+xml' : 'text/html');

    if (doc.querySelector('parsererror')) {
      parsedAsHtml = true;
      doc = parser.parseFromString(ctx.content, 'text/html');
    }

    const changed = reflowChapterDocument(doc, mode, rhythm, lang, viewportChars);
    if (changed === 0) {
      return ctx.content;
    }

    if (parsedAsHtml) {
      return `<!DOCTYPE html>${doc.documentElement.outerHTML}`;
    }

    const serializer = new XMLSerializer();
    return serializer.serializeToString(doc);
  },
};
