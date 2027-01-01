// The contract between the Bookshelf reader and the app-level vocabulary state. The Bookshelf
// never writes to app state itself: it calls these functions, which App.tsx implements with the
// same save, duplicate-check, and enrichment functions the Dictionary and Reading pages use.

import type { DictionaryEntry } from '../../lib/dictionaryService';
import type { VocabularyWord } from '../../data/content';
import type { ExistingWord } from '../../components/DictionaryUI';

export type VocabularyBridge = {
  /** Case-insensitive lookup across the built-in list and the learner's saved words. */
  findWord: (word: string) => ExistingWord | null;
  takenIds: ReadonlySet<string>;
  /** Adds words to My Words. Duplicates are skipped by the app, never saved twice. */
  onSaveWords: (words: VocabularyWord[]) => void;
  isSavedWord: (id: string) => boolean;
  onToggleSaveWord: (word: VocabularyWord) => void;
  /** Fills empty dictionary fields only. Meanings, notes, and categories are kept. */
  onEnrichWord: (id: string, entry: DictionaryEntry) => void;
  onSaveNote: (id: string, note: string) => void;
  onSpeak: (text: string) => void;
};

export type SaveStatus = 'new' | 'duplicate';

/** Whether a word can be saved now. Existing words are never saved again or overwritten. */
export function saveStatusFor(existing: ExistingWord | null): SaveStatus {
  return existing ? 'duplicate' : 'new';
}
