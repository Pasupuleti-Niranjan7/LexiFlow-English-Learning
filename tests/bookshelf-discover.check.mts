// Automated checks for "Find free books" (Bookshelf discovery).
// Run with:
//   node tests/bookshelf-discover.check.mts
// Everything here runs offline. The catalogue is static, and network use is checked by replacing
// fetch and XMLHttpRequest with counters (a mocked check, not a live download). Real source pages
// were checked by hand when the catalogue was written, and that is recorded in sources.ts, not here.
// Import tests use the real importer and repository with fake IndexedDB and generated EPUB fixtures.
// PDF import needs pdf.js and a browser canvas, so it is covered by tests/browser/run_pdf_checks.py.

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
  sources = await load('src/bookshelf/discover/sources.ts');
  libraryMatch = await load('src/bookshelf/discover/library-match.ts');
  useBookshelfModule = await load('src/bookshelf/useBookshelf.ts');
});

after(async () => {
  await server?.close();
});

// ---------- fixtures (same generator as tests/bookshelf.check.mts) ----------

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

/* eslint-disable @typescript-eslint/no-explicit-any -- test doubles loaded through the SSR loader */
let repoModule: any;
let importer: any;
let dbModule: any;
let sources: any;
let libraryMatch: any;
let useBookshelfModule: any;
let db: IDBDatabase;
let repo: any;
let factory: IDBFactory;

beforeEach(async () => {
  db?.close();
  factory = new IDBFactory();
  db = await dbModule.openBookshelfDb(factory, `discover-${Math.random()}`);
  repo = new repoModule.BookshelfRepository(db);
});

function fileFrom(bytes: Uint8Array, name: string): File {
  return new File([bytes], name, { type: 'application/octet-stream' });
}

// ---------- search ----------

test('an empty search lists the whole built-in catalogue', () => {
  assert.equal(sources.searchCatalog('').length, sources.CATALOG.length);
  assert.equal(sources.searchCatalog('   ').length, sources.CATALOG.length);
});

test('search matches title words, author names, and ignores case and accents', () => {
  assert.deepEqual(sources.searchCatalog('austen').map((b: any) => b.title), ['Pride and Prejudice']);
  assert.deepEqual(sources.searchCatalog('TREASURE').map((b: any) => b.title), ['Treasure Island']);
  assert.deepEqual(sources.searchCatalog('doyle holmes').map((b: any) => b.title), ['The Adventures of Sherlock Holmes']);
  assert.deepEqual(sources.searchCatalog('  dickens   two ').map((b: any) => b.title), ['A Tale of Two Cities']);
  assert.equal(sources.searchCatalog('Dickens').length, 1);
});

test('every typed word must match, and a search with no match returns an empty list', () => {
  assert.equal(sources.searchCatalog('austen holmes').length, 0);
  assert.equal(sources.searchCatalog('zzz-no-such-book').length, 0);
});

test('typographic apostrophes are normalised, so Alice’s and Alice\'s match each other', () => {
  assert.equal(sources.normaliseSearchText('Alice’s Adventures'), "alice's adventures");
  assert.equal(sources.searchCatalog("alice's").length, 1);
  assert.equal(sources.searchCatalog('alice’s').length, 1);
  assert.equal(sources.normaliseSearchText('  Éclair   Ñ '), 'eclair n');
});

test('search works as you type: a partly typed word matches as a substring of a title or author', () => {
  assert.equal(sources.searchCatalog('tale').length, 1);
  assert.deepEqual(sources.searchCatalog('tal').map((b: any) => b.title), ['A Tale of Two Cities']);
});

// ---------- catalogue integrity ----------

test('every catalogue entry has an official https page, EPUB format, and a public-domain note', () => {
  const seen = new Set<string>();
  for (const book of sources.CATALOG) {
    assert.ok(sources.isOfficialUrl(book.pageUrl), `official URL: ${book.pageUrl}`);
    assert.ok(book.formats.includes('EPUB'), `EPUB listed: ${book.title}`);
    assert.match(book.licenceNote, /Public domain in the USA/, `licence note: ${book.title}`);
    assert.match(book.checkedOn, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(!seen.has(book.pageUrl), `unique page: ${book.pageUrl}`);
    seen.add(book.pageUrl);
    assert.ok(Number.isInteger(book.authorDeathYear), 'author death year is recorded');
  }
  assert.ok(sources.CATALOG.length >= 5);
});

test('every source has a home page on an allowed host and is marked manual-download only', () => {
  for (const source of sources.SOURCES) {
    assert.equal(source.access, 'manual');
    assert.ok(sources.isOfficialUrl(source.homeUrl), source.homeUrl);
    assert.ok(source.licenceNote.length > 0);
  }
  assert.equal(sources.sourceById('gutenberg').name, 'Project Gutenberg');
  assert.throws(() => sources.sourceById('nope' as any), /Unknown source/);
});

test('official URL check accepts only https links to the allowed hosts', () => {
  assert.equal(sources.isOfficialUrl('https://www.gutenberg.org/ebooks/11'), true);
  assert.equal(sources.isOfficialUrl('https://standardebooks.org/'), true);
  assert.equal(sources.isOfficialUrl('http://www.gutenberg.org/ebooks/11'), false, 'plain http refused');
  assert.equal(sources.isOfficialUrl('https://evil.example/ebooks/11'), false);
  assert.equal(sources.isOfficialUrl('https://gutenberg.org.evil.example/'), false, 'lookalike host refused');
  assert.equal(sources.isOfficialUrl('https://user:pw@www.gutenberg.org/'), false, 'credentials refused');
  assert.equal(sources.isOfficialUrl('javascript:alert(1)'), false);
  assert.equal(sources.isOfficialUrl('not a url'), false);
});

test('Gutenberg search link encodes the query and stays on the official host', () => {
  const url = sources.gutenbergSearchUrl('  Mary & Shelley ');
  assert.equal(url, 'https://www.gutenberg.org/ebooks/search/?query=Mary%20%26%20Shelley');
  assert.equal(sources.isOfficialUrl(url), true);
});

// ---------- library matching (duplicate hint) ----------

test('a Bookshelf book with the same normalised title and author is matched; a different author is not', () => {
  const entry = sources.CATALOG.find((b: any) => b.title === 'Treasure Island');
  assert.ok(libraryMatch.matchesLibraryBook(entry, { title: 'treasure  island', author: 'Robert Louis Stevenson' }));
  assert.ok(libraryMatch.matchesLibraryBook(entry, { title: 'Treasure Island', author: 'robert louis stevenson' }));
  assert.equal(libraryMatch.matchesLibraryBook(entry, { title: 'Treasure Island', author: 'Someone Else' }), false);
  assert.equal(libraryMatch.findLibraryMatch(entry, [{ title: 'Other', author: 'X' }]), null);
  assert.equal(libraryMatch.findLibraryMatch(entry, [{ title: 'Other', author: 'X' }, { title: 'Treasure Island', author: 'Robert Louis Stevenson' }])?.title, 'Treasure Island');
});

// ---------- format support and import ----------

test('format detection recognises EPUB (zip signature) and PDF (magic), and rejects plain text', async () => {
  const pipeline = await load('src/bookshelf/importer.ts');
  assert.equal(pipeline.detectFormat(makeEpub()), 'epub');
  assert.equal(pipeline.detectFormat(encoder.encode('%PDF-1.7\n')), 'pdf');
  assert.equal(pipeline.detectFormat(encoder.encode('plain text')), null);
  assert.equal(pipeline.detectFormat(new Uint8Array(0)), null);
});

test('a downloaded Gutenberg-style EPUB imports through the normal pipeline and becomes a Bookshelf book', async () => {
  const outcome = await importer.importBookFile(repo, fileFrom(makeEpub({ title: 'Treasure Island', creator: 'Robert Louis Stevenson' }), 'pg120.epub'));
  assert.equal(outcome.kind, 'added');
  assert.equal(outcome.book.title, 'Treasure Island');
  assert.equal((await repo.listBooks()).length, 1);
  const match = libraryMatch.findLibraryMatch(sources.CATALOG.find((b: any) => b.title === 'Treasure Island'), await repo.listBooks());
  assert.ok(match, 'the imported book is recognised as already on the shelf');
});

test('compatibility: a discovered book has exactly the stored fields of any other import (no source or licence fields)', async () => {
  const outcome = await importer.importBookFile(repo, fileFrom(makeEpub({ title: 'Pride and Prejudice', creator: 'Jane Austen' }), 'pg1342.epub'));
  const keys = Object.keys(outcome.book).sort();
  // The BookRecord type in src/bookshelf/types.ts, unchanged by this feature.
  assert.deepEqual(keys, [
    'addedAt', 'author', 'contentHash', 'description', 'fileName', 'fileSize', 'format', 'hasCover', 'id',
    'language', 'lastOpenedAt', 'sectionCount', 'status', 'title', 'warnings',
  ]);
  for (const banned of ['sourceId', 'source', 'licence', 'license', 'remoteUrl', 'downloadUrl']) {
    assert.equal(keys.includes(banned), false, 'no ' + banned + ' field');
  }
});

test('importing the same file again is reported as a duplicate, and the summary names the existing book', async () => {
  const bytes = makeEpub({ title: 'Alice’s Adventures in Wonderland', creator: 'Lewis Carroll' });
  const first = await importer.importBookFile(repo, fileFrom(bytes, 'pg11.epub'));
  const second = await importer.importBookFile(repo, fileFrom(bytes, 'pg11 (1).epub'));
  assert.equal(first.kind, 'added');
  assert.equal(second.kind, 'duplicate');
  const summary = useBookshelfModule.summariseImport([
    { status: 'fulfilled', value: first },
    { status: 'fulfilled', value: second },
  ], ['pg11.epub', 'pg11 (1).epub']);
  assert.equal(summary.added, 1);
  assert.deepEqual(summary.duplicates, ['Alice’s Adventures in Wonderland']);
  assert.equal((await repo.listBooks()).length, 1);
});

test('invalid files are rejected with clear codes and leave the library untouched (import failure path)', async () => {
  await assert.rejects(importer.importBookFile(repo, fileFrom(new Uint8Array(0), 'empty.epub')), { code: 'empty-file' });
  await assert.rejects(importer.importBookFile(repo, fileFrom(encoder.encode('<html>not a book</html>'), 'page.html')), { code: 'unsupported-format' });
  // Starts with the EPUB zip signature but is not a valid archive.
  const damaged = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4, 5, 6, 7, 8]);
  await assert.rejects(importer.importBookFile(repo, fileFrom(damaged, 'damaged.epub')), { code: 'invalid-file' });
  const huge = { size: importer.MAX_IMPORT_BYTES + 1, name: 'huge.epub', arrayBuffer: async () => new ArrayBuffer(0) } as unknown as File;
  await assert.rejects(importer.importBookFile(repo, huge), { code: 'file-too-large' });
  assert.equal((await repo.listBooks()).length, 0);
});

test('a failed import in a batch is reported as a failure line while the other files still import', async () => {
  const good = await importer.importBookFile(repo, fileFrom(makeEpub({ title: 'Good Book', creator: 'A. Writer' }), 'good.epub')).then(
    (value: any) => ({ status: 'fulfilled', value }),
    (reason: any) => ({ status: 'rejected', reason }),
  );
  const bad = await importer.importBookFile(repo, fileFrom(encoder.encode('just text'), 'notes.txt')).then(
    (value: any) => ({ status: 'fulfilled', value }),
    (reason: any) => ({ status: 'rejected', reason }),
  );
  const summary = useBookshelfModule.summariseImport([good, bad], ['good.epub', 'notes.txt']);
  assert.equal(summary.added, 1);
  assert.equal(summary.failures.length, 1);
  assert.match(summary.failures[0], /^notes\.txt: /);
  assert.equal((await repo.listBooks()).length, 1);
});

test('a read failure while the file is opened is reported as a clear error and nothing is stored', async () => {
  const unreadable = { size: 10, name: 'locked.epub', arrayBuffer: async () => { throw new Error('NotReadableError'); } } as unknown as File;
  await assert.rejects(importer.importBookFile(repo, unreadable), { code: 'invalid-file' });
  assert.equal((await repo.listBooks()).length, 0);
});

// ---------- network: the feature never fetches ----------

test('mocked offline check: searching and rendering the discovery list make no network requests', async () => {
  const realFetch = globalThis.fetch;
  const RealXhr = (globalThis as any).XMLHttpRequest;
  let requests = 0;
  globalThis.fetch = (async () => { requests += 1; throw new TypeError('network disabled in test'); }) as typeof fetch;
  (globalThis as any).XMLHttpRequest = function () { requests += 1; throw new TypeError('network disabled in test'); };
  try {
    sources.searchCatalog('austen');
    sources.searchCatalog('');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const React = await import('react');
    const { DiscoverPanel } = await load('src/bookshelf/discover/DiscoverPanel.tsx');
    const html = renderToStaticMarkup(React.createElement(DiscoverPanel, { books: [], busy: false, onPickFile: () => {} }));
    assert.equal(requests, 0);
    assert.match(html, /Find free books/);
    assert.match(html, /aria-expanded="false"/, 'the list is closed by default');
    assert.doesNotMatch(html, /Add downloaded file/, 'no result is shown until the learner opens the panel');
    assert.equal(requests, 0);
  } finally {
    globalThis.fetch = realFetch;
    (globalThis as any).XMLHttpRequest = RealXhr;
  }
});

test('mocked check: the panel never claims a book was added, and its copy says nothing is downloaded by the app', async () => {
  const { readFile } = await import('node:fs/promises');
  const text = await readFile(path.join(root, 'src/bookshelf/discover/DiscoverPanel.tsx'), 'utf8');
  assert.doesNotMatch(text, /fetch\(|XMLHttpRequest|axios/, 'no network calls in the panel');
  assert.match(text, /LexiFlow does not download books/);
  assert.doesNotMatch(text, /Added to your Bookshelf|has been added/i);
});
