// React hook that owns the Bookshelf database connection and the library state. Components use
// this hook and never open IndexedDB themselves.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { openBookshelfDb } from './db';
import { BookshelfRepository } from './repository';
import { importBookFile, removeBook, resetProgress, setBookStatus, updateBookMetadata, type ImportOutcome } from './importer';
import { isBookshelfError, toBookshelfError } from './errors';
import type { IntegrityReport } from './repository';
import type { BookRecord, ProgressRecord, ReadingStatus } from './types';
import type { MetadataInput } from './library-list';

let repositoryPromise: Promise<BookshelfRepository> | null = null;

/** One shared connection per page load. A failed open is retried on the next call. */
export function getBookshelfRepository(): Promise<BookshelfRepository> {
  if (!repositoryPromise) {
    repositoryPromise = openBookshelfDb()
      .then(db => new BookshelfRepository(db))
      .catch((error: unknown) => {
        repositoryPromise = null;
        throw error;
      });
  }
  return repositoryPromise;
}

export type LibraryStatus = 'loading' | 'ready' | 'error';

export type ImportSummary = { added: number; duplicates: string[]; failures: string[] };

export function summariseImport(results: PromiseSettledResult<ImportOutcome>[], names: string[]): ImportSummary {
  const summary: ImportSummary = { added: 0, duplicates: [], failures: [] };
  results.forEach((result, index) => {
    const name = names[index] ?? 'file';
    if (result.status === 'fulfilled') {
      if (result.value.kind === 'added') summary.added += 1;
      else summary.duplicates.push(result.value.book.title);
    } else {
      const error = toBookshelfError(result.reason, 'invalid-file');
      summary.failures.push(`${name}: ${error.message}`);
    }
  });
  return summary;
}

export function useBookshelf() {
  const [status, setStatus] = useState<LibraryStatus>('loading');
  const [books, setBooks] = useState<BookRecord[]>([]);
  const [progress, setProgress] = useState<Map<string, ProgressRecord>>(new Map());
  const [loadError, setLoadError] = useState<string | null>(null);
  const [missingFiles, setMissingFiles] = useState<ReadonlySet<string>>(new Set());
  const [integrity, setIntegrity] = useState<IntegrityReport | null>(null);
  const repoRef = useRef<BookshelfRepository | null>(null);
  const mounted = useRef(true);

  const repo = useCallback(async (): Promise<BookshelfRepository> => {
    if (!repoRef.current) repoRef.current = await getBookshelfRepository();
    return repoRef.current;
  }, []);

  const refresh = useCallback(async (): Promise<void> => {
    const current = await repo();
    const [list, rows] = await Promise.all([current.listBooks(), current.listProgress()]);
    if (!mounted.current) return;
    setBooks(list);
    setProgress(new Map(rows.map(row => [row.bookId, row])));
  }, [repo]);

  const load = useCallback(async (): Promise<void> => {
    setStatus('loading');
    setLoadError(null);
    try {
      const current = await repo();
      // Read-only: problems are reported, and nothing is deleted without the user asking for it.
      const report = await current.checkIntegrity();
      if (!mounted.current) return;
      setMissingFiles(new Set(report.booksMissingFiles));
      setIntegrity(report);
      await refresh();
      if (mounted.current) setStatus('ready');
    } catch (error: unknown) {
      if (!mounted.current) return;
      setLoadError(
        isBookshelfError(error)
          ? error.message
          : 'The Bookshelf could not open its local storage. Your other data is unaffected.',
      );
      setStatus('error');
    }
  }, [refresh, repo]);

  useEffect(() => {
    mounted.current = true;
    void load();
    return () => {
      mounted.current = false;
    };
  }, [load]);

  /** Runs a library change, then refreshes. Errors become a message instead of an exception. */
  const mutate = useCallback(
    async (action: (current: BookshelfRepository) => Promise<void>): Promise<string | null> => {
      try {
        await action(await repo());
        await refresh();
        return null;
      } catch (error: unknown) {
        return isBookshelfError(error) ? error.message : toBookshelfError(error).message;
      }
    },
    [refresh, repo],
  );

  const importFiles = useCallback(
    async (files: File[]): Promise<ImportSummary> => {
      const current = await repo();
      const results = await Promise.allSettled(files.map(file => importBookFile(current, file)));
      await refresh();
      return summariseImport(results, files.map(file => file.name));
    },
    [refresh, repo],
  );

  const updateMetadata = useCallback(
    (id: string, input: MetadataInput) => mutate(async current => void (await updateBookMetadata(current, id, input))),
    [mutate],
  );
  const changeStatus = useCallback(
    (id: string, next: ReadingStatus) => mutate(async current => void (await setBookStatus(current, id, next))),
    [mutate],
  );
  const clearProgress = useCallback((id: string) => mutate(current => resetProgress(current, id)), [mutate]);
  const deleteBook = useCallback((id: string) => mutate(current => removeBook(current, id)), [mutate]);

  /** Removes leftover rows from books that are no longer in the library. Run only when the user asks. */
  const repairIntegrity = useCallback(async (): Promise<string> => {
    try {
      const current = await repo();
      const removed = await current.repairOrphans(await current.checkIntegrity());
      const report = await current.checkIntegrity();
      if (mounted.current) setIntegrity(report);
      await refresh();
      if (removed === 0) return 'There was nothing to remove.';
      return `${removed} leftover item${removed === 1 ? '' : 's'} removed. Your books and their notes were not changed.`;
    } catch (error: unknown) {
      return isBookshelfError(error) ? error.message : toBookshelfError(error).message;
    }
  }, [refresh, repo]);

  const bookById = useMemo(() => new Map(books.map(book => [book.id, book])), [books]);

  return {
    status,
    loadError,
    books,
    bookById,
    progress,
    missingFiles,
    integrity,
    repairIntegrity,
    retry: load,
    repo,
    importFiles,
    updateMetadata,
    changeStatus,
    clearProgress,
    deleteBook,
    refresh,
  };
}
