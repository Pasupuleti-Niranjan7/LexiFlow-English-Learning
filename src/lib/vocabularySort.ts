import type { VocabularyWord } from '../data/content';

export type VocabularySortMode = 'original' | 'az' | 'za' | 'level';

export const VOCABULARY_SORT_OPTIONS: { value: VocabularySortMode; label: string }[] = [
  { value: 'original', label: 'Original Order' },
  { value: 'az', label: 'Alphabetical A–Z' },
  { value: 'za', label: 'Alphabetical Z–A' },
  { value: 'level', label: 'Beginner to Advanced' },
];

// Case-insensitive (sensitivity: 'base' ignores case and accents) and
// numeric-aware, so e.g. "word2" sorts before "word10".
const wordCollator = new Intl.Collator('en', { sensitivity: 'base', numeric: true });

function wordText(word: VocabularyWord): string {
  return typeof word.word === 'string' ? word.word : '';
}

function levelRank(level: unknown): number {
  switch (level) {
    case 'Beginner':
      return 0;
    case 'Intermediate':
      return 1;
    case 'Advanced':
      return 2;
    default:
      // Missing or unknown difficulty values sort after all known levels.
      return 3;
  }
}

/**
 * Returns a new array containing `words` ordered according to `mode`.
 * The input array and its records are never mutated. Ordering is stable:
 * entries that compare equally keep their relative input order.
 */
export function sortVocabularyWords(
  words: readonly VocabularyWord[],
  mode: VocabularySortMode,
): VocabularyWord[] {
  if (mode === 'original') {
    return [...words];
  }

  const decorated = words.map((word, index) => ({ word, index }));

  if (mode === 'az') {
    decorated.sort((a, b) => {
      const comparison = wordCollator.compare(wordText(a.word), wordText(b.word));
      return comparison !== 0 ? comparison : a.index - b.index;
    });
  } else if (mode === 'za') {
    // Compare with swapped arguments instead of reversing an A–Z result,
    // so equal words keep their original relative order.
    decorated.sort((a, b) => {
      const comparison = wordCollator.compare(wordText(b.word), wordText(a.word));
      return comparison !== 0 ? comparison : a.index - b.index;
    });
  } else {
    decorated.sort((a, b) => {
      const comparison = levelRank(a.word.level) - levelRank(b.word.level);
      return comparison !== 0 ? comparison : a.index - b.index;
    });
  }

  return decorated.map((entry) => entry.word);
}
