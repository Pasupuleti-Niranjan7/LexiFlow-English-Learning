// Reads the browser selection inside one rendered EPUB chapter. This is the only DOM-facing part
// of word lookup. It never changes the selection or prevents default behaviour, so normal text
// selection, copying, and scrolling keep working.

import { singleWordFromSelection } from './wordSelection';

/** Elements that count as one paragraph for context and for the paragraph number. */
export const PARAGRAPH_SELECTOR = 'p, li, blockquote, h1, h2, h3, h4, h5, h6, dd, dt, figcaption, td, th, pre';

export type SelectionSnapshot = {
  word: string;
  paragraph: string;
  paragraphNumber: number;
  offset: number;
  rect: { top: number; left: number; bottom: number; width: number };
};

/**
 * The single-word selection inside `container`, with its paragraph and offset. Returns null when
 * nothing is selected, the selection is not one word, or it lies outside the chapter.
 */
export function readWordSelection(container: HTMLElement, selection: Selection | null): SelectionSnapshot | null {
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  if (!container.contains(range.commonAncestorContainer)) return null;

  const word = singleWordFromSelection(selection.toString());
  if (word === null) return null;

  const startElement =
    range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
  const block = startElement?.closest(PARAGRAPH_SELECTOR) ?? null;
  if (!block || !container.contains(block)) return null;

  const paragraphs = Array.from(container.querySelectorAll(PARAGRAPH_SELECTOR));
  const paragraphNumber = paragraphs.indexOf(block) + 1;
  if (paragraphNumber < 1) return null;

  // Offset of the selection start inside its paragraph, counted in the same text the paragraph has.
  const beforeSelection = document.createRange();
  beforeSelection.selectNodeContents(block);
  beforeSelection.setEnd(range.startContainer, range.startOffset);

  const rect = range.getBoundingClientRect();
  return {
    word,
    paragraph: block.textContent ?? '',
    paragraphNumber,
    offset: beforeSelection.toString().length,
    rect: { top: rect.top, left: rect.left, bottom: rect.bottom, width: rect.width },
  };
}
