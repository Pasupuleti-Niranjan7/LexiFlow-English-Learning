// Automated checks for Bookshelf storage reliability (Phase 6).
// Run with:
//   npx tsx tests/bookshelf-storage.check.mts
// IndexedDB is provided by fake-indexeddb. Each test uses its own in-memory database, so no test
// depends on another. The EPUB fixtures are generated in code (the same builder as bookshelf.check).
// No browser, network, or real user data is used. Browser-only behaviour (real quota limits, the
// tab-blocking dialog, and the Settings screen) is NOT covered here.

import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { IDBFactory } from 'fake-indexeddb';
import { after, before, beforeEach, test } from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

type Ssr = (id: string) => Promise<Record<string, any>>;
let load: Ssr;
let server: Awaited<ReturnType<typeof createServer>>;
let repoModule: any;
let importer: any;
let dbModule: any;
let backupData: any;
let backupModule: any;
let integrity: any;
let validation: any;

before(async () => {
  server = await createServer({ root, server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'silent' });
  load = (id: string) => server.ssrLoadModule(path.join(root, id));
  repoModule = await load('src/bookshelf/repository.ts');
  importer = await load('src/bookshelf/importer.ts');
  dbModule = await load('src/bookshelf/db.ts');
  backupData = await load('src/bookshelf/backupData.ts');
  backupModule = await load('src/lib/backup.ts');
  integrity = await load('src/bookshelf/errors.ts');
  validation = await load('src/bookshelf/validate.ts');
});

after(async () => {
  await server?.close();
});

// ---------- fixtures (EPUB and ZIP builders, copied from tests/bookshelf.check.mts) ----------

// ---------- fixtures ----------

type ZipInput = { name: string; data: string; deflate?: boolean; encrypted?: boolean; badCrc?: boolean };

function crcOf(bytes: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let k = 0; k < 8; k += 1) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeZip(entries: ZipInput[]): Uint8Array {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const raw = Buffer.from(entry.data, 'utf8');
    const method = entry.deflate ? 8 : 0;
    const body = entry.deflate ? deflateRawSync(raw) : raw;
    const crc = entry.badCrc ? (crcOf(raw) ^ 0xffff) >>> 0 : crcOf(raw);
    const flags = entry.encrypted ? 1 : 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(flags, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, name, body);
    centrals.push(central, name);
    offset += local.length + name.length + body.length;
  }
  const centralBuffer = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBuffer.length, 12);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...locals, centralBuffer, end]));
}

const CONTAINER = `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`;

function opf(options: { title?: string; creator?: string; cover?: boolean; includeMissingChapter?: boolean } = {}): string {
  const title = options.title === undefined ? 'The Test Book' : options.title;
  const creator = options.creator === undefined ? 'Jane &amp; John Author' : options.creator;
  return `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
${title ? `<dc:title>${title}</dc:title>` : ''}
${creator ? `<dc:creator>${creator}</dc:creator>` : ''}
<dc:language>en</dc:language>
<dc:description>A short test description.</dc:description>
${options.cover ? '<meta name="cover" content="cover-img"/>' : ''}
</metadata>
<manifest>
<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
<item id="c1" href="text/ch1.xhtml" media-type="application/xhtml+xml"/>
<item id="c2" href="text/ch2.xhtml" media-type="application/xhtml+xml"/>
${options.includeMissingChapter ? '<item id="gone" href="text/missing.xhtml" media-type="application/xhtml+xml"/>' : ''}
${options.cover ? '<item id="cover-img" href="images/cover.png" media-type="image/png"/>' : ''}
</manifest>
<spine>
<itemref idref="c1"/>
${options.includeMissingChapter ? '<itemref idref="gone"/>' : ''}
<itemref idref="c2"/>
</spine>
</package>`;
}

const NAV = `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body>
<nav epub:type="toc"><ol>
<li><a href="text/ch1.xhtml">Chapter One</a>
  <ol><li><a href="text/ch1.xhtml#sec2">Section Two</a></li></ol></li>
<li><a href="text/ch2.xhtml">Chapter Two</a></li>
</ol></nav></body></html>`;

function chapter(title: string, body: string): string {
  return `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>${title}</title></head><body><h1>${title}</h1>${body}</body></html>`;
}

function makeEpub(options: Parameters<typeof opf>[0] & { encryption?: string; ncxOnly?: boolean } = {}): Uint8Array {
  const entries: ZipInput[] = [
    { name: 'mimetype', data: 'application/epub+zip' },
    { name: 'META-INF/container.xml', data: CONTAINER, deflate: true },
    { name: 'OEBPS/content.opf', data: opf(options), deflate: true },
    { name: 'OEBPS/nav.xhtml', data: NAV, deflate: true },
    { name: 'OEBPS/text/ch1.xhtml', data: chapter('Chapter One', '<p>First paragraph.</p><p id="sec2">Section body.</p>'), deflate: true },
    { name: 'OEBPS/text/ch2.xhtml', data: chapter('Chapter Two', '<p>Second chapter text.</p>'), deflate: true },
  ];
  if (options.cover) entries.push({ name: 'OEBPS/images/cover.png', data: 'fake-png-bytes' });
  if (options.encryption) entries.push({ name: 'META-INF/encryption.xml', data: options.encryption, deflate: true });
  return makeZip(entries);
}


// ---------- helpers ----------

let factory: IDBFactory;
let db: IDBDatabase;
let repo: any;
let nameCounter = 0;
const NAME = 'lexiflow-bookshelf';

beforeEach(async () => {
  nameCounter += 1;
  factory = new IDBFactory();
  db = await dbModule.openBookshelfDb(factory, `${NAME}-${nameCounter}`);
  repo = new repoModule.BookshelfRepository(db);
});

function fileFrom(bytes: Uint8Array, name: string): File {
  return new File([bytes], name, { type: 'application/epub+zip' });
}

/** Rejects with a BookshelfError whose code matches. Any other error, or no error, fails the test. */
async function expectCode(promise: Promise<unknown>, code: string): Promise<string> {
  try {
    await promise;
  } catch (error: any) {
    assert.equal(error?.code, code, `expected code ${code}, got ${error?.code} (${error?.message})`);
    return String(error.message);
  }
  assert.fail(`expected a ${code} error, but the call succeeded`);
}

const TODAY = '2026-12-31';
const NOW = '2026-12-31T08:00:00.000Z';

function bookRecord(id: string, contentHash: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    title: `Book ${id}`,
    author: 'Author',
    language: 'en',
    description: '',
    format: 'epub',
    fileName: `${id}.epub`,
    fileSize: 10,
    contentHash,
    addedAt: NOW,
    lastOpenedAt: null,
    status: 'want',
    hasCover: false,
    sectionCount: 3,
    warnings: [],
    ...overrides,
  };
}

/** Writes a book and its file straight into the database, without the importer. */
async function putBook(id: string, hash = `hash-${id}`, overrides: Record<string, unknown> = {}) {
  await repo.addBookBundle({ book: bookRecord(id, hash, overrides), file: { bookId: id, data: new ArrayBuffer(8), mediaType: 'application/epub+zip' }, cover: null });
}

function location(section = 0) {
  return { chapterId: `c${section}`, chapterTitle: `Chapter ${section}`, sectionIndex: section, fraction: 0.5 };
}

/** Adds one of every kind of Bookshelf record for a book. */
async function addAnnotations(bookId: string) {
  await repo.putProgress({ bookId, sectionIndex: 1, fraction: 0.4, percent: 44, updatedAt: NOW });
  await repo.addBookmark({ id: `bm-${bookId}`, bookId, title: 'A place', location: location(1), positionBucket: 40, createdAt: NOW, updatedAt: NOW });
  await repo.addNote({ id: `note-${bookId}`, bookId, body: 'Remember this.', location: location(1), createdAt: NOW, updatedAt: NOW });
  await repo.addJournalEntry({ id: `jr-${bookId}`, bookId, kind: 'summary', body: 'Summary text', location: null, createdAt: NOW, updatedAt: NOW });
  await repo.putReadingSession({ id: `sess-${bookId}`, bookId, startedAt: NOW, updatedAt: NOW, open: false, days: { [TODAY]: 60000 } });
  await repo.recordChapterCompletion({ id: `${bookId}:0`, bookId, sectionIndex: 0, date: TODAY, completedAt: NOW });
}

/** Everything stored for one book, as plain data. Used to prove data was not changed. */
async function snapshotBook(bookId: string) {
  return JSON.stringify({
    book: await repo.getBook(bookId),
    progress: await repo.getProgress(bookId),
    bookmarks: await repo.listBookmarks(bookId),
    notes: await repo.listNotes(bookId),
    journal: await repo.listJournal(bookId),
    sessions: (await repo.listReadingSessions()).filter((row: { bookId: string }) => row.bookId === bookId),
    completions: (await repo.listChapterCompletions()).filter((row: { bookId: string }) => row.bookId === bookId),
  });
}

/**
 * A database whose access to one store throws, as a browser fault would, after earlier requests in the
 * same transaction were already queued. Used to check that a failure rolls everything back.
 */
function faultyDb(real: IDBDatabase, failingStore: string): IDBDatabase {
  const wrapped = Object.create(real);
  wrapped.transaction = (names: string | string[], mode: IDBTransactionMode) => {
    const tx = real.transaction(names, mode);
    const objectStore = tx.objectStore.bind(tx);
    Object.defineProperty(tx, 'objectStore', {
      value: (name: string) => {
        // Only write transactions fail, so reads before the write still succeed.
        if (name === failingStore && mode === 'readwrite') throw new DOMException('simulated disk fault', 'UnknownError');
        return objectStore(name);
      },
    });
    return tx;
  };
  return wrapped as IDBDatabase;
}

/** Opens a database at an exact version with raw IndexedDB calls, to simulate an earlier release. */
function openRaw(name: string, version: number, setup: (database: IDBDatabase) => void): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open(name, version);
    request.onupgradeneeded = () => setup(request.result);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function rawPut(database: IDBDatabase, storeName: string, value: unknown): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = database.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

function rawGetAll(database: IDBDatabase, storeName: string): Promise<unknown[]> {
  return new Promise((resolve, reject) => {
    const request = database.transaction(storeName, 'readonly').objectStore(storeName).getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// ---------- 1. Storage failures ----------

test('without IndexedDB the Bookshelf reports that storage is unavailable, and nothing throws raw', async () => {
  await expectCode(dbModule.openBookshelfDb(undefined, 'no-storage'), 'unavailable');
});

test('a browser that refuses to open the database gives a storage error, not a raw exception', async () => {
  const broken = { open: () => { throw new Error('blocked by policy'); } } as unknown as IDBFactory;
  await expectCode(dbModule.openBookshelfDb(broken, 'broken'), 'storage');
});

test('a database saved by a newer LexiFlow is refused and left exactly as it was', async () => {
  const newer = await openRaw('future', 5, database => {
    database.createObjectStore('books', { keyPath: 'id' });
  });
  await rawPut(newer, 'books', bookRecord('future-book', 'future-hash'));
  newer.close();
  const message = await expectCode(dbModule.openBookshelfDb(factory, 'future'), 'unavailable');
  assert.match(message, /newer version/);
  const after = await openRaw('future', 5, () => undefined);
  assert.equal(after.version, 5, 'the version is not lowered or reset');
  assert.equal((await rawGetAll(after, 'books')).length, 1, 'the stored book is still there');
  after.close();
});

test('a quota error is reported as a full-storage problem with a clear message', async () => {
  const quota = new DOMException('The quota has been exceeded.', 'QuotaExceededError');
  const message = integrity.storageErrorFrom(quota).message;
  assert.equal(integrity.storageErrorFrom(quota).code, 'quota');
  assert.match(message, /Browser storage is full/);
  assert.equal(integrity.toBookshelfError(quota).code, 'quota');
});

test('a quota error while adding a book stores nothing and reports the quota', async () => {
  const full = { transaction: () => { throw new DOMException('full', 'QuotaExceededError'); } } as unknown as IDBDatabase;
  const fullRepo = new repoModule.BookshelfRepository(full);
  const bundle = { book: bookRecord('q', 'q-hash'), file: { bookId: 'q', data: new ArrayBuffer(4), mediaType: 'x' }, cover: null };
  await expectCode(fullRepo.addBookBundle(bundle), 'quota');
  assert.equal((await repo.listBooks()).length, 0);
});

test('a closed database gives a storage error for every kind of write', async () => {
  await putBook('b1');
  db.close();
  await expectCode(repo.putProgress({ bookId: 'b1', sectionIndex: 0, fraction: 0, percent: 0, updatedAt: NOW }), 'storage');
  await expectCode(repo.addNote({ id: 'n', bookId: 'b1', body: 'x', location: null, createdAt: NOW, updatedAt: NOW }), 'storage');
  db = await dbModule.openBookshelfDb(factory, `${NAME}-${nameCounter}`);
  repo = new repoModule.BookshelfRepository(db);
  assert.equal((await repo.listBooks()).length, 1, 'the book written before the failure is still there');
});

// ---------- 2. Import reliability ----------

test('a failed write part-way through an import leaves no book, file, or cover behind', async () => {
  // The book record is queued first, then the file write fails (a browser fault injected here).
  // The whole transaction must be rolled back, so no book is left without its file.
  const flaky = faultyDb(db, 'files');
  const flakyRepo = new repoModule.BookshelfRepository(flaky);
  const bundle = {
    book: bookRecord('half', 'half-hash', { hasCover: true }),
    file: { bookId: 'half', data: new ArrayBuffer(4), mediaType: 'application/epub+zip' },
    cover: { bookId: 'half', data: new ArrayBuffer(4), mediaType: 'image/png' },
  };
  await expectCode(flakyRepo.addBookBundle(bundle), 'storage');
  assert.equal((await repo.listBooks()).length, 0, 'no book record without its file');
  assert.equal(await repo.getFile('half'), undefined);
  assert.equal(await repo.getCover('half'), undefined);
});

test('an import whose file cannot be read from disk is refused with a clear message', async () => {
  const unreadable = { name: 'gone.epub', size: 100, arrayBuffer: () => Promise.reject(new Error('NotReadableError')) } as unknown as File;
  const message = await expectCode(importer.importBookFile(repo, unreadable), 'invalid-file');
  assert.match(message, /could not be read/);
  assert.equal((await repo.listBooks()).length, 0);
});

test('a damaged EPUB is refused with a clear message and nothing is stored', async () => {
  const bytes = makeEpub();
  const damaged = bytes.slice(0, Math.floor(bytes.length / 2));
  await expectCode(importer.importBookFile(repo, fileFrom(damaged, 'cut.epub')), 'invalid-file');
  const garbage = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4, 5, 6, 7, 8]);
  await expectCode(importer.importBookFile(repo, fileFrom(garbage, 'garbage.epub')), 'invalid-file');
  assert.equal((await repo.listBooks()).length, 0);
});

test('two imports of the same file at the same time store one book and report the other as a duplicate', async () => {
  const bytes = makeEpub({ title: 'Race Book' });
  const [first, second] = await Promise.all([
    importer.importBookFile(repo, fileFrom(bytes, 'one.epub')),
    importer.importBookFile(repo, fileFrom(bytes, 'two.epub')),
  ]);
  assert.deepEqual([first.kind, second.kind].sort(), ['added', 'duplicate']);
  assert.equal(first.book.id, second.book.id);
  assert.equal((await repo.listBooks()).length, 1);
  assert.equal((await repo.checkIntegrity()).booksMissingFiles.length, 0);
});

test('a book record that fails validation is never written', async () => {
  await expectCode(repo.addBookBundle({ book: { id: 'bad', title: 42 }, file: { bookId: 'bad', data: new ArrayBuffer(1), mediaType: 'x' }, cover: null }), 'validation');
  assert.equal(await repo.getFile('bad'), undefined);
});

// ---------- 3. Data integrity ----------

test('a book whose title and format are damaged is recovered from its linked file and keeps progress', async () => {
  await putBook('damaged');
  await addAnnotations('damaged');
  await rawPutToBooks('damaged', { id: 'damaged', title: 42 });
  const report = await repo.checkIntegrity();
  assert.deepEqual(report.booksDamaged, []);
  assert.deepEqual(report.orphanFiles, []);
  assert.deepEqual(report.orphanProgress, []);
  assert.deepEqual(report.orphanBookmarks, []);
  assert.equal(await repo.repairOrphans(report), 0, 'there are no orphan rows to remove');
  assert.ok(await repo.getFile('damaged'), 'the file is still there');
  assert.ok(await repo.getProgress('damaged'), 'the progress is still there');
  assert.equal((await repo.listBooks())[0].format, 'epub');
  assert.equal((await repo.listBooks())[0].title, 'Recovered EPUB book');
});

test('legacy book metadata with a missing format is recovered from its linked file without a warning', async () => {
  await putBook('legacy-recover');
  await rawPutToBooks('legacy-recover', { id: 'legacy-recover', title: 'Recovered title', author: 'A reader' });
  const report = await repo.checkIntegrity();
  const books = await repo.listBooks();
  assert.deepEqual(report.booksDamaged, []);
  assert.equal(books.length, 1);
  assert.equal(books[0].id, 'legacy-recover');
  assert.equal(books[0].format, 'epub');
  assert.equal(books[0].title, 'Recovered title');
  assert.equal(books[0].fileName, 'Recovered title.epub');
  assert.equal((await repo.getBook('legacy-recover'))?.format, 'epub');
});

test('legacy book metadata can infer its format from the file name when a media hint is absent', () => {
  const recovered = validation.normalizeBookRecord({ id: 'legacy-pdf', title: 'Old PDF', fileName: 'old-file.pdf' });
  assert.equal(recovered?.format, 'pdf');
  assert.equal(recovered?.title, 'Old PDF');
});

async function rawPutToBooks(_id: string, value: unknown) {
  const tx = db.transaction('books', 'readwrite');
  tx.objectStore('books').put(value);
  await new Promise(resolve => { tx.oncomplete = resolve; });
}

test('checking integrity never changes anything, even when orphans exist', async () => {
  await putBook('real');
  const tx = db.transaction(['notes', 'journal'], 'readwrite');
  tx.objectStore('notes').put({ id: 'lost-note', bookId: 'gone', body: 'x', location: null, createdAt: NOW, updatedAt: NOW });
  tx.objectStore('journal').put({ id: 'lost-entry', bookId: 'gone', kind: 'quote', body: 'y', location: null, createdAt: NOW, updatedAt: NOW });
  await new Promise(resolve => { tx.oncomplete = resolve; });
  const first = await repo.checkIntegrity();
  const second = await repo.checkIntegrity();
  assert.deepEqual(first.orphanNotes, ['lost-note']);
  assert.deepEqual(first.orphanJournal, ['lost-entry']);
  assert.deepEqual(second, first, 'the scan is repeatable and read-only');
  assert.equal((await rawGetAll(db, 'notes')).length, 1, 'the orphan note is still stored after the scan');
});

test('repair removes only the orphans the user asked about, and keeps every linked row', async () => {
  await putBook('keep');
  await addAnnotations('keep');
  const tx = db.transaction(['notes', 'bookmarks'], 'readwrite');
  tx.objectStore('notes').put({ id: 'orphan-note', bookId: 'missing-book', body: 'x', location: null, createdAt: NOW, updatedAt: NOW });
  tx.objectStore('bookmarks').put({ id: 'orphan-mark', bookId: 'missing-book', title: 't', location: location(0), positionBucket: 0, createdAt: NOW, updatedAt: NOW });
  await new Promise(resolve => { tx.oncomplete = resolve; });
  const report = await repo.checkIntegrity();
  assert.equal(await repo.repairOrphans(report), 2);
  const after = await repo.checkIntegrity();
  assert.equal(after.orphanNotes.length + after.orphanBookmarks.length, 0);
  assert.equal((await repo.listNotes('keep')).length, 1);
  assert.equal((await repo.listBookmarks('keep')).length, 1);
});

test('a linked row that fails validation is reported and kept, never deleted', async () => {
  await putBook('b1');
  const tx = db.transaction('journal', 'readwrite');
  tx.objectStore('journal').put({ id: 'odd', bookId: 'b1', kind: 'not-a-kind', body: 'keep me', location: null, createdAt: NOW, updatedAt: NOW });
  await new Promise(resolve => { tx.oncomplete = resolve; });
  const report = await repo.checkIntegrity();
  assert.deepEqual(report.invalidRows, [{ store: 'journal', key: 'odd' }]);
  assert.equal(await repo.repairOrphans(report), 0);
  assert.equal((await rawGetAll(db, 'journal')).length, 1);
});

test('a missing cover or file is reported and the book stays in the library', async () => {
  await putBook('nocover', 'h1', { hasCover: true });
  const tx = db.transaction('files', 'readwrite');
  tx.objectStore('files').delete('nocover');
  await new Promise(resolve => { tx.oncomplete = resolve; });
  const report = await repo.checkIntegrity();
  assert.deepEqual(report.booksMissingCovers, ['nocover']);
  assert.deepEqual(report.booksMissingFiles, ['nocover']);
  assert.equal((await repo.listBooks()).length, 1);
});

test('progress for a book that no longer exists is refused and nothing is written', async () => {
  await expectCode(repo.putProgress({ bookId: 'nobody', sectionIndex: 0, fraction: 0, percent: 0, updatedAt: NOW }), 'not-found');
  assert.equal(await repo.getProgress('nobody'), undefined);
});

test('updating a book that no longer exists changes nothing', async () => {
  await expectCode(repo.updateBook(bookRecord('ghost', 'ghost-hash')), 'not-found');
  assert.equal(await repo.getBook('ghost'), undefined);
});

// ---------- 4. Book and metadata management ----------

test('editing a book title and author keeps its progress, annotations, sessions, and completions', async () => {
  await putBook('edit-me');
  await addAnnotations('edit-me');
  const before = await snapshotBook('edit-me');
  const { updateBookMetadata } = importer;
  await updateBookMetadata(repo, 'edit-me', { title: 'A New Title', author: 'New Author' });
  const after = JSON.parse(await snapshotBook('edit-me'));
  const previous = JSON.parse(before);
  assert.equal(after.book.title, 'A New Title');
  assert.equal(after.book.author, 'New Author');
  assert.deepEqual({ ...after, book: null }, { ...previous, book: null }, 'everything except the book details is unchanged');
});

test('changing the reading status keeps progress and annotations', async () => {
  await putBook('status');
  await addAnnotations('status');
  const before = JSON.parse(await snapshotBook('status'));
  await importer.setBookStatus(repo, 'status', 'completed');
  const after = JSON.parse(await snapshotBook('status'));
  assert.equal(after.book.status, 'completed');
  assert.deepEqual({ ...after, book: null }, { ...before, book: null });
});

test('removing one book removes only its own rows and keeps every other book intact', async () => {
  await putBook('gone');
  await putBook('stay');
  await addAnnotations('gone');
  await addAnnotations('stay');
  const staying = await snapshotBook('stay');
  await importer.removeBook(repo, 'gone');
  assert.equal(await repo.getBook('gone'), undefined);
  assert.equal(await repo.getFile('gone'), undefined);
  assert.equal((await repo.listNotes('gone')).length, 0);
  assert.equal(await snapshotBook('stay'), staying);
  const report = await repo.checkIntegrity();
  assert.equal(report.orphanNotes.length + report.orphanProgress.length + report.orphanSessions.length, 0);
});

test('clearing reading progress keeps bookmarks, notes, and the book', async () => {
  await putBook('reset');
  await addAnnotations('reset');
  await importer.resetProgress(repo, 'reset');
  assert.equal(await repo.getProgress('reset'), undefined);
  assert.equal((await repo.listBookmarks('reset')).length, 1);
  assert.equal((await repo.listNotes('reset')).length, 1);
  assert.ok(await repo.getBook('reset'));
});

// ---------- 5. Migration safety ----------

/** Store definitions as each earlier release created them. */
function createV1(database: IDBDatabase): void {
  const books = database.createObjectStore('books', { keyPath: 'id' });
  books.createIndex('contentHash', 'contentHash', { unique: true });
  books.createIndex('status', 'status');
  books.createIndex('addedAt', 'addedAt');
  books.createIndex('lastOpenedAt', 'lastOpenedAt');
  database.createObjectStore('files', { keyPath: 'bookId' });
  database.createObjectStore('covers', { keyPath: 'bookId' });
  database.createObjectStore('progress', { keyPath: 'bookId' });
  database.createObjectStore('preferences', { keyPath: 'key' });
}

function createV2Extras(database: IDBDatabase): void {
  const bookmarks = database.createObjectStore('bookmarks', { keyPath: 'id' });
  bookmarks.createIndex('bookId', 'bookId');
  bookmarks.createIndex('position', ['bookId', 'location.sectionIndex', 'positionBucket'], { unique: true });
  database.createObjectStore('notes', { keyPath: 'id' }).createIndex('bookId', 'bookId');
  database.createObjectStore('journal', { keyPath: 'id' }).createIndex('bookId', 'bookId');
}

test('upgrading from version 1 keeps every book, file, progress row, and preference', async () => {
  const name = 'upgrade-v1';
  const old = await openRaw(name, 1, createV1);
  await rawPut(old, 'books', bookRecord('old-book', 'old-hash', { status: 'current' }));
  await rawPut(old, 'files', { bookId: 'old-book', data: new ArrayBuffer(16), mediaType: 'application/epub+zip' });
  await rawPut(old, 'progress', { bookId: 'old-book', sectionIndex: 2, fraction: 0.3, percent: 50, updatedAt: NOW });
  await rawPut(old, 'preferences', { key: 'reader', value: { mode: 'scroll', theme: 'dark', font: 'sans', fontSize: 20, lineHeight: 1.6, paragraphSpacing: 0.5, margin: 'wide' } });
  old.close();

  const upgraded = await dbModule.openBookshelfDb(factory, name);
  assert.equal(upgraded.version, 4);
  for (const store of ['bookmarks', 'notes', 'journal', 'readingSessions', 'chapterCompletions']) {
    assert.ok(upgraded.objectStoreNames.contains(store), `${store} is created`);
  }
  const upgradedRepo = new repoModule.BookshelfRepository(upgraded);
  assert.equal((await upgradedRepo.getBook('old-book')).title, 'Book old-book');
  assert.ok(await upgradedRepo.getFile('old-book'));
  assert.equal((await upgradedRepo.getProgress('old-book')).percent, 50);
  assert.equal((await upgradedRepo.getPreferences()).theme, 'dark');
  assert.deepEqual(await upgradedRepo.checkIntegrity().then((r: any) => [r.booksMissingFiles, r.orphanFiles]), [[], []]);
  upgraded.close();
});

test('upgrading from version 2 keeps notes, bookmarks, and journal entries', async () => {
  const name = 'upgrade-v2';
  const old = await openRaw(name, 2, database => {
    createV1(database);
    createV2Extras(database);
  });
  await rawPut(old, 'books', bookRecord('b2', 'h2'));
  await rawPut(old, 'files', { bookId: 'b2', data: new ArrayBuffer(8), mediaType: 'application/epub+zip' });
  await rawPut(old, 'notes', { id: 'n2', bookId: 'b2', body: 'old note', location: null, createdAt: NOW, updatedAt: NOW });
  await rawPut(old, 'journal', { id: 'j2', bookId: 'b2', kind: 'reflection', body: 'old entry', location: null, createdAt: NOW, updatedAt: NOW });
  await rawPut(old, 'bookmarks', { id: 'm2', bookId: 'b2', title: 'Old mark', location: location(0), positionBucket: 10, createdAt: NOW, updatedAt: NOW });
  old.close();

  const upgraded = await dbModule.openBookshelfDb(factory, name);
  const upgradedRepo = new repoModule.BookshelfRepository(upgraded);
  assert.equal((await upgradedRepo.listNotes('b2'))[0].body, 'old note');
  assert.equal((await upgradedRepo.listJournal('b2'))[0].body, 'old entry');
  assert.equal((await upgradedRepo.listBookmarks('b2'))[0].title, 'Old mark');
  upgraded.close();
});

test('upgrading from version 3 adds the activity stores and leaves all earlier rows alone', async () => {
  const name = 'upgrade-v3';
  const old = await openRaw(name, 3, database => {
    createV1(database);
    createV2Extras(database);
  });
  await rawPut(old, 'books', bookRecord('b3', 'h3'));
  await rawPut(old, 'notes', { id: 'n3', bookId: 'b3', body: 'v3 note', location: null, createdAt: NOW, updatedAt: NOW });
  old.close();

  const upgraded = await dbModule.openBookshelfDb(factory, name);
  assert.equal(upgraded.version, 4);
  assert.ok(upgraded.objectStoreNames.contains('readingSessions'));
  assert.ok(upgraded.objectStoreNames.contains('chapterCompletions'));
  assert.equal((await new repoModule.BookshelfRepository(upgraded).listNotes('b3'))[0].body, 'v3 note');
  upgraded.close();
});

test('reopening a current database changes nothing', async () => {
  await putBook('stable');
  await addAnnotations('stable');
  const before = await snapshotBook('stable');
  db.close();
  db = await dbModule.openBookshelfDb(factory, `${NAME}-${nameCounter}`);
  repo = new repoModule.BookshelfRepository(db);
  assert.equal(await snapshotBook('stable'), before);
});

// ---------- 6. Backup and restoration ----------

/** Builds a library with one book and its annotations, and returns the backup section for it. */
async function exportedLibrary(bookId: string, hash: string) {
  await putBook(bookId, hash);
  await addAnnotations(bookId);
  return repo.exportBookshelfBackup();
}

test('the backup includes every kind of Bookshelf record, linked to books by content hash', async () => {
  const section = await exportedLibrary('src', 'src-hash');
  assert.deepEqual(section.books, [{ id: 'src', contentHash: 'src-hash' }]);
  assert.equal(section.progress.length, 1);
  assert.equal(section.bookmarks.length, 1);
  assert.equal(section.notes.length, 1);
  assert.equal(section.journal.length, 1);
  assert.equal(section.readingSessions.length, 1);
  assert.equal(section.chapterCompletions.length, 1);
  assert.ok(section.reader && section.goals, 'preferences and goals are included');
});

test('a backup restores annotations into a library that has the same book, and restoring again adds nothing', async () => {
  const section = await exportedLibrary('src', 'shared-hash');
  const parsed = backupData.parseBookshelfBackup(JSON.parse(JSON.stringify(section)));
  assert.equal(parsed.ok, true, parsed.ok ? '' : parsed.error);

  // A second library on this device holds the same book under a different id.
  const other = new IDBFactory();
  const otherDb = await dbModule.openBookshelfDb(other, 'other');
  const otherRepo = new repoModule.BookshelfRepository(otherDb);
  await otherRepo.addBookBundle({ book: bookRecord('local-id', 'shared-hash'), file: { bookId: 'local-id', data: new ArrayBuffer(8), mediaType: 'x' }, cover: null });

  const first = await otherRepo.restoreBookshelfBackup(parsed.value);
  assert.equal(first.booksMatched, 1);
  assert.equal(first.booksNotOnDevice, 0);
  assert.equal(first.added, 8, 'progress, bookmark, note, journal, session, completion, reader, goals');
  assert.equal((await otherRepo.listNotes('local-id'))[0].body, 'Remember this.');
  assert.equal((await otherRepo.getProgress('local-id')).percent, 44);
  assert.equal((await otherRepo.listNotes('src')).length, 0, 'nothing is attached to the other id');

  const second = await otherRepo.restoreBookshelfBackup(parsed.value);
  assert.equal(second.added, 0, 'a second restore adds nothing');
  assert.equal(second.alreadyHere, 8);
  assert.equal((await otherRepo.listNotes('local-id')).length, 1, 'no duplicate note');
  otherDb.close();
});

test('a restore never overwrites what is already on this device, even when the backup differs', async () => {
  const section = await exportedLibrary('src', 'same');
  const parsed = backupData.parseBookshelfBackup(JSON.parse(JSON.stringify(section)));
  await importer.removeBook(repo, 'src');
  await putBook('mine', 'same');
  await repo.putProgress({ bookId: 'mine', sectionIndex: 0, fraction: 0.9, percent: 90, updatedAt: NOW });
  await repo.addBookmark({ id: 'my-mark', bookId: 'mine', title: 'Mine', location: location(1), positionBucket: 40, createdAt: NOW, updatedAt: NOW });
  const summary = await repo.restoreBookshelfBackup({ ...parsed.value, books: [{ id: 'src', contentHash: 'same' }] });
  assert.equal((await repo.getProgress('mine')).percent, 90, 'existing progress is kept');
  assert.equal((await repo.listBookmarks('mine')).length, 1, 'the bookmark at the same place is not duplicated');
  assert.equal((await repo.listBookmarks('mine'))[0].title, 'Mine');
  assert.ok(summary.alreadyHere >= 2);
});

test('entries for books that are not on this device are skipped and counted', async () => {
  const section = await exportedLibrary('elsewhere', 'not-here');
  await importer.removeBook(repo, 'elsewhere');
  const parsed = backupData.parseBookshelfBackup(JSON.parse(JSON.stringify(section)));
  const summary = await repo.restoreBookshelfBackup(parsed.value);
  assert.equal(summary.booksMatched, 0);
  assert.equal(summary.booksNotOnDevice, 1);
  assert.equal(summary.added, 2, 'only the reader and goal preferences are written');
  assert.equal(summary.skippedNoBook, 6);
  assert.equal((await repo.listNotes('elsewhere')).length, 0, 'no orphan rows are created');
  assert.equal((await repo.checkIntegrity()).orphanNotes.length, 0);
});

test('a failed restore writes nothing at all', async () => {
  const section = await exportedLibrary('src', 'target-hash');
  const parsed = backupData.parseBookshelfBackup(JSON.parse(JSON.stringify(section)));
  await importer.removeBook(repo, 'src');
  await putBook('target', 'target-hash');
  // The notes store fails after progress, bookmarks, and other rows were already queued. The restore
  // must roll all of them back.
  const flakyRepo = new repoModule.BookshelfRepository(faultyDb(db, 'notes'));
  await expectCode(flakyRepo.restoreBookshelfBackup(parsed.value), 'storage');
  assert.equal(await repo.getProgress('target'), undefined, 'the progress queued before the failure is rolled back');
  assert.equal((await repo.listBookmarks('target')).length, 0);
  assert.equal((await repo.listNotes('target')).length, 0);
});

test('a damaged Bookshelf section is rejected as a whole, with a reason', async () => {
  const section = JSON.parse(JSON.stringify(await exportedLibrary('src', 'h')));
  const cases: [string, (value: any) => void, RegExp][] = [
    ['a progress row with a bad value', value => { value.progress[0].percent = 'lots'; }, /progress\[0\]" is damaged/],
    ['a note that points at an unknown book', value => { value.notes[0].bookId = 'nobody'; }, /refers to a book that is not in the backup/],
    ['a books list that is not a list', value => { value.books = 'x'; }, /not a list/],
    ['the same book listed twice', value => { value.books.push({ ...value.books[0] }); }, /listed twice/],
    ['a book entry without a hash', value => { value.books[0].contentHash = ''; }, /books\[0\]" is damaged/],
  ];
  for (const [label, change, reason] of cases) {
    const copy = JSON.parse(JSON.stringify(section));
    change(copy);
    const result = backupData.parseBookshelfBackup(copy);
    assert.equal(result.ok, false, label);
    assert.match(result.error, reason, label);
  }
});

test('unknown fields inside Bookshelf records are dropped, not stored', async () => {
  const section = JSON.parse(JSON.stringify(await exportedLibrary('src', 'h')));
  section.notes[0].injected = { script: 'x' };
  section.notes[0].location = { ...section.notes[0].location, extra: true };
  const result = backupData.parseBookshelfBackup(section);
  assert.equal(result.ok, true);
  const note = result.value.notes[0];
  assert.equal('injected' in note, false);
  assert.equal('extra' in note.location, false);
});

test('the learning-data restore plan accepts a backup with a Bookshelf section and hides it from the ignored list', async () => {
  const section = JSON.parse(JSON.stringify(await exportedLibrary('src', 'h')));
  const current = { savedWords: [], learnedWords: [], completedLessons: [], reviews: [], mistakes: [], quizHistory: [], dailyGoal: 20, dailyCompleted: 0, lastActiveDay: '', streak: 0, theme: 'light', displayName: 'Learner', level: 'Beginner', activityByDate: {}, writingDraft: '', customWords: [] };
  const text = JSON.stringify({ savedWords: [], bookshelf: section, somethingNew: 1 });
  const plan = backupModule.planRestore(text, current, new Set());
  assert.equal(plan.ok, true, plan.ok ? '' : plan.error);
  assert.equal(plan.bookshelf.notes.length, 1);
  assert.deepEqual(plan.ignoredFields, ['somethingNew']);
});

test('a backup with a damaged Bookshelf section is rejected and nothing is planned', async () => {
  const current = { savedWords: [], learnedWords: [], completedLessons: [], reviews: [], mistakes: [], quizHistory: [], dailyGoal: 20, dailyCompleted: 0, lastActiveDay: '', streak: 0, theme: 'light', displayName: 'Learner', level: 'Beginner', activityByDate: {}, writingDraft: '', customWords: [] };
  const plan = backupModule.planRestore(JSON.stringify({ savedWords: [], bookshelf: { books: 'nope' } }), current, new Set());
  assert.equal(plan.ok, false);
  assert.match(plan.error, /Nothing was changed/);
});

test('an older backup without a Bookshelf section still restores the learning data unchanged', async () => {
  const current = { savedWords: [], learnedWords: [], completedLessons: [], reviews: [], mistakes: [], quizHistory: [], dailyGoal: 20, dailyCompleted: 0, lastActiveDay: '', streak: 0, theme: 'light', displayName: 'Learner', level: 'Beginner', activityByDate: {}, writingDraft: '', customWords: [] };
  const plan = backupModule.planRestore(JSON.stringify({ dailyGoal: 30, savedWords: [] }), current, new Set());
  assert.equal(plan.ok, true);
  assert.equal(plan.bookshelf, null);
  assert.equal(plan.state.dailyGoal, 30);
});

test('a restored chapter completion follows the local book, so the same chapter cannot be recorded twice', async () => {
  const section = JSON.parse(JSON.stringify(await exportedLibrary('src', 'chap-hash')));
  const parsed = backupData.parseBookshelfBackup(section);
  await importer.removeBook(repo, 'src');
  await putBook('local', 'chap-hash');
  await repo.restoreBookshelfBackup(parsed.value);
  const rows = await repo.listChapterCompletions();
  assert.deepEqual(rows.map((row: { id: string; bookId: string }) => [row.id, row.bookId]), [['local:0', 'local']]);
  // Recording the same chapter locally is refused, because the id already exists.
  assert.equal(await repo.recordChapterCompletion({ id: 'local:0', bookId: 'local', sectionIndex: 0, date: TODAY, completedAt: NOW }), false);
  assert.equal((await repo.listChapterCompletions()).length, 1);
});
