import React, { useEffect, useMemo } from 'react';
import { MdClose, MdFormatQuote, MdMenuBook, MdSchedule } from 'react-icons/md';
import type { Book } from '@/types/book';
import BookCover from '@/components/BookCover';
import ModalPortal from '@/components/ModalPortal';
import { useTranslation } from '@/hooks/useTranslation';
import type { JournalSession } from '@/services/statistics/readingJournal';
import type { ReadingMemoryItem } from '@/services/statistics/readingMemory';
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

  useEffect(() => {
    if (!book) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [book, onClose]);

  const bookSessions = useMemo(
    () => (book ? sessions.filter((s) => s.bookMd5 === book.hash).slice(0, 10) : []),
    [book, sessions],
  );

  const bookMemories = useMemo(
    () => (book ? memories.filter((m) => m.bookHash === book.hash) : []),
    [book, memories],
  );

  if (!book) return null;

  const progress = getProgressPercentage(book) ?? 0;
  const totalMinutes = Math.round(totalSeconds / 60);

  return (
    <ModalPortal showOverlay={false}>
      <div
        className='fixed inset-0 z-[70] flex items-end justify-center bg-black/45 p-0 sm:items-center sm:p-4'
        role='dialog'
        aria-modal='true'
        aria-label={_('Reading Archive')}
        onClick={onClose}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className='bg-base-100 eink:border-base-content flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl shadow-2xl eink:border sm:rounded-3xl'
        >
          <div className='flex items-center justify-between border-b border-base-content/8 px-5 py-3.5'>
            <h3 className='text-base font-bold'>{_('Reading Archive')}</h3>
            <button
              type='button'
              onClick={onClose}
              aria-label={_('Close')}
              className='btn btn-ghost btn-sm btn-circle'
            >
              <MdClose className='h-5 w-5' />
            </button>
          </div>

          <div className='flex flex-col gap-5 overflow-y-auto p-5'>
            <div className='flex items-center gap-4'>
              <div className='aspect-28/41 w-20 shrink-0 overflow-hidden rounded-lg shadow-md'>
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
              <div className='bg-base-200/70 rounded-2xl p-3 text-center'>
                <p className='text-base-content/55 text-[11px]'>{_('Reading Time')}</p>
                <p className='mt-1 text-sm font-bold tabular-nums'>
                  {formatDuration(totalMinutes, _)}
                </p>
              </div>
              <div className='bg-base-200/70 rounded-2xl p-3 text-center'>
                <p className='text-base-content/55 text-[11px]'>{_('Pages')}</p>
                <p className='mt-1 text-sm font-bold tabular-nums'>
                  {totalPages.toLocaleString(locale)}
                </p>
              </div>
              <div className='bg-base-200/70 rounded-2xl p-3 text-center'>
                <p className='text-base-content/55 text-[11px]'>{_('Notes')}</p>
                <p className='mt-1 text-sm font-bold tabular-nums'>
                  {bookMemories.length.toLocaleString(locale)}
                </p>
              </div>
            </div>

            {bookSessions.length > 0 && (
              <div>
                <h5 className='text-base-content/75 mb-2 flex items-center gap-1.5 text-xs font-bold'>
                  <MdSchedule className='h-4 w-4' />
                  <span>{_('Recent Sessions')}</span>
                </h5>
                <div className='divide-y divide-base-content/6 rounded-2xl bg-base-200/50 px-3'>
                  {bookSessions.map((s) => (
                    <div
                      key={s.id}
                      className='flex items-center justify-between py-2 text-xs tabular-nums'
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
                        {formatDuration(Math.max(1, Math.round(s.durationSec / 60)), _)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {bookMemories.length > 0 && (
              <div>
                <h5 className='text-base-content/75 mb-2 flex items-center gap-1.5 text-xs font-bold'>
                  <MdFormatQuote className='h-4 w-4 text-amber-500' />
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
                      className='bg-base-200/50 hover:bg-base-200 rounded-xl p-2.5 text-left text-xs transition-colors'
                    >
                      <p className='line-clamp-2 leading-relaxed' dir='auto'>
                        {m.note.text?.trim() || m.note.note?.trim()}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div
            className='border-t border-base-content/8 px-5 py-3'
            style={{
              paddingBottom: 'max(0.75rem, calc(env(safe-area-inset-bottom, 0px) + 0.75rem))',
            }}
          >
            <button
              type='button'
              onClick={() => {
                onClose();
                onOpenBook(book);
              }}
              className='btn btn-primary btn-sm w-full rounded-full'
            >
              <MdMenuBook className='h-4 w-4' />
              <span>{_('Continue Reading')}</span>
            </button>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
};

export default BookReadingArchiveSheet;
