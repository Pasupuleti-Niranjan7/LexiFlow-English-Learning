// Shared question engine for Unlimited Practice.
//
// One question shape serves every category. Formats:
//   - 'choice'   : a prompt with options (vocabulary, grammar, idioms, error detection, ...)
//   - 'passage'  : as 'choice', with a short reading passage shown above the prompt
//   - 'ordering' : options are candidate arrangements; the answer is the intended order
//
// Answers always refer to the ORIGINAL option index. Display order is shuffled per
// session and per question; the shuffled order is stored with the session so it stays
// stable while the learner answers, and validation never depends on the letter shown.

import { hash32, seededShuffle } from './dailyPractice';

export const PRACTICE_CATEGORIES = [
  'Grammar',
  'Vocabulary',
  'Sentence arrangement',
  'Paragraph arrangement',
  'Reading comprehension',
  'Idioms & phrasal verbs',
  'Error detection',
  'Sentence improvement',
] as const;
export type PracticeCategory = (typeof PRACTICE_CATEGORIES)[number];

export const PRACTICE_DIFFICULTIES = ['Beginner', 'Intermediate', 'Advanced'] as const;
export type PracticeDifficulty = (typeof PRACTICE_DIFFICULTIES)[number];

export const PRACTICE_LENGTHS = [5, 10, 15] as const;
export type PracticeLength = (typeof PRACTICE_LENGTHS)[number];

export const PRACTICE_FORMATS = ['choice', 'passage', 'ordering'] as const;
export type PracticeFormat = (typeof PRACTICE_FORMATS)[number];

export type PracticeQuestion = {
  id: string;
  category: PracticeCategory;
  difficulty: PracticeDifficulty;
  topic: string;
  format: PracticeFormat;
  prompt: string;
  passage?: string;
  options: string[];
  /** Index into `options` of the single correct option (original order). */
  answer: number;
  explanation: string;
  example?: string;
  source: 'curated' | 'generated';
};

export type PresentedOption = { text: string; index: number };

export type PracticeSummary = {
  total: number;
  answered: number;
  correct: number;
  incorrect: number;
  /** Whole-number percentage of answered questions answered correctly (0 when none answered). */
  accuracy: number;
};

const MIN_OPTIONS = 2;
const MAX_OPTIONS = 6;

export function normalizeOption(text: string): string {
  return text.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
}

/**
 * Identity of a question's content, used to stop the same item entering the pool twice.
 * Choice items are compared by prompt. Passage items also need their passage, since a generic
 * prompt such as “What is the main idea?” is reused across passages. Ordering items share one
 * instruction, so they are compared by category and their sentence parts.
 */
export function questionKey(q: Pick<PracticeQuestion, 'format' | 'category' | 'prompt' | 'passage'>): string {
  const text = (value: string) => value.replace(/[“”"‘’'.,!?;:()\-–—]/g, '').replace(/\s+/g, ' ').trim().toLocaleLowerCase();
  if (q.format === 'ordering') return `${q.category}|${text(q.passage ?? '')}`;
  if (q.format === 'passage') return `${text(q.prompt)}|${text(q.passage ?? '')}`;
  return text(q.prompt);
}

/** Every reason a question must not be used. An empty list means the question is valid. */
export function questionProblems(value: unknown): string[] {
  const problems: string[] = [];
  if (!value || typeof value !== 'object') return ['not an object'];
  const q = value as Record<string, unknown>;
  if (typeof q.id !== 'string' || q.id.trim() === '') problems.push('missing id');
  if (!(PRACTICE_CATEGORIES as readonly unknown[]).includes(q.category)) problems.push('unknown category');
  if (!(PRACTICE_DIFFICULTIES as readonly unknown[]).includes(q.difficulty)) problems.push('unknown difficulty');
  if (!(PRACTICE_FORMATS as readonly unknown[]).includes(q.format)) problems.push('unknown format');
  if (typeof q.topic !== 'string' || q.topic.trim() === '') problems.push('missing topic');
  if (typeof q.prompt !== 'string' || q.prompt.trim() === '') problems.push('missing prompt');
  if (q.format === 'passage' && (typeof q.passage !== 'string' || q.passage.trim() === '')) problems.push('passage format without passage');
  if (typeof q.explanation !== 'string' || q.explanation.trim() === '') problems.push('missing explanation');
  if (q.source !== 'curated' && q.source !== 'generated') problems.push('unknown source');

  if (!Array.isArray(q.options)) {
    problems.push('options is not a list');
  } else {
    if (q.options.length < MIN_OPTIONS || q.options.length > MAX_OPTIONS) problems.push('option count out of range');
    if (!q.options.every(option => typeof option === 'string' && option.trim() !== '')) problems.push('empty or non-text option');
    else {
      const keys = (q.options as string[]).map(normalizeOption);
      if (new Set(keys).size !== keys.length) problems.push('duplicate options');
    }
    if (typeof q.answer !== 'number' || !Number.isInteger(q.answer) || q.answer < 0 || q.answer >= q.options.length) {
      problems.push('answer index does not match an option');
    }
  }
  return problems;
}

export function isPracticeQuestion(value: unknown): value is PracticeQuestion {
  return questionProblems(value).length === 0;
}

/** Splits a list into valid questions (first occurrence of each id) and rejected entries. */
export function partitionQuestions(list: readonly unknown[]): { valid: PracticeQuestion[]; rejected: { id: string; problems: string[] }[] } {
  const seen = new Set<string>();
  const valid: PracticeQuestion[] = [];
  const rejected: { id: string; problems: string[] }[] = [];
  for (const entry of list) {
    const problems = questionProblems(entry);
    const id = typeof (entry as { id?: unknown })?.id === 'string' ? (entry as { id: string }).id : '(no id)';
    if (problems.length > 0) {
      rejected.push({ id, problems });
      continue;
    }
    const question = entry as PracticeQuestion;
    if (seen.has(question.id)) {
      rejected.push({ id, problems: ['duplicate id'] });
      continue;
    }
    seen.add(question.id);
    valid.push(question);
  }
  return { valid, rejected };
}

/** Random permutation of option indices for one question in one session. Stable for the same seed. */
export function shuffledOrder(optionCount: number, seedKey: string): number[] {
  return seededShuffle(Array.from({ length: optionCount }, (_, index) => index), hash32(seedKey));
}

export function isPermutation(order: readonly unknown[], optionCount: number): order is number[] {
  if (order.length !== optionCount) return false;
  const seen = new Set<number>();
  for (const value of order) {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value >= optionCount || seen.has(value)) return false;
    seen.add(value);
  }
  return true;
}

/** Options in the given display order, each keeping its original index. */
export function presentQuestion(question: PracticeQuestion, order: readonly number[]): PresentedOption[] {
  return order.map(index => ({ text: question.options[index], index }));
}

export function isCorrect(question: PracticeQuestion, chosen: number): boolean {
  return chosen === question.answer;
}

export function filterPool(pool: readonly PracticeQuestion[], category: PracticeCategory, difficulty: PracticeDifficulty): PracticeQuestion[] {
  return pool.filter(question => question.category === category && question.difficulty === difficulty);
}

/**
 * Chooses up to `count` distinct questions. Questions never seen before come first, in a
 * seeded random order; then the least recently seen ones. A pool that has been used up
 * therefore cycles back in age order, and no question is excluded for good.
 * `seen` maps question id to the session counter at which it was last presented.
 */
export function selectQuestions(
  pool: readonly PracticeQuestion[],
  count: number,
  seen: Readonly<Record<string, number>>,
  seedKey: string,
): PracticeQuestion[] {
  const unique = [...new Map(pool.map(question => [question.id, question])).values()];
  const shuffled = seededShuffle(unique, hash32(seedKey));
  const ordered = shuffled
    .map((question, position) => ({ question, position, last: seen[question.id] ?? -1 }))
    .sort((a, b) => a.last - b.last || a.position - b.position)
    .map(entry => entry.question);
  return ordered.slice(0, Math.max(0, Math.floor(count)));
}

export type AnsweredItem = { question: PracticeQuestion; chosen: number | null };

export function summarize(items: readonly AnsweredItem[]): PracticeSummary {
  const answered = items.filter(item => item.chosen !== null);
  const correct = answered.filter(item => item.chosen !== null && isCorrect(item.question, item.chosen)).length;
  return {
    total: items.length,
    answered: answered.length,
    correct,
    incorrect: answered.length - correct,
    accuracy: answered.length === 0 ? 0 : Math.round((correct / answered.length) * 100),
  };
}

/**
 * Builds an ordering question from intended sentence parts. `order` is the correct
 * sequence of part indices; `wrong` lists alternative sequences the author has checked
 * to be clearly incorrect. The answer is therefore always derived from `order`.
 */
export function orderingQuestion(spec: {
  id: string;
  category: PracticeCategory;
  difficulty: PracticeDifficulty;
  topic: string;
  prompt: string;
  parts: string[];
  order: number[];
  wrong: number[][];
  explanation: string;
  /** Show the sequence as labels (A, B, C) instead of joined text. */
  labels?: boolean;
  /** Parts that must keep their capital letter mid-sentence (names, “I”). */
  properNouns?: string[];
  example?: string;
}): PracticeQuestion {
  // Only the first word of a rendered sentence is capitalised, so a capital letter in the
  // middle of an option cannot give the answer away. “I” is the one exception.
  const keepCase = (part: string) => part === 'I' || (spec.properNouns ?? []).some(noun => part.startsWith(noun));
  const lowerFirst = (part: string) => (keepCase(part) ? part : part.charAt(0).toLowerCase() + part.slice(1));
  const render = (sequence: number[]): string => {
    if (spec.labels) return sequence.map(index => String.fromCharCode(65 + index)).join(', ');
    const words = sequence.map((index, position) => (position === 0 ? spec.parts[index] : lowerFirst(spec.parts[index])));
    const sentence = words.join(' ');
    return sentence.charAt(0).toUpperCase() + sentence.slice(1) + '.';
  };
  const texts = [spec.order, ...spec.wrong].map(render);
  // Parts are displayed in reverse of the intended order, so the list itself never gives
  // the answer. Labelled items show their sentences in authoring order, which is not the
  // intended order for any curated item (checked by the test suite).
  const displayed = spec.labels ? spec.parts : [...spec.parts].reverse();
  const question: PracticeQuestion = {
    id: spec.id,
    category: spec.category,
    difficulty: spec.difficulty,
    topic: spec.topic,
    format: 'ordering',
    prompt: spec.prompt,
    passage: spec.labels
      ? displayed.map((part, index) => `${String.fromCharCode(65 + index)}. ${part}`).join('\n')
      : displayed.join(' / '),
    options: texts,
    answer: 0,
    explanation: spec.explanation,
    ...(spec.example ? { example: spec.example } : {}),
    source: 'curated',
  };
  return question;
}
