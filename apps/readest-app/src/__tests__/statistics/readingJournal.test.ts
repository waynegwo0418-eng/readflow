import { describe, expect, it } from 'vitest';
import type { Book } from '@/types/book';
import {
  buildJournalTimeline,
  computePeriodInsights,
  mergePageEventsToSessions,
} from '@/services/statistics/readingJournal';

const makeBook = (overrides: Partial<Book>): Book => ({
  hash: 'book-1',
  format: 'EPUB',
  title: 'Test Book',
  author: 'Author',
  createdAt: new Date('2026-12-01T10:00:00').getTime(),
  updatedAt: new Date('2026-12-07T10:00:00').getTime(),
  ...overrides,
});

describe('readingJournal', () => {
  it('merges same-book same-day events within maxGapSec and splits across longer gaps', () => {
    const t0 = Math.floor(new Date('2026-12-07T09:00:00').getTime() / 1000);
    const sessions = mergePageEventsToSessions(
      [
        {
          bookMd5: 'b1',
          title: 'Book One',
          authors: 'A',
          page: 1,
          startTime: t0,
          duration: 60,
          totalPages: 100,
        },
        {
          bookMd5: 'b1',
          title: 'Book One',
          authors: 'A',
          page: 2,
          startTime: t0 + 120,
          duration: 90,
          totalPages: 100,
        },
        {
          bookMd5: 'b1',
          title: 'Book One',
          authors: 'A',
          page: 3,
          startTime: t0 + 1000,
          duration: 45,
          totalPages: 100,
        },
      ],
      300,
    );

    expect(sessions).toHaveLength(2);
    // Sorted newest first
    expect(sessions[0]!.durationSec).toBe(45);
    expect(sessions[1]!.durationSec).toBe(150);
    expect(sessions[1]!.pagesRead).toBe(2);
    expect(sessions[1]!.startPage).toBe(1);
    expect(sessions[1]!.endPage).toBe(2);
  });

  it('splits sessions across local midnight boundary', () => {
    const beforeMidnight = Math.floor(new Date('2026-12-06T23:58:30').getTime() / 1000);
    const afterMidnight = Math.floor(new Date('2026-12-07T00:00:30').getTime() / 1000);
    const sessions = mergePageEventsToSessions([
      {
        bookMd5: 'b1',
        title: 'Book One',
        authors: 'A',
        page: 10,
        startTime: beforeMidnight,
        duration: 40,
        totalPages: 100,
      },
      {
        bookMd5: 'b1',
        title: 'Book One',
        authors: 'A',
        page: 11,
        startTime: afterMidnight,
        duration: 50,
        totalPages: 100,
      },
    ]);
    expect(sessions).toHaveLength(2);
  });

  it('builds chronological day groups combining sessions, milestones, and notes', () => {
    const book = makeBook({
      hash: 'b1',
      title: 'Three Body',
      readingStatus: 'finished',
      readingStatusUpdatedAt: new Date('2026-12-07T18:00:00').getTime(),
      createdAt: new Date('2026-12-06T08:00:00').getTime(),
    });
    const sessions = mergePageEventsToSessions([
      {
        bookMd5: 'b1',
        title: 'Three Body',
        authors: 'Liu',
        page: 5,
        startTime: Math.floor(new Date('2026-12-07T17:30:00').getTime() / 1000),
        duration: 600,
        totalPages: 200,
      },
    ]);
    const timeline = buildJournalTimeline({
      sessions,
      books: [book],
      notes: [
        {
          book,
          note: {
            id: 'n1',
            type: 'annotation',
            cfi: 'epubcfi(/6/2)',
            text: 'Give time to civilization',
            note: '',
            createdAt: new Date('2026-12-07T17:45:00').getTime(),
            updatedAt: new Date('2026-12-07T17:45:00').getTime(),
          },
        },
      ],
    });

    expect(timeline).toHaveLength(2);
    expect(timeline[0]!.dateKey).toBe('2026-12-07');
    expect(timeline[0]!.totalReadSec).toBe(600);
    expect(timeline[0]!.entries.map((e) => e.kind)).toEqual(['finished', 'note', 'session']);
    expect(timeline[1]!.dateKey).toBe('2026-12-06');
    expect(timeline[1]!.entries[0]!.kind).toBe('added');
  });

  it('computes weekday vs weekend averages and goal-met counts accurately', () => {
    const daily = new Map<string, number>([
      ['2026-12-04', 1800], // Friday (30m)
      ['2026-12-05', 3600], // Saturday (60m)
      ['2026-12-06', 1200], // Sunday (20m)
    ]);
    const summary = computePeriodInsights({
      daily,
      books: [],
      rangeStart: new Date('2026-12-04T00:00:00'),
      rangeEnd: new Date('2026-12-06T23:59:59'),
      dailyGoalMinutes: 30,
    });

    expect(summary.totalSeconds).toBe(6600);
    expect(summary.readingDays).toBe(3);
    expect(summary.activeDailyAverageSeconds).toBe(2200);
    expect(summary.goalMetDays).toBe(2);
    expect(summary.weekdayAverageSeconds).toBe(1800);
    expect(summary.weekendAverageSeconds).toBe(2400);
  });
});
