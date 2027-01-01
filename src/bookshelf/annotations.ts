// Pure rules for bookmarks, notes, and the reading journal: how a place is recorded, when two
// bookmarks count as the same place, how text is cleaned and limited, and how entries are ordered.
// No IndexedDB or DOM access here, so every rule can be tested directly.

import { BookshelfError } from './errors';
import { clampFraction, percentFor } from './progress';
import type { BookRecord, BookmarkRecord, JournalKind, JournalRecord, NoteRecord, SavedLocation } from './types';
import { JOURNAL_KINDS } from './types';

export const BOOKMARK_TITLE_MAX = 120;
export const BODY_MAX = 4000;

/** Fraction rounded to whole percent. Two positions in the same section within 1% are one place. */
export function positionBucket(fraction: number): number {
  return Math.round(clampFraction(fraction) * 100);
}

/** Checks that a place refers to a real section of this book. Throws a validation error otherwise. */
export function assertLocation(location: SavedLocation, book: Pick<BookRecord, 'sectionCount'>): void {
  const count = book.sectionCount;
  if (!Number.isInteger(location.sectionIndex) || location.sectionIndex < 0 || location.sectionIndex >= count) {
    throw new BookshelfError('validation', 'This reading position is not part of this book.');
  }
  if (!Number.isFinite(location.fraction) || location.fraction < 0 || location.fraction > 1) {
    throw new BookshelfError('validation', 'This reading position is not valid.');
  }
  if (location.chapterId.length === 0) throw new BookshelfError('validation', 'This reading position has no chapter.');
}

/** Cleans a single-line title: trims, collapses spaces, and limits its length. */
export function cleanTitle(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().slice(0, BOOKMARK_TITLE_MAX);
}

/** Cleans a multi-line body. Line endings are normalised and surrounding space is removed. */
export function cleanBody(raw: string): string {
  return raw.replace(/\r\n?/g, '\n').trim();
}

export function validateBody(raw: string): string {
  const body = cleanBody(raw);
  if (body.length === 0) throw new BookshelfError('validation', 'Write something before saving.');
  if (body.length > BODY_MAX) throw new BookshelfError('validation', `Keep it under ${BODY_MAX} characters.`);
  return body;
}

/** Location text for display, for example "Chapter Two · 42%". */
export function locationLabel(location: SavedLocation, book: Pick<BookRecord, 'sectionCount'>): string {
  const percent = Math.round(percentFor(location.sectionIndex, location.fraction, book.sectionCount));
  return `${location.chapterTitle} · ${percent}%`;
}

export function defaultBookmarkTitle(location: SavedLocation, book: Pick<BookRecord, 'sectionCount'>): string {
  return cleanTitle(locationLabel(location, book)) || 'Bookmark';
}

/** Whether a saved bookmark sits at this place (same section, same whole percent). */
export function bookmarkIsHere(bookmark: Pick<BookmarkRecord, 'location' | 'positionBucket'>, location: SavedLocation): boolean {
  return bookmark.location.sectionIndex === location.sectionIndex && bookmark.positionBucket === positionBucket(location.fraction);
}

/** Where "Open" should return the reader to. Exact section and fraction, not just the chapter. */
export function returnTargetFor(location: Pick<SavedLocation, 'sectionIndex' | 'fraction'>): { sectionIndex: number; fraction: number } {
  return { sectionIndex: location.sectionIndex, fraction: clampFraction(location.fraction) };
}

export function buildBookmark(input: {
  id: string;
  bookId: string;
  location: SavedLocation;
  title: string;
  book: Pick<BookRecord, 'sectionCount'>;
  now: Date;
}): BookmarkRecord {
  assertLocation(input.location, input.book);
  const timestamp = input.now.toISOString();
  const location: SavedLocation = { ...input.location, fraction: clampFraction(input.location.fraction) };
  return {
    id: input.id,
    bookId: input.bookId,
    title: cleanTitle(input.title) || defaultBookmarkTitle(location, input.book),
    location,
    positionBucket: positionBucket(location.fraction),
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

export function buildNote(input: {
  id: string;
  bookId: string;
  body: string;
  location: SavedLocation | null;
  book: Pick<BookRecord, 'sectionCount'>;
  now: Date;
}): NoteRecord {
  if (input.location) assertLocation(input.location, input.book);
  const timestamp = input.now.toISOString();
  return {
    id: input.id,
    bookId: input.bookId,
    body: validateBody(input.body),
    location: input.location ? { ...input.location, fraction: clampFraction(input.location.fraction) } : null,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

export function isJournalKind(value: unknown): value is JournalKind {
  return typeof value === 'string' && (JOURNAL_KINDS as readonly string[]).includes(value);
}

export function buildJournalEntry(input: {
  id: string;
  bookId: string;
  kind: string;
  body: string;
  location: SavedLocation | null;
  book: Pick<BookRecord, 'sectionCount'>;
  now: Date;
}): JournalRecord {
  if (!isJournalKind(input.kind)) throw new BookshelfError('validation', 'Choose what kind of entry this is.');
  if (input.location) assertLocation(input.location, input.book);
  const timestamp = input.now.toISOString();
  return {
    id: input.id,
    bookId: input.bookId,
    kind: input.kind,
    body: validateBody(input.body),
    location: input.location ? { ...input.location, fraction: clampFraction(input.location.fraction) } : null,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

/** Bookmarks in reading order: by section, then by position inside the section. */
export function sortByPosition<T extends { location: SavedLocation; createdAt: string; id: string }>(items: readonly T[]): T[] {
  return [...items].sort(
    (a, b) =>
      a.location.sectionIndex - b.location.sectionIndex ||
      a.location.fraction - b.location.fraction ||
      a.createdAt.localeCompare(b.createdAt) ||
      a.id.localeCompare(b.id),
  );
}

/** Notes in reading order. Notes without a place are listed last, oldest first. */
export function sortNotes(notes: readonly NoteRecord[]): NoteRecord[] {
  const linked = notes.filter((note): note is NoteRecord & { location: SavedLocation } => note.location !== null);
  const standalone = notes.filter(note => note.location === null);
  return [...sortByPosition(linked), ...sortChronologically(standalone)];
}

/** Entries in the order they were written: oldest first. Ties are broken by id so the order is stable. */
export function sortChronologically<T extends { createdAt: string; id: string }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}
