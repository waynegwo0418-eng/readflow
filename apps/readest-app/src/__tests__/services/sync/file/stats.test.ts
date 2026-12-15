import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FileSyncProvider } from '@/services/sync/file/provider';
import { buildStatsPath } from '@/services/sync/file/layout';
import {
  mergeStatsPayloads,
  parseRemoteStatsPayload,
  syncStats,
  type RemoteStatsPayload,
} from '@/services/sync/file/stats';
import type { PageStatEvent, StatBook } from '@/types/statistics';
import type { AppService } from '@/types/system';

const mockDb = vi.hoisted(() => ({
  getEventsForPush: vi.fn(),
  applyRemoteEvents: vi.fn(),
}));

const mockDispatch = vi.hoisted(() => vi.fn());

vi.mock('@/services/statistics/statisticsDb', () => ({
  StatisticsDb: {
    open: vi.fn(async () => mockDb),
  },
}));

vi.mock('@/utils/event', () => ({
  eventDispatcher: {
    dispatch: mockDispatch,
  },
}));

const makeBook = (md5: string, title: string, authors = 'Author'): StatBook => ({
  bookMd5: md5,
  title,
  authors,
});

const makeEvent = (
  bookMd5: string,
  page: number,
  startTime: number,
  duration: number,
): PageStatEvent => ({
  bookMd5,
  page,
  startTime,
  duration,
  totalPages: 100,
});

const createMemoryProvider = (initial: Record<string, string> = {}): FileSyncProvider => {
  const files = new Map<string, string>(Object.entries(initial));
  return {
    rootPath: '/ReadFlow',
    readText: vi.fn(async (path: string) => files.get(path) ?? null),
    readBinary: vi.fn(async () => null),
    head: vi.fn(async () => null),
    list: vi.fn(async () => []),
    writeText: vi.fn(async (path: string, body: string) => {
      files.set(path, body);
    }),
    writeBinary: vi.fn(async () => {}),
    ensureDir: vi.fn(async () => {}),
    deleteDir: vi.fn(async () => {}),
  };
};

describe('file sync stats', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('merges local and remote events keeping max duration and real titles', () => {
    const local = {
      books: [makeBook('b1', 'b1', ''), makeBook('b2', 'PC Book', 'Alice')],
      events: [makeEvent('b1', 1, 1000, 30), makeEvent('b2', 4, 2000, 90)],
    };
    const remote = {
      books: [makeBook('b1', 'Phone Book', 'Bob')],
      events: [makeEvent('b1', 1, 1000, 45), makeEvent('b1', 2, 1100, 60)],
    };

    const merged = mergeStatsPayloads(local, remote);
    expect(merged.localNeedsUpdate).toBe(true);
    expect(merged.remoteNeedsUpdate).toBe(true);
    expect(merged.books.find((b) => b.bookMd5 === 'b1')).toEqual(
      makeBook('b1', 'Phone Book', 'Bob'),
    );
    expect(merged.events).toHaveLength(3);
    expect(merged.events.find((e) => e.startTime === 1000)?.duration).toBe(45);
  });

  it('parses valid payloads and rejects corrupt JSON cleanly', () => {
    expect(parseRemoteStatsPayload('not-json')).toBeNull();
    expect(parseRemoteStatsPayload(JSON.stringify({ schemaVersion: 99 }))).toBeNull();

    const valid: RemoteStatsPayload = {
      schemaVersion: 1,
      books: [makeBook('b1', 'Book 1')],
      events: [makeEvent('b1', 1, 1000, 50)],
      updatedAt: 123,
    };
    const parsed = parseRemoteStatsPayload(JSON.stringify(valid));
    expect(parsed?.events).toHaveLength(1);
    expect(parsed?.books[0]?.title).toBe('Book 1');
  });

  it('pulls remote stats, merges with local, and writes combined stats.json on silent strategy', async () => {
    const provider = createMemoryProvider({
      [buildStatsPath('/ReadFlow')]: JSON.stringify({
        schemaVersion: 1,
        books: [makeBook('b-phone', 'Phone Book')],
        events: [makeEvent('b-phone', 3, 5000, 120)],
        updatedAt: 555,
      } satisfies RemoteStatsPayload),
    });

    mockDb.getEventsForPush.mockResolvedValue({
      books: [makeBook('b-pc', 'PC Book')],
      events: [makeEvent('b-pc', 1, 6000, 90)],
    });

    const result = await syncStats({} as AppService, provider, 'silent');
    expect(result).toEqual({ pulledEvents: 1, pushedEvents: 2 });
    expect(mockDb.applyRemoteEvents).toHaveBeenCalledTimes(1);
    expect(mockDispatch).toHaveBeenCalledWith('stats-synced', {});

    const writtenRaw = await provider.readText(buildStatsPath('/ReadFlow'));
    const written = parseRemoteStatsPayload(writtenRaw);
    expect(written?.events.map((e) => e.bookMd5)).toEqual(['b-phone', 'b-pc']);
  });

  it('prunes deleted books and pre-deletion events when merging stats tombstones', () => {
    const local = {
      books: [{ ...makeBook('b-del', 'Deleted Book'), deletedAt: 5000 }],
      events: [],
    };
    const remote = {
      books: [makeBook('b-del', 'Deleted Book'), makeBook('b-keep', 'Kept Book')],
      events: [
        makeEvent('b-del', 1, 1000, 30),
        makeEvent('b-del', 2, 6000, 45),
        makeEvent('b-keep', 1, 2000, 60),
      ],
    };

    const merged = mergeStatsPayloads(local, remote);
    expect(merged.books.find((b) => b.bookMd5 === 'b-del')?.deletedAt).toBe(5000);
    // Event before deletedAt (1000) is pruned; newer post-delete event (6000) survives
    expect(merged.events.map((e) => [e.bookMd5, e.startTime])).toEqual([
      ['b-keep', 2000],
      ['b-del', 6000],
    ]);
  });

  it('marks payloads as needing update when speed values change with equal array length', () => {
    const local = {
      books: [makeBook('b1', 'Speed Book')],
      events: [
        {
          ...makeEvent('b1', 1, 1000, 60),
          speed: [
            {
              lang: 'zh',
              unit: 'characters' as const,
              count: 300,
              durationMs: 60000,
              startTimeMs: 1000000,
            },
            {
              lang: 'zh',
              unit: 'characters' as const,
              count: 500,
              durationMs: 80000,
              startTimeMs: 1060000,
            },
          ],
        },
      ],
    };
    const remote = {
      books: [makeBook('b1', 'Speed Book')],
      events: [
        {
          ...makeEvent('b1', 1, 1000, 60),
          speed: [
            {
              lang: 'zh',
              unit: 'characters' as const,
              count: 450,
              durationMs: 75000,
              startTimeMs: 1000000,
            },
            {
              lang: 'zh',
              unit: 'characters' as const,
              count: 250,
              durationMs: 50000,
              startTimeMs: 1060000,
            },
          ],
        },
      ],
    };

    const merged = mergeStatsPayloads(local, remote);
    expect(merged.localNeedsUpdate).toBe(true);
    expect(merged.remoteNeedsUpdate).toBe(true);
    expect(merged.events[0]?.speed?.map((s) => s.durationMs)).toEqual([75000, 80000]);
  });
});
