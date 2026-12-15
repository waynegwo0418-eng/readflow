import { StatisticsDb } from '@/services/statistics/statisticsDb';
import type { PageSpeed, PageStatEvent, StatBook } from '@/types/statistics';
import type { AppService } from '@/types/system';
import { eventDispatcher } from '@/utils/event';
import type { SyncStrategy } from './engine';
import { ancestorsOf, buildStatsPath } from './layout';
import type { FileSyncProvider } from './provider';

export interface RemoteStatsPayload {
  schemaVersion: 1;
  books: StatBook[];
  events: PageStatEvent[];
  updatedAt: number;
}

export interface MergedStatsResult {
  books: StatBook[];
  events: PageStatEvent[];
  localNeedsUpdate: boolean;
  remoteNeedsUpdate: boolean;
}

export interface SyncStatsResult {
  pulledEvents: number;
  pushedEvents: number;
}

export function parseRemoteStatsPayload(raw: string | null): RemoteStatsPayload | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<RemoteStatsPayload>;
    if (
      parsed?.schemaVersion !== 1 ||
      !Array.isArray(parsed.books) ||
      !Array.isArray(parsed.events)
    ) {
      return null;
    }
    const books: StatBook[] = parsed.books.filter(
      (b): b is StatBook =>
        !!b &&
        typeof b.bookMd5 === 'string' &&
        b.bookMd5.length > 0 &&
        typeof b.title === 'string' &&
        typeof b.authors === 'string',
    );
    const events: PageStatEvent[] = parsed.events.filter(
      (e): e is PageStatEvent =>
        !!e &&
        typeof e.bookMd5 === 'string' &&
        e.bookMd5.length > 0 &&
        Number.isFinite(e.page) &&
        Number.isFinite(e.startTime) &&
        Number.isFinite(e.duration) &&
        e.duration > 0 &&
        Number.isFinite(e.totalPages),
    );
    return {
      schemaVersion: 1,
      books,
      events,
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : 0,
    };
  } catch {
    return null;
  }
}

const mergeSpeedArrays = (a?: PageSpeed[], b?: PageSpeed[]): PageSpeed[] | undefined => {
  if (!a?.length && !b?.length) return undefined;
  const map = new Map<string, PageSpeed>();
  for (const s of [...(a ?? []), ...(b ?? [])]) {
    if (
      typeof s.lang !== 'string' ||
      (s.unit !== 'words' && s.unit !== 'characters') ||
      !(s.count > 0) ||
      !(s.durationMs > 0) ||
      !(s.startTimeMs > 0)
    ) {
      continue;
    }
    const key = `${s.startTimeMs}:${s.unit}:${s.lang}`;
    const prev = map.get(key);
    if (!prev || s.durationMs > prev.durationMs) {
      map.set(key, s);
    }
  }
  const merged = [...map.values()];
  return merged.length > 0 ? merged : undefined;
};

const pickBetterBook = (a: StatBook, b: StatBook): StatBook => {
  const aRealTitle = a.title && a.title !== a.bookMd5;
  const bRealTitle = b.title && b.title !== b.bookMd5;
  const title = aRealTitle ? a.title : bRealTitle ? b.title : a.title || b.title || a.bookMd5;
  const authors = a.authors || b.authors || '';
  const deletedAt =
    a.deletedAt !== undefined || b.deletedAt !== undefined
      ? Math.max(a.deletedAt ?? 0, b.deletedAt ?? 0)
      : undefined;
  return {
    bookMd5: a.bookMd5,
    title,
    authors,
    ...(deletedAt !== undefined ? { deletedAt } : {}),
  };
};

const eventKey = (e: PageStatEvent): string => `${e.bookMd5}:${e.page}:${e.startTime}`;

const speedsEqual = (a?: PageSpeed[], b?: PageSpeed[]): boolean => {
  const listA = a ?? [];
  const listB = b ?? [];
  if (listA.length !== listB.length) return false;
  for (let i = 0; i < listA.length; i++) {
    const sa = listA[i]!;
    const sb = listB[i]!;
    if (
      sa.startTimeMs !== sb.startTimeMs ||
      sa.unit !== sb.unit ||
      sa.count !== sb.count ||
      sa.durationMs !== sb.durationMs ||
      sa.lang !== sb.lang
    ) {
      return false;
    }
  }
  return true;
};

const eventsEqual = (a: PageStatEvent, b: PageStatEvent): boolean =>
  a.duration === b.duration && a.totalPages === b.totalPages && speedsEqual(a.speed, b.speed);

const booksEqual = (a: StatBook, b: StatBook): boolean =>
  a.title === b.title && a.authors === b.authors && a.deletedAt === b.deletedAt;

/**
 * Pure bidirectional event-level merge between local and remote statistics snapshots.
 * Keeps max duration per `(bookMd5, page, startTime)` so neither side ever loses reading time.
 */
export function mergeStatsPayloads(
  local: { books: StatBook[]; events: PageStatEvent[] },
  remote: { books: StatBook[]; events: PageStatEvent[] },
): MergedStatsResult {
  const localBookMap = new Map(local.books.map((b) => [b.bookMd5, b]));
  const remoteBookMap = new Map(remote.books.map((b) => [b.bookMd5, b]));
  const mergedBookMap = new Map<string, StatBook>();

  for (const book of [...local.books, ...remote.books]) {
    const prev = mergedBookMap.get(book.bookMd5);
    mergedBookMap.set(book.bookMd5, prev ? pickBetterBook(prev, book) : book);
  }

  const isTombstonedEvent = (ev: PageStatEvent): boolean => {
    const deletedAt = mergedBookMap.get(ev.bookMd5)?.deletedAt;
    return deletedAt !== undefined && ev.startTime < deletedAt;
  };

  const localEventMap = new Map(local.events.map((e) => [eventKey(e), e]));
  const remoteEventMap = new Map(remote.events.map((e) => [eventKey(e), e]));
  const mergedEventMap = new Map<string, PageStatEvent>();

  for (const ev of [...local.events, ...remote.events]) {
    if (isTombstonedEvent(ev)) continue;
    const key = eventKey(ev);
    const prev = mergedEventMap.get(key);
    if (!prev) {
      mergedEventMap.set(key, {
        ...ev,
        speed: mergeSpeedArrays(ev.speed, undefined),
      });
    } else {
      mergedEventMap.set(key, {
        bookMd5: ev.bookMd5,
        page: ev.page,
        startTime: ev.startTime,
        duration: Math.max(prev.duration, ev.duration),
        totalPages: ev.totalPages > 0 ? ev.totalPages : prev.totalPages,
        speed: mergeSpeedArrays(prev.speed, ev.speed),
      });
    }
  }

  let localNeedsUpdate = false;
  let remoteNeedsUpdate = false;

  for (const [md5, mergedBook] of mergedBookMap) {
    const lb = localBookMap.get(md5);
    const rb = remoteBookMap.get(md5);
    if (!lb || !booksEqual(lb, mergedBook)) localNeedsUpdate = true;
    if (!rb || !booksEqual(rb, mergedBook)) remoteNeedsUpdate = true;
  }

  for (const ev of local.events) {
    if (!mergedEventMap.has(eventKey(ev))) localNeedsUpdate = true;
  }
  for (const ev of remote.events) {
    if (!mergedEventMap.has(eventKey(ev))) remoteNeedsUpdate = true;
  }

  for (const [key, mergedEv] of mergedEventMap) {
    const le = localEventMap.get(key);
    const re = remoteEventMap.get(key);
    if (!le || !eventsEqual(le, mergedEv)) localNeedsUpdate = true;
    if (!re || !eventsEqual(re, mergedEv)) remoteNeedsUpdate = true;
  }

  const events = [...mergedEventMap.values()].sort(
    (a, b) => a.startTime - b.startTime || a.bookMd5.localeCompare(b.bookMd5) || a.page - b.page,
  );

  return {
    books: [...mergedBookMap.values()],
    events,
    localNeedsUpdate,
    remoteNeedsUpdate,
  };
}

/**
 * Bidirectional reading statistics sync via file providers (WebDAV, etc.).
 * Stores an additive `stats.json` alongside `library.json` and merges events losslessly.
 */
export async function syncStats(
  appService: AppService,
  provider: FileSyncProvider,
  strategy: SyncStrategy,
): Promise<SyncStatsResult> {
  const db = await StatisticsDb.open(appService);
  const local = await db.getEventsForPush(0);
  const statsPath = buildStatsPath(provider.rootPath);

  const remoteRaw = await provider.readText(statsPath);
  const remote = parseRemoteStatsPayload(remoteRaw);

  if (strategy === 'receive') {
    if (!remote || (remote.books.length === 0 && remote.events.length === 0)) {
      return { pulledEvents: 0, pushedEvents: 0 };
    }
    const merged = mergeStatsPayloads(local, remote);
    if (merged.localNeedsUpdate) {
      await db.applyRemoteEvents(merged.books, merged.events);
      eventDispatcher.dispatch('stats-synced', {});
      return { pulledEvents: remote.events.length, pushedEvents: 0 };
    }
    return { pulledEvents: 0, pushedEvents: 0 };
  }

  if (strategy === 'send') {
    if (local.events.length === 0 && local.books.length === 0) {
      return { pulledEvents: 0, pushedEvents: 0 };
    }
    const merged = remote
      ? mergeStatsPayloads(local, remote)
      : { books: local.books, events: local.events };
    await provider.ensureDir(ancestorsOf(statsPath));
    await provider.writeText(
      statsPath,
      JSON.stringify({
        schemaVersion: 1,
        books: merged.books,
        events: merged.events,
        updatedAt: Date.now(),
      } satisfies RemoteStatsPayload),
      'application/json',
    );
    return { pulledEvents: 0, pushedEvents: merged.events.length };
  }

  const remoteData = remote ?? { books: [], events: [] };
  const merged = mergeStatsPayloads(local, remoteData);
  let pulledEvents = 0;
  let pushedEvents = 0;

  if (remote && (remote.books.length > 0 || remote.events.length > 0) && merged.localNeedsUpdate) {
    await db.applyRemoteEvents(merged.books, merged.events);
    pulledEvents = remote.events.length;
    eventDispatcher.dispatch('stats-synced', {});
  }

  if (merged.remoteNeedsUpdate && (merged.events.length > 0 || merged.books.length > 0)) {
    await provider.ensureDir(ancestorsOf(statsPath));
    await provider.writeText(
      statsPath,
      JSON.stringify({
        schemaVersion: 1,
        books: merged.books,
        events: merged.events,
        updatedAt: Date.now(),
      } satisfies RemoteStatsPayload),
      'application/json',
    );
    pushedEvents = merged.events.length;
  }

  return { pulledEvents, pushedEvents };
}
