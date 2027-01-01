// Reading-position maths. Position is stored as (section index, fraction inside the section),
// which survives font or layout changes. The percentage is derived from it, never stored as truth.

import type { BookRecord, ProgressRecord, ReadingStatus } from './types';

export function clampFraction(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/** Whole-book percentage, 0–100, from the current section and the fraction read within it. */
export function percentFor(sectionIndex: number, fraction: number, sectionCount: number): number {
  if (sectionCount <= 0) return 0;
  const clampedIndex = Math.min(sectionCount - 1, Math.max(0, Math.floor(sectionIndex)));
  const raw = ((clampedIndex + clampFraction(fraction)) / sectionCount) * 100;
  return Math.round(Math.min(100, Math.max(0, raw)) * 10) / 10;
}

export function buildProgress(
  book: Pick<BookRecord, 'id' | 'sectionCount'>,
  sectionIndex: number,
  fraction: number,
  now: Date = new Date(),
): ProgressRecord {
  const clampedIndex = Math.min(Math.max(0, Math.floor(sectionIndex)), Math.max(0, book.sectionCount - 1));
  const clampedFraction = clampFraction(fraction);
  return {
    bookId: book.id,
    sectionIndex: clampedIndex,
    fraction: clampedFraction,
    percent: percentFor(clampedIndex, clampedFraction, book.sectionCount),
    updatedAt: now.toISOString(),
  };
}

/** Status change that happens automatically when a book is first opened. Never downgrades a book. */
export function statusAfterOpening(status: ReadingStatus): ReadingStatus {
  return status === 'want' ? 'current' : status;
}

export function isFinished(progress: ProgressRecord | undefined): boolean {
  return progress !== undefined && progress.percent >= 100;
}
