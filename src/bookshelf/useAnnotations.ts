// React hook for one book's bookmarks, notes, and journal. Components use this hook and never
// open IndexedDB directly. Every change is validated, saved in one transaction, then reloaded.
// Failures come back as a readable message, so the interface can show them next to the form.

import { useCallback, useEffect, useRef, useState } from 'react';
import { getBookshelfRepository } from './useBookshelf';
import { newId } from './importer';
import { isBookshelfError, toBookshelfError, BookshelfError } from './errors';
import { buildBookmark, buildJournalEntry, buildNote, cleanTitle, isJournalKind, sortByPosition, sortChronologically, sortNotes, validateBody } from './annotations';
import type { BookRecord, BookmarkRecord, JournalRecord, NoteRecord, SavedLocation } from './types';
import type { BookshelfRepository } from './repository';

export type AnnotationsState = {
  status: 'loading' | 'ready' | 'error';
  error: string | null;
  bookmarks: BookmarkRecord[];
  notes: NoteRecord[];
  journal: JournalRecord[];
};

function messageOf(error: unknown): string {
  return isBookshelfError(error) ? error.message : toBookshelfError(error).message;
}

export function useAnnotations(book: Pick<BookRecord, 'id' | 'sectionCount'>) {
  const [state, setState] = useState<AnnotationsState>({ status: 'loading', error: null, bookmarks: [], notes: [], journal: [] });
  const mounted = useRef(true);
  const { id: bookId, sectionCount } = book;

  const load = useCallback(async (): Promise<void> => {
    try {
      const repo = await getBookshelfRepository();
      const [bookmarks, notes, journal] = await Promise.all([repo.listBookmarks(bookId), repo.listNotes(bookId), repo.listJournal(bookId)]);
      if (!mounted.current) return;
      setState({
        status: 'ready',
        error: null,
        bookmarks: sortByPosition(bookmarks),
        notes: sortNotes(notes),
        journal: sortChronologically(journal),
      });
    } catch (error: unknown) {
      if (mounted.current) setState(previous => ({ ...previous, status: 'error', error: messageOf(error) }));
    }
  }, [bookId]);

  useEffect(() => {
    mounted.current = true;
    void load();
    return () => {
      mounted.current = false;
    };
  }, [load]);

  /** Runs one change, reloads the lists, and returns an error message or null on success. */
  const run = useCallback(
    async (action: (repo: BookshelfRepository) => Promise<void>): Promise<string | null> => {
      try {
        await action(await getBookshelfRepository());
        await load();
        return null;
      } catch (error: unknown) {
        return messageOf(error);
      }
    },
    [load],
  );

  const addBookmark = useCallback(
    (location: SavedLocation, title: string) =>
      run(async repo => {
        const record = buildBookmark({ id: newId(), bookId, location, title, book: { sectionCount }, now: new Date() });
        await repo.addBookmark(record);
      }),
    [bookId, run, sectionCount],
  );

  const renameBookmark = useCallback(
    (id: string, title: string) =>
      run(async repo => {
        const clean = cleanTitle(title);
        if (!clean) throw new BookshelfError('validation', 'Give the bookmark a title.');
        await repo.renameBookmark(bookId, id, clean, new Date());
      }),
    [bookId, run],
  );

  const removeBookmark = useCallback((id: string) => run(repo => repo.deleteBookmark(bookId, id)), [bookId, run]);

  const addNote = useCallback(
    (body: string, location: SavedLocation | null) =>
      run(async repo => {
        const record = buildNote({ id: newId(), bookId, body, location, book: { sectionCount }, now: new Date() });
        await repo.addNote(record);
      }),
    [bookId, run, sectionCount],
  );

  const editNote = useCallback(
    (id: string, body: string) =>
      run(async repo => {
        await repo.updateNoteBody(bookId, id, validateBody(body), new Date());
      }),
    [bookId, run],
  );

  const removeNote = useCallback((id: string) => run(repo => repo.deleteNote(bookId, id)), [bookId, run]);

  const addEntry = useCallback(
    (kind: string, body: string, location: SavedLocation | null) =>
      run(async repo => {
        const record = buildJournalEntry({ id: newId(), bookId, kind, body, location, book: { sectionCount }, now: new Date() });
        await repo.addJournalEntry(record);
      }),
    [bookId, run, sectionCount],
  );

  const editEntry = useCallback(
    (id: string, kind: string, body: string) =>
      run(async repo => {
        if (!isJournalKind(kind)) throw new BookshelfError('validation', 'Choose what kind of entry this is.');
        await repo.updateJournalEntry(bookId, id, { kind, body: validateBody(body) }, new Date());
      }),
    [bookId, run],
  );

  const removeEntry = useCallback((id: string) => run(repo => repo.deleteJournalEntry(bookId, id)), [bookId, run]);

  return { ...state, reload: load, addBookmark, renameBookmark, removeBookmark, addNote, editNote, removeNote, addEntry, editEntry, removeEntry };
}

export type Annotations = ReturnType<typeof useAnnotations>;
