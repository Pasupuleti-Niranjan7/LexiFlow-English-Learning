import { BookshelfError, storageErrorFrom } from './errors';

// IndexedDB schema for the Bookshelf. Separate stores keep the large binary payloads (book files
// and covers) apart from the small metadata records, so the library list never loads full files.

export const BOOKSHELF_DB_NAME = 'lexiflow-bookshelf';
// Version 2 adds the bookmarks, notes, and journal stores. The upgrade only creates stores that are
// missing, so existing books, files, covers, progress, and preferences are left exactly as they are.
// Version 3 was reserved for an online chapter cache that was removed before release. It is kept so
// that any database already opened at version 3 still opens. The version 3 upgrade creates nothing new.
// Version 4 adds reading sessions and chapter completion stores.
// Version 5 repairs missing indexes on an existing books store. It never clears or recreates data.
// A database saved by a newer version (higher number) is refused with a clear message, never reset.
export const BOOKSHELF_DB_VERSION = 5;

export const STORE = {
  books: 'books',
  files: 'files',
  covers: 'covers',
  progress: 'progress',
  preferences: 'preferences',
  bookmarks: 'bookmarks',
  notes: 'notes',
  journal: 'journal',
  readingSessions: 'readingSessions',
  chapterCompletions: 'chapterCompletions',
} as const;

/** Stores that hold reading activity for one book. They are removed together with the book. */
export const ACTIVITY_STORES = [STORE.readingSessions, STORE.chapterCompletions] as const;

/** Stores that hold a book's reading annotations. They are removed together with the book. */
export const ANNOTATION_STORES = [STORE.bookmarks, STORE.notes, STORE.journal] as const;

export function openBookshelfDb(factory: IDBFactory | undefined = globalThis.indexedDB, name = BOOKSHELF_DB_NAME): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!factory) {
      reject(new BookshelfError('unavailable', 'Browser storage is not available in this browser, so the Bookshelf cannot open.'));
      return;
    }
    let request: IDBOpenDBRequest;
    try {
      request = factory.open(name, BOOKSHELF_DB_VERSION);
    } catch (error) {
      reject(storageErrorFrom(error));
      return;
    }
    // Set once the caller has received an answer. A connection that opens after a blocked attempt
    // was already reported is closed at once, so it cannot hold the database open.
    let settled = false;
    request.onupgradeneeded = () => {
      // Upgrades only create stores that are missing. Existing stores and their rows are never
      // deleted or rebuilt, so data saved by an earlier version survives the upgrade.
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE.books)) {
        const books = db.createObjectStore(STORE.books, { keyPath: 'id' });
        books.createIndex('contentHash', 'contentHash');
        books.createIndex('status', 'status');
        books.createIndex('addedAt', 'addedAt');
        books.createIndex('lastOpenedAt', 'lastOpenedAt');
      }
      // Existing installations may already have the books store but lack indexes expected by
      // newer code. Add missing indexes during this versioned upgrade; never recreate the store.
      const booksStore = request.transaction?.objectStore(STORE.books);
      if (booksStore) {
        if (!booksStore.indexNames.contains('contentHash')) booksStore.createIndex('contentHash', 'contentHash');
        if (!booksStore.indexNames.contains('status')) booksStore.createIndex('status', 'status');
        if (!booksStore.indexNames.contains('addedAt')) booksStore.createIndex('addedAt', 'addedAt');
        if (!booksStore.indexNames.contains('lastOpenedAt')) booksStore.createIndex('lastOpenedAt', 'lastOpenedAt');
      }
      if (!db.objectStoreNames.contains(STORE.files)) db.createObjectStore(STORE.files, { keyPath: 'bookId' });
      if (!db.objectStoreNames.contains(STORE.covers)) db.createObjectStore(STORE.covers, { keyPath: 'bookId' });
      if (!db.objectStoreNames.contains(STORE.progress)) db.createObjectStore(STORE.progress, { keyPath: 'bookId' });
      if (!db.objectStoreNames.contains(STORE.preferences)) db.createObjectStore(STORE.preferences, { keyPath: 'key' });
      if (!db.objectStoreNames.contains(STORE.bookmarks)) {
        const bookmarks = db.createObjectStore(STORE.bookmarks, { keyPath: 'id' });
        bookmarks.createIndex('bookId', 'bookId');
        // One bookmark per book, section, and 1% position: the database refuses a second one.
        bookmarks.createIndex('position', ['bookId', 'location.sectionIndex', 'positionBucket'], { unique: true });
      }
      if (!db.objectStoreNames.contains(STORE.notes)) db.createObjectStore(STORE.notes, { keyPath: 'id' }).createIndex('bookId', 'bookId');
      if (!db.objectStoreNames.contains(STORE.journal)) db.createObjectStore(STORE.journal, { keyPath: 'id' }).createIndex('bookId', 'bookId');
      if (!db.objectStoreNames.contains(STORE.readingSessions)) {
        db.createObjectStore(STORE.readingSessions, { keyPath: 'id' }).createIndex('bookId', 'bookId');
      }
      if (!db.objectStoreNames.contains(STORE.chapterCompletions)) {
        db.createObjectStore(STORE.chapterCompletions, { keyPath: 'id' }).createIndex('bookId', 'bookId');
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      if (settled) {
        db.close();
        return;
      }
      settled = true;
      resolve(db);
    };
    request.onerror = () => {
      if (settled) return;
      settled = true;
      reject(storageErrorFrom(request.error));
    };
    request.onblocked = () => {
      if (settled) return;
      settled = true;
      reject(new BookshelfError('unavailable', 'The Bookshelf database is open in another tab. Close other LexiFlow tabs and try again.'));
    };
  });
}

export function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Database request failed.'));
  });
}

export function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error('Database transaction failed.'));
    transaction.onabort = () => reject(transaction.error ?? new Error('Database transaction was aborted.'));
  });
}
