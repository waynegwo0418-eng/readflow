import { useCallback, useEffect, useState } from 'react';
import { useEnv } from '@/context/EnvContext';
import { eventDispatcher } from '@/utils/event';
import { useSettingsStore } from '@/store/settingsStore';
import type { Book } from '@/types/book';
import type { BookStats } from '@/types/statistics';
import { StatisticsDb } from '@/services/statistics/statisticsDb';
import { getDailySeconds, getStreaks, toDateKey } from '@/services/statistics/readingStats';
import {
  nameSpeedLanguages,
  type BookReadingSpeed,
  type ReadingSpeedQuarter,
} from '@/services/statistics/readingSpeedStats';
import { guessSpeedLanguage } from '@/services/statistics/readingSpeed';
import {
  mergePageEventsToSessions,
  type JournalSession,
} from '@/services/statistics/readingJournal';
import {
  loadAllReadingMemories,
  invalidateReadingMemoryCache,
  type ReadingMemoryItem,
} from '@/services/statistics/readingMemory';
import { getLocale } from '@/utils/misc';

export interface LibraryStatsSnapshot {
  db: StatisticsDb;
  daily: Map<string, number>;
  totals: { seconds: number; books: number; pages: number };
  bookStats: BookStats[];
  speedQuarters: ReadingSpeedQuarter[];
  bookSpeeds: BookReadingSpeed[];
  streaks: { current: number; longest: number };
}

interface StatsCacheEntry {
  signature: string;
  stats: LibraryStatsSnapshot;
  sessions: JournalSession[];
  hasSessions: boolean;
}

const QUICK_SNAPSHOT_KEY = 'rf_stats_quick_snapshot_v1';

interface QuickSnapshot {
  daily: Array<[string, number]>;
  streaks: { current: number; longest: number };
}

const readQuickSnapshot = (): {
  daily: Map<string, number>;
  streaks: { current: number; longest: number };
} | null => {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(QUICK_SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as QuickSnapshot;
    if (!parsed || !Array.isArray(parsed.daily) || !parsed.streaks) return null;
    return {
      daily: new Map(parsed.daily),
      streaks: parsed.streaks,
    };
  } catch {
    return null;
  }
};

const writeQuickSnapshot = (
  daily: Map<string, number>,
  streaks: { current: number; longest: number },
) => {
  if (typeof window === 'undefined') return;
  try {
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - 21);
    const cutoffKey = toDateKey(cutoff);
    const recent = [...daily.entries()].filter(([k, sec]) => k >= cutoffKey && sec > 0);
    window.localStorage.setItem(QUICK_SNAPSHOT_KEY, JSON.stringify({ daily: recent, streaks }));
  } catch {
    // Ignore storage quota issues.
  }
};

let statsCache: StatsCacheEntry | null = null;

const computeStatsSignature = (books: Book[], refreshTick: number): string => {
  let count = 0;
  let maxUpdated = 0;
  for (const b of books) {
    if (b.deletedAt) continue;
    count += 1;
    if (b.updatedAt > maxUpdated) maxUpdated = b.updatedAt;
  }
  return `${count}:${maxUpdated}:${refreshTick}`;
};

const scheduleIdleWork = (fn: () => void): (() => void) => {
  if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
    const id = window.requestIdleCallback(fn, { timeout: 140 });
    return () => window.cancelIdleCallback(id);
  }
  const timer = setTimeout(fn, 32);
  return () => clearTimeout(timer);
};

export function useLibraryStatsAndMemories(
  libraryBooks: Book[],
  active = true,
  options?: { includeSessions?: boolean },
) {
  const { appService } = useEnv();
  const includeSessions = options?.includeSessions ?? true;

  const [stats, setStats] = useState<LibraryStatsSnapshot | null>(() => {
    if (statsCache?.stats) return statsCache.stats;
    return null;
  });
  const [quickSummary] = useState(() => readQuickSnapshot());
  const [sessions, setSessions] = useState<JournalSession[]>(() => statsCache?.sessions ?? []);
  const [memories, setMemories] = useState<ReadingMemoryItem[]>([]);
  const [loadingStats, setLoadingStats] = useState(false);
  const [loadingMemories, setLoadingMemories] = useState(false);
  const [statsFailed, setStatsFailed] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);

  const refresh = useCallback(() => {
    statsCache = null;
    invalidateReadingMemoryCache();
    setRefreshTick((t) => t + 1);
  }, []);

  useEffect(() => {
    const onStatsSynced = () => refresh();
    eventDispatcher.on('stats-synced', onStatsSynced);
    return () => {
      eventDispatcher.off('stats-synced', onStatsSynced);
    };
  }, [refresh]);

  useEffect(() => {
    if (!appService || !active) return;
    const signature = computeStatsSignature(libraryBooks, refreshTick);
    if (
      statsCache &&
      statsCache.signature === signature &&
      (!includeSessions || statsCache.hasSessions)
    ) {
      setStats(statsCache.stats);
      setSessions(statsCache.sessions);
      setStatsFailed(false);
      setLoadingStats(false);
      return;
    }

    let cancelled = false;
    setLoadingStats(true);

    const loadStats = async () => {
      try {
        const db = await StatisticsDb.open(appService);
        const nowSec = Math.floor(Date.now() / 1000) + 86400;
        const [quarters, totals, bookStats, speedQuarters, bookSpeeds, rawEvents] =
          await Promise.all([
            db.getQuarterHourDurations(),
            db.getReadingTotals(),
            db.getBookStats(),
            db.getReadingSpeedQuarters(),
            db.getBookReadingSpeeds(),
            includeSessions ? db.getPageEventsInRange(0, nowSec) : Promise.resolve(null),
          ]);

        if (cancelled) return;

        const unnamed = speedQuarters.some((s) => !s.lang) || bookSpeeds.some((s) => !s.lang);
        const languages = new Map(libraryBooks.map((b) => [b.hash, b.primaryLanguage]));
        const named = unnamed
          ? nameSpeedLanguages(speedQuarters, bookSpeeds, (md5, unit) =>
              guessSpeedLanguage(unit, languages.get(md5), getLocale()),
            )
          : { speedQuarters, bookSpeeds };

        const daily = getDailySeconds(quarters);
        const streaks = getStreaks(daily);
        writeQuickSnapshot(daily, streaks);

        const mergedSessions = rawEvents
          ? mergePageEventsToSessions(rawEvents)
          : (statsCache?.sessions ?? []);

        const snapshot: LibraryStatsSnapshot = {
          db,
          daily,
          totals,
          bookStats,
          speedQuarters: named.speedQuarters,
          bookSpeeds: named.bookSpeeds,
          streaks,
        };

        statsCache = {
          signature,
          stats: snapshot,
          sessions: mergedSessions,
          hasSessions: rawEvents !== null || !!statsCache?.hasSessions,
        };
        if (!cancelled) {
          setStats(snapshot);
          if (rawEvents !== null) setSessions(mergedSessions);
          setStatsFailed(false);
        }
      } catch (err) {
        console.warn('Failed to load library reading stats:', err);
        if (!cancelled) setStatsFailed(true);
      } finally {
        if (!cancelled) setLoadingStats(false);
      }
    };

    const cancelIdle = scheduleIdleWork(() => {
      if (!cancelled) void loadStats();
    });
    return () => {
      cancelled = true;
      cancelIdle();
    };
  }, [appService, active, libraryBooks, refreshTick, includeSessions]);

  useEffect(() => {
    if (!appService || !active) return;
    let cancelled = false;
    setLoadingMemories(true);

    const cancelIdle = scheduleIdleWork(() => {
      if (cancelled) return;
      const currentSettings = useSettingsStore.getState().settings;
      void loadAllReadingMemories(appService, libraryBooks, currentSettings)
        .then((items) => {
          if (!cancelled) setMemories(items);
        })
        .catch((err) => {
          console.warn('Failed to load reading memories:', err);
        })
        .finally(() => {
          if (!cancelled) setLoadingMemories(false);
        });
    });

    return () => {
      cancelled = true;
      cancelIdle();
    };
  }, [appService, active, libraryBooks, refreshTick]);

  return {
    stats,
    quickSummary,
    sessions,
    memories,
    loadingStats,
    loadingMemories,
    statsFailed,
    refresh,
  };
}
