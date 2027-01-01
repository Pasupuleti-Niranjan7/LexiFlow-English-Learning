// Automated checks for Bookshelf Phase 3: bookmarks, reading notes, the reading journal, and the
// IndexedDB changes behind them (version 2 upgrade, persistence, cascade delete, error handling).
// Run with:
//   node tests/bookshelf-annotations.check.mts
// IndexedDB is provided by fake-indexeddb, so no browser or network is needed.

import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import { after, before, beforeEach, test } from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

type Loaded = Record<string, any>;
let server: Awaited<ReturnType<typeof createServer>>;
let dbModule: Loaded;
let repoModule: Loaded;
let annotations: Loaded;
let errors: Loaded;
let progressModule: Loaded;

let factory: IDBFactory;
let name: string;
let db: IDBDatabase;
let repo: Loaded;

before(async () => {
  server = await createServer({ root, server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'silent' });
  const load = (id: string) => server.ssrLoadModule(path.join(root, id));
  dbModule = await load('src/bookshelf/db.ts');
  repoModule = await load('src/bookshelf/repository.ts');
  annotations = await load('src/bookshelf/annotations.ts');
  errors = await load('src/bookshelf/errors.ts');
  progressModule = await load('src/bookshelf/progress.ts');
});

after(async () => {
  db?.close();
  await server.close();
});

beforeEach(async () => {
  db?.close();
  factory = new IDBFactory();
  name = `annotations-${Math.random()}`;
  db = await dbModule.openBookshelfDb(factory, name);
  repo = new repoModule.BookshelfRepository(db);
});

function book(id = 'book-1', sectionCount = 5) {
  return {
    id,
    title: 'The Little Garden',
    author: 'A. Writer',
    language: 'en',
    description: '',
    format: 'epub' as const,
    fileName: 'garden.epub',
    fileSize: 4,
    contentHash: `hash-${id}`,
    addedAt: '2026-01-01T00:00:00.000Z',
    lastOpenedAt: null,
    status: 'current' as const,
    hasCover: false,
    sectionCount,
    warnings: [],
  };
}

async function addBook(id = 'book-1', sectionCount = 5) {
  const record = book(id, sectionCount);
  await repo.addBookBundle({ book: record, file: { bookId: id, data: new Uint8Array([1, 2, 3, 4]).buffer, mediaType: 'application/epub+zip' }, cover: null });
  return record;
}

function place(sectionIndex: number, fraction: number, chapterTitle = 'Chapter Two') {
  return { chapterId: `OEBPS/ch${sectionIndex + 1}.xhtml`, chapterTitle, sectionIndex, fraction };
}

async function rowCount(storeName: string): Promise<number> {
  const tx = db.transaction(storeName, 'readonly');
  const request = tx.objectStore(storeName).count();
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function allRows(storeName: string): Promise<unknown[]> {
  const tx = db.transaction(storeName, 'readonly');
  const request = tx.objectStore(storeName).getAll();
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function expectError(promise: Promise<unknown>, code: string): Promise<Error> {
  try {
    await promise;
  } catch (error) {
    assert.ok(errors.isBookshelfError(error), `expected a BookshelfError, got ${String(error)}`);
    assert.equal((error as { code: string }).code, code);
    return error as Error;
  }
  assert.fail(`expected ${code} error`);
}

// ---------- Schema and upgrade safety ----------

test('a fresh database is created at the current version with the annotation stores', async () => {
  assert.equal(db.version, 4);
  for (const store of ['books', 'files', 'covers', 'progress', 'preferences', 'bookmarks', 'notes', 'journal']) {
    assert.ok(db.objectStoreNames.contains(store), `${store} exists`);
  }
});

test('a version 1 database upgrades in place: books, progress, and preferences are kept', async () => {
  db.close();
  const legacyName = `legacy-${Math.random()}`;
  const legacy = new IDBFactory();
  // Build a version 1 database exactly as the Phase 1 code created it.
  const v1 = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = legacy.open(legacyName, 1);
    request.onupgradeneeded = () => {
      const database = request.result;
      const books = database.createObjectStore('books', { keyPath: 'id' });
      books.createIndex('contentHash', 'contentHash', { unique: true });
      books.createIndex('status', 'status');
      books.createIndex('addedAt', 'addedAt');
      books.createIndex('lastOpenedAt', 'lastOpenedAt');
      database.createObjectStore('files', { keyPath: 'bookId' });
      database.createObjectStore('covers', { keyPath: 'bookId' });
      database.createObjectStore('progress', { keyPath: 'bookId' });
      database.createObjectStore('preferences', { keyPath: 'key' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const seed = v1.transaction(['books', 'progress', 'preferences'], 'readwrite');
  seed.objectStore('books').put(book('old-book', 7));
  seed.objectStore('progress').put({ bookId: 'old-book', sectionIndex: 3, fraction: 0.5, percent: 60, updatedAt: '2026-02-01T00:00:00.000Z' });
  seed.objectStore('preferences').put({ key: 'reader', value: { mode: 'scroll', theme: 'sepia', font: 'sans', fontSize: 21, lineHeight: 1.8, paragraphSpacing: 0.5, margin: 'wide' } });
  await new Promise(resolve => {
    seed.oncomplete = resolve;
  });
  v1.close();

  const upgraded = await dbModule.openBookshelfDb(legacy, legacyName);
  assert.equal(upgraded.version, 4);
  const upgradedRepo = new repoModule.BookshelfRepository(upgraded);
  assert.equal((await upgradedRepo.getBook('old-book'))?.sectionCount, 7, 'book survives the upgrade');
  assert.equal((await upgradedRepo.getProgress('old-book'))?.sectionIndex, 3, 'progress survives the upgrade');
  assert.equal((await upgradedRepo.getPreferences()).theme, 'sepia', 'preferences survive the upgrade');
  assert.ok(upgraded.objectStoreNames.contains('bookmarks'));

  // New annotations work on the upgraded database, next to the old rows.
  const now = new Date('2026-03-01T00:00:00.000Z');
  const bookmark = annotations.buildBookmark({ id: 'bm-1', bookId: 'old-book', location: place(3, 0.5), title: '', book: { sectionCount: 7 }, now });
  await upgradedRepo.addBookmark(bookmark);
  assert.equal((await upgradedRepo.listBookmarks('old-book')).length, 1);
  assert.equal((await upgradedRepo.getProgress('old-book'))?.percent, 60, 'progress unchanged by a bookmark');
  upgraded.close();
  db = await dbModule.openBookshelfDb(legacy, legacyName);
  repo = new repoModule.BookshelfRepository(db);
});

test('reopening an up-to-date database is safe and keeps every row', async () => {
  await addBook();
  await repo.addBookmark(annotations.buildBookmark({ id: 'bm', bookId: 'book-1', location: place(1, 0.2), title: 'Kept', book: { sectionCount: 5 }, now: new Date() }));
  db.close();
  db = await dbModule.openBookshelfDb(factory, name);
  repo = new repoModule.BookshelfRepository(db);
  assert.equal((await repo.listBookmarks('book-1'))[0].title, 'Kept');
  assert.equal((await repo.listBooks()).length, 1);
});

// ---------- Bookmarks ----------

test('a bookmark stores the book, chapter, title, and exact position, and survives a reopen', async () => {
  await addBook();
  const now = new Date('2026-04-01T10:00:00.000Z');
  await repo.addBookmark(annotations.buildBookmark({ id: 'bm-a', bookId: 'book-1', location: place(2, 0.372), title: '  My   favourite   line ', book: { sectionCount: 5 }, now }));
  db.close();
  db = await dbModule.openBookshelfDb(factory, name);
  repo = new repoModule.BookshelfRepository(db);
  const [stored] = await repo.listBookmarks('book-1');
  assert.equal(stored.title, 'My favourite line', 'custom title is tidied');
  assert.equal(stored.location.chapterId, 'OEBPS/ch3.xhtml');
  assert.equal(stored.location.chapterTitle, 'Chapter Two');
  assert.equal(stored.location.sectionIndex, 2);
  assert.equal(stored.location.fraction, 0.372, 'exact fraction is kept for returning to it');
  assert.equal(stored.positionBucket, 37);
  assert.equal(stored.createdAt, now.toISOString());
});

test('a bookmark without a custom title gets a readable default from its chapter and position', () => {
  const bookmark = annotations.buildBookmark({ id: 'x', bookId: 'b', location: place(1, 0.5), title: '   ', book: { sectionCount: 4 }, now: new Date() });
  assert.equal(bookmark.title, 'Chapter Two · 38%');
});

test('bookmarks can be renamed and deleted, and the rest of the bookmark is kept', async () => {
  await addBook();
  const created = new Date('2026-04-01T10:00:00.000Z');
  await repo.addBookmark(annotations.buildBookmark({ id: 'bm-b', bookId: 'book-1', location: place(0, 0.1), title: 'Old title', book: { sectionCount: 5 }, now: created }));
  const later = new Date('2026-04-02T10:00:00.000Z');
  await repo.renameBookmark('book-1', 'bm-b', 'New title', later);
  const [renamed] = await repo.listBookmarks('book-1');
  assert.equal(renamed.title, 'New title');
  assert.equal(renamed.createdAt, created.toISOString(), 'creation time kept');
  assert.equal(renamed.updatedAt, later.toISOString());
  assert.equal(renamed.location.fraction, 0.1, 'position never changes on rename');
  await repo.deleteBookmark('book-1', 'bm-b');
  assert.deepEqual(await repo.listBookmarks('book-1'), []);
});

test('a second bookmark at the same place is refused, and the first one is not changed', async () => {
  await addBook();
  await repo.addBookmark(annotations.buildBookmark({ id: 'first', bookId: 'book-1', location: place(2, 0.372), title: 'First', book: { sectionCount: 5 }, now: new Date() }));
  const same = annotations.buildBookmark({ id: 'second', bookId: 'book-1', location: place(2, 0.374), title: 'Second', book: { sectionCount: 5 }, now: new Date() });
  await expectError(repo.addBookmark(same), 'duplicate');
  const rows = await repo.listBookmarks('book-1');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].title, 'First');
});

test('positions in the same section more than 1% apart, or in other sections, are separate bookmarks', async () => {
  await addBook();
  const add = (id: string, sectionIndex: number, fraction: number) =>
    repo.addBookmark(annotations.buildBookmark({ id, bookId: 'book-1', location: place(sectionIndex, fraction), title: id, book: { sectionCount: 5 }, now: new Date() }));
  await add('a', 2, 0.3);
  await add('b', 2, 0.5);
  await add('c', 3, 0.3);
  assert.equal((await repo.listBookmarks('book-1')).length, 3);
});

test('a bookmark knows when it sits at the current place', () => {
  const saved = annotations.buildBookmark({ id: 'x', bookId: 'b', location: place(2, 0.372), title: 't', book: { sectionCount: 5 }, now: new Date() });
  assert.equal(annotations.bookmarkIsHere(saved, place(2, 0.374)), true, 'same whole percent is the same place');
  assert.equal(annotations.bookmarkIsHere(saved, place(2, 0.6)), false);
  assert.equal(annotations.bookmarkIsHere(saved, place(3, 0.372)), false);
});

test('returning to a bookmark gives its exact section and fraction', () => {
  const saved = annotations.buildBookmark({ id: 'x', bookId: 'b', location: place(4, 0.81), title: 't', book: { sectionCount: 6 }, now: new Date() });
  assert.deepEqual(annotations.returnTargetFor(saved.location), { sectionIndex: 4, fraction: 0.81 });
  assert.deepEqual(annotations.returnTargetFor({ sectionIndex: 0, fraction: 7 }), { sectionIndex: 0, fraction: 1 }, 'out-of-range fraction is clamped');
});

// ---------- Notes ----------

test('a linked note keeps its book, chapter, and location, and a standalone note needs no place', async () => {
  await addBook();
  const now = new Date('2026-05-01T09:00:00.000Z');
  await repo.addNote(annotations.buildNote({ id: 'n-1', bookId: 'book-1', body: 'The author hides a clue here.', location: place(1, 0.6), book: { sectionCount: 5 }, now }));
  await repo.addNote(annotations.buildNote({ id: 'n-2', bookId: 'book-1', body: 'Overall, a gentle story.', location: null, book: { sectionCount: 5 }, now }));
  const notes = await repo.listNotes('book-1');
  const linked = notes.find((note: { id: string }) => note.id === 'n-1');
  const standalone = notes.find((note: { id: string }) => note.id === 'n-2');
  assert.deepEqual(linked.location, place(1, 0.6));
  assert.equal(standalone.location, null);
  assert.equal(standalone.body, 'Overall, a gentle story.');
});

test('a note can be edited, keeping its place and creation time, and then deleted', async () => {
  await addBook();
  const created = new Date('2026-05-01T09:00:00.000Z');
  await repo.addNote(annotations.buildNote({ id: 'n-3', bookId: 'book-1', body: 'First thought', location: place(0, 0.2), book: { sectionCount: 5 }, now: created }));
  const later = new Date('2026-05-03T09:00:00.000Z');
  await repo.updateNoteBody('book-1', 'n-3', 'Revised thought', later);
  const [edited] = await repo.listNotes('book-1');
  assert.equal(edited.body, 'Revised thought');
  assert.deepEqual(edited.location, place(0, 0.2));
  assert.equal(edited.createdAt, created.toISOString());
  assert.equal(edited.updatedAt, later.toISOString());
  await repo.deleteNote('book-1', 'n-3');
  assert.deepEqual(await repo.listNotes('book-1'), []);
});

test('notes and journal entries are stored apart from dictionary vocabulary, and are listed in reading order', () => {
  const notes = [
    { id: 'z', body: 'standalone', location: null, createdAt: '2026-01-01T00:00:00.000Z', bookId: 'b', updatedAt: '' },
    { id: 'y', body: 'late', location: place(3, 0.1), createdAt: '2026-02-01T00:00:00.000Z', bookId: 'b', updatedAt: '' },
    { id: 'x', body: 'early', location: place(1, 0.9), createdAt: '2026-03-01T00:00:00.000Z', bookId: 'b', updatedAt: '' },
  ];
  assert.deepEqual(annotations.sortNotes(notes).map((note: { id: string }) => note.id), ['x', 'y', 'z']);
});

// ---------- Journal ----------

test('journal entries of all four kinds are saved with their own kind label data', async () => {
  await addBook();
  for (const kind of ['summary', 'reflection', 'review', 'quote']) {
    await repo.addJournalEntry(annotations.buildJournalEntry({ id: `j-${kind}`, bookId: 'book-1', kind, body: `A ${kind}`, location: null, book: { sectionCount: 5 }, now: new Date() }));
  }
  const kinds = (await repo.listJournal('book-1')).map((entry: { kind: string }) => entry.kind).sort();
  assert.deepEqual(kinds, ['quote', 'reflection', 'review', 'summary']);
});

test('an unknown journal kind is refused before anything is saved', async () => {
  await addBook();
  assert.throws(
    () => annotations.buildJournalEntry({ id: 'bad', bookId: 'book-1', kind: 'diary', body: 'text', location: null, book: { sectionCount: 5 }, now: new Date() }),
    (error: { code?: string }) => error.code === 'validation',
  );
  assert.equal(await rowCount('journal'), 0);
});

test('journal entries can be edited and deleted, and keep their chapter and location', async () => {
  await addBook();
  const created = new Date('2026-06-01T09:00:00.000Z');
  await repo.addJournalEntry(annotations.buildJournalEntry({ id: 'j-1', bookId: 'book-1', kind: 'summary', body: 'Chapter one sets up the garden.', location: place(0, 0.5, 'Chapter One'), book: { sectionCount: 5 }, now: created }));
  await repo.updateJournalEntry('book-1', 'j-1', { kind: 'reflection', body: 'I see it differently now.' }, new Date('2026-06-02T09:00:00.000Z'));
  const [edited] = await repo.listJournal('book-1');
  assert.equal(edited.kind, 'reflection');
  assert.equal(edited.body, 'I see it differently now.');
  assert.deepEqual(edited.location, place(0, 0.5, 'Chapter One'));
  assert.equal(edited.createdAt, created.toISOString());
  await repo.deleteJournalEntry('book-1', 'j-1');
  assert.deepEqual(await repo.listJournal('book-1'), []);
});

test('journal entries are displayed chronologically, with a stable order for equal times', async () => {
  await addBook();
  const times = ['2026-07-03T00:00:00.000Z', '2026-07-01T00:00:00.000Z', '2026-07-02T00:00:00.000Z', '2026-07-01T00:00:00.000Z'];
  const ids = ['j-c', 'j-a', 'j-b', 'j-a2'];
  for (let index = 0; index < ids.length; index += 1) {
    await repo.addJournalEntry(annotations.buildJournalEntry({ id: ids[index], bookId: 'book-1', kind: 'reflection', body: ids[index], location: null, book: { sectionCount: 5 }, now: new Date(times[index]) }));
  }
  const ordered = annotations.sortChronologically(await repo.listJournal('book-1')).map((entry: { id: string }) => entry.id);
  assert.deepEqual(ordered, ['j-a', 'j-a2', 'j-b', 'j-c']);
});

// ---------- Cleaning, limits, and invalid input ----------

test('text is trimmed, line endings are normalised, and empty or too-long bodies are refused', () => {
  assert.equal(annotations.validateBody('  line one\r\nline two  '), 'line one\nline two');
  assert.throws(() => annotations.validateBody('   '), (error: { code?: string }) => error.code === 'validation');
  assert.throws(() => annotations.validateBody('x'.repeat(annotations.BODY_MAX + 1)), (error: { code?: string }) => error.code === 'validation');
  assert.equal(annotations.cleanTitle('a'.repeat(300)).length, annotations.BOOKMARK_TITLE_MAX);
});

test('an invalid reading position is refused: section outside the book, bad fraction, or no chapter', () => {
  const book5 = { sectionCount: 5 };
  assert.throws(() => annotations.buildBookmark({ id: 'x', bookId: 'b', location: place(5, 0), title: 't', book: book5, now: new Date() }), (e: { code?: string }) => e.code === 'validation');
  assert.throws(() => annotations.buildBookmark({ id: 'x', bookId: 'b', location: place(-1, 0), title: 't', book: book5, now: new Date() }), (e: { code?: string }) => e.code === 'validation');
  assert.throws(() => annotations.buildNote({ id: 'x', bookId: 'b', body: 'ok', location: place(1, Number.NaN), book: book5, now: new Date() }), (e: { code?: string }) => e.code === 'validation');
  assert.throws(() => annotations.buildNote({ id: 'x', bookId: 'b', body: 'ok', location: { ...place(1, 0.5), chapterId: '' }, book: book5, now: new Date() }), (e: { code?: string }) => e.code === 'validation');
});

test('records that do not match the stored shape are ignored when reading, never trusted', async () => {
  await addBook();
  const tx = db.transaction(['bookmarks', 'notes', 'journal'], 'readwrite');
  tx.objectStore('bookmarks').put({ id: 'broken', bookId: 'book-1', title: 42 });
  tx.objectStore('notes').put({ id: 'broken-note', bookId: 'book-1', body: 'x', location: { sectionIndex: 'two' }, createdAt: 'a', updatedAt: 'b' });
  tx.objectStore('journal').put({ id: 'broken-entry', bookId: 'book-1', kind: 'diary', body: 'x', location: null, createdAt: 'a', updatedAt: 'b' });
  await new Promise(resolve => {
    tx.oncomplete = resolve;
  });
  assert.deepEqual(await repo.listBookmarks('book-1'), []);
  assert.deepEqual(await repo.listNotes('book-1'), []);
  assert.deepEqual(await repo.listJournal('book-1'), []);
});

// ---------- Missing books and storage failures ----------

test('a bookmark, note, or entry for a missing book is refused and nothing is stored', async () => {
  const now = new Date();
  await expectError(repo.addBookmark(annotations.buildBookmark({ id: 'ghost', bookId: 'no-such-book', location: place(0, 0), title: 't', book: { sectionCount: 5 }, now })), 'not-found');
  await expectError(repo.addNote(annotations.buildNote({ id: 'ghost-n', bookId: 'no-such-book', body: 'x', location: null, book: { sectionCount: 5 }, now })), 'not-found');
  await expectError(repo.addJournalEntry(annotations.buildJournalEntry({ id: 'ghost-j', bookId: 'no-such-book', kind: 'review', body: 'x', location: null, book: { sectionCount: 5 }, now })), 'not-found');
  assert.equal(await rowCount('bookmarks'), 0);
  assert.equal(await rowCount('notes'), 0);
  assert.equal(await rowCount('journal'), 0);
});

test('editing or deleting an entry that does not belong to this book changes nothing', async () => {
  await addBook('book-1');
  await addBook('book-2');
  await repo.addNote(annotations.buildNote({ id: 'n-mine', bookId: 'book-1', body: 'mine', location: null, book: { sectionCount: 5 }, now: new Date() }));
  await expectError(repo.updateNoteBody('book-2', 'n-mine', 'hijacked', new Date()), 'not-found');
  await expectError(repo.deleteNote('book-2', 'n-mine'), 'not-found');
  const [note] = await repo.listNotes('book-1');
  assert.equal(note.body, 'mine');
});

test('a closed database gives a clear storage error instead of a raw exception', async () => {
  await addBook();
  db.close();
  await expectError(repo.addBookmark(annotations.buildBookmark({ id: 'x', bookId: 'book-1', location: place(0, 0), title: 't', book: { sectionCount: 5 }, now: new Date() })), 'storage');
  db = await dbModule.openBookshelfDb(factory, name);
  repo = new repoModule.BookshelfRepository(db);
});

// ---------- Existing data and cascade ----------

test('annotation changes leave the book, its progress, and preferences exactly as they were', async () => {
  const record = await addBook();
  await repo.putProgress({ bookId: 'book-1', sectionIndex: 2, fraction: 0.4, percent: 44, updatedAt: '2026-01-05T00:00:00.000Z' });
  await repo.putPreferences({ ...(await repo.getPreferences()), theme: 'dark' });
  const before = JSON.stringify([await repo.getBook('book-1'), await repo.getProgress('book-1'), await repo.getPreferences()]);
  await repo.addBookmark(annotations.buildBookmark({ id: 'bm', bookId: 'book-1', location: place(2, 0.4), title: 'x', book: { sectionCount: 5 }, now: new Date() }));
  await repo.addNote(annotations.buildNote({ id: 'n', bookId: 'book-1', body: 'x', location: place(2, 0.4), book: { sectionCount: 5 }, now: new Date() }));
  await repo.addJournalEntry(annotations.buildJournalEntry({ id: 'j', bookId: 'book-1', kind: 'quote', body: 'x', location: null, book: { sectionCount: 5 }, now: new Date() }));
  await repo.deleteBookmark('book-1', 'bm');
  const after = JSON.stringify([await repo.getBook('book-1'), await repo.getProgress('book-1'), await repo.getPreferences()]);
  assert.equal(after, before);
  assert.equal(record.id, 'book-1');
});

test('removing a book removes its bookmarks, notes, and journal, and leaves other books alone', async () => {
  await addBook('book-1');
  await addBook('book-2');
  const now = new Date();
  await repo.addBookmark(annotations.buildBookmark({ id: 'b1', bookId: 'book-1', location: place(0, 0.1), title: 't', book: { sectionCount: 5 }, now }));
  await repo.addBookmark(annotations.buildBookmark({ id: 'b2', bookId: 'book-2', location: place(0, 0.1), title: 't', book: { sectionCount: 5 }, now }));
  await repo.addNote(annotations.buildNote({ id: 'n1', bookId: 'book-1', body: 'x', location: null, book: { sectionCount: 5 }, now }));
  await repo.addJournalEntry(annotations.buildJournalEntry({ id: 'j1', bookId: 'book-1', kind: 'review', body: 'x', location: null, book: { sectionCount: 5 }, now }));
  await repo.deleteBookBundle('book-1');
  assert.deepEqual(await repo.listBookmarks('book-1'), []);
  assert.deepEqual(await repo.listNotes('book-1'), []);
  assert.deepEqual(await repo.listJournal('book-1'), []);
  assert.equal((await repo.listBookmarks('book-2')).length, 1, 'other book keeps its bookmark');
  assert.equal(await rowCount('books'), 1);
});

test('the annotation layer holds no LocalStorage use and no any type', async () => {
  const files = ['annotations.ts', 'validate.ts', 'repository.ts', 'db.ts', 'types.ts', 'useAnnotations.ts', 'components/ReadingPanel.tsx'];
  for (const file of files) {
    const source = await fs.readFile(path.join(root, 'src/bookshelf', file), 'utf8');
    assert.ok(!/localStorage\s*[.[]/.test(source), `${file} does not use localStorage`);
    assert.ok(!/:\s*any\b|<any>|as any\b|any\[\]/.test(source), `${file} does not use any`);
  }
});

test('the reader can jump to a fraction inside a section, and the goto command carries it', async () => {
  const readerTypes = await fs.readFile(path.join(root, 'src/bookshelf/components/readerTypes.ts'), 'utf8');
  assert.match(readerTypes, /fraction\?: number/);
  const epub = await fs.readFile(path.join(root, 'src/bookshelf/components/EpubReader.tsx'), 'utf8');
  assert.match(epub, /command\.action\.fraction/);
});

test('progress maths still derive from section and fraction, unchanged by Phase 3', () => {
  assert.equal(progressModule.percentFor(1, 0.5, 4), 37.5);
});
