import type { BookConfig, BookNote } from '@/types/book';
import type { SystemSettings } from '@/types/settings';
import type { EnvConfigType } from '@/services/environment';
import { NOTE_PREFIX, type FoliateView } from '@/types/view';
import { nextBooknoteStamp } from '@/utils/booknoteStamp';
import { getIndexFromCfi } from '@/utils/cfi';

export type AnnotatableBookNote = BookNote & { value?: string };

// Tracks every CFI key drawn onto an overlayer for a given BookNote ID so that
// deletion cleans both original CFIs and any re-anchored keys without leaving SVG ghosts.
const trackedDrawnKeys = new WeakMap<FoliateView, Map<string, Set<string>>>();

export function trackDrawnAnnotationKey(
  view: FoliateView | null | undefined,
  noteId: string | undefined,
  key: string | undefined,
): void {
  if (!view || !noteId || !key) return;
  let byNote = trackedDrawnKeys.get(view);
  if (!byNote) {
    byNote = new Map();
    trackedDrawnKeys.set(view, byNote);
  }
  let keys = byNote.get(noteId);
  if (!keys) {
    keys = new Set();
    byNote.set(noteId, keys);
  }
  keys.add(key);
}

export function getTrackedAnnotationKeys(
  view: FoliateView | null | undefined,
  noteId: string | undefined,
): string[] {
  if (!view || !noteId) return [];
  const keys = trackedDrawnKeys.get(view)?.get(noteId);
  return keys ? Array.from(keys) : [];
}

export function clearTrackedAnnotationKeys(
  view: FoliateView | null | undefined,
  noteId: string | undefined,
): void {
  if (!view || !noteId) return;
  trackedDrawnKeys.get(view)?.delete(noteId);
}

export function persistReanchoredBookNoteCfi(params: {
  envConfig: EnvConfigType;
  bookKey: string;
  noteId: string;
  newCfi: string;
  settings: SystemSettings;
  getConfig: (key: string | null) => BookConfig | null;
  updateBooknotes: (key: string, booknotes: BookNote[]) => BookConfig | undefined;
  saveConfig: (
    envConfig: EnvConfigType,
    bookKey: string,
    config: BookConfig,
    settings: SystemSettings,
  ) => Promise<void>;
}): void {
  const { envConfig, bookKey, noteId, newCfi, settings, getConfig, updateBooknotes, saveConfig } =
    params;
  if (!bookKey || !noteId || !newCfi) return;
  const config = getConfig(bookKey);
  const booknotes = config?.booknotes;
  if (!booknotes?.length) return;
  let changed = false;
  const updated = booknotes.map((item) => {
    if (item.id !== noteId || item.cfi === newCfi) return item;
    changed = true;
    return {
      ...item,
      cfi: newCfi,
      updatedAt: nextBooknoteStamp(item),
    };
  });
  if (!changed) return;
  const nextConfig = updateBooknotes(bookKey, updated);
  if (nextConfig) {
    void saveConfig(envConfig, bookKey, nextConfig, settings);
  }
}

export function normalizeQuote(s: string | undefined | null): string {
  return (s ?? '').replace(/\s+/g, ' ').trim();
}

interface TextSegment {
  node: Text;
  start: number;
  end: number;
}

const isSkippedInertAncestor = (node: Node | null): boolean => {
  let p = node;
  while (p) {
    if (p.nodeType === Node.ELEMENT_NODE) {
      const el = p as Element;
      const tag = el.tagName.toLowerCase();
      if (
        tag === 'rt' ||
        tag === 'rp' ||
        tag === 'script' ||
        tag === 'style' ||
        el.hasAttribute('cfi-inert')
      ) {
        return true;
      }
    }
    p = p.parentNode;
  }
  return false;
};

function extractVisibleRangeText(range: Range): string {
  const doc = range.startContainer.ownerDocument;
  if (!doc) return range.toString();
  const ancestor = range.commonAncestorContainer;
  if (ancestor.nodeType === Node.TEXT_NODE) {
    return isSkippedInertAncestor(ancestor.parentNode) ? '' : range.toString();
  }
  const walker = doc.createTreeWalker(ancestor, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      isSkippedInertAncestor(node.parentNode) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  });
  let out = '';
  let node: Node | null;
  while ((node = walker.nextNode())) {
    const textNode = node as Text;
    let intersects = false;
    try {
      intersects = range.intersectsNode(textNode);
    } catch {
      intersects = false;
    }
    if (!intersects) continue;
    const start = textNode === range.startContainer ? range.startOffset : 0;
    const end = textNode === range.endContainer ? range.endOffset : textNode.data.length;
    if (end > start) {
      out += textNode.data.slice(start, end);
    }
  }
  return out;
}

const MAX_QUOTE_MATCHES = 20;

export function findAllTextRangesAcrossNodes(doc: Document, text: string): Range[] {
  const root = doc.body ?? doc.documentElement;
  if (!root || !text) return [];

  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      isSkippedInertAncestor(node.parentNode) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  });

  const segments: TextSegment[] = [];
  const parts: string[] = [];
  let totalLen = 0;
  let cur: Node | null;
  while ((cur = walker.nextNode())) {
    const textNode = cur as Text;
    const data = textNode.data;
    if (!data) continue;
    segments.push({ node: textNode, start: totalLen, end: totalLen + data.length });
    parts.push(data);
    totalLen += data.length;
  }

  if (segments.length === 0) return [];
  const fullText = parts.join('');

  const locate = (offset: number, preferEnd: boolean): { node: Text; offset: number } | null => {
    for (const seg of segments) {
      if (preferEnd ? offset <= seg.end : offset < seg.end) {
        return {
          node: seg.node,
          offset: Math.max(0, Math.min(seg.node.data.length, offset - seg.start)),
        };
      }
    }
    const last = segments[segments.length - 1]!;
    return { node: last.node, offset: last.node.data.length };
  };

  const buildRange = (matchStart: number, matchEnd: number): Range | null => {
    if (matchStart < 0 || matchEnd <= matchStart) return null;
    const startPos = locate(matchStart, false);
    const endPos = locate(matchEnd, true);
    if (!startPos || !endPos) return null;
    try {
      const range = doc.createRange();
      range.setStart(startPos.node, startPos.offset);
      range.setEnd(endPos.node, endPos.offset);
      return range.collapsed ? null : range;
    } catch {
      return null;
    }
  };

  const collectRanges = (spans: Array<[number, number]>): Range[] => {
    const out: Range[] = [];
    for (const [s, e] of spans) {
      const r = buildRange(s, e);
      if (r) out.push(r);
      if (out.length >= MAX_QUOTE_MATCHES) break;
    }
    return out;
  };

  const findExactSpans = (needle: string): Array<[number, number]> => {
    if (!needle) return [];
    const spans: Array<[number, number]> = [];
    let from = 0;
    while (from <= fullText.length - needle.length && spans.length < MAX_QUOTE_MATCHES) {
      const idx = fullText.indexOf(needle, from);
      if (idx === -1) break;
      spans.push([idx, idx + needle.length]);
      from = idx + Math.max(needle.length, 1);
    }
    return spans;
  };

  let spans = findExactSpans(text);
  if (spans.length === 0) {
    const trimmed = text.trim();
    if (trimmed && trimmed !== text) spans = findExactSpans(trimmed);
  }
  if (spans.length > 0) return collectRanges(spans);

  // Pass 2: collapsed whitespace match
  const needle = normalizeQuote(text);
  if (needle.length >= 2) {
    let normalized = '';
    const rawMap: number[] = [];
    let inSpace = true;
    for (let i = 0; i < fullText.length; i++) {
      const ch = fullText[i]!;
      if (/\s/.test(ch)) {
        if (!inSpace && normalized.length > 0) {
          normalized += ' ';
          rawMap.push(i);
          inSpace = true;
        }
      } else {
        normalized += ch;
        rawMap.push(i);
        inSpace = false;
      }
    }
    if (normalized.endsWith(' ')) {
      normalized = normalized.slice(0, -1);
      rawMap.pop();
    }
    const normSpans: Array<[number, number]> = [];
    let from = 0;
    while (from <= normalized.length - needle.length && normSpans.length < MAX_QUOTE_MATCHES) {
      const normIdx = normalized.indexOf(needle, from);
      if (normIdx === -1) break;
      if (rawMap.length > normIdx + needle.length - 1) {
        normSpans.push([rawMap[normIdx]!, rawMap[normIdx + needle.length - 1]! + 1]);
      }
      from = normIdx + Math.max(needle.length, 1);
    }
    if (normSpans.length > 0) return collectRanges(normSpans);
  }

  // Pass 3: whitespace-agnostic match (handles source XHTML newlines/indentation between inline spans)
  const compactNeedle = text.replace(/\s+/g, '');
  if (compactNeedle.length >= 2) {
    let compact = '';
    const rawMap: number[] = [];
    for (let i = 0; i < fullText.length; i++) {
      const ch = fullText[i]!;
      if (!/\s/.test(ch)) {
        compact += ch;
        rawMap.push(i);
      }
    }
    const compactSpans: Array<[number, number]> = [];
    let from = 0;
    while (
      from <= compact.length - compactNeedle.length &&
      compactSpans.length < MAX_QUOTE_MATCHES
    ) {
      const compactIdx = compact.indexOf(compactNeedle, from);
      if (compactIdx === -1) break;
      if (rawMap.length > compactIdx + compactNeedle.length - 1) {
        compactSpans.push([
          rawMap[compactIdx]!,
          rawMap[compactIdx + compactNeedle.length - 1]! + 1,
        ]);
      }
      from = compactIdx + Math.max(compactNeedle.length, 1);
    }
    if (compactSpans.length > 0) return collectRanges(compactSpans);
  }

  return [];
}

/**
 * Find the first DOM Range matching `text` across contiguous or reflow-split
 * text nodes (e.g. `<span class="rf-sent"><span class="rf-chunk">`), ignoring
 * ruby `<rt>/<rp>`, `<script>`, `<style>`, and `[cfi-inert]`.
 */
export function findTextRangeAcrossNodes(doc: Document, text: string): Range | null {
  return findAllTextRangesAcrossNodes(doc, text)[0] ?? null;
}

function isRangeMatchingQuote(range: unknown, expectedText: string | undefined): range is Range {
  if (!range || typeof (range as Range).collapsed !== 'boolean') return false;
  const r = range as Range;
  if (r.collapsed) return false;

  const expected = normalizeQuote(expectedText);
  if (expected.length < 2) return true;

  const actual = normalizeQuote(extractVisibleRangeText(r));
  if (!actual) return false;
  if (actual === expected) return true;
  if (actual.includes(expected) || expected.includes(actual)) {
    const shorter = Math.min(actual.length, expected.length);
    const longer = Math.max(actual.length, expected.length);
    return shorter / longer >= 0.7;
  }
  return false;
}

export async function resolveSectionAnnotation(
  view: FoliateView,
  note: AnnotatableBookNote,
): Promise<{
  range: Range;
  doc: Document;
  index: number;
  reanchoredCfi?: string;
  ambiguous?: boolean;
} | null> {
  const cfi = note.value || note.cfi;
  if (!cfi) return null;

  const sectionIndex = getIndexFromCfi(cfi);
  if (sectionIndex === null || sectionIndex === undefined || sectionIndex < 0) return null;

  const contents =
    view.renderer?.getContents?.().filter((c) => c.index === sectionIndex && !!c.doc) ?? [];
  if (contents.length === 0) return null;

  let cfiNavAnchor: unknown;
  try {
    const resolved = await view.resolveNavigation(cfi);
    cfiNavAnchor = resolved?.anchor;
    for (const { doc } of contents) {
      const rawRange =
        typeof cfiNavAnchor === 'function'
          ? (cfiNavAnchor as (d: Document) => Range)(doc)
          : cfiNavAnchor;
      if (isRangeMatchingQuote(rawRange, note.text)) {
        return { range: rawRange, doc, index: sectionIndex };
      }
    }
  } catch {
    // Fall through to text-quote re-anchoring below.
  }

  if (!note.text) return null;

  const matches: Array<{ doc: Document; range: Range }> = [];
  for (const { doc } of contents) {
    for (const r of findAllTextRangesAcrossNodes(doc, note.text)) {
      matches.push({ doc, range: r });
      if (matches.length >= MAX_QUOTE_MATCHES) break;
    }
    if (matches.length >= MAX_QUOTE_MATCHES) break;
  }
  if (matches.length === 0) return null;

  const first = matches[0]!;
  const ambiguous = matches.length > 1;
  const reanchoredCfi = view.getCFI?.(sectionIndex, first.range);
  return {
    range: first.range,
    doc: first.doc,
    index: sectionIndex,
    ambiguous,
    ...(reanchoredCfi && reanchoredCfi !== note.cfi ? { reanchoredCfi } : {}),
  };
}

async function redrawNoteAtCfi(
  view: FoliateView,
  note: AnnotatableBookNote,
  oldCfi: string | undefined,
  newCfi: string,
): Promise<void> {
  if (oldCfi && oldCfi !== newCfi) {
    try {
      await view.addAnnotation({ ...note, cfi: oldCfi, value: oldCfi }, true);
    } catch {
      // Ignore missing overlay cleanup failures.
    }
    if (note.note?.trim()) {
      try {
        await view.addAnnotation({ ...note, cfi: oldCfi, value: `${NOTE_PREFIX}${oldCfi}` }, true);
      } catch {
        // Ignore missing note bubble cleanup failures.
      }
    }
  }
  trackDrawnAnnotationKey(view, note.id, newCfi);
  await view.addAnnotation({
    ...note,
    cfi: newCfi,
    value: newCfi,
  });
  if (note.note?.trim()) {
    const bubbleKey = `${NOTE_PREFIX}${newCfi}`;
    trackDrawnAnnotationKey(view, note.id, bubbleKey);
    try {
      await view.addAnnotation({
        ...note,
        cfi: newCfi,
        value: bubbleKey,
      });
    } catch {
      // Ignore note bubble draw failures.
    }
  }
}

export async function addAnnotationWithFallback(
  view: FoliateView | null | undefined,
  note: AnnotatableBookNote,
  onReanchored?: (noteId: string, newCfi: string) => void,
  isStillActive?: () => boolean,
): Promise<void> {
  const cfi = note.value || note.cfi;
  if (!view || !cfi) return;
  const normalized: AnnotatableBookNote = note.value ? note : { ...note, value: cfi };

  try {
    const resolved = await resolveSectionAnnotation(view, normalized);
    if (isStillActive && !isStillActive()) return;
    if (resolved?.reanchoredCfi) {
      await redrawNoteAtCfi(view, normalized, note.cfi, resolved.reanchoredCfi);
      // Only persist the healed CFI when the quote match is unambiguous in this section;
      // otherwise duplicate quotes later in a chapter could overwrite the real CFI.
      if (!resolved.ambiguous) {
        onReanchored?.(note.id, resolved.reanchoredCfi);
      }
      return;
    }
  } catch {
    // Fall back to direct addAnnotation below.
  }

  if (isStillActive && !isStillActive()) return;
  try {
    trackDrawnAnnotationKey(view, note.id, cfi);
    await view.addAnnotation(normalized);
  } catch {
    // Annotation may belong to a section not currently mounted.
  }
}

let latestBookNoteNavToken = 0;

export async function goToBookNoteWithFallback(
  view: FoliateView | null | undefined,
  note: BookNote,
  options?: { focus?: boolean; step?: 'search' | 'booknotes' | 'slider' },
  onReanchored?: (noteId: string, newCfi: string) => void,
): Promise<void> {
  if (!view || !note.cfi) return;
  const navToken = ++latestBookNoteNavToken;

  try {
    await view.goTo(note.cfi, options);
  } catch {
    const sectionIndex = getIndexFromCfi(note.cfi);
    if (sectionIndex !== null && sectionIndex !== undefined && sectionIndex >= 0) {
      try {
        await view.goTo(sectionIndex, options);
      } catch {
        return;
      }
    }
  }

  const delays = [0, 100, 200];
  for (let attempt = 0; attempt < delays.length; attempt++) {
    if (navToken !== latestBookNoteNavToken) return;
    if (delays[attempt]! > 0) {
      await new Promise((r) => setTimeout(r, delays[attempt]!));
      if (navToken !== latestBookNoteNavToken) return;
    }
    const resolved = await resolveSectionAnnotation(view, note);
    if (resolved) {
      if (resolved.reanchoredCfi) {
        await view.goTo(resolved.reanchoredCfi, options);
        if (note.type === 'annotation' && !note.deletedAt && note.style) {
          await redrawNoteAtCfi(view, note, note.cfi, resolved.reanchoredCfi);
        }
        if (!resolved.ambiguous) {
          onReanchored?.(note.id, resolved.reanchoredCfi);
        }
      }
      return;
    }
  }
}
