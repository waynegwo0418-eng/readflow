import type { BookConfig, BookNote } from '@/types/book';
import type { SystemSettings } from '@/types/settings';
import type { EnvConfigType } from '@/services/environment';
import type { FoliateView } from '@/types/view';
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

/**
 * Find the first DOM Range matching `text` across contiguous or reflow-split
 * text nodes (e.g. `<span class="rf-sent"><span class="rf-chunk">`), ignoring
 * ruby `<rt>/<rp>`, `<script>`, `<style>`, and `[cfi-inert]`.
 */
export function findTextRangeAcrossNodes(doc: Document, text: string): Range | null {
  const root = doc.body ?? doc.documentElement;
  if (!root || !text) return null;

  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => {
      let p: Node | null = node.parentNode;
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
            return NodeFilter.FILTER_REJECT;
          }
        }
        p = p.parentNode;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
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

  if (segments.length === 0) return null;
  const fullText = parts.join('');

  let matchStart = fullText.indexOf(text);
  let matchEnd = matchStart !== -1 ? matchStart + text.length : -1;

  if (matchStart === -1) {
    const trimmed = text.trim();
    if (trimmed) {
      matchStart = fullText.indexOf(trimmed);
      if (matchStart !== -1) {
        matchEnd = matchStart + trimmed.length;
      }
    }
  }

  if (matchStart === -1) {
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
      const normIdx = normalized.indexOf(needle);
      if (normIdx !== -1 && rawMap.length > normIdx + needle.length - 1) {
        matchStart = rawMap[normIdx]!;
        matchEnd = rawMap[normIdx + needle.length - 1]! + 1;
      }
    }
  }

  // Pass 3: whitespace-agnostic match (handles source XHTML newlines/indentation between inline spans)
  if (matchStart === -1) {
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
      const compactIdx = compact.indexOf(compactNeedle);
      if (compactIdx !== -1 && rawMap.length > compactIdx + compactNeedle.length - 1) {
        matchStart = rawMap[compactIdx]!;
        matchEnd = rawMap[compactIdx + compactNeedle.length - 1]! + 1;
      }
    }
  }

  if (matchStart === -1 || matchEnd <= matchStart) return null;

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
}

function isRangeMatchingQuote(range: unknown, expectedText: string | undefined): range is Range {
  if (!range || typeof (range as Range).collapsed !== 'boolean') return false;
  const r = range as Range;
  if (r.collapsed) return false;

  const expected = normalizeQuote(expectedText);
  if (expected.length < 2) return true;

  const actual = normalizeQuote(r.toString());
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
): Promise<{ range: Range; doc: Document; index: number; reanchoredCfi?: string } | null> {
  const cfi = note.value || note.cfi;
  if (!cfi) return null;

  const sectionIndex = getIndexFromCfi(cfi);
  if (sectionIndex === null || sectionIndex === undefined || sectionIndex < 0) return null;

  const content = view.renderer?.getContents?.().find((c) => c.index === sectionIndex);
  const doc = content?.doc;
  if (!doc) return null;

  try {
    const resolved = await view.resolveNavigation(cfi);
    const rawRange =
      typeof resolved?.anchor === 'function' ? resolved.anchor(doc) : resolved?.anchor;
    if (isRangeMatchingQuote(rawRange, note.text)) {
      return { range: rawRange, doc, index: sectionIndex };
    }
  } catch {
    // Fall through to text-quote re-anchoring below.
  }

  if (!note.text) return null;
  const fallbackRange = findTextRangeAcrossNodes(doc, note.text);
  if (!fallbackRange) return null;

  const reanchoredCfi = view.getCFI?.(sectionIndex, fallbackRange);
  return {
    range: fallbackRange,
    doc,
    index: sectionIndex,
    ...(reanchoredCfi && reanchoredCfi !== note.cfi ? { reanchoredCfi } : {}),
  };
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
      if (note.cfi && note.cfi !== resolved.reanchoredCfi) {
        try {
          await view.addAnnotation({ ...normalized, cfi: note.cfi, value: note.cfi }, true);
        } catch {
          // Ignore stale overlay cleanup failures.
        }
      }
      trackDrawnAnnotationKey(view, note.id, resolved.reanchoredCfi);
      await view.addAnnotation({
        ...normalized,
        cfi: resolved.reanchoredCfi,
        value: resolved.reanchoredCfi,
      });
      onReanchored?.(note.id, resolved.reanchoredCfi);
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

export async function goToBookNoteWithFallback(
  view: FoliateView | null | undefined,
  note: BookNote,
  options?: { focus?: boolean; step?: 'search' | 'booknotes' | 'slider' },
  onReanchored?: (noteId: string, newCfi: string) => void,
): Promise<void> {
  if (!view || !note.cfi) return;

  await view.goTo(note.cfi, options);

  // Give foliate-js a tick if navigation just loaded the section.
  for (let attempt = 0; attempt < 2; attempt++) {
    const resolved = await resolveSectionAnnotation(view, note);
    if (resolved) {
      if (resolved.reanchoredCfi) {
        await view.goTo(resolved.reanchoredCfi, options);
        if (note.type === 'annotation' && !note.deletedAt && note.style) {
          await view.addAnnotation({
            ...note,
            cfi: resolved.reanchoredCfi,
            value: resolved.reanchoredCfi,
          });
        }
        onReanchored?.(note.id, resolved.reanchoredCfi);
      }
      return;
    }
    await new Promise((r) => setTimeout(r, 80));
  }
}
