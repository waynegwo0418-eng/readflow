import { useCallback, useEffect, useState } from 'react';
import { useEnv } from '@/context/EnvContext';
import { eventDispatcher } from '@/utils/event';
import { useSettingsStore } from '@/store/settingsStore';
import type { Book } from '@/types/book';
import type { BookStats } from '@/types/statistics';
import { StatisticsDb } from '@/services/statistics/statisticsDb';
import { getDailySeconds, getStreaks } from '@/services/statistics/readingStats';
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

export function useLibraryStatsAndMemories(libraryBooks: Book[], active = true) {
  const { appService } = useEnv();
  const { settings } = useSettingsStore();

  const [stats, setStats] = useState<LibraryStatsSnapshot | null>(null);
  const [sessions, setSessions] = useState<JournalSession[]>([]);
  const [memories, setMemories] = useState<ReadingMemoryItem[]>([]);
  const [loadingStats, setLoadingStats] = useState(false);
  const [loadingMemories, setLoadingMemories] = useState(false);
  const [statsFailed, setStatsFailed] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);

  const refresh = useCallback(() => {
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
    let cancelled = false;
    setLoadingStats(true);

    const loadStats = async () => {
      try {
        const db = await StatisticsDb.open(appService);
        const nowSec = Math.floor(Date.now() / 1000) + 86400;
        const oneYearAgoSec = nowSec - 366 * 86400;
        const [quarters, totals, bookStats, speedQuarters, bookSpeeds, rawEvents] =
          await Promise.all([
            db.getQuarterHourDurations(),
            db.getReadingTotals(),
            db.getBookStats(),
            db.getReadingSpeedQuarters(),
            db.getBookReadingSpeeds(),
            db.getPageEventsInRange(oneYearAgoSec, nowSec),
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
        const mergedSessions = mergePageEventsToSessions(rawEvents);

        if (!cancelled) {
          setStats({
            db,
            daily,
            totals,
            bookStats,
            speedQuarters: named.speedQuarters,
            bookSpeeds: named.bookSpeeds,
            streaks,
          });
          setSessions(mergedSessions);
          setStatsFailed(false);
        }
      } catch (err) {
        console.warn('Failed to load library reading stats:', err);
        if (!cancelled) setStatsFailed(true);
      } finally {
        if (!cancelled) setLoadingStats(false);
      }
    };

    void loadStats();
    return () => {
      cancelled = true;
    };
  }, [appService, active, libraryBooks, refreshTick]);

  useEffect(() => {
    if (!appService || !active) return;
    let cancelled = false;
    setLoadingMemories(true);

    void loadAllReadingMemories(appService, libraryBooks, settings)
      .then((items) => {
        if (!cancelled) setMemories(items);
      })
      .catch((err) => {
        console.warn('Failed to load reading memories:', err);
      })
      .finally(() => {
        if (!cancelled) setLoadingMemories(false);
      });

    return () => {
      cancelled = true;
    };
  }, [appService, active, libraryBooks, settings, refreshTick]);

  return {
    stats,
    sessions,
    memories,
    loadingStats,
    loadingMemories,
    statsFailed,
    refresh,
  };
}
