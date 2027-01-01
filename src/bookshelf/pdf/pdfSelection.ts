// Reads a single word selected in a PDF page's text layer. The text layer is one element per page,
// so the page number and the page text come from that element. Nothing here changes the selection.

import { singleWordFromSelection } from '../reading/wordSelection';

export const PDF_TEXT_LAYER_SELECTOR = '[data-pdf-page]';

export type PdfSelectionSnapshot = {
  word: string;
  /** One-based page number. */
  pageNumber: number;
  /** All text on the page, in the order the text layer holds it. */
  pageText: string;
  /** Character offset where the selection starts, measured inside `pageText`. */
  offset: number;
  rect: { top: number; bottom: number; left: number };
};

export function readPdfWordSelection(container: HTMLElement, selection: Selection | null): PdfSelectionSnapshot | null {
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  const startElement = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
  const layer = startElement?.closest<HTMLElement>(PDF_TEXT_LAYER_SELECTOR) ?? null;
  // The selection must stay inside one page, and that page must be inside this reader.
  if (!layer || !container.contains(layer) || !layer.contains(range.endContainer)) return null;

  const word = singleWordFromSelection(selection.toString());
  if (word === null) return null;
  const pageNumber = Number(layer.dataset.pdfPage);
  if (!Number.isInteger(pageNumber) || pageNumber < 1) return null;

  const beforeSelection = document.createRange();
  beforeSelection.selectNodeContents(layer);
  beforeSelection.setEnd(range.startContainer, range.startOffset);
  const rect = range.getBoundingClientRect();
  return {
    word,
    pageNumber,
    pageText: layer.textContent ?? '',
    offset: beforeSelection.toString().length,
    rect: { top: rect.top, bottom: rect.bottom, left: rect.left },
  };
}
