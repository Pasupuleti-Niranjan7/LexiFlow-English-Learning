// Display data for the reading context saved with a vocabulary word. It only reads the existing
// WordContext fields and never changes them. Missing or partial context gives null fields, so the
// UI can show a clear fallback instead of failing.

import type { WordContext } from '../data/content';

export type ReadingContextView = {
  /** Words saved from a Bookshelf EPUB are marked; older reader words are not. */
  fromBookshelf: boolean;
  bookTitle: string | null;
  chapterTitle: string | null;
  /** Paragraph or location text, for example "Chapter 2 · Paragraph 7". */
  location: string | null;
  sentence: string | null;
};

function cleaned(value: string | undefined): string | null {
  const text = value?.replace(/\s+/g, ' ').trim() ?? '';
  return text.length > 0 ? text : null;
}

/**
 * The reading context to show for a saved word, or null when the word has no usable context
 * (in which case nothing is shown, as before).
 */
export function readingContextView(context: WordContext | undefined): ReadingContextView | null {
  if (!context) return null;
  const bookTitle = cleaned(context.title);
  const chapterTitle = cleaned(context.chapterTitle);
  const sentence = cleaned(context.sentence);
  const fromBookshelf = context.source === 'bookshelf';
  const location =
    cleaned(context.location) ??
    (typeof context.paragraph === 'number' && Number.isInteger(context.paragraph) && context.paragraph >= 1
      ? `Paragraph ${context.paragraph}`
      : null);

  // Words from the older Reading page keep their existing display; only Bookshelf needs the new section.
  if (!fromBookshelf && !bookTitle && !sentence) return null;
  return { fromBookshelf, bookTitle, chapterTitle, location, sentence };
}
