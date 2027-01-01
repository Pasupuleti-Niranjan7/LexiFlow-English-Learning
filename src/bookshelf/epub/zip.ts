// Minimal ZIP reader for EPUB containers. It reads the central directory, supports stored and
// deflated entries, verifies each entry's CRC-32, and enforces size limits so a malicious
// archive cannot exhaust memory. ZIP64 and encrypted archives are rejected.

import { BookshelfError } from '../errors';

export type ZipEntry = {
  name: string;
  method: number;
  compressedSize: number;
  size: number;
  crc: number;
  localOffset: number;
};

export type ZipArchive = {
  bytes: Uint8Array;
  entries: Map<string, ZipEntry>;
};

export const MAX_ZIP_ENTRIES = 5000;
export const MAX_ENTRY_BYTES = 50 * 1024 * 1024;
export const MAX_TOTAL_BYTES = 300 * 1024 * 1024;

const SIG_EOCD = 0x06054b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_LOCAL = 0x04034b50;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i += 1) crc = CRC_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** Normalises an archive path. Returns null for absolute paths or any `..` segment. */
export function normalizeArchivePath(name: string): string | null {
  const unified = name.replace(/\\/g, '/');
  if (unified.startsWith('/') || /^[a-zA-Z]:/.test(unified)) return null;
  const parts: string[] = [];
  for (const part of unified.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') return null;
    parts.push(part);
  }
  return parts.length ? parts.join('/') : null;
}

function invalid(message: string): BookshelfError {
  return new BookshelfError('invalid-file', message);
}

export function readZipIndex(bytes: Uint8Array): ZipArchive {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const minEnd = Math.max(0, bytes.length - 22 - 0xffff);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= minEnd; i -= 1) {
    if (view.getUint32(i, true) === SIG_EOCD) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw invalid('This file is not a valid ZIP archive.');

  const count = view.getUint16(eocd + 10, true);
  const cdOffset = view.getUint32(eocd + 16, true);
  if (count === 0xffff || cdOffset === 0xffffffff) throw new BookshelfError('unsupported-format', 'Very large ZIP archives are not supported.');
  if (count > MAX_ZIP_ENTRIES) throw invalid('This archive contains too many files.');
  if (cdOffset >= bytes.length) throw invalid('The archive directory is damaged.');

  const decoder = new TextDecoder('utf-8');
  const entries = new Map<string, ZipEntry>();
  let pos = cdOffset;
  let totalSize = 0;
  for (let n = 0; n < count; n += 1) {
    if (pos + 46 > bytes.length || view.getUint32(pos, true) !== SIG_CENTRAL) throw invalid('The archive directory is damaged.');
    const flags = view.getUint16(pos + 8, true);
    const method = view.getUint16(pos + 10, true);
    const crc = view.getUint32(pos + 16, true);
    const compressedSize = view.getUint32(pos + 20, true);
    const size = view.getUint32(pos + 24, true);
    const nameLength = view.getUint16(pos + 28, true);
    const extraLength = view.getUint16(pos + 30, true);
    const commentLength = view.getUint16(pos + 32, true);
    const localOffset = view.getUint32(pos + 42, true);
    const nameStart = pos + 46;
    if (nameStart + nameLength > bytes.length) throw invalid('The archive directory is damaged.');
    if (flags & 0x1) throw new BookshelfError('encrypted', 'Encrypted ZIP files are not supported.');
    if (size > MAX_ENTRY_BYTES) throw invalid('A file inside this archive is too large.');
    totalSize += size;
    if (totalSize > MAX_TOTAL_BYTES) throw invalid('This archive is too large to open.');

    const rawName = decoder.decode(bytes.subarray(nameStart, nameStart + nameLength));
    const name = normalizeArchivePath(rawName);
    if (name !== null && !entries.has(name)) {
      entries.set(name, { name, method, compressedSize, size, crc, localOffset });
    }
    pos = nameStart + nameLength + extraLength + commentLength;
  }
  return { bytes, entries };
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as unknown as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Reads and verifies one entry. Throws a BookshelfError if the data is damaged. */
export async function readZipEntry(archive: ZipArchive, name: string): Promise<Uint8Array> {
  const entry = archive.entries.get(name);
  if (!entry) throw new BookshelfError('not-found', `The file ${name} is missing from this book.`);
  const { bytes } = archive;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const local = entry.localOffset;
  if (local + 30 > bytes.length || view.getUint32(local, true) !== SIG_LOCAL) throw invalid('The archive is damaged.');
  const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
  const end = start + entry.compressedSize;
  if (end > bytes.length) throw invalid('The archive is damaged.');
  const raw = bytes.subarray(start, end);

  let data: Uint8Array;
  if (entry.method === 0) {
    data = raw;
  } else if (entry.method === 8) {
    try {
      data = await inflateRaw(raw);
    } catch {
      throw invalid('A file inside this archive could not be decompressed.');
    }
  } else {
    throw new BookshelfError('unsupported-format', 'This archive uses a compression method that is not supported.');
  }
  if (data.length !== entry.size || crc32(data) !== entry.crc) throw invalid('A file inside this archive is damaged.');
  return data;
}
