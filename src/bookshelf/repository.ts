// Repository for all Bookshelf data. Every multi-store change (import, delete) runs in a single
// transaction, so an interrupted operation leaves no half-written book behind.

import { BookshelfError, errorName, isBookshelfError, storageErrorFrom, toBookshelfError } from './errors';
import { ACTIVITY_STORES, ANNOTATION_STORES, STORE, requestToPromise, transactionDone } from './db';
import { isBinaryRecord, isBookRecord, normalizeBookRecord, isBookmarkRecord, isChapterCompletionRecord, isJournalRecord, isNoteRecord, isProgressRecord, isReadingSessionRecord, sanitizePreferences } from './validate';
import { cleanBookmark, cleanCompletion, cleanJournal, cleanNote, cleanProgress, cleanSession, type BookshelfBackup } from './backupData';
import type { BinaryRecord, BookRecord, BookmarkRecord, ChapterCompletionRecord, JournalKind, JournalRecord, NoteRecord, ProgressRecord, ReaderPreferences, ReadingSessionRecord } from './types';
import { DEFAULT_PREFERENCES } from './preferences';
import { GOALS_KEY, sanitizeGoals, type ReadingGoals } from './readingGoals';
import { STALE_SESSION_MS } from './readingSession';

export type BookBundle = { book: BookRecord; file: BinaryRecord; cover: BinaryRecord | null };


export class BookshelfRepository {
  constructor(private readonly db: IDBDatabase) {}

  private async getAllValid<T>(storeName: string, guard: (value: unknown) => value is T): Promise<T[]> {
    const tx = this.db.transaction(storeName, 'readonly');
    const rows = await requestToPromise(tx.objectStore(storeName).getAll());
    await transactionDone(tx);
    return rows.filter(guard);
  }

  async listBooks(): Promise<BookRecord[]> {
    const tx = this.db.transaction(STORE.books, 'readonly');
    const rows: unknown[] = await requestToPromise(tx.objectStore(STORE.books).getAll());
    await transactionDone(tx);
    const normalized = rows.map(row => normalizeBookRecord(row));
    const needsFileHint = rows.map((row, index) => ({ row, index })).filter(({ row, index }) => normalized[index] === null && isPlainRow(row) && typeof row.id === 'string');
    if (needsFileHint.length === 0) return normalized.filter((row): row is BookRecord => row !== null);
    // Only read binary records for metadata that could not be recovered from its own fields.
    // This avoids loading every book file merely to build the shelf list.
    const fileTx = this.db.transaction(STORE.files, 'readonly');
    const hinted = await Promise.all(needsFileHint.map(async ({ row, index }) => {
      const file = await requestToPromise(fileTx.objectStore(STORE.files).get((row as Record<string, unknown>).id as string));
      const mediaType = isPlainRow(file) && typeof file.mediaType === 'string' ? file.mediaType : undefined;
      return { index, book: normalizeBookRecord(row, mediaType) };
    }));
    await transactionDone(fileTx);
    for (const item of hinted) normalized[item.index] = item.book;
    return normalized.filter((row): row is BookRecord => row !== null);
  }

  async getBook(id: string): Promise<BookRecord | undefined> {
    const tx = this.db.transaction(STORE.books, 'readonly');
    const row: unknown = await requestToPromise(tx.objectStore(STORE.books).get(id));
    await transactionDone(tx);
    const direct = normalizeBookRecord(row);
    if (direct) return direct;
    const fileTx = this.db.transaction(STORE.files, 'readonly');
    const file = await requestToPromise(fileTx.objectStore(STORE.files).get(id));
    await transactionDone(fileTx);
    const mediaType = isPlainRow(file) && typeof file.mediaType === 'string' ? file.mediaType : undefined;
    return normalizeBookRecord(row, mediaType) ?? undefined;
  }

  async findBookByHash(contentHash: string): Promise<BookRecord | undefined> {
    // A scan keeps duplicate detection compatible with older IndexedDB stores whose indexes
    // predate the current schema. Libraries are small metadata records; file bytes are not read.
    return (await this.listBooks()).find(book => book.contentHash === contentHash);
  }

  /**
   * Adds a book with its file and cover in one transaction. A duplicate hash aborts everything.
   * If anything fails part-way (including a browser error thrown while queuing a request), the
   * transaction is aborted, so no book is left behind without its file.
   */
  async addBookBundle(bundle: BookBundle): Promise<void> {
    if (!isBookRecord(bundle.book) || !isBinaryRecord(bundle.file) || (bundle.cover !== null && !isBinaryRecord(bundle.cover))) {
      throw new BookshelfError('validation', 'This book could not be saved because its details are incomplete. Nothing was changed.');
    }
    let tx: IDBTransaction | null = null;
    // The error of the book request is recorded, because a duplicate is reported on that request. The
    // transaction's own abort error does not always carry the same name.
    let bookError: unknown = null;
    try {
      tx = this.db.transaction([STORE.books, STORE.files, STORE.covers], 'readwrite');
      const rememberRequestError = (request: IDBRequest) => {
        request.onerror = () => { if (bookError === null) bookError = request.error; };
      };
      const bookAdd = tx.objectStore(STORE.books).add(bundle.book);
      rememberRequestError(bookAdd);
      rememberRequestError(tx.objectStore(STORE.files).put(bundle.file));
      if (bundle.cover) rememberRequestError(tx.objectStore(STORE.covers).put(bundle.cover));
    } catch (error) {
      abortQuietly(tx);
      throw storageErrorFrom(error);
    }
    try {
      await transactionDone(tx);
    } catch (error) {
      if (isNamedError(bookError, 'ConstraintError') || isNamedError(error, 'ConstraintError')) {
        throw new BookshelfError('duplicate', 'This book is already in your library.');
      }
      throw toBookshelfError(bookError ?? error);
    }
  }

  /** Replaces a book's details in one transaction that also checks the book still exists. */
  async updateBook(book: BookRecord): Promise<void> {
    if (!isBookRecord(book)) throw new BookshelfError('validation', 'These book details could not be saved. Nothing was changed.');
    await this.writeWithBook(STORE.books, book.id, store => {
      store.put(book);
    });
  }

  /** Removes the book, its file, cover, reading progress, and annotations together. */
  async deleteBookBundle(id: string): Promise<void> {
    try {
      const tx = this.db.transaction([STORE.books, STORE.files, STORE.covers, STORE.progress, ...ANNOTATION_STORES, ...ACTIVITY_STORES], 'readwrite');
      tx.objectStore(STORE.books).delete(id);
      tx.objectStore(STORE.files).delete(id);
      tx.objectStore(STORE.covers).delete(id);
      tx.objectStore(STORE.progress).delete(id);
      for (const name of [...ANNOTATION_STORES, ...ACTIVITY_STORES]) clearByBook(tx.objectStore(name), id);
      await transactionDone(tx);
    } catch (error) {
      throw toBookshelfError(error);
    }
  }

  async getFile(bookId: string): Promise<BinaryRecord | undefined> {
    const tx = this.db.transaction(STORE.files, 'readonly');
    const row: unknown = await requestToPromise(tx.objectStore(STORE.files).get(bookId));
    await transactionDone(tx);
    return isBinaryRecord(row) ? row : undefined;
  }

  async getCover(bookId: string): Promise<BinaryRecord | undefined> {
    const tx = this.db.transaction(STORE.covers, 'readonly');
    const row: unknown = await requestToPromise(tx.objectStore(STORE.covers).get(bookId));
    await transactionDone(tx);
    return isBinaryRecord(row) ? row : undefined;
  }

  async getProgress(bookId: string): Promise<ProgressRecord | undefined> {
    const tx = this.db.transaction(STORE.progress, 'readonly');
    const row: unknown = await requestToPromise(tx.objectStore(STORE.progress).get(bookId));
    await transactionDone(tx);
    return isProgressRecord(row) ? row : undefined;
  }

  async listProgress(): Promise<ProgressRecord[]> {
    return this.getAllValid(STORE.progress, isProgressRecord);
  }

  /** Saves a reading position. Refused, and nothing is written, if the book no longer exists. */
  async putProgress(progress: ProgressRecord): Promise<void> {
    if (!isProgressRecord(progress)) throw new BookshelfError('validation', 'This reading position could not be saved.');
    await this.writeWithBook(STORE.progress, progress.bookId, store => {
      store.put(progress);
    });
  }

  async deleteProgress(bookId: string): Promise<void> {
    const tx = this.db.transaction(STORE.progress, 'readwrite');
    tx.objectStore(STORE.progress).delete(bookId);
    await transactionDone(tx);
  }

  async getPreferences(): Promise<ReaderPreferences> {
    const tx = this.db.transaction(STORE.preferences, 'readonly');
    const row: unknown = await requestToPromise(tx.objectStore(STORE.preferences).get('reader'));
    await transactionDone(tx);
    const value = row && typeof row === 'object' && 'value' in row ? (row as { value: unknown }).value : undefined;
    return sanitizePreferences(value, DEFAULT_PREFERENCES);
  }

  async putPreferences(preferences: ReaderPreferences): Promise<void> {
    const tx = this.db.transaction(STORE.preferences, 'readwrite');
    tx.objectStore(STORE.preferences).put({ key: 'reader', value: preferences });
    await transactionDone(tx);
  }

  // ---- Bookmarks, notes, and the reading journal ----
  // Each write runs in one transaction that also checks the book still exists. A missing book, a
  // missing or foreign entry, or a duplicate bookmark aborts the whole change, so nothing is half-written.

  async listBookmarks(bookId: string): Promise<BookmarkRecord[]> {
    return this.listByBook(STORE.bookmarks, bookId, isBookmarkRecord);
  }

  async listNotes(bookId: string): Promise<NoteRecord[]> {
    return this.listByBook(STORE.notes, bookId, isNoteRecord);
  }

  async listJournal(bookId: string): Promise<JournalRecord[]> {
    return this.listByBook(STORE.journal, bookId, isJournalRecord);
  }

  /** Adds a bookmark. A second bookmark at the same section and position is refused as a duplicate. */
  async addBookmark(bookmark: BookmarkRecord): Promise<void> {
    if (!isBookmarkRecord(bookmark)) throw new BookshelfError('validation', 'This bookmark could not be saved.');
    await this.writeWithBook(STORE.bookmarks, bookmark.bookId, store => {
      store.add(bookmark);
    });
  }

  async renameBookmark(bookId: string, id: string, title: string, now: Date): Promise<void> {
    await this.updateRow(STORE.bookmarks, bookId, id, isBookmarkRecord, row => ({ ...row, title, updatedAt: now.toISOString() }));
  }

  async deleteBookmark(bookId: string, id: string): Promise<void> {
    await this.deleteRow(STORE.bookmarks, bookId, id);
  }

  async addNote(note: NoteRecord): Promise<void> {
    if (!isNoteRecord(note)) throw new BookshelfError('validation', 'This note could not be saved.');
    await this.writeWithBook(STORE.notes, note.bookId, store => {
      store.add(note);
    });
  }

  async updateNoteBody(bookId: string, id: string, body: string, now: Date): Promise<void> {
    await this.updateRow(STORE.notes, bookId, id, isNoteRecord, row => ({ ...row, body, updatedAt: now.toISOString() }));
  }

  async deleteNote(bookId: string, id: string): Promise<void> {
    await this.deleteRow(STORE.notes, bookId, id);
  }

  async addJournalEntry(entry: JournalRecord): Promise<void> {
    if (!isJournalRecord(entry)) throw new BookshelfError('validation', 'This journal entry could not be saved.');
    await this.writeWithBook(STORE.journal, entry.bookId, store => {
      store.add(entry);
    });
  }

  async updateJournalEntry(bookId: string, id: string, change: { kind: JournalKind; body: string }, now: Date): Promise<void> {
    await this.updateRow(STORE.journal, bookId, id, isJournalRecord, row => ({ ...row, ...change, updatedAt: now.toISOString() }));
  }

  async deleteJournalEntry(bookId: string, id: string): Promise<void> {
    await this.deleteRow(STORE.journal, bookId, id);
  }

  private async listByBook<T extends { bookId: string }>(storeName: string, bookId: string, guard: (value: unknown) => value is T): Promise<T[]> {
    try {
      const tx = this.db.transaction(storeName, 'readonly');
      const rows = await requestToPromise(tx.objectStore(storeName).index('bookId').getAll(bookId));
      await transactionDone(tx);
      return rows.filter(guard).filter(row => row.bookId === bookId);
    } catch (error) {
      throw toBookshelfError(error);
    }
  }

  /** Runs one write with the book check. Errors are mapped to Bookshelf error codes. */
  private async writeWithBook(storeName: string, bookId: string, apply: (store: IDBObjectStore, reject: (error: BookshelfError) => void) => void): Promise<void> {
    let tx: IDBTransaction;
    try {
      tx = this.db.transaction(storeName === STORE.books ? [STORE.books] : [STORE.books, storeName], 'readwrite');
    } catch {
      throw new BookshelfError('storage', 'The Bookshelf storage is not available right now. Nothing was changed.');
    }
    const state: { rejected: BookshelfError | null } = { rejected: null };
    const reject = (error: BookshelfError): void => {
      state.rejected = error;
      tx.abort();
    };
    const bookRequest = tx.objectStore(STORE.books).get(bookId);
    bookRequest.onsuccess = () => {
      if (!isBookRecord(bookRequest.result)) reject(new BookshelfError('not-found', 'This book is no longer in your library.'));
    };
    try {
      apply(tx.objectStore(storeName), reject);
    } catch {
      tx.abort();
    }
    try {
      // Wait for completion or abort. A failed request fires an error event before the transaction
      // records its cause, so the abort event is used, where the cause is available.
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error ?? new Error('Database transaction was aborted.'));
      });
    } catch (error) {
      if (state.rejected) throw state.rejected;
      // Checked by name: the error class differs between browsers and the test IndexedDB library.
      if (isNamedError(error, 'ConstraintError')) {
        throw new BookshelfError('duplicate', 'You already bookmarked this place.');
      }
      throw storageErrorFrom(error);
    }
  }

  private async updateRow<T extends { bookId: string }>(
    storeName: string,
    bookId: string,
    id: string,
    guard: (value: unknown) => value is T,
    next: (row: T) => T,
  ): Promise<void> {
    await this.writeWithBook(storeName, bookId, (store, reject) => {
      const request = store.get(id);
      request.onsuccess = () => {
        const row: unknown = request.result;
        if (!guard(row) || row.bookId !== bookId) {
          reject(new BookshelfError('not-found', 'This item is no longer saved.'));
          return;
        }
        store.put(next(row));
      };
    });
  }

  private async deleteRow(storeName: string, bookId: string, id: string): Promise<void> {
    await this.writeWithBook(storeName, bookId, (store, reject) => {
      const request = store.get(id);
      request.onsuccess = () => {
        const row: unknown = request.result;
        if (typeof row !== 'object' || row === null || (row as { bookId?: unknown }).bookId !== bookId) {
          reject(new BookshelfError('not-found', 'This item is no longer saved.'));
          return;
        }
        store.delete(id);
      };
    });
  }

  // ---- Reading activity: sessions, chapter completions, and goals ----

  async listReadingSessions(): Promise<ReadingSessionRecord[]> {
    return this.getAllValid(STORE.readingSessions, isReadingSessionRecord);
  }

  async listChapterCompletions(): Promise<ChapterCompletionRecord[]> {
    return this.getAllValid(STORE.chapterCompletions, isChapterCompletionRecord);
  }

  /** Saves a session snapshot. Same id replaces the earlier snapshot, so a session is never duplicated. */
  async putReadingSession(session: ReadingSessionRecord): Promise<void> {
    if (!isReadingSessionRecord(session)) throw new BookshelfError('validation', 'This reading session could not be saved.');
    await this.writeWithBook(STORE.readingSessions, session.bookId, store => {
      store.put(session);
    });
  }

  /** Records a finished chapter. Returns false if it was already recorded. */
  async recordChapterCompletion(record: ChapterCompletionRecord): Promise<boolean> {
    if (!isChapterCompletionRecord(record)) throw new BookshelfError('validation', 'This chapter could not be recorded.');
    const tx = this.db.transaction(STORE.chapterCompletions, 'readonly');
    const existing: unknown = await requestToPromise(tx.objectStore(STORE.chapterCompletions).get(record.id));
    await transactionDone(tx);
    if (existing !== undefined) return false;
    await this.writeWithBook(STORE.chapterCompletions, record.bookId, store => {
      store.add(record);
    });
    return true;
  }

  /**
   * Closes sessions left open by an interruption (crash, closed tab, power loss). Only the time that
   * was already checkpointed is kept, so nothing is added. Returns how many were closed.
   */
  async closeStaleReadingSessions(now: Date): Promise<number> {
    const cutoff = now.getTime() - STALE_SESSION_MS;
    const stale = (await this.listReadingSessions()).filter(session => session.open && Date.parse(session.updatedAt) < cutoff);
    if (stale.length === 0) return 0;
    const tx = this.db.transaction(STORE.readingSessions, 'readwrite');
    for (const session of stale) tx.objectStore(STORE.readingSessions).put({ ...session, open: false });
    await transactionDone(tx);
    return stale.length;
  }

  async getReadingGoals(): Promise<ReadingGoals> {
    const tx = this.db.transaction(STORE.preferences, 'readonly');
    const row: unknown = await requestToPromise(tx.objectStore(STORE.preferences).get(GOALS_KEY));
    await transactionDone(tx);
    const value = row && typeof row === 'object' && 'value' in row ? (row as { value: unknown }).value : undefined;
    return sanitizeGoals(value);
  }

  async putReadingGoals(goals: ReadingGoals): Promise<void> {
    const tx = this.db.transaction(STORE.preferences, 'readwrite');
    tx.objectStore(STORE.preferences).put({ key: GOALS_KEY, value: sanitizeGoals(goals) });
    await transactionDone(tx);
  }

  /**
   * Read-only scan for broken links and damaged rows. Nothing is changed.
   * Matching uses raw keys, so a book whose saved details are damaged still counts as present:
   * its file, cover, and rows are never reported as orphans.
   */
  async checkIntegrity(): Promise<IntegrityReport> {
    const names = [STORE.books, STORE.files, STORE.covers, STORE.progress, STORE.bookmarks, STORE.notes, STORE.journal, STORE.readingSessions, STORE.chapterCompletions];
    const tx = this.db.transaction(names, 'readonly');
    // Files and covers are checked by key only. Reading their payloads would load whole books into memory.
    const bookRows: unknown[] = await requestToPromise(tx.objectStore(STORE.books).getAll());
    const fileKeys = await requestToPromise(tx.objectStore(STORE.files).getAllKeys());
    const coverKeys = await requestToPromise(tx.objectStore(STORE.covers).getAllKeys());
    const progressRows: unknown[] = await requestToPromise(tx.objectStore(STORE.progress).getAll());
    const bookmarkRows: unknown[] = await requestToPromise(tx.objectStore(STORE.bookmarks).getAll());
    const noteRows: unknown[] = await requestToPromise(tx.objectStore(STORE.notes).getAll());
    const journalRows: unknown[] = await requestToPromise(tx.objectStore(STORE.journal).getAll());
    const sessionRows: unknown[] = await requestToPromise(tx.objectStore(STORE.readingSessions).getAll());
    const completionRows: unknown[] = await requestToPromise(tx.objectStore(STORE.chapterCompletions).getAll());
    const normalizedBooks = bookRows.map(row => normalizeBookRecord(row));
    const fileStore = tx.objectStore(STORE.files);
    const fileHintRows = bookRows.map((row, index) => ({ row, index })).filter(({ row, index }) => normalizedBooks[index] === null && isPlainRow(row) && typeof row.id === 'string');
    const recovered = await Promise.all(fileHintRows.map(async ({ row, index }) => {
      const file = await requestToPromise(fileStore.get((row as Record<string, unknown>).id as string));
      const mediaType = isPlainRow(file) && typeof file.mediaType === 'string' ? file.mediaType : undefined;
      return { index, book: normalizeBookRecord(row, mediaType) };
    }));
    await transactionDone(tx);
    for (const item of recovered) normalizedBooks[item.index] = item.book;
    const books = normalizedBooks.filter((row): row is BookRecord => row !== null);
    const liveIds = new Set(bookRows.map(rowId).filter(isString));
    const files = new Set(fileKeys.map(String));
    const covers = new Set(coverKeys.map(String));
    const invalidRows: InvalidRow[] = [];

    const booksDamaged = normalizedBooks.flatMap((row, index) => row === null ? [rowId(bookRows[index]) ?? 'unknown book'] : []);
    const progress = splitRows(STORE.progress, progressRows, isProgressRecord, row => (isPlainRow(row) && typeof row.bookId === 'string' ? row.bookId : null), liveIds, invalidRows);
    const bookmarks = splitRows(STORE.bookmarks, bookmarkRows, isBookmarkRecord, rowId, liveIds, invalidRows);
    const notes = splitRows(STORE.notes, noteRows, isNoteRecord, rowId, liveIds, invalidRows);
    const journal = splitRows(STORE.journal, journalRows, isJournalRecord, rowId, liveIds, invalidRows);
    const sessions = splitRows(STORE.readingSessions, sessionRows, isReadingSessionRecord, rowId, liveIds, invalidRows);
    const completions = splitRows(STORE.chapterCompletions, completionRows, isChapterCompletionRecord, rowId, liveIds, invalidRows);

    return {
      booksMissingFiles: books.filter(book => !files.has(book.id)).map(book => book.id),
      booksMissingCovers: books.filter(book => book.hasCover && !covers.has(book.id)).map(book => book.id),
      booksDamaged,
      // Raw keys, so a book with damaged details keeps its file and cover.
      orphanFiles: [...files].filter(id => !liveIds.has(id)),
      orphanCovers: [...covers].filter(id => !liveIds.has(id)),
      orphanProgress: progress.orphans,
      orphanBookmarks: bookmarks.orphans,
      orphanNotes: notes.orphans,
      orphanJournal: journal.orphans,
      orphanSessions: sessions.orphans,
      orphanCompletions: completions.orphans,
      invalidRows,
    };
  }

  /**
   * Removes the orphaned rows listed in a report. Only orphans are removed: damaged rows that are still
   * linked to a book are never deleted. Book ids are random and never reused, so an orphan cannot become
   * linked between the check and this repair. Run it only after the user asks for it.
   */
  async repairOrphans(report: IntegrityReport): Promise<number> {
    const total = orphanCount(report);
    if (total === 0) return 0;
    const names = [STORE.files, STORE.covers, STORE.progress, STORE.bookmarks, STORE.notes, STORE.journal, STORE.readingSessions, STORE.chapterCompletions];
    const tx = this.db.transaction(names, 'readwrite');
    const remove = (store: string, ids: readonly string[]) => ids.forEach(id => tx.objectStore(store).delete(id));
    remove(STORE.files, report.orphanFiles);
    remove(STORE.covers, report.orphanCovers);
    remove(STORE.progress, report.orphanProgress);
    remove(STORE.bookmarks, report.orphanBookmarks);
    remove(STORE.notes, report.orphanNotes);
    remove(STORE.journal, report.orphanJournal);
    remove(STORE.readingSessions, report.orphanSessions);
    remove(STORE.chapterCompletions, report.orphanCompletions);
    await transactionDone(tx);
    return total;
  }

  // ---- Backup section: exported and restored through the same validation as the rest of the data ----

  /** Collects the Bookshelf data for a backup. Books are identified by content hash, not by device id. */
  async exportBookshelfBackup(): Promise<BookshelfBackup> {
    const books = (await this.listBooks()).map(book => ({ id: book.id, contentHash: book.contentHash }));
    const live = new Set(books.map(book => book.id));
    const linked = <T extends { bookId: string }>(rows: T[]): T[] => rows.filter(row => live.has(row.bookId));
    const [progress, bookmarks, notes, journal, readingSessions, chapterCompletions, reader, goals] = await Promise.all([
      this.listAllProgress(),
      this.listAllBy(STORE.bookmarks, isBookmarkRecord),
      this.listAllBy(STORE.notes, isNoteRecord),
      this.listAllBy(STORE.journal, isJournalRecord),
      this.listReadingSessions(),
      this.listChapterCompletions(),
      this.getPreferences(),
      this.getReadingGoals(),
    ]);
    return {
      books,
      progress: keepClean(linked(progress), cleanProgress),
      bookmarks: keepClean(linked(bookmarks), cleanBookmark),
      notes: keepClean(linked(notes), cleanNote),
      journal: keepClean(linked(journal), cleanJournal),
      readingSessions: keepClean(linked(readingSessions), cleanSession),
      chapterCompletions: keepClean(linked(chapterCompletions), cleanCompletion),
      reader,
      goals,
    };
  }

  private async listAllProgress(): Promise<ProgressRecord[]> {
    return this.getAllValid(STORE.progress, isProgressRecord);
  }

  private async listAllBy<T>(storeName: string, guard: (value: unknown) => value is T): Promise<T[]> {
    return this.getAllValid(storeName, guard);
  }

  /**
   * Adds the backup's Bookshelf data to the books already in this library. Nothing is overwritten:
   * an entry that already exists here (same id, same bookmark place, or an existing preference) is kept
   * as it is. Entries for books that are not in this library are skipped. Everything is written in one
   * transaction, so a failure leaves the database as it was.
   */
  async restoreBookshelfBackup(backup: BookshelfBackup): Promise<BookshelfRestoreSummary> {
    try {
      return await this.applyBookshelfBackup(backup);
    } catch (error) {
      if (isBookshelfError(error)) throw error;
      throw new BookshelfError('storage', 'The Bookshelf part of the backup could not be restored. Nothing was changed.');
    }
  }

  private async applyBookshelfBackup(backup: BookshelfBackup): Promise<BookshelfRestoreSummary> {
    const localBooks = await this.listBooks();
    const byHash = new Map(localBooks.map(book => [book.contentHash, book.id]));
    const localId = new Map<string, string>();
    for (const entry of backup.books) {
      const match = byHash.get(entry.contentHash);
      if (match) localId.set(entry.id, match);
    }
    const summary: BookshelfRestoreSummary = { booksMatched: localId.size, booksNotOnDevice: backup.books.length - localId.size, added: 0, alreadyHere: 0, skippedNoBook: 0 };

    const existingProgress = await this.keysOf(STORE.progress);
    const existingBookmarks = await this.keysOf(STORE.bookmarks);
    const existingNotes = await this.keysOf(STORE.notes);
    const existingJournal = await this.keysOf(STORE.journal);
    const existingSessions = await this.keysOf(STORE.readingSessions);
    const existingCompletions = await this.keysOf(STORE.chapterCompletions);
    const existingPreferences = await this.keysOf(STORE.preferences);
    const existingPositions = await this.bookmarkPositions();

    const tx = this.db.transaction([STORE.progress, STORE.bookmarks, STORE.notes, STORE.journal, STORE.readingSessions, STORE.chapterCompletions, STORE.preferences], 'readwrite');
    let ok = true;
    try {
      // Returns the copy with the local book id, or null when the book is not in this library.
      const attach = <T extends { bookId: string }>(row: T): T | null => {
        const id = localId.get(row.bookId);
        if (id === undefined) {
          summary.skippedNoBook += 1;
          return null;
        }
        return { ...row, bookId: id };
      };
      for (const row of backup.progress) {
        const item = attach(row);
        if (!item) continue;
        if (existingProgress.has(item.bookId)) summary.alreadyHere += 1;
        else { tx.objectStore(STORE.progress).add(item); summary.added += 1; }
      }
      for (const row of backup.bookmarks) {
        const item = attach(row);
        if (!item) continue;
        const position = `${item.bookId}|${item.location.sectionIndex}|${item.positionBucket}`;
        if (existingBookmarks.has(item.id) || existingPositions.has(position)) summary.alreadyHere += 1;
        else { tx.objectStore(STORE.bookmarks).add(item); existingPositions.add(position); summary.added += 1; }
      }
      for (const row of backup.notes) {
        const item = attach(row);
        if (!item) continue;
        if (existingNotes.has(item.id)) summary.alreadyHere += 1;
        else { tx.objectStore(STORE.notes).add(item); summary.added += 1; }
      }
      for (const row of backup.journal) {
        const item = attach(row);
        if (!item) continue;
        if (existingJournal.has(item.id)) summary.alreadyHere += 1;
        else { tx.objectStore(STORE.journal).add(item); summary.added += 1; }
      }
      for (const row of backup.readingSessions) {
        const item = attach(row);
        if (!item) continue;
        if (existingSessions.has(item.id)) summary.alreadyHere += 1;
        else { tx.objectStore(STORE.readingSessions).add(item); summary.added += 1; }
      }
      for (const row of backup.chapterCompletions) {
        const item = attach(row);
        if (!item) continue;
        // Completion ids are "bookId:section", so the id follows the local book.
        const id = `${item.bookId}:${item.sectionIndex}`;
        if (existingCompletions.has(id)) summary.alreadyHere += 1;
        else { tx.objectStore(STORE.chapterCompletions).add({ ...item, id }); summary.added += 1; }
      }
      if (existingPreferences.has('reader')) summary.alreadyHere += 1;
      else { tx.objectStore(STORE.preferences).add({ key: 'reader', value: backup.reader }); summary.added += 1; }
      if (existingPreferences.has(GOALS_KEY)) summary.alreadyHere += 1;
      else { tx.objectStore(STORE.preferences).add({ key: GOALS_KEY, value: sanitizeGoals(backup.goals) }); summary.added += 1; }
    } catch {
      ok = false;
      tx.abort();
    }
    try {
      await transactionDone(tx);
    } catch {
      ok = false;
    }
    if (!ok) throw new BookshelfError('storage', 'The Bookshelf part of the backup could not be restored. Nothing was changed.');
    return summary;
  }

  /** Primary keys of one store, as strings. Used for existence checks. */
  private async keysOf(storeName: string): Promise<Set<string>> {
    const tx = this.db.transaction(storeName, 'readonly');
    const keys = await requestToPromise(tx.objectStore(storeName).getAllKeys());
    await transactionDone(tx);
    return new Set(keys.map(key => String(key)));
  }

  /**
   * The bookmark place keys ("bookId|section|bucket") that are already taken. Read from the index
   * itself, because the index's getAllKeys() returns primary keys, not these place keys.
   */
  private async bookmarkPositions(): Promise<Set<string>> {
    const tx = this.db.transaction(STORE.bookmarks, 'readonly');
    const index = tx.objectStore(STORE.bookmarks).index('position');
    const places = new Set<string>();
    await new Promise<void>((resolve, reject) => {
      const request = index.openKeyCursor();
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) {
          resolve();
          return;
        }
        if (Array.isArray(cursor.key)) places.add(cursor.key.join('|'));
        cursor.continue();
      };
      request.onerror = () => reject(request.error);
    });
    await transactionDone(tx);
    return places;
  }
}

export type InvalidRow = { store: string; key: string };

/** Integrity findings. Orphans are safe to remove (after the user asks); damaged rows are only reported. */
export type IntegrityReport = {
  /** Valid books with no file. They stay in the library and show "file missing". */
  booksMissingFiles: string[];
  /** Valid books whose cover row is missing. The placeholder is shown instead. */
  booksMissingCovers: string[];
  /** Book rows that fail validation. They are hidden from the library and never deleted. */
  booksDamaged: string[];
  orphanFiles: string[];
  orphanCovers: string[];
  orphanProgress: string[];
  orphanBookmarks: string[];
  orphanNotes: string[];
  orphanJournal: string[];
  orphanSessions: string[];
  orphanCompletions: string[];
  /** Rows linked to a book that still exist but fail validation. Kept, and reported only. */
  invalidRows: InvalidRow[];
};

export type BookshelfRestoreSummary = {
  booksMatched: number;
  booksNotOnDevice: number;
  added: number;
  alreadyHere: number;
  skippedNoBook: number;
};

export function orphanCount(report: IntegrityReport): number {
  return (
    report.orphanFiles.length +
    report.orphanCovers.length +
    report.orphanProgress.length +
    report.orphanBookmarks.length +
    report.orphanNotes.length +
    report.orphanJournal.length +
    report.orphanSessions.length +
    report.orphanCompletions.length
  );
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

/** Cleans each row and drops the ones that are not valid. */
function keepClean<T, R>(rows: readonly T[], clean: (value: unknown) => R | null): R[] {
  const out: R[] = [];
  for (const row of rows) {
    const item = clean(row);
    if (item !== null) out.push(item);
  }
  return out;
}

function isPlainRow(row: unknown): row is Record<string, unknown> {
  return typeof row === 'object' && row !== null && !Array.isArray(row);
}

/** The id of a row in a store keyed by `id`. Used for both books and rows that link to a book. */
function rowId(row: unknown): string | null {
  return isPlainRow(row) && typeof row.id === 'string' ? row.id : null;
}

/**
 * Sorts the rows of one store into valid rows, orphans, and damaged rows. A row is an orphan when its
 * book link is missing or points at a book that is not in the database. `keyOf` gives the store key.
 */
function splitRows<T>(
  store: string,
  rows: readonly unknown[],
  guard: (value: unknown) => value is T,
  keyOf: (row: unknown) => string | null,
  liveIds: ReadonlySet<string>,
  invalid: InvalidRow[],
): { valid: T[]; orphans: string[] } {
  const valid: T[] = [];
  const orphans: string[] = [];
  for (const row of rows) {
    const key = keyOf(row);
    if (key === null) {
      // Without a key the row cannot be named in a repair, so it is only reported.
      invalid.push({ store, key: 'unknown' });
      continue;
    }
    const bookId = isPlainRow(row) ? row.bookId : undefined;
    if (store !== STORE.progress && (typeof bookId !== 'string' || !liveIds.has(bookId))) {
      orphans.push(key);
      continue;
    }
    if (store === STORE.progress && !liveIds.has(key)) {
      orphans.push(key);
      continue;
    }
    if (guard(row)) valid.push(row);
    else invalid.push({ store, key });
  }
  return { valid, orphans };
}

/** Deletes every row of one store that belongs to the book. Uses the bookId index. */
function clearByBook(store: IDBObjectStore, bookId: string): void {
  // A plain key is a valid cursor query, so no IDBKeyRange global is needed.
  const request = store.index('bookId').openCursor(bookId);
  request.onsuccess = () => {
    const cursor = request.result;
    if (!cursor) return;
    cursor.delete();
    cursor.continue();
  };
}

/** Aborts a transaction if it exists and is still running. Used on error paths, where a second error must not hide the first. */
function abortQuietly(tx: IDBTransaction | null): void {
  try {
    tx?.abort();
  } catch {
    // Already finished or aborted.
  }
}

function isNamedError(value: unknown, name: string): boolean {
  return errorName(value) === name;
}
