// Errors raised by the Bookshelf. Every failure that reaches the UI carries a stable code,
// so the interface can show a specific message instead of a raw exception.

export type BookshelfErrorCode =
  | 'unsupported-format'
  | 'invalid-file'
  | 'encrypted'
  | 'file-too-large'
  | 'empty-file'
  | 'duplicate'
  | 'not-found'
  | 'storage'
  | 'quota'
  | 'unavailable'
  | 'validation';

export class BookshelfError extends Error {
  code: BookshelfErrorCode;

  constructor(code: BookshelfErrorCode, message: string) {
    super(message);
    this.name = 'BookshelfError';
    this.code = code;
  }
}

export function isBookshelfError(value: unknown): value is BookshelfError {
  return value instanceof BookshelfError;
}

/** Name of a thrown DOM or library error. Checked by name, because browsers and test libraries differ. */
export function errorName(value: unknown): string {
  return typeof value === 'object' && value !== null && 'name' in value && typeof value.name === 'string' ? value.name : '';
}

/**
 * Maps a browser storage failure to a Bookshelf error. Quota errors get their own message, because
 * the fix (free up space) is different from a general failure.
 */
export function storageErrorFrom(value: unknown): BookshelfError {
  if (value instanceof BookshelfError) return value;
  const name = errorName(value);
  if (name === 'QuotaExceededError') {
    return new BookshelfError('quota', 'Browser storage is full. Nothing was changed. Free up space in this browser and try again.');
  }
  if (name === 'VersionError') {
    return new BookshelfError('unavailable', 'Your library was saved by a newer version of LexiFlow, so this version cannot open it. Nothing was changed.');
  }
  return new BookshelfError('storage', 'Your change could not be saved. Nothing was changed.');
}

/** Converts any thrown value into a BookshelfError, without exposing internal details. */
export function toBookshelfError(value: unknown, fallback: BookshelfErrorCode = 'storage'): BookshelfError {
  if (value instanceof BookshelfError) return value;
  if (errorName(value) === 'ConstraintError') {
    return new BookshelfError('duplicate', 'This book is already in your library.');
  }
  if (errorName(value) === 'QuotaExceededError' || errorName(value) === 'VersionError') return storageErrorFrom(value);
  if (value instanceof DOMException) return storageErrorFrom(value);
  return new BookshelfError(fallback, 'Something went wrong while saving. Your library was not changed.');
}
