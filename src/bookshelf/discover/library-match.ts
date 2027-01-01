// Matching a catalogue entry against books already on the Bookshelf.
// This is only a hint for the learner. The real duplicate check is the file hash in importBookFile.

import type { BookRecord } from '../types';
import { normaliseSearchText, type CatalogBook } from './sources';

/** True when a Bookshelf book has the same normalised title and author as the catalogue entry. */
export function matchesLibraryBook(entry: CatalogBook, book: Pick<BookRecord, 'title' | 'author'>): boolean {
  return normaliseSearchText(book.title) === normaliseSearchText(entry.title)
    && normaliseSearchText(book.author) === normaliseSearchText(entry.author);
}

export function findLibraryMatch<T extends Pick<BookRecord, 'title' | 'author'>>(entry: CatalogBook, books: readonly T[]): T | null {
  return books.find(book => matchesLibraryBook(entry, book)) ?? null;
}
