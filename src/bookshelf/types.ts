// Bookshelf data model. Books, their binary files, covers, reading progress, and reader
// preferences are stored in IndexedDB (see db.ts). Browser key-value storage is never used for them.

export type BookFormat = 'epub' | 'pdf';

export type ReadingStatus = 'want' | 'current' | 'completed';

export const READING_STATUSES: readonly ReadingStatus[] = ['want', 'current', 'completed'];

export const STATUS_LABELS: Record<ReadingStatus, string> = {
  want: 'Want to Read',
  current: 'Currently Reading',
  completed: 'Completed',
};

/** One stored book. Large binary data lives in separate stores, keyed by `id`. */
export type BookRecord = {
  id: string;
  title: string;
  author: string;
  language: string;
  description: string;
  format: BookFormat;
  fileName: string;
  fileSize: number;
  /** SHA-256 of the file bytes. Duplicate imports are checked against this value. */
  contentHash: string;
  addedAt: string;
  lastOpenedAt: string | null;
  status: ReadingStatus;
  hasCover: boolean;
  /** Number of readable sections: spine items for EPUB, pages for PDF. */
  sectionCount: number;
  /** Notes about missing or inferred metadata, shown in the book details. */
  warnings: string[];
};


/** Binary payload (book file or cover) stored as an ArrayBuffer, keyed by book id. */
export type BinaryRecord = {
  bookId: string;
  data: ArrayBuffer;
  mediaType: string;
};

/**
 * Last reading position. For EPUB, `sectionIndex` is the spine index and `fraction` is the
 * position inside that section (0–1). For PDF, `sectionIndex` is the zero-based page and
 * `fraction` is always 0.
 */
export type ProgressRecord = {
  bookId: string;
  sectionIndex: number;
  fraction: number;
  percent: number;
  updatedAt: string;
};

export type ReaderMode = 'slide' | 'scroll';
export type ReaderTheme = 'light' | 'dark' | 'sepia';
export type ReaderFont = 'serif' | 'sans';
export type ReaderMargin = 'narrow' | 'medium' | 'wide';

export type ReaderPreferences = {
  mode: ReaderMode;
  theme: ReaderTheme;
  font: ReaderFont;
  /** Body text size in pixels. */
  fontSize: number;
  /** Unitless line height. */
  lineHeight: number;
  /** Space between paragraphs, in em. */
  paragraphSpacing: number;
  margin: ReaderMargin;
};

export type TocItem = {
  title: string;
  /** Full path inside the EPUB archive, with any #fragment kept. */
  href: string;
  depth: number;
};

/** A place in a book. For EPUB, `sectionIndex` is the spine index; for PDF, the zero-based page. */
export type SavedLocation = {
  chapterId: string;
  chapterTitle: string;
  sectionIndex: number;
  /** Position inside the section, 0–1. Always 0 for PDF pages. */
  fraction: number;
};

export type BookmarkRecord = {
  id: string;
  bookId: string;
  title: string;
  location: SavedLocation;
  /** Fraction rounded to whole percent, so nearby positions count as the same place. */
  positionBucket: number;
  createdAt: string;
  updatedAt: string;
};

export type NoteRecord = {
  id: string;
  bookId: string;
  body: string;
  /** Null for a standalone note that is not linked to a place in the book. */
  location: SavedLocation | null;
  createdAt: string;
  updatedAt: string;
};

export type JournalKind = 'summary' | 'reflection' | 'review' | 'quote';

export const JOURNAL_KINDS: readonly JournalKind[] = ['summary', 'reflection', 'review', 'quote'];

export const JOURNAL_LABELS: Record<JournalKind, string> = {
  summary: 'Chapter summary',
  reflection: 'Reflection',
  review: 'Book review',
  quote: 'Favourite quote',
};

/**
 * One reading session: one opening of the reader. `days` holds the counted active milliseconds per
 * local date (YYYY-MM-DD), so a session that crosses midnight is split across the days it touched.
 * `open` is true while the reader is open or was interrupted without a clean close.
 */
export type ReadingSessionRecord = {
  id: string;
  bookId: string;
  startedAt: string;
  updatedAt: string;
  open: boolean;
  days: Record<string, number>;
};

/** A chapter finished by reading on to the next chapter in order. One record per book and section. */
export type ChapterCompletionRecord = {
  /** `${bookId}:${sectionIndex}`, so the same chapter cannot be recorded twice. */
  id: string;
  bookId: string;
  sectionIndex: number;
  /** Local date the chapter was completed on. */
  date: string;
  completedAt: string;
};

export type JournalRecord = {
  id: string;
  bookId: string;
  kind: JournalKind;
  body: string;
  location: SavedLocation | null;
  createdAt: string;
  updatedAt: string;
};
