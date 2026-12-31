import clsx from 'clsx';
import React, { useMemo, useState } from 'react';
import { BookOpen, BookOpenText, Books, Quotes, Trophy } from '@/components/icons';
import EmptyState from '@/components/EmptyState';
import type { Book } from '@/types/book';
import BookCover from '@/components/BookCover';
import { useTranslation } from '@/hooks/useTranslation';
import {
  buildJournalTimeline,
  type JournalEntry,
  type JournalFilterKind,
  type JournalSession,
} from '@/services/statistics/readingJournal';
import type { ReadingMemoryItem } from '@/services/statistics/readingMemory';
import { toDateKey } from '@/services/statistics/readingStats';
import { formatSecondsAsMinutes } from '@/services/statistics/readingStats';
import { formatDuration } from '@/utils/duration';
import { getLocale } from '@/utils/misc';

interface ReadingJournalViewProps {
  books: Book[];
  sessions: JournalSession[];
  memories: ReadingMemoryItem[];
  onOpenBook: (book: Book, cfi?: string) => void;
  compact?: boolean;
  onExpand?: () => void;
}

const formatTimeRange = (startMs: number, endMs: number, locale: string): string => {
  const fmt = new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  return `${fmt.format(new Date(startMs))} – ${fmt.format(new Date(endMs))}`;
};

const formatSingleTime = (ms: number, locale: string): string =>
  new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(ms));

export const ReadingJournalView: React.FC<ReadingJournalViewProps> = ({
  books,
  sessions,
  memories,
  onOpenBook,
  compact = false,
  onExpand,
}) => {
  const _ = useTranslation();
  const locale = getLocale();
  const [filterKind, setFilterKind] = useState<JournalFilterKind>('all');

  const bookMap = useMemo(
    () => new Map(books.filter((b) => !b.deletedAt).map((b) => [b.hash, b])),
    [books],
  );

  const dayGroups = useMemo(
    () =>
      buildJournalTimeline({
        sessions,
        books,
        notes: memories.map((m) => ({ book: m.book, note: m.note })),
        filterKind: compact ? 'all' : filterKind,
      }),
    [sessions, books, memories, compact, filterKind],
  );

  const visibleGroups = useMemo(() => {
    if (!compact) return dayGroups;
    // Compact preview shows at most 4 entries across the most recent 2 days
    const limited: typeof dayGroups = [];
    let count = 0;
    for (const group of dayGroups) {
      if (count >= 4 || limited.length >= 2) break;
      const take = Math.max(1, 4 - count);
      const sliced = group.entries.slice(0, take);
      limited.push({ ...group, entries: sliced });
      count += sliced.length;
    }
    return limited;
  }, [dayGroups, compact]);

  const todayKey = toDateKey(new Date());
  const yesterdayDate = new Date();
  yesterdayDate.setDate(yesterdayDate.getDate() - 1);
  const yesterdayKey = toDateKey(yesterdayDate);

  const formatDayHeader = (dateKey: string, date: Date): string => {
    if (dateKey === todayKey) return _('Today');
    if (dateKey === yesterdayKey) return _('Yesterday');
    return date.toLocaleDateString(locale, {
      month: 'short',
      day: 'numeric',
      weekday: 'short',
    });
  };

  const renderEntry = (entry: JournalEntry) => {
    const book = bookMap.get(entry.bookMd5);

    if (entry.kind === 'session') {
      const minutes = formatSecondsAsMinutes(entry.durationSec);
      return (
        <button
          key={entry.id}
          type='button'
          disabled={!book}
          onClick={() => book && onOpenBook(book)}
          className='hover:bg-base-200/70 flex w-full items-center gap-3 rounded-2xl p-2.5 text-start transition-colors disabled:opacity-60'
        >
          <div className='aspect-2/3 w-9 shrink-0 overflow-hidden rounded-lg shadow-xs'>
            {book ? (
              <BookCover mode='grid' book={book} coverFit='crop' imageClassName='rounded-lg' />
            ) : (
              <div className='bg-base-300 flex h-full w-full items-center justify-center'>
                <BookOpen size={16} className='text-base-content/40' />
              </div>
            )}
          </div>
          <div className='min-w-0 flex-1'>
            <p className='text-base-content truncate text-sm font-semibold' dir='auto'>
              {entry.title}
            </p>
            <p className='text-base-content/60 mt-0.5 text-xs tabular-nums'>
              {formatTimeRange(entry.startedAtMs, entry.endedAtMs, locale)} ·{' '}
              {_('{{count}} pages', { count: entry.pagesRead })}
            </p>
          </div>
          <span className='bg-primary/10 text-primary shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold tabular-nums'>
            {formatDuration(minutes, _)}
          </span>
        </button>
      );
    }

    if (entry.kind === 'finished' || entry.kind === 'added') {
      const isFinished = entry.kind === 'finished';
      return (
        <button
          key={entry.id}
          type='button'
          disabled={!book}
          onClick={() => book && onOpenBook(book)}
          className='hover:bg-base-200/70 flex w-full items-center gap-3 rounded-2xl p-2.5 text-start transition-colors'
        >
          <span
            className={clsx(
              'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl',
              isFinished
                ? 'bg-emerald-500/15 text-emerald-600 theme-dark:text-emerald-400'
                : 'bg-blue-500/15 text-blue-600 theme-dark:text-blue-400',
            )}
          >
            {isFinished ? (
              <Trophy size={20} weight='duotone' />
            ) : (
              <Books size={20} weight='duotone' />
            )}
          </span>
          <div className='min-w-0 flex-1'>
            <p className='text-base-content truncate text-sm font-semibold' dir='auto'>
              {isFinished
                ? _('Finished “{{title}}”', { title: entry.title })
                : _('Added “{{title}}” to library', { title: entry.title })}
            </p>
            <p className='text-base-content/55 mt-0.5 text-xs tabular-nums'>
              {formatSingleTime(entry.timestampMs, locale)}
            </p>
          </div>
        </button>
      );
    }

    if (entry.kind !== 'note') return null;

    return (
      <button
        key={entry.id}
        type='button'
        disabled={!book}
        onClick={() => book && onOpenBook(book, entry.cfi)}
        className='hover:bg-base-200/70 flex w-full items-start gap-3 rounded-2xl p-2.5 text-start transition-colors'
      >
        <span className='mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-600 theme-dark:text-amber-400'>
          <Quotes size={20} weight='duotone' />
        </span>
        <div className='min-w-0 flex-1'>
          {entry.text?.trim() && (
            <p className='text-base-content/90 line-clamp-2 text-xs leading-relaxed' dir='auto'>
              {entry.text.trim()}
            </p>
          )}
          {entry.note?.trim() && (
            <p className='text-base-content/65 mt-0.5 line-clamp-1 text-xs italic' dir='auto'>
              {entry.note.trim()}
            </p>
          )}
          <p className='text-base-content/55 mt-1 truncate text-[11px]'>
            《{entry.title}》 · {formatSingleTime(entry.timestampMs, locale)}
          </p>
        </div>
      </button>
    );
  };

  return (
    <div data-testid='reading-journal-view' className='flex flex-col gap-3'>
      {!compact && (
        <div className='no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1'>
          {(
            [
              { id: 'all', label: _('All') },
              { id: 'session', label: _('Reading Sessions') },
              { id: 'milestone', label: _('Milestones') },
              { id: 'note', label: _('Highlights & Notes') },
            ] as const
          ).map((pill) => (
            <button
              key={pill.id}
              type='button'
              onClick={() => setFilterKind(pill.id)}
              className={clsx(
                'shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors',
                filterKind === pill.id
                  ? 'bg-primary text-primary-content'
                  : 'bg-[var(--surface-elevated)] text-base-content/75 border-[var(--border-subtle)] border hover:bg-[var(--surface-subtle)]',
              )}
            >
              {pill.label}
            </button>
          ))}
        </div>
      )}

      {visibleGroups.length === 0 ? (
        <EmptyState
          compact
          icon={<BookOpenText size={24} weight='duotone' />}
          title={
            !compact && filterKind !== 'all'
              ? _('No entries in this category')
              : _('No reading journal entries yet. Start reading to record your journey.')
          }
          action={
            !compact && filterKind !== 'all' ? (
              <button
                type='button'
                onClick={() => setFilterKind('all')}
                className='btn btn-ghost btn-xs text-primary rounded-full px-3'
              >
                {_('Show All')}
              </button>
            ) : undefined
          }
          className='rf-card rounded-2xl'
        />
      ) : (
        <div className='flex flex-col gap-4'>
          {visibleGroups.map((group) => (
            <div key={group.dateKey} className='flex flex-col gap-1'>
              <div className='flex items-center justify-between px-1 pb-1'>
                <span className='text-base-content/70 text-xs font-semibold'>
                  {formatDayHeader(group.dateKey, group.date)}
                </span>
                {group.totalReadSec > 0 && (
                  <span className='text-base-content/55 text-[11px] tabular-nums'>
                    {formatDuration(formatSecondsAsMinutes(group.totalReadSec), _)}
                  </span>
                )}
              </div>
              <div className='bg-[var(--surface-elevated)] border-[var(--border-subtle)] flex flex-col divide-y divide-base-content/6 rounded-2xl border p-1'>
                {group.entries.map(renderEntry)}
              </div>
            </div>
          ))}
        </div>
      )}

      {compact && dayGroups.length > 0 && onExpand && (
        <button
          type='button'
          onClick={onExpand}
          className='btn btn-ghost btn-sm text-primary w-full rounded-xl'
        >
          {_('View full reading journal')}
        </button>
      )}
    </div>
  );
};

export default ReadingJournalView;
