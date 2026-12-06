import type { WeReadHighlight, WeReadStatsPushResult, WeReadStatsRow } from './wereadTypes';

const STATS_QUEUE_KEY = 'readflow_weread_stats_queue_v1';
const NOTES_STORE_KEY = 'readflow_weread_notes_v1';
const PUSH_BATCH_LIMIT = 200;

let lastRevision = 0;
let pushingStats = false;

/**
 * Port of Moon `Note.nextRevision()`: strictly monotonic revision clock across rapid edits.
 */
export function nextNoteRevision(nowSec = Math.floor(Date.now() / 1000)): number {
  lastRevision = Math.max(nowSec, lastRevision + 1);
  return lastRevision;
}

export function loadPendingWeReadStats(): WeReadStatsRow[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STATS_QUEUE_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? (arr as WeReadStatsRow[]) : [];
  } catch {
    return [];
  }
}

export function savePendingWeReadStats(rows: WeReadStatsRow[]): void {
  if (typeof localStorage === 'undefined') return;
  localStorage.setItem(STATS_QUEUE_KEY, JSON.stringify(rows));
}

/**
 * Port of Moon `book/stats.lua` ingestion: discards < 1s accidental page flips.
 */
export function recordWeReadSessionSegment(
  bookId: string,
  chapterIdx: number,
  durationSec: number,
  startTimeSec = Math.floor(Date.now() / 1000),
): WeReadStatsRow | null {
  if (!bookId || durationSec < 1) return null;
  const row: WeReadStatsRow = {
    id: `wr-stat-${bookId}-${startTimeSec}-${Math.random().toString(36).slice(2, 7)}`,
    bookId,
    chapterIdx,
    startTimeSec,
    durationSec: Math.round(durationSec),
    syncStatus: 0,
  };
  const queue = loadPendingWeReadStats();
  queue.push(row);
  savePendingWeReadStats(queue);
  return row;
}

/**
 * Port of Moon `Stats.push()`:
 * - Single in-flight mutex prevents close-book + reconnect race from double-counting WeRead time.
 * - Batches up to 200 unsynced rows.
 * - Marks ONLY explicitly confirmed `syncedIds` as syncStatus=1 (partial-success idempotency).
 */
export async function pushWeReadStats(
  uploader: (batch: WeReadStatsRow[]) => Promise<WeReadStatsPushResult>,
): Promise<{ status: 'busy' | 'empty' | 'done'; confirmed: number }> {
  if (pushingStats) {
    return { status: 'busy', confirmed: 0 };
  }
  const allRows = loadPendingWeReadStats();
  const pending = allRows.filter((r) => r.syncStatus === 0).slice(0, PUSH_BATCH_LIMIT);
  if (pending.length === 0) {
    return { status: 'empty', confirmed: 0 };
  }

  pushingStats = true;
  try {
    const result = await uploader(pending);
    const confirmedSet = new Set(
      result.syncedIds !== undefined ? result.syncedIds : pending.map((r) => r.id),
    );
    const updated = allRows.map((row) =>
      confirmedSet.has(row.id) ? { ...row, syncStatus: 1 as const } : row,
    );
    // Prune already synced rows beyond recent history while keeping any unsynced rows untouched
    const retained = updated.filter((row) => row.syncStatus === 0);
    savePendingWeReadStats(retained);
    return { status: 'done', confirmed: confirmedSet.size };
  } finally {
    pushingStats = false;
  }
}

export function loadLocalWeReadNotes(bookId: string): WeReadHighlight[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(`${NOTES_STORE_KEY}:${bookId}`);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? (arr as WeReadHighlight[]) : [];
  } catch {
    return [];
  }
}

export function saveLocalWeReadNotes(bookId: string, notes: WeReadHighlight[]): void {
  if (typeof localStorage === 'undefined') return;
  localStorage.setItem(`${NOTES_STORE_KEY}:${bookId}`, JSON.stringify(notes));
}

/**
 * Port of Moon `book/note.lua` defensive merge:
 * - Sharded by `chapterIdx` (0 = whole book, >0 = chapter bucket).
 * - Deduplicates by normalized quote text + chapter.
 * - Never wipes local notes on empty/ambiguous remote response unless `authoritative === true`.
 */
export function mergeWeReadNotes(
  localNotes: WeReadHighlight[],
  remoteNotes: WeReadHighlight[],
  authoritative = false,
): WeReadHighlight[] {
  if (remoteNotes.length === 0 && !authoritative) {
    return [...localNotes];
  }

  const byKey = new Map<string, WeReadHighlight>();
  const makeKey = (n: WeReadHighlight) =>
    `${n.chapterIdx}::${n.markText.replace(/\s+/g, ' ').trim()}`;

  for (const loc of localNotes) {
    byKey.set(makeKey(loc), loc);
  }

  const remoteKeys = new Set<string>();
  for (const rem of remoteNotes) {
    const key = makeKey(rem);
    remoteKeys.add(key);
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, { ...rem, synced: true });
    } else if (rem.revision >= existing.revision) {
      byKey.set(key, {
        ...existing,
        ...rem,
        noteContent: rem.noteContent || existing.noteContent,
        synced: true,
      });
    }
  }

  const merged: WeReadHighlight[] = [];
  for (const [key, item] of byKey.entries()) {
    if (authoritative && item.synced && !remoteKeys.has(key)) {
      // Remote confirmed deletion of previously synced highlight
      continue;
    }
    merged.push(item);
  }

  return merged.sort((a, b) => a.chapterIdx - b.chapterIdx || a.revision - b.revision);
}

/**
 * Port of Moon `resetAccountAnnotations`: clears cloud sync metadata without deleting local text.
 */
export function resetWeReadAccountSyncIds(notes: WeReadHighlight[]): WeReadHighlight[] {
  return notes.map((n) => ({
    ...n,
    synced: false,
    remoteBookmarkId: undefined,
  }));
}

/**
 * Port of Moon `localizeAnnotations`: maps a remote WeRead `markText` quote inside
 * a foliate chapter `Document` to a live DOM `Range` for native EPUB CFI resolution.
 */
export function localizeWeReadHighlightToRange(doc: Document, markText: string): Range | null {
  const target = markText.replace(/\s+/g, ' ').trim();
  if (!target) return null;

  const root = doc.body || doc.documentElement;
  if (!root) return null;

  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const textNodes: Array<{ node: Text; start: number; end: number }> = [];
  let flat = '';
  let cur: Node | null;
  while ((cur = walker.nextNode())) {
    const txt = cur as Text;
    if (!txt.data) continue;
    const start = flat.length;
    flat += txt.data;
    textNodes.push({ node: txt, start, end: flat.length });
  }

  let matchStart = flat.indexOf(target);
  let matchEnd = matchStart >= 0 ? matchStart + target.length : -1;

  if (matchStart < 0) {
    // Fallback: whitespace-collapsed index mapping
    const compactChars: Array<{ ch: string; origIdx: number }> = [];
    let lastWasSpace = false;
    for (let i = 0; i < flat.length; i++) {
      const ch = flat[i]!;
      const isWs = /\s/.test(ch);
      if (isWs) {
        if (!lastWasSpace && compactChars.length > 0) {
          compactChars.push({ ch: ' ', origIdx: i });
        }
        lastWasSpace = true;
      } else {
        compactChars.push({ ch, origIdx: i });
        lastWasSpace = false;
      }
    }
    const compactStr = compactChars.map((c) => c.ch).join('');
    const idx = compactStr.indexOf(target);
    if (idx < 0) return null;
    matchStart = compactChars[idx]!.origIdx;
    matchEnd = compactChars[idx + target.length - 1]!.origIdx + 1;
  }

  let startNode: Text | null = null;
  let startOff = 0;
  let endNode: Text | null = null;
  let endOff = 0;

  for (const item of textNodes) {
    if (!startNode && item.end > matchStart) {
      startNode = item.node;
      startOff = Math.max(0, matchStart - item.start);
    }
    if (item.start < matchEnd) {
      endNode = item.node;
      endOff = Math.min(item.node.data.length, matchEnd - item.start);
    }
  }

  if (!startNode || !endNode) return null;
  const range = doc.createRange();
  range.setStart(startNode, startOff);
  range.setEnd(endNode, endOff);
  return range;
}
