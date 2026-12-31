import React, { useMemo } from 'react';
import { BookOpen, Clock, Quotes } from '@/components/icons';
import type { Book } from '@/types/book';
import BookCover from '@/components/BookCover';
import BottomSheet from '@/components/BottomSheet';
import { useTranslation } from '@/hooks/useTranslation';
import type { JournalSession } from '@/services/statistics/readingJournal';
import type { ReadingMemoryItem } from '@/services/statistics/readingMemory';
import { formatSecondsAsMinutes } from '@/services/statistics/readingStats';
import { formatAuthors } from '@/utils/book';
import { formatDuration } from '@/utils/duration';
import { getLocale } from '@/utils/misc';
import { getProgressPercentage } from '../utils/libraryUtils';

interface BookReadingArchiveSheetProps {
  book: Book | null;
  totalSeconds: number;
  totalPages: number;
  sessions: JournalSession[];
  memories: ReadingMemoryItem[];
  onClose: () => void;
  onOpenBook: (book: Book, cfi?: string) => void;
}

export const BookReadingArchiveSheet: React.FC<BookReadingArchiveSheetProps> = ({
  book,
  totalSeconds,
  totalPages,
  sessions,
  memories,
  onClose,
  onOpenBook,
}) => {
  const _ = useTranslation();
  const locale = getLocale();

  const bookSessions = useMemo(
    () => (book ? sessions.filter((s) => s.bookMd5 === book.hash).slice(0, 10) : []),
    [book, sessions],
  );

  const bookMemories = useMemo(
    () => (book ? memories.filter((m) => m.bookHash === book.hash) : []),
    [book, memories],
  );

  const progress = book ? (getProgressPercentage(book) ?? 0) : 0;
  const totalMinutes = formatSecondsAsMinutes(totalSeconds);

  return (
    <BottomSheet
      isOpen={!!book}
      onClose={onClose}
      title={_('Reading Archive')}
      contentClassName='space-y-5'
    >
      {book && (
        <>
          <div className='flex items-center gap-4'>
            <div className='aspect-2/3 w-20 shrink-0 overflow-hidden rounded-lg shadow-md'>
              <BookCover mode='grid' book={book} coverFit='crop' imageClassName='rounded-lg' />
            </div>
            <div className='min-w-0 flex-1'>
              <h4 className='text-base-content line-clamp-2 text-base font-bold' dir='auto'>
                {book.title}
              </h4>
              <p className='text-base-content/60 mt-0.5 truncate text-xs'>
                {formatAuthors(book.author, book.primaryLanguage) || book.format}
              </p>
              <div className='mt-2.5 flex items-center gap-2'>
                <div className='bg-base-content/12 h-1.5 flex-1 overflow-hidden rounded-full'>
                  <div
                    className='bg-primary h-full rounded-full'
                    style={{ width: `${Math.min(100, Math.max(0, progress))}%` }}
                  />
                </div>
                <span className='text-xs font-semibold tabular-nums'>{progress}%</span>
              </div>
            </div>
          </div>

          <div className='grid grid-cols-3 gap-2.5'>
            <div className='bg-[var(--surface-subtle)] rounded-2xl p-3 text-center'>
              <p className='text-base-content/55 text-xs'>{_('Reading Time')}</p>
              <p className='mt-1 text-sm font-bold tabular-nums'>
                {formatDuration(totalMinutes, _)}
              </p>
            </div>
            <div className='bg-[var(--surface-subtle)] rounded-2xl p-3 text-center'>
              <p className='text-base-content/55 text-xs'>{_('Pages')}</p>
              <p className='mt-1 text-sm font-bold tabular-nums'>
                {totalPages.toLocaleString(locale)}
              </p>
            </div>
            <div className='bg-[var(--surface-subtle)] rounded-2xl p-3 text-center'>
              <p className='text-base-content/55 text-xs'>{_('Notes')}</p>
              <p className='mt-1 text-sm font-bold tabular-nums'>
                {bookMemories.length.toLocaleString(locale)}
              </p>
            </div>
          </div>

          {bookSessions.length > 0 && (
            <div>
              <h5 className='text-base-content/75 mb-2 flex items-center gap-1.5 text-xs font-semibold'>
                <Clock size={14} weight='duotone' />
                <span>{_('Recent Sessions')}</span>
              </h5>
              <div className='bg-[var(--surface-subtle)] divide-y divide-[var(--border-subtle)] rounded-2xl px-3'>
                {bookSessions.map((s) => (
                  <div
                    key={s.id}
                    className='flex items-center justify-between py-2.5 text-xs tabular-nums'
                  >
                    <span className='text-base-content/75'>
                      {new Date(s.startedAtMs).toLocaleDateString(locale, {
                        month: 'short',
                        day: 'numeric',
                      })}{' '}
                      ·{' '}
                      {new Intl.DateTimeFormat(locale, {
                        hour: '2-digit',
                        minute: '2-digit',
                        hour12: false,
                      }).format(new Date(s.startedAtMs))}
                    </span>
                    <span className='font-semibold'>
                      {formatDuration(formatSecondsAsMinutes(s.durationSec), _)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {bookMemories.length > 0 && (
            <div>
              <h5 className='text-base-content/75 mb-2 flex items-center gap-1.5 text-xs font-semibold'>
                <Quotes size={14} weight='duotone' className='text-amber-500' />
                <span>{_('Saved Highlights')}</span>
              </h5>
              <div className='flex flex-col gap-2'>
                {bookMemories.slice(0, 3).map((m) => (
                  <button
                    key={m.id}
                    type='button'
                    onClick={() => {
                      onClose();
                      onOpenBook(book, m.note.cfi);
                    }}
                    className='bg-[var(--surface-subtle)] hover:brightness-97 rounded-xl p-3 text-start text-xs transition-colors'
                  >
                    <p className='line-clamp-2 leading-relaxed' dir='auto'>
                      {m.note.text?.trim() || m.note.note?.trim()}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          )}

          <button
            type='button'
            onClick={() => {
              onClose();
              onOpenBook(book);
            }}
            className='btn btn-primary btn-sm h-10 w-full rounded-full font-semibold'
          >
            <BookOpen size={16} weight='duotone' />
            <span>{_('Continue Reading')}</span>
          </button>
        </>
      )}
    </BottomSheet>
  );
};

export default BookReadingArchiveSheet;
