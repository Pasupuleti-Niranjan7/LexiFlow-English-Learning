// PDF processing with pdf.js. Loads the document from bytes, reads metadata, renders a page to
// a canvas, and creates a cover image. Encrypted PDFs that need a password are rejected.

import * as pdfjs from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import 'pdfjs-dist/web/pdf_viewer.css';
import { BookshelfError } from '../errors';

export type PdfDocument = pdfjs.PDFDocumentProxy;
type PdfPage = Awaited<ReturnType<PdfDocument['getPage']>>;

let workerConfigured = false;
const loadingTasks = new WeakMap<PdfDocument, pdfjs.PDFDocumentLoadingTask>();

function configureWorker(): void {
  if (workerConfigured) return;
  pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  workerConfigured = true;
}

export async function openPdf(bytes: Uint8Array): Promise<PdfDocument> {
  configureWorker();
  try {
    const task = pdfjs.getDocument({ data: bytes.slice() });
    const doc = await task.promise;
    loadingTasks.set(doc, task);
    return doc;
  } catch (error) {
    if (error instanceof Error && error.name === 'PasswordException') {
      throw new BookshelfError('encrypted', 'This PDF is password-protected. Only unprotected PDF files can be added.');
    }
    // Older browsers lack a JavaScript method the PDF engine calls. That is not a damaged file, so say so.
    if (error instanceof Error && error.message.includes('toHex')) {
      throw new BookshelfError('unavailable', 'This browser is too old to read PDF files. Update your browser and try again. Nothing was added.');
    }
    throw new BookshelfError('invalid-file', 'This PDF could not be opened. The file may be damaged.');
  }
}

/** Releases the worker and memory held by a document. Safe to call more than once. */
export async function closePdf(doc: PdfDocument): Promise<void> {
  const task = loadingTasks.get(doc);
  loadingTasks.delete(doc);
  if (task) await task.destroy();
}

export type PdfMetadata = { title: string; author: string; subject: string; pageCount: number };

function infoString(info: unknown, key: string): string {
  if (typeof info !== 'object' || info === null) return '';
  const value = (info as Record<string, unknown>)[key];
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

export async function readPdfMetadata(doc: PdfDocument): Promise<PdfMetadata> {
  const { info } = await doc.getMetadata();
  return {
    title: infoString(info, 'Title'),
    author: infoString(info, 'Author'),
    subject: infoString(info, 'Subject'),
    pageCount: doc.numPages,
  };
}

export type PageBox = { width: number; height?: number };
export type PageRender = { promise: Promise<void>; cancel: () => void };

/**
 * Renders one page onto a canvas, scaled to fit the box in CSS pixels. The canvas is sized for
 * the device pixel ratio so text stays sharp. The returned handle can cancel a stale render.
 */
export function renderPdfPage(doc: PdfDocument, pageNumber: number, canvas: HTMLCanvasElement, box: PageBox): PageRender {
  let cancelled = false;
  let task: ReturnType<PdfPage['render']> | null = null;
  const promise = (async () => {
    const page = await doc.getPage(pageNumber);
    try {
      if (cancelled) return;
      const base = page.getViewport({ scale: 1 });
      const ratio = window.devicePixelRatio || 1;
      let cssScale = box.width / base.width;
      if (box.height !== undefined) cssScale = Math.min(cssScale, box.height / base.height);
      const cssViewport = page.getViewport({ scale: cssScale });
      const viewport = page.getViewport({ scale: cssScale * ratio });
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      canvas.style.width = `${Math.floor(cssViewport.width)}px`;
      canvas.style.height = `${Math.floor(cssViewport.height)}px`;
      const context = canvas.getContext('2d');
      if (!context) throw new BookshelfError('storage', 'This browser could not draw the page.');
      task = page.render({ canvasContext: context, viewport, canvas });
      await task.promise;
    } finally {
      page.cleanup();
    }
  })();
  return {
    promise,
    cancel: () => {
      cancelled = true;
      task?.cancel();
    },
  };
}

/**
 * Lays selectable text over a rendered page. The text layer uses the same CSS scale as the canvas,
 * so words line up with the drawn page. Scanned pages have no text, so the layer stays empty.
 */
export function renderPdfTextLayer(doc: PdfDocument, pageNumber: number, container: HTMLElement, box: PageBox): PageRender {
  let cancelled = false;
  let layer: pdfjs.TextLayer | null = null;
  const promise = (async () => {
    const page = await doc.getPage(pageNumber);
    try {
      if (cancelled) return;
      const base = page.getViewport({ scale: 1 });
      let cssScale = box.width / base.width;
      if (box.height !== undefined) cssScale = Math.min(cssScale, box.height / base.height);
      const cssViewport = page.getViewport({ scale: cssScale });
      container.replaceChildren();
      container.style.width = `${Math.floor(cssViewport.width)}px`;
      container.style.height = `${Math.floor(cssViewport.height)}px`;
      layer = new pdfjs.TextLayer({ textContentSource: page.streamTextContent(), container, viewport: cssViewport });
      await layer.render();
    } finally {
      page.cleanup();
    }
  })();
  return {
    promise,
    cancel: () => {
      cancelled = true;
      layer?.cancel();
    },
  };
}

/** Renders page 1 to a JPEG cover. Returns null if the browser cannot produce one. */
export async function renderPdfCover(doc: PdfDocument): Promise<ArrayBuffer | null> {
  try {
    const canvas = document.createElement('canvas');
    await renderPdfPage(doc, 1, canvas, { width: 300 }).promise;
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.85));
    return blob ? await blob.arrayBuffer() : null;
  } catch {
    return null;
  }
}
