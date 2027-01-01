import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { parseEpub } from '../src/bookshelf/epub/parse.ts';
import { readZipEntry } from '../src/bookshelf/epub/zip.ts';
import { detectFormat } from '../src/bookshelf/importer.ts';

type Input = { name: string; data: string; deflate?: boolean };
function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function makeZip(entries: Input[]): Uint8Array {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name);
    const raw = Buffer.from(entry.data);
    const body = entry.deflate ? deflateRawSync(raw) : raw;
    const method = entry.deflate ? 8 : 0;
    const crc = crc32(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(body.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(method, 10);
    central.writeUInt32LE(crc, 16); central.writeUInt32LE(body.length, 20); central.writeUInt32LE(raw.length, 24); central.writeUInt16LE(name.length, 28); central.writeUInt32LE(offset, 42);
    locals.push(local, name, body); centrals.push(central, name);
    offset += local.length + name.length + body.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...locals, directory, end]));
}

const epubBytes = () => makeZip([
  { name: 'mimetype', data: 'application/epub+zip' },
  { name: 'META-INF/container.xml', data: '<container><rootfiles><rootfile full-path="OEBPS/book.opf"/></rootfiles></container>', deflate: true },
  { name: 'OEBPS/book.opf', data: '<package><metadata><dc:title>Import Test Book</dc:title><dc:creator>LexiFlow Test</dc:creator></metadata><manifest><item id="chapter" href="chapter.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="chapter"/></spine></package>', deflate: true },
  { name: 'OEBPS/chapter.xhtml', data: '<html><body><p>A readable chapter.</p></body></html>', deflate: true },
]);

test('EPUB ZIP indexing and deflate decompression preserve chapter bytes', async () => {
  const bytes = epubBytes();
  const pkg = await parseEpub(bytes);
  assert.equal(pkg.metadata.title, 'Import Test Book');
  assert.equal(pkg.metadata.creators[0], 'LexiFlow Test');
  assert.equal(pkg.sections.length, 1);
  const chapter = await readZipEntry(pkg.archive, pkg.sections[0].path);
  assert.match(new TextDecoder().decode(chapter), /A readable chapter/);
});

test('file format sniffing recognises EPUB and PDF header preambles', () => {
  assert.equal(detectFormat(epubBytes()), 'epub');
  assert.equal(detectFormat(new Uint8Array([0xef, 0xbb, 0xbf, 0x25, 0x50, 0x44, 0x46, 0x2d, 0x31])), 'pdf');
  assert.equal(detectFormat(new Uint8Array([1, 2, 3, 4, 5, 6])), null);
});
