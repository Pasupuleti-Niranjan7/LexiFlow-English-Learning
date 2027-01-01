// Pure list logic for the library: search, status filter, sorting, and the Continue Reading and
// Recently Opened shelves. Kept free of React and IndexedDB so it can be tested directly.

import type { BookRecord, ProgressRecord, ReadingStatus } from './types';

export type SortKey = 'title' | 'recentlyAdded' | 'recentlyRead' | 'progress';
export type StatusFilter = ReadingStatus | 'all';

export const SORT_LABELS: Record<SortKey, string> = {
  title: 'Title',
  recentlyAdded: 'Recently added',
  recentlyRead: 'Recently read',
  progress: 'Progress',
};

export type ProgressMap = ReadonlyMap<string, ProgressRecord>;

/** Lower-case, accent-insensitive form used for search comparisons. */
export function normalizeSearch(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

export function filterBooks(books: readonly BookRecord[], query: string, status: StatusFilter): BookRecord[] {
  const needle = normalizeSearch(query);
  return books.filter(book => {
    if (status !== 'all' && book.status !== status) return false;
    if (needle === '') return true;
    return normalizeSearch(book.title).includes(needle) || normalizeSearch(book.author).includes(needle);
  });
}

function compareTitle(a: BookRecord, b: BookRecord): number {
  return a.title.localeCompare(b.title, undefined, { sensitivity: 'base', numeric: true });
}

function time(value: string | null): number {
  if (!value) return 0;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function sortBooks(books: readonly BookRecord[], key: SortKey, progress: ProgressMap): BookRecord[] {
  const sorted = [...books];
  const percentOf = (book: BookRecord): number => progress.get(book.id)?.percent ?? 0;
  sorted.sort((a, b) => {
    switch (key) {
      case 'title':
        return compareTitle(a, b);
      case 'recentlyAdded':
        return time(b.addedAt) - time(a.addedAt) || compareTitle(a, b);
      case 'recentlyRead':
        return time(b.lastOpenedAt) - time(a.lastOpenedAt) || compareTitle(a, b);
      case 'progress':
        return percentOf(b) - percentOf(a) || compareTitle(a, b);
    }
  });
  return sorted;
}

/** Books that were opened and are not finished, most recently opened first. */
export function continueReading(books: readonly BookRecord[], progress: ProgressMap, limit = 6): BookRecord[] {
  return books
    .filter(book => book.lastOpenedAt !== null && (progress.get(book.id)?.percent ?? 0) < 100)
    .sort((a, b) => time(b.lastOpenedAt) - time(a.lastOpenedAt))
    .slice(0, limit);
}

export function recentlyOpened(books: readonly BookRecord[], limit = 8): BookRecord[] {
  return books
    .filter(book => book.lastOpenedAt !== null)
    .sort((a, b) => time(b.lastOpenedAt) - time(a.lastOpenedAt))
    .slice(0, limit);
}

export const TITLE_MAX = 200;
export const AUTHOR_MAX = 200;

export type MetadataInput = { title: string; author: string };

export type MetadataResult = { ok: true; value: MetadataInput } | { ok: false; message: string };

/** Validates a user's metadata edit. Returns trimmed values or a message to show. */
export function validateMetadata(input: MetadataInput): MetadataResult {
  const title = input.title.replace(/\s+/g, ' ').trim();
  const author = input.author.replace(/\s+/g, ' ').trim();
  if (title === '') return { ok: false, message: 'A title is required.' };
  if (title.length > TITLE_MAX) return { ok: false, message: `The title must be ${TITLE_MAX} characters or fewer.` };
  if (author.length > AUTHOR_MAX) return { ok: false, message: `The author must be ${AUTHOR_MAX} characters or fewer.` };
  return { ok: true, value: { title, author } };
}
