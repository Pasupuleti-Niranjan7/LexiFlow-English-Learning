// Automated checks for the Bookshelf foundation (Phase 1).
// Run with:
//   node tests/bookshelf.check.mts
// TypeScript modules load through Vite's SSR loader. IndexedDB is provided by fake-indexeddb,
// and EPUB and ZIP fixtures are generated in code, so no test needs a browser or the network.
// DOM-dependent code (chapter sanitisation and PDF rendering) is not exercised here.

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

before(async () => {
  server = await createServer({ root, server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'silent' });
  load = (id: string) => server.ssrLoadModule(path.join(root, id));
  repoModule = await load('src/bookshelf/repository.ts');
  importer = await load('src/bookshelf/importer.ts');
  dbModule = await load('src/bookshelf/db.ts');
});

after(async () => {
  await server?.close();
});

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

const encoder = new TextEncoder();

// ---------- pure helpers ----------

test('progress maths clamps and derives percent from section and fraction', async () => {
  const progress = await load('src/bookshelf/progress.ts');
  assert.equal(progress.percentFor(0, 0, 4), 0);
  assert.equal(progress.percentFor(2, 0.5, 4), 62.5);
  assert.equal(progress.percentFor(3, 1, 4), 100);
  assert.equal(progress.percentFor(99, 5, 4), 100);
  assert.equal(progress.percentFor(0, Number.NaN, 4), 0);
  assert.equal(progress.percentFor(0, 0, 0), 0);
  const record = progress.buildProgress({ id: 'b', sectionCount: 3 }, 7, 2, new Date('2026-01-02T00:00:00Z'));
  assert.equal(record.sectionIndex, 2);
  assert.equal(record.fraction, 1);
  assert.equal(record.percent, 100);
  assert.equal(record.updatedAt, '2026-01-02T00:00:00.000Z');
});

test('opening a Want to Read book moves it to Currently Reading and never downgrades', async () => {
  const progress = await load('src/bookshelf/progress.ts');
  assert.equal(progress.statusAfterOpening('want'), 'current');
  assert.equal(progress.statusAfterOpening('current'), 'current');
  assert.equal(progress.statusAfterOpening('completed'), 'completed');
});

const sample = (id: string, title: string, author: string, extra: Record<string, unknown> = {}) => ({
  id, title, author, language: '', description: '', format: 'epub', fileName: `${id}.epub`, fileSize: 1,
  contentHash: `hash-${id}`, addedAt: '2026-01-01T00:00:00.000Z', lastOpenedAt: null, status: 'want',
  hasCover: false, sectionCount: 2, warnings: [], ...extra,
});

test('library search ignores case and accents, and filters by status', async () => {
  const list = await load('src/bookshelf/library-list.ts');
  const books = [
    sample('a', 'Émile', 'Rousseau'),
    sample('b', 'Dracula', 'Bram Stoker', { status: 'completed' }),
    sample('c', 'Zorba the Greek', 'Nikos Kazantzakis', { status: 'current' }),
  ];
  assert.deepEqual(list.filterBooks(books, 'emile', 'all').map((b: any) => b.id), ['a']);
  assert.deepEqual(list.filterBooks(books, 'STOKER', 'all').map((b: any) => b.id), ['b']);
  assert.deepEqual(list.filterBooks(books, '', 'current').map((b: any) => b.id), ['c']);
  assert.deepEqual(list.filterBooks(books, 'zzz', 'all'), []);
});

test('library sorting covers title, recently added, recently read, and progress', async () => {
  const list = await load('src/bookshelf/library-list.ts');
  const books = [
    sample('a', 'Beta', 'x', { addedAt: '2026-01-01T00:00:00.000Z', lastOpenedAt: '2026-03-01T00:00:00.000Z' }),
    sample('b', 'alpha', 'x', { addedAt: '2026-02-01T00:00:00.000Z' }),
    sample('c', 'Gamma', 'x', { addedAt: '2026-03-01T00:00:00.000Z', lastOpenedAt: '2026-02-01T00:00:00.000Z' }),
  ];
  const progress = new Map([['c', { bookId: 'c', sectionIndex: 1, fraction: 0, percent: 80, updatedAt: '' }]]);
  assert.deepEqual(list.sortBooks(books, 'title', progress).map((b: any) => b.id), ['b', 'a', 'c']);
  assert.deepEqual(list.sortBooks(books, 'recentlyAdded', progress).map((b: any) => b.id), ['c', 'b', 'a']);
  assert.deepEqual(list.sortBooks(books, 'recentlyRead', progress).map((b: any) => b.id), ['a', 'c', 'b']);
  assert.deepEqual(list.sortBooks(books, 'progress', progress).map((b: any) => b.id), ['c', 'b', 'a']);
});

test('continue reading excludes unopened and finished books; recently opened is ordered', async () => {
  const list = await load('src/bookshelf/library-list.ts');
  const books = [
    sample('a', 'A', 'x', { lastOpenedAt: '2026-01-05T00:00:00.000Z' }),
    sample('b', 'B', 'x', { lastOpenedAt: '2026-01-09T00:00:00.000Z' }),
    sample('c', 'C', 'x', { lastOpenedAt: '2026-01-10T00:00:00.000Z' }),
    sample('d', 'D', 'x'),
  ];
  const progress = new Map([
    ['b', { bookId: 'b', sectionIndex: 1, fraction: 1, percent: 100, updatedAt: '' }],
    ['a', { bookId: 'a', sectionIndex: 0, fraction: 0.5, percent: 25, updatedAt: '' }],
  ]);
  assert.deepEqual(list.continueReading(books, progress).map((b: any) => b.id), ['c', 'a']);
  assert.deepEqual(list.recentlyOpened(books).map((b: any) => b.id), ['c', 'b', 'a']);
});

test('metadata validation trims, rejects empty titles, and enforces length limits', async () => {
  const list = await load('src/bookshelf/library-list.ts');
  const ok = list.validateMetadata({ title: '  My   Book  ', author: ' Ann ' });
  assert.deepEqual(ok, { ok: true, value: { title: 'My Book', author: 'Ann' } });
  assert.equal(list.validateMetadata({ title: '   ', author: '' }).ok, false);
  assert.equal(list.validateMetadata({ title: 'x'.repeat(201), author: '' }).ok, false);
  assert.equal(list.validateMetadata({ title: 'ok', author: 'y'.repeat(201) }).ok, false);
});

test('TOC targets resolve to spine sections and the current chapter is the last one reached', async () => {
  const toc = await load('src/bookshelf/toc.ts');
  const paths = ['OEBPS/a.xhtml', 'OEBPS/b.xhtml'];
  assert.deepEqual(toc.resolveTocTarget('OEBPS/b.xhtml#x', paths), { sectionIndex: 1, fragment: 'x' });
  assert.equal(toc.resolveTocTarget('OEBPS/missing.xhtml', paths), null);
  const items = [
    { title: 'One', href: 'OEBPS/a.xhtml', depth: 0 },
    { title: 'One.2', href: 'OEBPS/a.xhtml#s2', depth: 1 },
    { title: 'Two', href: 'OEBPS/b.xhtml', depth: 0 },
  ];
  assert.equal(toc.currentChapterTitle(items, paths, 0), 'One.2');
  assert.equal(toc.currentChapterTitle(items, paths, 1), 'Two');
});

test('reader preferences are sanitised: unknown values fall back and numbers are clamped', async () => {
  const validate = await load('src/bookshelf/validate.ts');
  const prefs = await load('src/bookshelf/preferences.ts');
  const clean = validate.sanitizePreferences({ mode: 'hack', theme: 'dark', fontSize: 500, lineHeight: 0, margin: 'wide', font: 7 }, prefs.DEFAULT_PREFERENCES);
  assert.equal(clean.mode, prefs.DEFAULT_PREFERENCES.mode);
  assert.equal(clean.theme, 'dark');
  assert.equal(clean.fontSize, 32);
  assert.equal(clean.lineHeight, 1.2);
  assert.equal(clean.margin, 'wide');
  assert.equal(clean.font, prefs.DEFAULT_PREFERENCES.font);
  assert.deepEqual(validate.sanitizePreferences('nonsense', prefs.DEFAULT_PREFERENCES), prefs.DEFAULT_PREFERENCES);
  assert.equal(prefs.adjustFontSize(32, 2), 32);
  assert.equal(prefs.adjustFontSize(12, -5), 12);
});

test('archive paths reject traversal and absolute paths; entities decode safely', async () => {
  const zip = await load('src/bookshelf/epub/zip.ts');
  const xml = await load('src/bookshelf/epub/xml.ts');
  assert.equal(zip.normalizeArchivePath('../etc/passwd'), null);
  assert.equal(zip.normalizeArchivePath('/abs/file'), null);
  assert.equal(zip.normalizeArchivePath('C:/x'), null);
  assert.equal(zip.normalizeArchivePath('OEBPS\\text/./ch1.xhtml'), 'OEBPS/text/ch1.xhtml');
  assert.equal(xml.resolveArchivePath('OEBPS/text', '../images/a.png#frag'), 'OEBPS/images/a.png');
  assert.equal(xml.decodeEntities('Tom &amp; Jerry &#x41;&#66; &bogus;'), 'Tom & Jerry AB &bogus;');
});

// ---------- ZIP and EPUB ----------

test('ZIP reader reads stored and deflated entries and rejects damaged data', async () => {
  const zip = await load('src/bookshelf/epub/zip.ts');
  const bytes = makeZip([
    { name: 'a.txt', data: 'hello stored' },
    { name: 'b.txt', data: 'hello deflated text', deflate: true },
    { name: 'bad.txt', data: 'oops', badCrc: true },
  ]);
  const archive = zip.readZipIndex(bytes);
  assert.equal(new TextDecoder().decode(await zip.readZipEntry(archive, 'a.txt')), 'hello stored');
  assert.equal(new TextDecoder().decode(await zip.readZipEntry(archive, 'b.txt')), 'hello deflated text');
  await assert.rejects(zip.readZipEntry(archive, 'bad.txt'), { code: 'invalid-file' });
  await assert.rejects(zip.readZipEntry(archive, 'nope.txt'), { code: 'not-found' });
});

test('ZIP reader refuses encrypted entries and non-ZIP bytes', async () => {
  const zip = await load('src/bookshelf/epub/zip.ts');
  assert.throws(() => zip.readZipIndex(encoder.encode('plain text, not a zip file at all')), { code: 'invalid-file' });
  assert.throws(() => zip.readZipIndex(makeZip([{ name: 'secret.txt', data: 'x', encrypted: true }])), { code: 'encrypted' });
});

test('EPUB parsing reads metadata, reading order, nested TOC, and cover', async () => {
  const epub = await load('src/bookshelf/epub/parse.ts');
  const pkg = await epub.parseEpub(makeEpub({ cover: true }));
  assert.equal(pkg.metadata.title, 'The Test Book');
  assert.deepEqual(pkg.metadata.creators, ['Jane & John Author']);
  assert.equal(pkg.metadata.language, 'en');
  assert.equal(pkg.metadata.description, 'A short test description.');
  assert.deepEqual(pkg.sections.map((s: any) => s.path), ['OEBPS/text/ch1.xhtml', 'OEBPS/text/ch2.xhtml']);
  assert.deepEqual(pkg.toc.map((t: any) => [t.title, t.depth, t.href]), [
    ['Chapter One', 0, 'OEBPS/text/ch1.xhtml'],
    ['Section Two', 1, 'OEBPS/text/ch1.xhtml#sec2'],
    ['Chapter Two', 0, 'OEBPS/text/ch2.xhtml'],
  ]);
  assert.deepEqual(pkg.cover, { path: 'OEBPS/images/cover.png', mediaType: 'image/png' });
  assert.deepEqual(pkg.warnings, []);
});

test('EPUB parsing warns about missing metadata and skips missing chapter files', async () => {
  const epub = await load('src/bookshelf/epub/parse.ts');
  const pkg = await epub.parseEpub(makeEpub({ title: '', creator: '', includeMissingChapter: true }));
  assert.equal(pkg.metadata.title, '');
  assert.equal(pkg.sections.length, 2);
  assert.ok(pkg.warnings.some((w: string) => /no title/.test(w)));
  assert.ok(pkg.warnings.some((w: string) => /no author/.test(w)));
  assert.ok(pkg.warnings.some((w: string) => /missing and was skipped/.test(w)));
});

test('EPUB with DRM encryption is refused, while font obfuscation alone is allowed', async () => {
  const epub = await load('src/bookshelf/epub/parse.ts');
  const drm = '<encryption><EncryptionMethod Algorithm="http://www.w3.org/2001/04/xmlenc#aes256-cbc"/></encryption>';
  await assert.rejects(epub.parseEpub(makeEpub({ encryption: drm })), { code: 'encrypted' });
  const obfuscated = '<encryption><EncryptionMethod Algorithm="http://www.idpf.org/2008/embedding"/></encryption>';
  const pkg = await epub.parseEpub(makeEpub({ encryption: obfuscated }));
  assert.equal(pkg.sections.length, 2);
});

test('image references collected from a chapter resolve against the chapter folder', async () => {
  const render = await load('src/bookshelf/epub/render.ts');
  const refs = render.collectImageReferences(
    '<img src="../images/a.png"/><image xlink:href="../images/b.jpg#x"/><img src="https://x.test/c.png"/><img src="data:image/gif;base64,AA"/>',
    'OEBPS/text/ch1.xhtml',
  );
  assert.deepEqual(refs, ['OEBPS/images/a.png', 'OEBPS/images/b.jpg']);
  assert.equal(render.mediaTypeForPath('x/y.JPG'), 'image/jpeg');
  assert.equal(render.mediaTypeForPath('x/y.bin'), null);
});

// ---------- IndexedDB repository and library operations ----------

/* eslint-disable @typescript-eslint/no-explicit-any -- test doubles loaded through the SSR loader */
let repoModule: any;
let importer: any;
let dbModule: any;
let db: IDBDatabase;
let repo: any;
let factory: IDBFactory;

beforeEach(async () => {
  db?.close();
  factory = new IDBFactory();
  db = await dbModule.openBookshelfDb(factory, `test-${Math.random()}`);
  repo = new repoModule.BookshelfRepository(db);
});

function fileFrom(bytes: Uint8Array, name: string): File {
  return new File([bytes], name, { type: 'application/octet-stream' });
}

test('importing an EPUB stores book, file, and cover; the library lists it with its metadata', async () => {
  const outcome = await importer.importBookFile(repo, fileFrom(makeEpub({ cover: true }), 'test.epub'));
  assert.equal(outcome.kind, 'added');
  const book = outcome.book;
  assert.equal(book.title, 'The Test Book');
  assert.equal(book.author, 'Jane & John Author');
  assert.equal(book.format, 'epub');
  assert.equal(book.sectionCount, 2);
  assert.equal(book.status, 'want');
  assert.equal(book.hasCover, true);
  assert.equal((await repo.listBooks()).length, 1);
  assert.ok(await repo.getFile(book.id));
  const cover = await repo.getCover(book.id);
  assert.equal(cover?.mediaType, 'image/png');
  assert.equal(new TextDecoder().decode(cover?.data), 'fake-png-bytes');
});

test('importing the same bytes twice is reported as a duplicate and stores nothing extra', async () => {
  const bytes = makeEpub();
  const first = await importer.importBookFile(repo, fileFrom(bytes, 'one.epub'));
  const second = await importer.importBookFile(repo, fileFrom(bytes, 'copy-of-one.epub'));
  assert.equal(first.kind, 'added');
  assert.equal(second.kind, 'duplicate');
  assert.equal(second.book.id, first.book.id);
  assert.equal((await repo.listBooks()).length, 1);
  const report = await repo.checkIntegrity();
  assert.deepEqual(report.orphanFiles, []);
});

test('a title falls back to the file name when the book has none', async () => {
  const outcome = await importer.importBookFile(repo, fileFrom(makeEpub({ title: '', creator: '' }), 'My_Great-Story.epub'));
  assert.equal(outcome.book.title, 'My Great-Story');
  assert.equal(outcome.book.author, '');
  assert.ok(outcome.book.warnings.length >= 2);
});

test('invalid, empty, unsupported, and DRM files are rejected without touching the library', async () => {
  await assert.rejects(importer.importBookFile(repo, fileFrom(new Uint8Array(0), 'empty.epub')), { code: 'empty-file' });
  await assert.rejects(importer.importBookFile(repo, fileFrom(encoder.encode('just text'), 'notes.txt')), { code: 'unsupported-format' });
  const drm = '<encryption><EncryptionMethod Algorithm="http://www.w3.org/2001/04/xmlenc#aes256-cbc"/></encryption>';
  await assert.rejects(importer.importBookFile(repo, fileFrom(makeEpub({ encryption: drm }), 'drm.epub')), { code: 'encrypted' });
  const truncated = makeEpub().slice(0, 200);
  await assert.rejects(importer.importBookFile(repo, fileFrom(truncated, 'cut.epub')), (error: any) => error.name === 'BookshelfError');
  assert.equal((await repo.listBooks()).length, 0);
});

test('an invalid PDF is rejected with a clear error', async () => {
  const bogus = encoder.encode('%PDF-1.4\nthis is not a complete pdf');
  await assert.rejects(importer.importBookFile(repo, fileFrom(bogus, 'bad.pdf')), (error: any) => ['invalid-file'].includes(error.code));
  assert.equal((await repo.listBooks()).length, 0);
});

test('metadata edit, status change, and opening follow the documented rules', async () => {
  const { book } = await importer.importBookFile(repo, fileFrom(makeEpub(), 'x.epub'));
  const edited = await importer.updateBookMetadata(repo, book.id, { title: ' New  Title ', author: 'Someone' });
  assert.equal(edited.title, 'New Title');
  await assert.rejects(importer.updateBookMetadata(repo, book.id, { title: '  ', author: 'x' }), { code: 'validation' });
  const opened = await importer.markOpened(repo, book.id, new Date('2026-05-05T10:00:00Z'));
  assert.equal(opened.status, 'current');
  assert.equal(opened.lastOpenedAt, '2026-05-05T10:00:00.000Z');
  await importer.setBookStatus(repo, book.id, 'completed');
  const reopened = await importer.markOpened(repo, book.id);
  assert.equal(reopened.status, 'completed', 'a completed book is never downgraded by opening');
  await assert.rejects(importer.setBookStatus(repo, 'missing-id', 'want'), { code: 'not-found' });
});

test('reading position is saved, percent is derived, and reset clears only progress', async () => {
  const { book } = await importer.importBookFile(repo, fileFrom(makeEpub(), 'x.epub'));
  const saved = await importer.saveReadingPosition(repo, book, 1, 0.5);
  assert.equal(saved.percent, 75);
  assert.deepEqual(await repo.getProgress(book.id), saved);
  await importer.setBookStatus(repo, book.id, 'current');
  await importer.resetProgress(repo, book.id);
  assert.equal(await repo.getProgress(book.id), undefined);
  assert.equal((await repo.getBook(book.id))?.status, 'current');
});

test('removing a book deletes its file, cover, and progress in one step', async () => {
  const { book } = await importer.importBookFile(repo, fileFrom(makeEpub({ cover: true }), 'x.epub'));
  await importer.saveReadingPosition(repo, book, 0, 0.1);
  await importer.removeBook(repo, book.id);
  assert.equal(await repo.getBook(book.id), undefined);
  assert.equal(await repo.getFile(book.id), undefined);
  assert.equal(await repo.getCover(book.id), undefined);
  assert.equal(await repo.getProgress(book.id), undefined);
});

test('integrity check finds and repairs orphaned rows but leaves real books alone', async () => {
  const { book } = await importer.importBookFile(repo, fileFrom(makeEpub(), 'x.epub'));
  // Written directly: the repository now refuses progress for a book that does not exist.
  const orphanTx = db.transaction('progress', 'readwrite');
  orphanTx.objectStore('progress').put({ bookId: 'ghost', sectionIndex: 0, fraction: 0, percent: 0, updatedAt: '' });
  await new Promise(resolve => { orphanTx.oncomplete = resolve; });
  const tx = db.transaction('files', 'readwrite');
  tx.objectStore('files').put({ bookId: 'ghost-file', data: new ArrayBuffer(4), mediaType: 'x' });
  await new Promise(resolve => { tx.oncomplete = resolve; });
  const report = await repo.checkIntegrity();
  assert.deepEqual(report.orphanProgress, ['ghost']);
  assert.deepEqual(report.orphanFiles, ['ghost-file']);
  assert.deepEqual(report.booksMissingFiles, []);
  assert.equal(await repo.repairOrphans(report), 2);
  const after2 = await repo.checkIntegrity();
  assert.equal(after2.orphanProgress.length + after2.orphanFiles.length, 0);
  assert.ok(await repo.getBook(book.id));
});

test('corrupted records in the database are ignored instead of trusted', async () => {
  const tx = db.transaction('books', 'readwrite');
  tx.objectStore('books').put({ id: 'bad', title: 42 });
  await new Promise(resolve => { tx.oncomplete = resolve; });
  assert.deepEqual(await repo.listBooks(), []);
  assert.equal(await repo.getBook('bad'), undefined);
});

test('reader preferences round-trip through IndexedDB with defaults for a fresh database', async () => {
  const prefs = await load('src/bookshelf/preferences.ts');
  assert.deepEqual(await repo.getPreferences(), prefs.DEFAULT_PREFERENCES);
  await repo.putPreferences({ ...prefs.DEFAULT_PREFERENCES, theme: 'sepia', mode: 'scroll' });
  const read = await repo.getPreferences();
  assert.equal(read.theme, 'sepia');
  assert.equal(read.mode, 'scroll');
});

test('the Bookshelf never writes to LocalStorage', async () => {
  const sources = await Promise.all(
    ['types.ts', 'repository.ts', 'importer.ts', 'db.ts'].map(file => import('node:fs/promises').then(fs => fs.readFile(path.join(root, 'src/bookshelf', file), 'utf8'))),
  );
  for (const source of sources) assert.ok(!/localStorage\s*[.[]/.test(source), 'no localStorage calls');
});

test('the Bookshelf source does not use the any type', async () => {
  const fs = await import('node:fs/promises');
  const directory = path.join(root, 'src/bookshelf');
  const walk = async (dir: string): Promise<string[]> => {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    const nested = await Promise.all(entries.map(entry => (entry.isDirectory() ? walk(path.join(dir, entry.name)) : Promise.resolve([path.join(dir, entry.name)]))));
    return nested.flat().filter(file => /\.tsx?$/.test(file));
  };
  const files = await walk(directory);
  assert.ok(files.length > 20, 'the Bookshelf source tree was scanned');
  for (const file of files) {
    const source = await fs.readFile(file, 'utf8');
    assert.ok(!/:\s*any\b|<any>|as any\b|any\[\]/.test(source), `${path.relative(root, file)} uses any`);
  }
});
