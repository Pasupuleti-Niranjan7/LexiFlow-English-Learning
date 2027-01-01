// Shapes of the hand-written seed data behind the Unlimited Practice generators.
// A seed is authored content. The generator in src/lib/practiceSeedGenerators.ts checks each
// seed before turning it into a question, and drops any seed that fails a check.

import type { PracticeDifficulty } from '../lib/practiceEngine';

/**
 * Sentence arrangement. `parts` lists the words and phrases in the correct order. A leading
 * '*' marks a movable phrase (a time or place), which may stand at the front or the end. Every
 * other part is fixed: a wrong arrangement must break the fixed order. Write lower case except
 * for proper nouns and “I”. `end` is the final mark of the sentence.
 */
export type SentenceSeed = {
  id: string;
  level: PracticeDifficulty;
  topic: string;
  parts: string[];
  end: '.' | '?';
  note: string;
};

/**
 * Paragraph arrangement. `sentences` are written in the intended order. The generator checks
 * that no sentence refers back to something that has not yet been introduced: the opening
 * sentence may not begin with a back-reference word, and “First” and “Finally” must stand in
 * their natural positions. Every order is enumerated, so a wrong order always breaks a
 * reference or a sequence word.
 */
export type ParagraphSeed = {
  id: string;
  level: PracticeDifficulty;
  topic: string;
  sentences: string[];
  note: string;
};

export type ReadingQuestion = {
  kind: 'factual' | 'inference' | 'vocabulary';
  prompt: string;
  correct: string;
  wrong: string[];
  /** A sentence copied exactly from the passage that supports the correct answer. */
  evidence: string;
};

export type ReadingSeed = {
  id: string;
  level: PracticeDifficulty;
  passage: string;
  questions: ReadingQuestion[];
};

export type IdiomSeed = {
  id: string;
  level: PracticeDifficulty;
  idiom: string;
  meaning: string;
  wrongMeanings: string[];
  /** A sentence with exactly one “___” where the idiom belongs. */
  context: string;
  wrongIdioms: string[];
};

export type ImprovementSeed = {
  id: string;
  level: PracticeDifficulty;
  topic: string;
  original: string;
  correct: string;
  wrong: string[];
  note: string;
};

export type VocabularySeed = {
  id: string;
  word: string;
  meaning: string;
  synonym: string;
  antonym: string;
  wrongSynonyms: string[];
  wrongAntonyms: string[];
  /** A sentence with exactly one “___” where the word belongs. */
  context: string;
  wrongWords: string[];
};
