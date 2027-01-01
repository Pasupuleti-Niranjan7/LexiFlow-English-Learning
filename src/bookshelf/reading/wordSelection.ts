// Pure helpers for word lookup from EPUB text: deciding whether a selection is one word, finding
// the word inside its paragraph, and building the reading context saved with the word. No DOM
// access here, so these functions are tested directly.

import type { WordContext } from '../../data/content';
import { sentenceAround, wordFromSelection } from '../../lib/vocabularyEnrichment';

export type WordCapture = {
  /** The single word, as the reader selected it (trimmed of surrounding punctuation). */
  word: string;
  /** Reading context saved with the word if the learner chooses to save it. */
  context: WordContext;
};

export type SelectionDetails = {
  bookId: string;
  bookTitle: string;
  chapterId: string;
  chapterTitle: string;
  /** One-based chapter (spine) number. */
  chapterNumber: number;
  /** One-based paragraph number inside the chapter. */
  paragraphNumber: number;
  /** Full text of the paragraph that contains the selection. */
  paragraph: string;
  /** Character offset the selection starts at, measured inside `paragraph`. */
  offset: number;
  /** PDF only: one-based page number. When set, the context records the page instead of the chapter. */
  pageNumber?: number;
};

/** A single English word from a selection, or null when the selection is a phrase or not a word. */
export function singleWordFromSelection(selected: string): string | null {
  return wordFromSelection(selected);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Finds where the word starts in the paragraph. The offset reported by the selection is checked
 * first; if it does not match, the first whole-word occurrence is used. Returns null when absent.
 */
export function locateWord(paragraph: string, word: string, preferredOffset: number): number | null {
  const target = word.toLocaleLowerCase();
  const isWholeWord = (start: number): boolean => {
    const before = paragraph[start - 1] ?? '';
    const after = paragraph[start + word.length] ?? '';
    return !/[A-Za-z]/.test(before) && !/[A-Za-z]/.test(after);
  };
  if (
    preferredOffset >= 0 &&
    paragraph.slice(preferredOffset, preferredOffset + word.length).toLocaleLowerCase() === target &&
    isWholeWord(preferredOffset)
  ) {
    return preferredOffset;
  }
  const pattern = new RegExp(`(^|[^A-Za-z])${escapeRegExp(word)}(?![A-Za-z])`, 'i');
  const match = pattern.exec(paragraph);
  return match ? match.index + match[1].length : null;
}

/** Builds the word and its Bookshelf reading context, or null when the word is not in the paragraph. */
export function buildWordCapture(selected: string, details: SelectionDetails): WordCapture | null {
  const word = singleWordFromSelection(selected);
  if (word === null) return null;
  const start = locateWord(details.paragraph, word, details.offset);
  if (start === null) return null;
  const sentence = sentenceAround(details.paragraph, start, word.length);
  if (details.pageNumber !== undefined) {
    return {
      word,
      context: {
        title: details.bookTitle,
        sentence,
        location: `Page ${details.pageNumber}`,
        source: 'bookshelf',
        bookId: details.bookId,
        page: details.pageNumber,
      },
    };
  }
  return {
    word,
    context: {
      title: details.bookTitle,
      sentence,
      location: `Chapter ${details.chapterNumber} · Paragraph ${details.paragraphNumber}`,
      source: 'bookshelf',
      bookId: details.bookId,
      chapterId: details.chapterId,
      chapterTitle: details.chapterTitle,
      paragraph: details.paragraphNumber,
    },
  };
}
