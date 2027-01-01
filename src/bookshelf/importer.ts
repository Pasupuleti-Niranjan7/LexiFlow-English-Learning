// Library operations: import a local file, edit metadata, change status, remove a book, and
// reset reading progress. Every write goes through BookshelfRepository, so a failure in the
// middle of an import leaves the library unchanged.

import { BookshelfError, isBookshelfError } from './errors';
import type { BookshelfRepository, BookBundle } from './repository';
import { sha256Hex } from './hash';
import { parseEpub } from './epub/parse';
import { isPdfBytes } from './pdf/magic';
import { validateMetadata, type MetadataInput } from './library-list';
import { buildProgress } from './progress';
import type { BookFormat, BookRecord, ProgressRecord, ReadingStatus } from './types';
import { mediaTypeForPath } from './epub/render';
import { readZipEntry } from './epub/zip';

export const MAX_IMPORT_BYTES = 200 * 1024 * 1024;

export type ImportOutcome = { kind: 'added'; book: BookRecord } | { kind: 'duplicate'; book: BookRecord };

export function detectFormat(bytes: Uint8Array): BookFormat | null {
  if (isPdfBytes(bytes)) return 'pdf';
  if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) return 'epub';
  return null;
}

export function titleFromFileName(fileName: string): string {
  const base = fileName.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
  return base === '' ? 'Untitled book' : base;
}

export function newId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

async function buildEpubBundle(bytes: Uint8Array, fileName: string, contentHash: string): Promise<BookBundle> {
  const pkg = await parseEpub(bytes);
  const warnings = [...pkg.warnings];
  const title = pkg.metadata.title || titleFromFileName(fileName);
  const id = newId();
  let cover: BookBundle['cover'] = null;
  if (pkg.cover) {
    const mediaType = mediaTypeForPath(pkg.cover.path) ?? pkg.cover.mediaType;
    try {
      const data = await readZipEntry(pkg.archive, pkg.cover.path);
      cover = { bookId: id, data: data.slice().buffer, mediaType };
    } catch {
      warnings.push('The cover image could not be read.');
    }
  }
  const book: BookRecord = {
    id,
    title,
    author: pkg.metadata.creators.join(', '),
    language: pkg.metadata.language,
    description: pkg.metadata.description,
    format: 'epub',
    fileName,
    fileSize: bytes.length,
    contentHash,
    addedAt: new Date().toISOString(),
    lastOpenedAt: null,
    status: 'want',
    hasCover: cover !== null,
    sectionCount: pkg.sections.length,
    warnings,
  };
  return { book, file: { bookId: id, data: bytes.slice().buffer, mediaType: 'application/epub+zip' }, cover };
}

async function buildPdfBundle(bytes: Uint8Array, fileName: string, contentHash: string): Promise<BookBundle> {
  // pdf.js is loaded only when a PDF is actually imported.
  const { closePdf, openPdf, readPdfMetadata, renderPdfCover } = await import('./pdf/pdf');
  const doc = await openPdf(bytes);
  try {
    const meta = await readPdfMetadata(doc);
    if (meta.pageCount < 1) throw new BookshelfError('invalid-file', 'This PDF has no pages.');
    const warnings: string[] = [];
    if (!meta.title) warnings.push('The PDF has no title. The file name is used instead.');
    if (!meta.author) warnings.push('The PDF has no author listed.');
    const id = newId();
    const coverData = await renderPdfCover(doc);
    if (!coverData) warnings.push('No cover could be created for this PDF.');
    const cover: BookBundle['cover'] = coverData ? { bookId: id, data: coverData, mediaType: 'image/jpeg' } : null;
    const book: BookRecord = {
      id,
      title: meta.title || titleFromFileName(fileName),
      author: meta.author,
      language: '',
      description: meta.subject,
      format: 'pdf',
      fileName,
      fileSize: bytes.length,
      contentHash,
      addedAt: new Date().toISOString(),
      lastOpenedAt: null,
      status: 'want',
      hasCover: cover !== null,
      sectionCount: meta.pageCount,
      warnings,
    };
    return { book, file: { bookId: id, data: bytes.slice().buffer, mediaType: 'application/pdf' }, cover };
  } finally {
    await closePdf(doc);
  }
}

/**
 * Imports one local file. Nothing is written until the whole book (record, file, and cover) is ready,
 * and then all of it is written in one transaction. So an import that is interrupted, fails, or is
 * closed part-way leaves no partial book behind. A file whose bytes match an existing book is reported,
 * not stored twice.
 */
export async function importBookFile(repo: BookshelfRepository, file: File): Promise<ImportOutcome> {
  if (file.size === 0) throw new BookshelfError('empty-file', 'This file is empty.');
  if (file.size > MAX_IMPORT_BYTES) throw new BookshelfError('file-too-large', 'This file is larger than 200 MB and cannot be added.');
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch {
    throw new BookshelfError('invalid-file', 'This file could not be read from your device. Nothing was added.');
  }
  const format = detectFormat(bytes);
  if (format === null) throw new BookshelfError('unsupported-format', 'Only EPUB and PDF files can be added.');

  let contentHash: string;
  try {
    contentHash = await sha256Hex(bytes);
  } catch {
    throw new BookshelfError('unavailable', 'This browser cannot check the file for duplicates, so it was not added.');
  }
  const existing = await repo.findBookByHash(contentHash);
  if (existing) return { kind: 'duplicate', book: existing };

  let bundle: BookBundle;
  try {
    bundle = format === 'epub' ? await buildEpubBundle(bytes, file.name, contentHash) : await buildPdfBundle(bytes, file.name, contentHash);
  } catch (error) {
    // Parser failures (damaged archives, unexpected structure) become one clear message.
    if (isBookshelfError(error)) throw error;
    throw new BookshelfError('invalid-file', 'This file could not be read. It may be damaged. Nothing was added.');
  }
  try {
    await repo.addBookBundle(bundle);
  } catch (error) {
    if (isBookshelfError(error) && error.code === 'duplicate') {
      // Another import of the same bytes finished first. Report that book instead of failing.
      const again = await repo.findBookByHash(contentHash);
      if (again) return { kind: 'duplicate', book: again };
    }
    throw error;
  }
  return { kind: 'added', book: bundle.book };
}

export async function updateBookMetadata(repo: BookshelfRepository, id: string, input: MetadataInput): Promise<BookRecord> {
  const result = validateMetadata(input);
  if (!result.ok) throw new BookshelfError('validation', result.message);
  const book = await repo.getBook(id);
  if (!book) throw new BookshelfError('not-found', 'This book is no longer in your library.');
  const updated: BookRecord = { ...book, title: result.value.title, author: result.value.author };
  await repo.updateBook(updated);
  return updated;
}

export async function setBookStatus(repo: BookshelfRepository, id: string, status: ReadingStatus): Promise<BookRecord> {
  const book = await repo.getBook(id);
  if (!book) throw new BookshelfError('not-found', 'This book is no longer in your library.');
  const updated: BookRecord = { ...book, status };
  await repo.updateBook(updated);
  return updated;
}

export async function removeBook(repo: BookshelfRepository, id: string): Promise<void> {
  await repo.deleteBookBundle(id);
}

/** Clears only the reading position. Status, notes, and the book itself are kept. */
export async function resetProgress(repo: BookshelfRepository, id: string): Promise<void> {
  await repo.deleteProgress(id);
}

/** Records a reading position and marks the book as opened. Never changes the reading status
 * except to move a book from "Want to Read" to "Currently Reading". */
export async function saveReadingPosition(
  repo: BookshelfRepository,
  book: BookRecord,
  sectionIndex: number,
  fraction: number,
): Promise<ProgressRecord> {
  const progress = buildProgress(book, sectionIndex, fraction);
  await repo.putProgress(progress);
  return progress;
}

export async function markOpened(repo: BookshelfRepository, id: string, now: Date = new Date()): Promise<BookRecord> {
  const book = await repo.getBook(id);
  if (!book) throw new BookshelfError('not-found', 'This book is no longer in your library.');
  const updated: BookRecord = {
    ...book,
    lastOpenedAt: now.toISOString(),
    status: book.status === 'want' ? 'current' : book.status,
  };
  await repo.updateBook(updated);
  return updated;
}
