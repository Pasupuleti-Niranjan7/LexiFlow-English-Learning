// Runtime checks for records read back from IndexedDB. Stored data is treated as untrusted:
// anything that does not match the expected shape is rejected instead of being spread or trusted.

import type { BinaryRecord, BookRecord, BookmarkRecord, ChapterCompletionRecord, JournalRecord, NoteRecord, ProgressRecord, ReaderPreferences, ReadingSessionRecord, ReadingStatus, SavedLocation } from './types';
import { isDateKey } from './localDate';
import { JOURNAL_KINDS, READING_STATUSES } from './types';

type Plain = Record<string, unknown>;

function isPlainObject(value: unknown): value is Plain {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isStatus(value: unknown): value is ReadingStatus {
  return typeof value === 'string' && (READING_STATUSES as readonly string[]).includes(value);
}

export function isBookRecord(value: unknown): value is BookRecord {
  if (!isPlainObject(value)) return false;
  return (
    typeof value.id === 'string' &&
    typeof value.title === 'string' &&
    typeof value.author === 'string' &&
    typeof value.language === 'string' &&
    typeof value.description === 'string' &&
    (value.format === 'epub' || value.format === 'pdf') &&
    typeof value.fileName === 'string' &&
    isFiniteNumber(value.fileSize) &&
    typeof value.contentHash === 'string' &&
    typeof value.addedAt === 'string' &&
    (value.lastOpenedAt === null || typeof value.lastOpenedAt === 'string') &&
    isStatus(value.status) &&
    typeof value.hasCover === 'boolean' &&
    isFiniteNumber(value.sectionCount) &&
    Array.isArray(value.warnings) &&
    value.warnings.every(item => typeof item === 'string')
  );
}

/**
 * Reads older but recoverable book metadata without hiding the user's book. Earlier releases
 * did not always persist the newer optional metadata fields. Only the identity, title and format
 * are essential; missing descriptive fields receive safe defaults and the original file stays intact.
 */
export function normalizeBookRecord(value: unknown, fileMediaType?: string): BookRecord | null {
  if (!isPlainObject(value)) return null;
  const id = typeof value.id === 'string' ? value.id : '';
  const fileName = typeof value.fileName === 'string' && value.fileName.trim() ? value.fileName.trim() : '';
  const extension = fileName.toLowerCase().match(/\.(epub|pdf)$/)?.[1];
  const media = (fileMediaType ?? '').toLowerCase();
  const inferredFormat = extension === 'epub' || extension === 'pdf' ? extension
    : media.includes('pdf') ? 'pdf'
      : media.includes('epub') || media.includes('zip') ? 'epub' : null;
  const format = value.format === 'epub' || value.format === 'pdf' ? value.format : inferredFormat;
  if (!id || !format) return null;
  const titleFromName = fileName.replace(/\.(epub|pdf)$/i, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
  const hasStoredTitle = typeof value.title === 'string' && value.title.trim() !== '';
  const title = hasStoredTitle ? (value.title as string).trim() : (titleFromName || `Recovered ${format.toUpperCase()} book`);
  if (!title) return null;
  const author = typeof value.author === 'string' ? value.author : '';
  const language = typeof value.language === 'string' ? value.language : '';
  const description = typeof value.description === 'string' ? value.description : '';
  const resolvedFileName = fileName || `${title}.${format}`;
  const fileSize = isFiniteNumber(value.fileSize) && value.fileSize >= 0 ? value.fileSize : 0;
  const contentHash = typeof value.contentHash === 'string' && value.contentHash ? value.contentHash : `legacy-${id}`;
  const addedAt = typeof value.addedAt === 'string' ? value.addedAt : new Date(0).toISOString();
  const lastOpenedAt = value.lastOpenedAt === null || typeof value.lastOpenedAt === 'string' ? value.lastOpenedAt : null;
  const status = isStatus(value.status) ? value.status : 'want';
  const hasCover = typeof value.hasCover === 'boolean' ? value.hasCover : false;
  const sectionCount = isFiniteNumber(value.sectionCount) && value.sectionCount > 0 ? Math.floor(value.sectionCount) : 1;
  const warnings = Array.isArray(value.warnings) ? value.warnings.filter((item): item is string => typeof item === 'string') : [];
  if (!hasStoredTitle && !titleFromName && !warnings.includes('The original title was unavailable; a recovery title is shown.')) {
    warnings.push('The original title was unavailable; a recovery title is shown.');
  }
  return { id, title, author, language, description, format, fileName: resolvedFileName, fileSize, contentHash, addedAt, lastOpenedAt, status, hasCover, sectionCount, warnings };
}

/** Checks a stored reading session. Every day key must be a real-looking date with a non-negative whole number of ms. */
export function isReadingSessionRecord(value: unknown): value is ReadingSessionRecord {
  if (!isPlainObject(value)) return false;
  if (typeof value.id !== 'string' || typeof value.bookId !== 'string') return false;
  if (typeof value.startedAt !== 'string' || typeof value.updatedAt !== 'string') return false;
  if (typeof value.open !== 'boolean' || !isPlainObject(value.days)) return false;
  return Object.entries(value.days).every(([date, ms]) => isDateKey(date) && isFiniteNumber(ms) && Number.isInteger(ms) && ms >= 0);
}

/** Checks a stored chapter completion. */
export function isChapterCompletionRecord(value: unknown): value is ChapterCompletionRecord {
  return (
    isPlainObject(value) &&
    typeof value.id === 'string' &&
    typeof value.bookId === 'string' &&
    isFiniteNumber(value.sectionIndex) &&
    Number.isInteger(value.sectionIndex) &&
    value.sectionIndex >= 0 &&
    isDateKey(value.date) &&
    typeof value.completedAt === 'string'
  );
}

export function isBinaryRecord(value: unknown): value is BinaryRecord {
  return (
    isPlainObject(value) &&
    typeof value.bookId === 'string' &&
    value.data instanceof ArrayBuffer &&
    typeof value.mediaType === 'string'
  );
}

export function isProgressRecord(value: unknown): value is ProgressRecord {
  return (
    isPlainObject(value) &&
    typeof value.bookId === 'string' &&
    isFiniteNumber(value.sectionIndex) &&
    isFiniteNumber(value.fraction) &&
    isFiniteNumber(value.percent) &&
    typeof value.updatedAt === 'string'
  );
}

/** Returns a safe preferences object. Unknown or invalid values fall back to the defaults. */
export function sanitizePreferences(value: unknown, defaults: ReaderPreferences): ReaderPreferences {
  if (!isPlainObject(value)) return defaults;
  const pick = <T extends string>(candidate: unknown, allowed: readonly T[], fallback: T): T =>
    typeof candidate === 'string' && (allowed as readonly string[]).includes(candidate) ? (candidate as T) : fallback;
  const range = (candidate: unknown, min: number, max: number, fallback: number): number =>
    isFiniteNumber(candidate) ? Math.min(max, Math.max(min, candidate)) : fallback;
  return {
    mode: pick(value.mode, ['slide', 'scroll'] as const, defaults.mode),
    theme: pick(value.theme, ['light', 'dark', 'sepia'] as const, defaults.theme),
    font: pick(value.font, ['serif', 'sans'] as const, defaults.font),
    fontSize: range(value.fontSize, 12, 32, defaults.fontSize),
    lineHeight: range(value.lineHeight, 1.2, 2.4, defaults.lineHeight),
    paragraphSpacing: range(value.paragraphSpacing, 0, 2, defaults.paragraphSpacing),
    margin: pick(value.margin, ['narrow', 'medium', 'wide'] as const, defaults.margin),
  };
}

/** A saved place. Sections and fractions must be in range, so a corrupted place is never used. */
export function isSavedLocation(value: unknown): value is SavedLocation {
  return (
    isPlainObject(value) &&
    typeof value.chapterId === 'string' &&
    typeof value.chapterTitle === 'string' &&
    isFiniteNumber(value.sectionIndex) &&
    Number.isInteger(value.sectionIndex) &&
    value.sectionIndex >= 0 &&
    isFiniteNumber(value.fraction) &&
    value.fraction >= 0 &&
    value.fraction <= 1
  );
}

function hasTimestamps(value: Plain): boolean {
  return typeof value.createdAt === 'string' && typeof value.updatedAt === 'string';
}

export function isBookmarkRecord(value: unknown): value is BookmarkRecord {
  return (
    isPlainObject(value) &&
    typeof value.id === 'string' &&
    typeof value.bookId === 'string' &&
    typeof value.title === 'string' &&
    isSavedLocation(value.location) &&
    isFiniteNumber(value.positionBucket) &&
    hasTimestamps(value)
  );
}

export function isNoteRecord(value: unknown): value is NoteRecord {
  return (
    isPlainObject(value) &&
    typeof value.id === 'string' &&
    typeof value.bookId === 'string' &&
    typeof value.body === 'string' &&
    (value.location === null || isSavedLocation(value.location)) &&
    hasTimestamps(value)
  );
}

export function isJournalRecord(value: unknown): value is JournalRecord {
  return (
    isPlainObject(value) &&
    typeof value.id === 'string' &&
    typeof value.bookId === 'string' &&
    typeof value.kind === 'string' &&
    (JOURNAL_KINDS as readonly string[]).includes(value.kind) &&
    typeof value.body === 'string' &&
    (value.location === null || isSavedLocation(value.location)) &&
    hasTimestamps(value)
  );
}
