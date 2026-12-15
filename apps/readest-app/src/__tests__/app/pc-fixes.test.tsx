// @vitest-environment happy-dom
import { fireEvent, render } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import type { Book } from '@/types/book';
import { decodeFileUrlPath } from '@/helpers/openWith';
import {
  buildJournalTimeline,
  mergePageEventsToSessions,
  type JournalRawPageEvent,
} from '@/services/statistics/readingJournal';
import type { CommandItem, CommandSearchResult } from '@/services/commandRegistry';

const executeCommandSpy = vi.fn();

const mockItems: Record<'action1' | 'setting1' | 'action2', CommandItem> = {
  action1: {
    id: 'action.one',
    labelKey: 'Toggle Theme',
    localizedLabel: 'Toggle Theme',
    category: 'actions',
    keywords: [],
    action: vi.fn(),
  },
  setting1: {
    id: 'settings.one',
    labelKey: 'Font Family',
    localizedLabel: 'Font Family',
    category: 'settings',
    keywords: [],
    action: vi.fn(),
  },
  action2: {
    id: 'action.two',
    labelKey: 'Open Library',
    localizedLabel: 'Open Library',
    category: 'actions',
    keywords: [],
    action: vi.fn(),
  },
};

// `results` are relevance-sorted with interleaved categories: [action1, setting1, action2]
const mockResults: CommandSearchResult[] = [
  { item: mockItems.action1, score: 100, positions: new Set(), highlightIndices: new Set() },
  { item: mockItems.setting1, score: 90, positions: new Set(), highlightIndices: new Set() },
  { item: mockItems.action2, score: 80, positions: new Set(), highlightIndices: new Set() },
];

vi.mock('@/hooks/useTranslation', () => ({ useTranslation: () => (s: string) => s }));
vi.mock('@/components/command-palette/CommandPaletteProvider', () => ({
  useCommandPalette: () => ({
    isOpen: true,
    close: vi.fn(),
    query: 't',
    setQuery: vi.fn(),
    results: mockResults,
    groupedResults: {
      settings: [mockResults[1]!],
      actions: [mockResults[0]!, mockResults[2]!],
      navigation: [],
    },
    recentItems: [],
    executeCommand: executeCommandSpy,
  }),
}));

import CommandPalette from '@/components/command-palette/CommandPalette';

describe('PC desktop fixes regression suite', () => {
  test('CommandPalette ArrowDown + Enter executes the visually grouped item', () => {
    executeCommandSpy.mockClear();
    const { container } = render(<CommandPalette />);
    const input = container.querySelector('input')!;

    // Display order is: [settings: Font Family] (index 0), [actions: Toggle Theme] (index 1), [actions: Open Library] (index 2)
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(executeCommandSpy).toHaveBeenCalledTimes(1);
    expect(executeCommandSpy).toHaveBeenCalledWith(mockItems.action1);

    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(executeCommandSpy).toHaveBeenLastCalledWith(mockItems.action2);
  });

  test('decodeFileUrlPath strips leading slash before Windows drive letters', () => {
    expect(decodeFileUrlPath('file:///C:/Users/Books/Test%20Book.epub')).toBe(
      'C:/Users/Books/Test Book.epub',
    );
    expect(decodeFileUrlPath('file:///D:\\Library\\Novel.epub')).toBe('D:\\Library\\Novel.epub');
    expect(decodeFileUrlPath('file:///Users/alice/book.epub')).toBe('/Users/alice/book.epub');
  });

  test('readingJournal preserves per-book sessions across interleaved events and attributes midnight sessions to startedAtMs day', () => {
    const startSec = Math.floor(new Date(2026, 4, 10, 23, 50, 0).getTime() / 1000);
    const events: JournalRawPageEvent[] = [
      {
        bookMd5: 'book-a',
        title: 'Book A',
        authors: 'Author A',
        page: 1,
        startTime: startSec,
        duration: 420,
        totalPages: 100,
      },
      {
        bookMd5: 'book-b',
        title: 'Book B',
        authors: 'Author B',
        page: 1,
        startTime: startSec + 60,
        duration: 120,
        totalPages: 80,
      },
      {
        bookMd5: 'book-a',
        title: 'Book A',
        authors: 'Author A',
        page: 2,
        startTime: startSec + 450,
        duration: 300, // crosses into May 11 00:02:30
        totalPages: 100,
      },
    ];

    const sessions = mergePageEventsToSessions(events);
    expect(sessions).toHaveLength(2);
    const sessionA = sessions.find((s) => s.bookMd5 === 'book-a')!;
    const sessionB = sessions.find((s) => s.bookMd5 === 'book-b')!;
    expect(sessionA.durationSec).toBe(720);
    expect(sessionA.pagesRead).toBe(2);
    expect(sessionB.durationSec).toBe(120);

    const timeline = buildJournalTimeline({
      sessions,
      books: [
        { hash: 'book-a', title: 'Book A' } as Book,
        { hash: 'book-b', title: 'Book B' } as Book,
      ],
      notes: [],
      filterKind: 'session',
    });
    expect(timeline).toHaveLength(1);
    expect(timeline[0]!.dateKey).toBe('2026-05-10');
    expect(timeline[0]!.totalReadSec).toBe(840);
  });
});
