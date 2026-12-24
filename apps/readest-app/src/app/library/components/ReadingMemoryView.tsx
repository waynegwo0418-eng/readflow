import clsx from 'clsx';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowsClockwise,
  BookOpen,
  Check,
  Copy,
  MagnifyingGlass,
  Quotes,
  X,
} from '@/components/icons';
import EmptyState, { LoadingSkeleton } from '@/components/EmptyState';
import type { Book, BookNoteType } from '@/types/book';
import BookCover from '@/components/BookCover';
import { useTranslation } from '@/hooks/useTranslation';
import {
  filterMemories,
  pickRandomMemory,
  type ReadingMemoryItem,
} from '@/services/statistics/readingMemory';
import { getLocale } from '@/utils/misc';

interface ReadingMemoryViewProps {
  memories: ReadingMemoryItem[];
  onOpenBook: (book: Book, cfi?: string) => void;
  loading?: boolean;
}

const HIGHLIGHT_BORDER_MAP: Record<string, string> = {
  red: 'border-rose-500',
  yellow: 'border-amber-400',
  green: 'border-emerald-500',
  blue: 'border-sky-500',
  violet: 'border-violet-500',
};

export const ReadingMemoryView: React.FC<ReadingMemoryViewProps> = ({
  memories,
  onOpenBook,
  loading = false,
}) => {
  const _ = useTranslation();
  const locale = getLocale();
  const [query, setQuery] = useState('');
  const [bookFilter, setBookFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState<BookNoteType | 'all'>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);
  const [spotlightItem, setSpotlightItem] = useState<ReadingMemoryItem | null>(() =>
    pickRandomMemory(memories),
  );

  useEffect(() => {
    if (memories.length === 0) {
      setSpotlightItem(null);
      return;
    }
    setSpotlightItem((prev) => {
      if (prev && memories.some((m) => m.id === prev.id)) return prev;
      return pickRandomMemory(memories);
    });
  }, [memories]);

  const booksWithNotes = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of memories) {
      if (!map.has(m.bookHash)) map.set(m.bookHash, m.bookTitle);
    }
    return [...map.entries()].map(([hash, title]) => ({ hash, title }));
  }, [memories]);

  const filtered = useMemo(
    () =>
      filterMemories(memories, {
        query,
        bookHash: bookFilter,
        type: typeFilter,
      }),
    [memories, query, bookFilter, typeFilter],
  );

  const handleCopy = async (item: ReadingMemoryItem) => {
    const parts = [
      item.note.text?.trim(),
      item.note.note?.trim() ? `💭 ${item.note.note.trim()}` : '',
      `——《${item.bookTitle}》`,
    ].filter(Boolean);
    try {
      await navigator.clipboard?.writeText(parts.join('\n'));
      setCopiedId(item.id);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(
        () => setCopiedId((prev) => (prev === item.id ? null : prev)),
        1500,
      );
    } catch {
      // ignore clipboard restrictions
    }
  };

  if (loading && memories.length === 0) {
    return (
      <div data-testid='reading-memory-view' className='flex flex-col gap-4 pb-6'>
        <LoadingSkeleton variant='cards' rows={3} />
      </div>
    );
  }

  const hasFilters = Boolean(query.trim() || bookFilter !== 'all' || typeFilter !== 'all');

  return (
    <div data-testid='reading-memory-view' className='flex flex-col gap-4 pb-6'>
      {/* Spotlight Random Review Card */}
      {spotlightItem && (
        <div className='rf-card relative overflow-hidden rounded-3xl p-4'>
          <div className='flex items-center justify-between gap-2'>
            <span className='text-primary inline-flex items-center gap-1.5 text-xs font-bold'>
              <Quotes size={16} weight='duotone' />
              {_('Memory Flashback')}
            </span>
            {memories.length > 1 && (
              <button
                type='button'
                onClick={() => setSpotlightItem(pickRandomMemory(memories, spotlightItem.id))}
                className='btn btn-ghost btn-xs gap-1 rounded-full'
              >
                <ArrowsClockwise size={14} />
                <span>{_('Shuffle')}</span>
              </button>
            )}
          </div>
          <div
            className={clsx(
              'mt-2.5 border-s-3 ps-3',
              HIGHLIGHT_BORDER_MAP[spotlightItem.note.color || ''] || 'border-amber-400',
            )}
          >
            {spotlightItem.note.text?.trim() && (
              <p className='text-base-content text-sm leading-relaxed' dir='auto'>
                {spotlightItem.note.text.trim()}
              </p>
            )}
            {spotlightItem.note.note?.trim() && (
              <p className='text-base-content/70 mt-1.5 text-xs italic' dir='auto'>
                {spotlightItem.note.note.trim()}
              </p>
            )}
          </div>
          <div className='mt-3 flex items-center justify-between gap-2'>
            <span className='text-base-content/60 truncate text-xs font-medium'>
              《{spotlightItem.bookTitle}》
            </span>
            <button
              type='button'
              onClick={() => onOpenBook(spotlightItem.book, spotlightItem.note.cfi)}
              className='btn btn-primary btn-xs rounded-full px-3'
            >
              <BookOpen size={14} weight='duotone' />
              <span>{_('Jump to passage')}</span>
            </button>
          </div>
        </div>
      )}

      {/* Search & Filters */}
      <div className='flex flex-col gap-2.5'>
        <div className='relative flex items-center'>
          <MagnifyingGlass
            size={16}
            className='text-base-content/50 pointer-events-none absolute start-3.5'
          />
          <input
            type='text'
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={_('Search highlights, notes, or books...')}
            className='input input-sm bg-base-100 border-base-content/10 w-full rounded-full pe-9 ps-9 text-xs'
          />
          {query && (
            <button
              type='button'
              onClick={() => setQuery('')}
              aria-label={_('Clear Search')}
              className='text-base-content/50 hover:text-base-content absolute end-3'
            >
              <X size={16} />
            </button>
          )}
        </div>

        <div className='flex flex-wrap items-center justify-between gap-2'>
          <div className='no-scrollbar flex items-center gap-1.5 overflow-x-auto'>
            {(
              [
                { id: 'all', label: _('All') },
                { id: 'annotation', label: _('Highlights') },
                { id: 'excerpt', label: _('Excerpts') },
                { id: 'bookmark', label: _('Bookmarks') },
              ] as const
            ).map((pill) => (
              <button
                key={pill.id}
                type='button'
                onClick={() => setTypeFilter(pill.id)}
                className={clsx(
                  'shrink-0 rounded-full px-3 py-1 text-xs font-medium transition-colors',
                  typeFilter === pill.id
                    ? 'bg-primary text-primary-content'
                    : 'bg-base-100 text-base-content/75 border-base-content/10 border',
                )}
              >
                {pill.label}
              </button>
            ))}
          </div>

          {booksWithNotes.length > 1 && (
            <select
              aria-label={_('Filter by book')}
              value={bookFilter}
              onChange={(e) => setBookFilter(e.target.value)}
              className='select select-xs bg-base-100 border-base-content/10 max-w-44 rounded-full'
            >
              <option value='all'>{_('All Books')}</option>
              {booksWithNotes.map((b) => (
                <option key={b.hash} value={b.hash}>
                  {b.title}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Memory Cards List */}
      {filtered.length === 0 ? (
        <EmptyState
          compact
          icon={<Quotes size={24} weight='duotone' />}
          title={
            memories.length === 0
              ? _('No highlights or reading notes saved yet.')
              : _('No matching reading memories found.')
          }
          description={
            memories.length === 0
              ? _('Select text while reading to save quotes and thoughts.')
              : _('Try adjusting your search or filter pills.')
          }
          action={
            hasFilters && memories.length > 0 ? (
              <button
                type='button'
                onClick={() => {
                  setQuery('');
                  setBookFilter('all');
                  setTypeFilter('all');
                }}
                className='btn btn-ghost btn-xs text-primary rounded-full px-3'
              >
                {_('Clear filters')}
              </button>
            ) : undefined
          }
          className='rf-card rounded-2xl'
        />
      ) : (
        <div className='flex flex-col gap-3'>
          {filtered.map((item) => {
            const borderClass = HIGHLIGHT_BORDER_MAP[item.note.color || ''] || 'border-primary/70';
            const copied = copiedId === item.id;
            return (
              <article
                key={item.id}
                className='bg-base-100 border-base-content/8 rounded-2xl border p-4 shadow-2xs'
              >
                <div className={clsx('border-s-3 ps-3', borderClass)}>
                  {item.note.text?.trim() && (
                    <p className='text-base-content text-sm leading-relaxed' dir='auto'>
                      {item.note.text.trim()}
                    </p>
                  )}
                  {item.note.note?.trim() && (
                    <p
                      className='text-base-content/70 mt-2 rounded-xl bg-base-200/60 px-3 py-2 text-xs leading-relaxed'
                      dir='auto'
                    >
                      {item.note.note.trim()}
                    </p>
                  )}
                </div>

                <div className='mt-3 flex items-center justify-between gap-2 border-t border-base-content/6 pt-2.5'>
                  <div className='flex min-w-0 items-center gap-2'>
                    <div className='aspect-28/41 w-6 shrink-0 overflow-hidden rounded-xs'>
                      <BookCover
                        mode='grid'
                        book={item.book}
                        coverFit='crop'
                        imageClassName='rounded-xs'
                      />
                    </div>
                    <div className='min-w-0'>
                      <p className='text-base-content/80 truncate text-xs font-medium' dir='auto'>
                        {item.bookTitle}
                      </p>
                      <p className='text-base-content/50 text-[10px]'>
                        {new Date(item.timestampMs).toLocaleDateString(locale)}
                      </p>
                    </div>
                  </div>

                  <div className='flex shrink-0 items-center gap-1'>
                    <button
                      type='button'
                      onClick={() => void handleCopy(item)}
                      aria-label={_('Copy')}
                      className='btn btn-ghost btn-xs btn-circle'
                    >
                      {copied ? (
                        <Check size={16} weight='bold' className='text-emerald-500' />
                      ) : (
                        <Copy size={14} />
                      )}
                    </button>
                    <button
                      type='button'
                      onClick={() => onOpenBook(item.book, item.note.cfi)}
                      className='btn btn-ghost btn-xs text-primary rounded-full px-2.5'
                    >
                      {_('Jump to passage')}
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default ReadingMemoryView;
