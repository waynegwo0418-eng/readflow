import type { Book, BookNote, BookNoteType } from '@/types/book';
import type { SystemSettings } from '@/types/settings';
import type { AppService } from '@/types/system';

export interface ReadingMemoryItem {
  id: string;
  bookHash: string;
  bookTitle: string;
  bookAuthor: string;
  book: Book;
  note: BookNote;
  timestampMs: number;
}

interface MemoryCacheEntry {
  signature: string;
  items: ReadingMemoryItem[];
}

let memoryCache: MemoryCacheEntry | null = null;

export function invalidateReadingMemoryCache(): void {
  memoryCache = null;
}

const computeBooksSignature = (books: Book[]): string => {
  let count = 0;
  let maxUpdated = 0;
  for (const b of books) {
    if (b.deletedAt) continue;
    count += 1;
    if (b.updatedAt > maxUpdated) maxUpdated = b.updatedAt;
  }
  return `${count}:${maxUpdated}`;
};

/**
 * Loads all non-deleted annotations, highlights, and bookmarks across the user's library
 * in small concurrent batches and caches the result for fast tab switching.
 */
export async function loadAllReadingMemories(
  appService: AppService,
  books: Book[],
  settings: SystemSettings,
): Promise<ReadingMemoryItem[]> {
  const activeBooks = books.filter((b) => !b.deletedAt);
  const signature = computeBooksSignature(activeBooks);
  if (memoryCache && memoryCache.signature === signature) {
    return memoryCache.items;
  }

  const collected: ReadingMemoryItem[] = [];
  const BATCH_SIZE = 8;

  for (let i = 0; i < activeBooks.length; i += BATCH_SIZE) {
    const batch = activeBooks.slice(i, i + BATCH_SIZE);
    const configs = await Promise.all(
      batch.map((book) => appService.loadBookConfig(book, settings).catch(() => null)),
    );
    for (let j = 0; j < batch.length; j += 1) {
      const book = batch[j]!;
      const config = configs[j];
      const booknotes = config?.booknotes;
      if (!Array.isArray(booknotes) || booknotes.length === 0) continue;

      for (const note of booknotes) {
        if (note.deletedAt) continue;
        if (!note.text?.trim() && !note.note?.trim()) continue;
        collected.push({
          id: `${book.hash}:${note.id}`,
          bookHash: book.hash,
          bookTitle: book.title,
          bookAuthor: book.author || '',
          book,
          note,
          timestampMs: note.createdAt || note.updatedAt || book.updatedAt,
        });
      }
    }
  }

  collected.sort((a, b) => b.timestampMs - a.timestampMs);
  memoryCache = { signature, items: collected };
  return collected;
}

export function pickRandomMemory(
  items: ReadingMemoryItem[],
  excludeId?: string,
): ReadingMemoryItem | null {
  if (!items.length) return null;
  if (items.length === 1) return items[0]!;
  const candidates = excludeId ? items.filter((item) => item.id !== excludeId) : items;
  const pool = candidates.length > 0 ? candidates : items;
  return pool[Math.floor(Math.random() * pool.length)] ?? pool[0]!;
}

export function filterMemories(
  items: ReadingMemoryItem[],
  filter: {
    query?: string;
    bookHash?: string;
    type?: BookNoteType | 'all';
  },
): ReadingMemoryItem[] {
  const q = filter.query?.trim().toLocaleLowerCase() || '';
  const bookHash = filter.bookHash && filter.bookHash !== 'all' ? filter.bookHash : null;
  const type = filter.type && filter.type !== 'all' ? filter.type : null;

  return items.filter((item) => {
    if (bookHash && item.bookHash !== bookHash) return false;
    if (type && item.note.type !== type) return false;
    if (!q) return true;
    const haystack =
      `${item.note.text || ''}\n${item.note.note || ''}\n${item.bookTitle}\n${item.bookAuthor}`.toLocaleLowerCase();
    return haystack.includes(q);
  });
}
