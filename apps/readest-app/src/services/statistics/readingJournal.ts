import type { Book, BookNote, BookNoteType } from '@/types/book';
import type { BookStats } from '@/types/statistics';
import { toDateKey } from './readingStats';

export interface JournalRawPageEvent {
  bookMd5: string;
  title: string;
  authors: string;
  page: number;
  startTime: number; // Unix seconds
  duration: number; // seconds
  totalPages: number;
}

export interface JournalSession {
  id: string;
  kind: 'session';
  bookMd5: string;
  title: string;
  authors: string;
  startedAtMs: number;
  endedAtMs: number;
  durationSec: number;
  pagesRead: number;
  startPage: number;
  endPage: number;
  totalPages: number;
}

export interface JournalMilestone {
  id: string;
  kind: 'finished' | 'added';
  bookMd5: string;
  title: string;
  authors: string;
  timestampMs: number;
}

export interface JournalNoteEntry {
  id: string;
  kind: 'note';
  bookMd5: string;
  title: string;
  authors: string;
  timestampMs: number;
  text?: string;
  note?: string;
  cfi: string;
  color?: string;
  noteType: BookNoteType;
}

export type JournalEntry = JournalSession | JournalMilestone | JournalNoteEntry;

export type JournalFilterKind = 'all' | 'session' | 'milestone' | 'note';

export interface JournalDayGroup {
  dateKey: string;
  date: Date;
  totalReadSec: number;
  entries: JournalEntry[];
}

export interface JournalNoteSource {
  book: Book;
  note: BookNote;
}

export interface PeriodInsightsSummary {
  totalSeconds: number;
  readingDays: number;
  totalDays: number;
  dailyAverageSeconds: number;
  activeDailyAverageSeconds: number;
  weekdayAverageSeconds: number;
  weekendAverageSeconds: number;
  goalMetDays: number;
  activeBooksCount: number;
  finishedBooksInRangeCount: number;
  notesInRangeCount: number;
  topBooks: Array<{
    bookMd5: string;
    title: string;
    authors: string;
    seconds: number;
    pages: number;
    lastRead: number;
  }>;
}

const getLocalDayStartKey = (ms: number): string => toDateKey(new Date(ms));

const getEntryTimestampMs = (entry: JournalEntry): number =>
  entry.kind === 'session' ? entry.startedAtMs : entry.timestampMs;

/**
 * Merges consecutive per-page reading events for the same book within the same local day
 * when the pause between events does not exceed `maxGapSec` (default 5 minutes).
 * Tracks open sessions per-book so split-view / multi-window reading does not fragment sessions.
 */
export function mergePageEventsToSessions(
  events: JournalRawPageEvent[],
  maxGapSec = 300,
): JournalSession[] {
  if (!events.length) return [];

  const sorted = [...events]
    .filter((e) => e.duration > 0 && e.startTime > 0)
    .sort((a, b) => a.startTime - b.startTime || a.page - b.page);

  const sessions: JournalSession[] = [];
  const openByBook = new Map<
    string,
    { session: JournalSession; dayKey: string; pageSet: Set<number> }
  >();

  const flushBook = (bookMd5: string) => {
    const open = openByBook.get(bookMd5);
    if (!open) return;
    open.session.pagesRead = Math.max(1, open.pageSet.size);
    sessions.push(open.session);
    openByBook.delete(bookMd5);
  };

  for (const ev of sorted) {
    const startMs = ev.startTime * 1000;
    const endMs = (ev.startTime + ev.duration) * 1000;
    const dayKey = getLocalDayStartKey(startMs);

    const open = openByBook.get(ev.bookMd5);
    const canMerge =
      open !== undefined &&
      open.dayKey === dayKey &&
      startMs - open.session.endedAtMs <= maxGapSec * 1000 &&
      startMs - open.session.endedAtMs >= -5000;

    if (canMerge && open) {
      open.session.endedAtMs = Math.max(open.session.endedAtMs, endMs);
      open.session.durationSec += ev.duration;
      open.session.endPage = ev.page;
      if (ev.totalPages > 0) open.session.totalPages = ev.totalPages;
      open.pageSet.add(ev.page);
    } else {
      flushBook(ev.bookMd5);
      const pageSet = new Set<number>([ev.page]);
      openByBook.set(ev.bookMd5, {
        dayKey,
        pageSet,
        session: {
          id: `session:${ev.bookMd5}:${ev.startTime}`,
          kind: 'session',
          bookMd5: ev.bookMd5,
          title: ev.title,
          authors: ev.authors,
          startedAtMs: startMs,
          endedAtMs: endMs,
          durationSec: ev.duration,
          pagesRead: 1,
          startPage: ev.page,
          endPage: ev.page,
          totalPages: ev.totalPages,
        },
      });
    }
  }
  for (const bookMd5 of [...openByBook.keys()]) {
    flushBook(bookMd5);
  }

  return sessions.sort((a, b) => b.endedAtMs - a.endedAtMs);
}

/**
 * Builds the chronological reading journal timeline grouped by local day (newest first).
 */
export function buildJournalTimeline(params: {
  sessions: JournalSession[];
  books: Book[];
  notes: JournalNoteSource[];
  filterKind?: JournalFilterKind;
}): JournalDayGroup[] {
  const { sessions, books, notes, filterKind = 'all' } = params;
  const bookByHash = new Map(books.filter((b) => !b.deletedAt).map((b) => [b.hash, b]));

  const entries: JournalEntry[] = [];

  if (filterKind === 'all' || filterKind === 'session') {
    for (const s of sessions) {
      const book = bookByHash.get(s.bookMd5);
      entries.push({
        ...s,
        title: book?.title || s.title || s.bookMd5,
        authors: book?.author || s.authors || '',
      });
    }
  }

  if (filterKind === 'all' || filterKind === 'milestone') {
    for (const book of books) {
      if (book.deletedAt) continue;
      if (book.readingStatus === 'finished') {
        const ts = book.readingStatusUpdatedAt || book.updatedAt || book.createdAt;
        if (ts > 0) {
          entries.push({
            id: `finished:${book.hash}:${ts}`,
            kind: 'finished',
            bookMd5: book.hash,
            title: book.title,
            authors: book.author || '',
            timestampMs: ts,
          });
        }
      }
      if (book.createdAt > 0) {
        entries.push({
          id: `added:${book.hash}:${book.createdAt}`,
          kind: 'added',
          bookMd5: book.hash,
          title: book.title,
          authors: book.author || '',
          timestampMs: book.createdAt,
        });
      }
    }
  }

  if (filterKind === 'all' || filterKind === 'note') {
    for (const { book, note } of notes) {
      if (note.deletedAt || book.deletedAt) continue;
      if (!note.text?.trim() && !note.note?.trim()) continue;
      const ts = note.createdAt || note.updatedAt;
      if (ts <= 0) continue;
      entries.push({
        id: `note:${book.hash}:${note.id}`,
        kind: 'note',
        bookMd5: book.hash,
        title: book.title,
        authors: book.author || '',
        timestampMs: ts,
        text: note.text,
        note: note.note,
        cfi: note.cfi,
        color: note.color,
        noteType: note.type,
      });
    }
  }

  entries.sort((a, b) => getEntryTimestampMs(b) - getEntryTimestampMs(a));

  const dayMap = new Map<string, JournalDayGroup>();
  for (const entry of entries) {
    const ts = getEntryTimestampMs(entry);
    const key = toDateKey(new Date(ts));
    let group = dayMap.get(key);
    if (!group) {
      group = {
        dateKey: key,
        date: new Date(`${key}T00:00:00`),
        totalReadSec: 0,
        entries: [],
      };
      dayMap.set(key, group);
    }
    if (entry.kind === 'session') {
      group.totalReadSec += entry.durationSec;
    }
    group.entries.push(entry);
  }

  return [...dayMap.values()].sort((a, b) => b.dateKey.localeCompare(a.dateKey));
}

/**
 * Computes Lumi-style period insights (daily avg, weekday vs weekend avg, goal-met days, top books).
 */
export function computePeriodInsights(params: {
  daily: Map<string, number>;
  sessions?: JournalSession[];
  books: Book[];
  bookStats?: BookStats[];
  notes?: JournalNoteSource[];
  rangeStart: Date | null;
  rangeEnd: Date;
  dailyGoalMinutes: number;
}): PeriodInsightsSummary {
  const {
    daily,
    sessions = [],
    books,
    bookStats = [],
    notes = [],
    rangeStart,
    rangeEnd,
    dailyGoalMinutes,
  } = params;

  const endKey = toDateKey(rangeEnd);
  const startKey = rangeStart ? toDateKey(rangeStart) : null;
  const goalSeconds = dailyGoalMinutes > 0 ? dailyGoalMinutes * 60 : Number.POSITIVE_INFINITY;

  let totalSeconds = 0;
  let readingDays = 0;
  let goalMetDays = 0;
  let weekdaySeconds = 0;
  let weekdayActiveDays = 0;
  let weekendSeconds = 0;
  let weekendActiveDays = 0;

  for (const [key, sec] of daily) {
    if (sec <= 0) continue;
    if (startKey && key < startKey) continue;
    if (key > endKey) continue;

    totalSeconds += sec;
    readingDays += 1;
    if (sec >= goalSeconds) goalMetDays += 1;

    const dow = new Date(`${key}T00:00:00`).getDay();
    if (dow === 0 || dow === 6) {
      weekendSeconds += sec;
      weekendActiveDays += 1;
    } else {
      weekdaySeconds += sec;
      weekdayActiveDays += 1;
    }
  }

  let totalDays = Math.max(1, readingDays);
  if (rangeStart) {
    const startMidnight = new Date(
      rangeStart.getFullYear(),
      rangeStart.getMonth(),
      rangeStart.getDate(),
    ).getTime();
    const endMidnight = new Date(
      rangeEnd.getFullYear(),
      rangeEnd.getMonth(),
      rangeEnd.getDate(),
    ).getTime();
    totalDays = Math.max(1, Math.round((endMidnight - startMidnight) / 86400000) + 1);
  } else if (daily.size > 0) {
    const keys = [...daily.keys()].filter((k) => (daily.get(k) ?? 0) > 0 && k <= endKey).sort();
    if (keys.length > 0) {
      const firstDate = new Date(`${keys[0]}T00:00:00`).getTime();
      const endMidnight = new Date(
        rangeEnd.getFullYear(),
        rangeEnd.getMonth(),
        rangeEnd.getDate(),
      ).getTime();
      totalDays = Math.max(1, Math.round((endMidnight - firstDate) / 86400000) + 1);
    }
  }

  const bookMap = new Map(books.filter((b) => !b.deletedAt).map((b) => [b.hash, b]));

  let topBooks: PeriodInsightsSummary['topBooks'] = [];
  if (rangeStart) {
    if (sessions.length > 0) {
      const startMs = new Date(
        rangeStart.getFullYear(),
        rangeStart.getMonth(),
        rangeStart.getDate(),
      ).getTime();
      const endMs = new Date(
        rangeEnd.getFullYear(),
        rangeEnd.getMonth(),
        rangeEnd.getDate() + 1,
      ).getTime();

      const perBook = new Map<
        string,
        {
          bookMd5: string;
          title: string;
          authors: string;
          seconds: number;
          pages: number;
          lastRead: number;
        }
      >();
      for (const s of sessions) {
        if (s.endedAtMs < startMs || s.startedAtMs >= endMs) continue;
        const meta = bookMap.get(s.bookMd5);
        const prev = perBook.get(s.bookMd5) ?? {
          bookMd5: s.bookMd5,
          title: meta?.title || s.title || s.bookMd5,
          authors: meta?.author || s.authors || '',
          seconds: 0,
          pages: 0,
          lastRead: 0,
        };
        prev.seconds += s.durationSec;
        prev.pages += s.pagesRead;
        prev.lastRead = Math.max(prev.lastRead, Math.floor(s.endedAtMs / 1000));
        perBook.set(s.bookMd5, prev);
      }
      topBooks = [...perBook.values()].sort((a, b) => b.seconds - a.seconds);
    }
  } else {
    topBooks = [...bookStats]
      .filter((b) => b.seconds > 0)
      .map((b) => {
        const meta = bookMap.get(b.md5);
        return {
          bookMd5: b.md5,
          title: meta?.title || b.title || b.md5,
          authors: meta?.author || b.authors || '',
          seconds: b.seconds,
          pages: b.pages,
          lastRead: b.lastRead,
        };
      })
      .sort((a, b) => b.seconds - a.seconds);
  }

  const startMsBound = rangeStart
    ? new Date(rangeStart.getFullYear(), rangeStart.getMonth(), rangeStart.getDate()).getTime()
    : 0;
  const endMsBound = new Date(
    rangeEnd.getFullYear(),
    rangeEnd.getMonth(),
    rangeEnd.getDate() + 1,
  ).getTime();

  const finishedBooksInRangeCount = books.filter((b) => {
    if (b.deletedAt || b.readingStatus !== 'finished') return false;
    if (!rangeStart) return true;
    const ts = b.readingStatusUpdatedAt || b.updatedAt || b.createdAt;
    return ts >= startMsBound && ts < endMsBound;
  }).length;

  const notesInRangeCount = notes.filter(({ book, note }) => {
    if (book.deletedAt || note.deletedAt) return false;
    if (!note.text?.trim() && !note.note?.trim()) return false;
    if (!rangeStart) return true;
    const ts = note.createdAt || note.updatedAt;
    return ts >= startMsBound && ts < endMsBound;
  }).length;

  return {
    totalSeconds,
    readingDays,
    totalDays,
    dailyAverageSeconds: readingDays > 0 ? Math.round(totalSeconds / totalDays) : 0,
    activeDailyAverageSeconds: readingDays > 0 ? Math.round(totalSeconds / readingDays) : 0,
    weekdayAverageSeconds:
      weekdayActiveDays > 0 ? Math.round(weekdaySeconds / weekdayActiveDays) : 0,
    weekendAverageSeconds:
      weekendActiveDays > 0 ? Math.round(weekendSeconds / weekendActiveDays) : 0,
    goalMetDays,
    activeBooksCount: topBooks.length,
    finishedBooksInRangeCount,
    notesInRangeCount,
    topBooks,
  };
}
