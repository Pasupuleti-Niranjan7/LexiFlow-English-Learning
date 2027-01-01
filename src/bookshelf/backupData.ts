// The Bookshelf section of a LexiFlow backup file. It is optional: a backup without it restores the
// learning data exactly as before. Books are matched by content hash, because the book files are not
// part of the backup. Every record is validated and copied field by field before anything is applied,
// so unrecognised fields from a backup are never stored.

import { DEFAULT_PREFERENCES } from './preferences';
import type { ReaderPreferences, SavedLocation, BookmarkRecord, NoteRecord, JournalRecord, ProgressRecord, ReadingSessionRecord, ChapterCompletionRecord } from './types';
import { sanitizeGoals, type ReadingGoals } from './readingGoals';
import { sanitizePreferences, isBookmarkRecord, isChapterCompletionRecord, isJournalRecord, isNoteRecord, isProgressRecord, isReadingSessionRecord } from './validate';

export const BACKUP_BOOKSHELF_KEY = 'bookshelf';
/** Upper limits that keep a malicious or damaged backup from filling the database. */
export const MAX_BACKUP_BOOKS = 10_000;
export const MAX_BACKUP_ROWS = 100_000;

export type BackupBookRef = { id: string; contentHash: string };

export type BookshelfBackup = {
  books: BackupBookRef[];
  progress: ProgressRecord[];
  bookmarks: BookmarkRecord[];
  notes: NoteRecord[];
  journal: JournalRecord[];
  readingSessions: ReadingSessionRecord[];
  chapterCompletions: ChapterCompletionRecord[];
  reader: ReaderPreferences;
  goals: ReadingGoals;
};

export type BookshelfBackupResult = { ok: true; value: BookshelfBackup } | { ok: false; error: string };

type Plain = Record<string, unknown>;

function isPlain(value: unknown): value is Plain {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// ---- Field-by-field copies. Only the known fields are kept, so extra data in a file is dropped. ----

function cleanLocation(location: SavedLocation): SavedLocation {
  return { chapterId: location.chapterId, chapterTitle: location.chapterTitle, sectionIndex: location.sectionIndex, fraction: location.fraction };
}

/** Returns a clean copy of a valid record, or null when the value is not a valid record. */
export function cleanProgress(value: unknown): ProgressRecord | null {
  if (!isProgressRecord(value)) return null;
  return { bookId: value.bookId, sectionIndex: value.sectionIndex, fraction: value.fraction, percent: value.percent, updatedAt: value.updatedAt };
}

export function cleanBookmark(value: unknown): BookmarkRecord | null {
  if (!isBookmarkRecord(value)) return null;
  return {
    id: value.id,
    bookId: value.bookId,
    title: value.title,
    location: cleanLocation(value.location),
    positionBucket: value.positionBucket,
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
  };
}

export function cleanNote(value: unknown): NoteRecord | null {
  if (!isNoteRecord(value)) return null;
  return {
    id: value.id,
    bookId: value.bookId,
    body: value.body,
    location: value.location === null ? null : cleanLocation(value.location),
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
  };
}

export function cleanJournal(value: unknown): JournalRecord | null {
  if (!isJournalRecord(value)) return null;
  return {
    id: value.id,
    bookId: value.bookId,
    kind: value.kind,
    body: value.body,
    location: value.location === null ? null : cleanLocation(value.location),
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
  };
}

export function cleanSession(value: unknown): ReadingSessionRecord | null {
  if (!isReadingSessionRecord(value)) return null;
  return { id: value.id, bookId: value.bookId, startedAt: value.startedAt, updatedAt: value.updatedAt, open: value.open, days: { ...value.days } };
}

export function cleanCompletion(value: unknown): ChapterCompletionRecord | null {
  if (!isChapterCompletionRecord(value)) return null;
  return { id: value.id, bookId: value.bookId, sectionIndex: value.sectionIndex, date: value.date, completedAt: value.completedAt };
}

// ---- Parsing ----

/** Reads an optional array of rows. Every row must be valid and must link to a book in the backup. */
function readRows<T extends { bookId: string }>(
  section: Plain,
  key: string,
  clean: (value: unknown) => T | null,
  bookIds: ReadonlySet<string>,
): { ok: true; rows: T[] } | { ok: false; error: string } {
  const list = section[key];
  if (list === undefined) return { ok: true, rows: [] };
  if (!Array.isArray(list)) return { ok: false, error: `"${key}" is not a list` };
  if (list.length > MAX_BACKUP_ROWS) return { ok: false, error: `"${key}" has more than ${MAX_BACKUP_ROWS} entries` };
  const rows: T[] = [];
  for (let index = 0; index < list.length; index += 1) {
    const row = clean(list[index]);
    if (row === null) return { ok: false, error: `"${key}[${index}]" is damaged` };
    if (!bookIds.has(row.bookId)) return { ok: false, error: `"${key}[${index}]" refers to a book that is not in the backup` };
    rows.push(row);
  }
  return { ok: true, rows };
}

/**
 * Validates the Bookshelf section of a backup without changing anything. Any damaged entry rejects the
 * whole section, so a partly valid file cannot be applied by accident.
 */
export function parseBookshelfBackup(value: unknown): BookshelfBackupResult {
  if (!isPlain(value)) return { ok: false, error: 'the Bookshelf section is not an object' };
  const list = value.books;
  if (list !== undefined && !Array.isArray(list)) return { ok: false, error: '"bookshelf.books" is not a list' };
  const entries = list ?? [];
  if (entries.length > MAX_BACKUP_BOOKS) return { ok: false, error: `the Bookshelf section lists more than ${MAX_BACKUP_BOOKS} books` };

  const books: BackupBookRef[] = [];
  const ids = new Set<string>();
  const hashes = new Set<string>();
  for (let index = 0; index < entries.length; index += 1) {
    const entry: unknown = entries[index];
    if (!isPlain(entry) || typeof entry.id !== 'string' || entry.id === '' || typeof entry.contentHash !== 'string' || entry.contentHash === '') {
      return { ok: false, error: `"bookshelf.books[${index}]" is damaged` };
    }
    if (ids.has(entry.id) || hashes.has(entry.contentHash)) return { ok: false, error: `"bookshelf.books[${index}]" is listed twice` };
    ids.add(entry.id);
    hashes.add(entry.contentHash);
    books.push({ id: entry.id, contentHash: entry.contentHash });
  }

  const progress = readRows(value, 'progress', cleanProgress, ids);
  const bookmarks = readRows(value, 'bookmarks', cleanBookmark, ids);
  const notes = readRows(value, 'notes', cleanNote, ids);
  const journal = readRows(value, 'journal', cleanJournal, ids);
  const readingSessions = readRows(value, 'readingSessions', cleanSession, ids);
  const chapterCompletions = readRows(value, 'chapterCompletions', cleanCompletion, ids);
  for (const result of [progress, bookmarks, notes, journal, readingSessions, chapterCompletions]) {
    if (!result.ok) return { ok: false, error: result.error };
  }
  if (!progress.ok || !bookmarks.ok || !notes.ok || !journal.ok || !readingSessions.ok || !chapterCompletions.ok) {
    return { ok: false, error: 'the Bookshelf section is damaged' };
  }

  return {
    ok: true,
    value: {
      books,
      progress: progress.rows,
      bookmarks: bookmarks.rows,
      notes: notes.rows,
      journal: journal.rows,
      readingSessions: readingSessions.rows,
      chapterCompletions: chapterCompletions.rows,
      reader: sanitizePreferences(value.reader, DEFAULT_PREFERENCES),
      goals: sanitizeGoals(value.goals),
    },
  };
}
