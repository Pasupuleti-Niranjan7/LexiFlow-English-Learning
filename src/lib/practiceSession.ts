// Unlimited Practice sessions: start, answer, restore, and complete.
//
// Storage: one owned key, `lexiflow-practice-v1`, holds the question-history counter, the
// session number at which each question was last presented, and the active session.
// Completed sessions are recorded in the existing `quizHistory` list (see App), so the main
// state schema does not change. Every stored value is validated before use; malformed data
// falls back to an empty store and never breaks the practice page.

import { allCuratedPractice } from '../data/practiceBank';
import { generatePracticeQuestions } from './practiceGenerators';
import {
  filterPool,
  isPermutation,
  partitionQuestions,
  PRACTICE_CATEGORIES,
  PRACTICE_DIFFICULTIES,
  PRACTICE_FORMATS,
  PRACTICE_LENGTHS,
  presentQuestion,
  questionKey,
  selectQuestions,
  shuffledOrder,
  summarize,
  type PracticeCategory,
  type PracticeDifficulty,
  type PracticeFormat,
  type PracticeLength,
  type PracticeQuestion,
  type PracticeSummary,
} from './practiceEngine';
import type { MistakeRecord } from './storage';

export const PRACTICE_STORE_KEY = 'lexiflow-practice-v1';

export type StoredItem = { questionId: string; order: number[] };

export type PracticeSession = {
  id: string;
  category: PracticeCategory;
  difficulty: PracticeDifficulty;
  /** Requested length (5, 10, or 15). */
  length: PracticeLength;
  /** How many questions fewer than requested the pool could supply. */
  shortfall: number;
  createdAt: string;
  items: StoredItem[];
  /** Original option index chosen for each question, or null when not yet checked. */
  answers: (number | null)[];
  current: number;
  completed: boolean;
};

/**
 * A saved copy of one question as it was shown in a completed session. Stored so the answers
 * can be reviewed later even if the question bank changes. `chosen` is null when unanswered.
 */
export type PracticeReviewItem = {
  questionId: string;
  topic: string;
  format: PracticeFormat;
  prompt: string;
  passage?: string;
  example?: string;
  explanation: string;
  /** Option texts in their original order, so `answer` and `chosen` index into this list. */
  options: string[];
  answer: number;
  chosen: number | null;
};

/** The full answer record of one completed Unlimited session. Newest first in the store. */
export type PracticeReview = {
  /** The session id. */
  id: string;
  /** Identical to the `date` of the matching quizHistory entry, which is how they are linked. */
  completedAt: string;
  mode: string;
  category: PracticeCategory;
  difficulty: PracticeDifficulty;
  length: PracticeLength;
  shortfall: number;
  items: PracticeReviewItem[];
};

export type PracticeStore = {
  /** Number of sessions started so far. Used as the recency clock for question history. */
  counter: number;
  /** Question id -> counter value at which it was last presented. */
  seen: Record<string, number>;
  session: PracticeSession | null;
  /** Answer records of completed sessions, newest first. Absent in stores saved before this list existed. */
  reviews: PracticeReview[];
};

export const EMPTY_PRACTICE_STORE: PracticeStore = { counter: 0, seen: {}, session: null, reviews: [] };

/** Number of completed sessions kept with full answer detail. Older sessions keep only their summary. */
export const MAX_PRACTICE_REVIEWS = 30;
const MAX_REVIEW_ITEMS = 30;

const MAX_SEEN_ENTRIES = 2000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function readSession(value: unknown): PracticeSession | null {
  if (!isRecord(value)) return null;
  const { id, category, difficulty, length, shortfall, createdAt, items, answers, current, completed } = value;
  if (typeof id !== 'string' || id === '' || typeof createdAt !== 'string') return null;
  if (!(PRACTICE_CATEGORIES as readonly unknown[]).includes(category)) return null;
  if (!(PRACTICE_DIFFICULTIES as readonly unknown[]).includes(difficulty)) return null;
  if (!(PRACTICE_LENGTHS as readonly unknown[]).includes(length)) return null;
  if (!isCount(shortfall) || !isCount(current) || typeof completed !== 'boolean') return null;
  if (!Array.isArray(items) || items.length === 0 || items.length > 30) return null;
  if (!Array.isArray(answers) || answers.length !== items.length) return null;

  const parsedItems: StoredItem[] = [];
  for (const item of items) {
    if (!isRecord(item) || typeof item.questionId !== 'string' || item.questionId === '') return null;
    if (!Array.isArray(item.order) || !item.order.every(isCount)) return null;
    parsedItems.push({ questionId: item.questionId, order: [...item.order] });
  }
  const parsedAnswers: (number | null)[] = [];
  for (const answer of answers) {
    if (answer !== null && !isCount(answer)) return null;
    parsedAnswers.push(answer);
  }
  if (current >= parsedItems.length) return null;
  if (completed && parsedAnswers.some(answer => answer === null)) return null;

  return {
    id,
    category: category as PracticeCategory,
    difficulty: difficulty as PracticeDifficulty,
    length: length as PracticeLength,
    shortfall,
    createdAt,
    items: parsedItems,
    answers: parsedAnswers,
    current,
    completed,
  };
}

function isText(value: unknown): value is string {
  return typeof value === 'string';
}

/** Validates one saved review. Returns null for anything unexpected, so it is skipped, never shown. */
function readReview(value: unknown): PracticeReview | null {
  if (!isRecord(value)) return null;
  const { id, completedAt, mode, category, difficulty, length, shortfall, items } = value;
  if (typeof id !== 'string' || id === '' || !isText(completedAt) || !isText(mode)) return null;
  if (!(PRACTICE_CATEGORIES as readonly unknown[]).includes(category)) return null;
  if (!(PRACTICE_DIFFICULTIES as readonly unknown[]).includes(difficulty)) return null;
  if (!(PRACTICE_LENGTHS as readonly unknown[]).includes(length) || !isCount(shortfall)) return null;
  if (!Array.isArray(items) || items.length === 0 || items.length > MAX_REVIEW_ITEMS) return null;

  const parsed: PracticeReviewItem[] = [];
  for (const item of items) {
    if (!isRecord(item)) return null;
    const { questionId, topic, format, prompt, passage, example, explanation, options, answer, chosen } = item;
    if (typeof questionId !== 'string' || questionId === '' || !isText(topic) || !isText(prompt) || !isText(explanation)) return null;
    if (!(PRACTICE_FORMATS as readonly unknown[]).includes(format)) return null;
    if (passage !== undefined && !isText(passage)) return null;
    if (example !== undefined && !isText(example)) return null;
    if (!Array.isArray(options) || options.length < 2 || options.length > 6 || !options.every(isText)) return null;
    if (!isCount(answer) || answer >= options.length) return null;
    if (chosen !== null && (!isCount(chosen) || chosen >= options.length)) return null;
    const entry: PracticeReviewItem = {
      questionId,
      topic,
      format: format as PracticeFormat,
      prompt,
      explanation,
      options: [...options],
      answer,
      chosen,
    };
    if (passage !== undefined) entry.passage = passage;
    if (example !== undefined) entry.example = example;
    parsed.push(entry);
  }
  return {
    id,
    completedAt,
    mode,
    category: category as PracticeCategory,
    difficulty: difficulty as PracticeDifficulty,
    length: length as PracticeLength,
    shortfall,
    items: parsed,
  };
}

/** Parses stored practice data. Anything unexpected becomes the empty store, never an error. */
export function readPracticeStore(raw: string | null): PracticeStore {
  if (raw === null) return EMPTY_PRACTICE_STORE;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return EMPTY_PRACTICE_STORE;
  }
  if (!isRecord(parsed)) return EMPTY_PRACTICE_STORE;

  const seen: Record<string, number> = {};
  if (isRecord(parsed.seen)) {
    for (const [id, value] of Object.entries(parsed.seen)) {
      if (id !== '' && isCount(value)) seen[id] = value;
    }
  }
  const reviews: PracticeReview[] = [];
  if (Array.isArray(parsed.reviews)) {
    for (const entry of parsed.reviews) {
      const review = readReview(entry);
      if (review) reviews.push(review);
    }
  }
  return {
    counter: isCount(parsed.counter) ? parsed.counter : 0,
    seen,
    session: readSession(parsed.session),
    reviews: reviews.slice(0, MAX_PRACTICE_REVIEWS),
  };
}

export function loadPracticeStore(): PracticeStore {
  try {
    return readPracticeStore(localStorage.getItem(PRACTICE_STORE_KEY));
  } catch {
    return EMPTY_PRACTICE_STORE;
  }
}

/** Returns false when the write fails. The session then lives only in memory for this visit. */
export function savePracticeStore(store: PracticeStore): boolean {
  try {
    localStorage.setItem(PRACTICE_STORE_KEY, JSON.stringify(store));
    return true;
  } catch {
    return false;
  }
}

let cachedPool: PracticeQuestion[] | null = null;
let cachedRejected: { id: string; problems: string[] }[] = [];

/**
 * All usable questions: curated items plus validated generated items. Built once per page
 * load. Invalid entries are excluded here, so nothing unchecked reaches a learner.
 */
export function buildPool(): PracticeQuestion[] {
  if (cachedPool) return cachedPool;
  const generated = generatePracticeQuestions();
  // A generated question with the same content as a curated one is dropped, so the learner
  // never meets the same question twice.
  const curatedKeys = new Set(allCuratedPractice.map(questionKey));
  const repeats: { id: string; problems: string[] }[] = [];
  const fresh = generated.questions.filter(question => {
    if (!curatedKeys.has(questionKey(question))) return true;
    repeats.push({ id: question.id, problems: ['same content as a curated question'] });
    return false;
  });
  const combined = partitionQuestions([...allCuratedPractice, ...fresh]);
  cachedPool = combined.valid;
  cachedRejected = [...combined.rejected, ...generated.rejected, ...repeats];
  return cachedPool;
}

/** Entries removed by validation while building the pool (for tests and diagnostics). */
export function poolRejections(): { id: string; problems: string[] }[] {
  buildPool();
  return cachedRejected;
}

export function availableCount(pool: readonly PracticeQuestion[], category: PracticeCategory, difficulty: PracticeDifficulty): number {
  return filterPool(pool, category, difficulty).length;
}

export type StartResult = { ok: true; store: PracticeStore } | { ok: false; reason: 'empty' };

/**
 * Starts a session. Questions not seen recently are preferred; if the pool is smaller
 * than the requested length, the session is shorter and `shortfall` records the gap.
 */
export function startPracticeSession(
  store: PracticeStore,
  pool: readonly PracticeQuestion[],
  options: { category: PracticeCategory; difficulty: PracticeDifficulty; length: PracticeLength; now?: Date },
): StartResult {
  const candidates = filterPool(pool, options.category, options.difficulty);
  if (candidates.length === 0) return { ok: false, reason: 'empty' };

  const now = options.now ?? new Date();
  const counter = store.counter + 1;
  const count = Math.min(options.length, candidates.length);
  const seedKey = `${counter}|${options.category}|${options.difficulty}|${now.getTime()}`;
  const chosen = selectQuestions(candidates, count, store.seen, seedKey);

  const items: StoredItem[] = chosen.map(question => ({
    questionId: question.id,
    order: shuffledOrder(question.options.length, `${seedKey}|${question.id}`),
  }));

  const seen: Record<string, number> = {};
  const inPool = new Set(pool.map(question => question.id));
  for (const [id, value] of Object.entries(store.seen)) {
    if (inPool.has(id)) seen[id] = value;
  }
  for (const question of chosen) seen[question.id] = counter;
  const trimmed = Object.fromEntries(Object.entries(seen).slice(-MAX_SEEN_ENTRIES));

  const session: PracticeSession = {
    id: `${counter}-${now.getTime()}`,
    category: options.category,
    difficulty: options.difficulty,
    length: options.length,
    shortfall: options.length - count,
    createdAt: now.toISOString(),
    items,
    answers: items.map(() => null),
    current: 0,
    completed: false,
  };
  return { ok: true, store: { ...store, counter, seen: trimmed, session } };
}

export type RestoreResult = { session: PracticeSession | null; problem: string | null };

/**
 * Checks a stored session against the current question pool. A session that refers to
 * missing questions, wrong option orders, or out-of-range answers is discarded rather
 * than shown, so nothing unverified can be scored.
 */
export function restoreSession(store: PracticeStore, pool: readonly PracticeQuestion[]): RestoreResult {
  const session = store.session;
  if (!session) return { session: null, problem: null };
  const byId = new Map(pool.map(question => [question.id, question]));
  const problem = (): RestoreResult => ({
    session: null,
    problem: 'A saved practice session could not be restored because its questions have changed, so it was cleared.',
  });

  for (let index = 0; index < session.items.length; index += 1) {
    const item = session.items[index];
    const question = byId.get(item.questionId);
    if (!question) return problem();
    if (question.category !== session.category || question.difficulty !== session.difficulty) return problem();
    if (!isPermutation(item.order, question.options.length)) return problem();
    const answer = session.answers[index];
    if (answer !== null && answer >= question.options.length) return problem();
  }
  return { session, problem: null };
}

/** Returns the questions of a validated session, in order, with their display orders. */
export function sessionQuestions(session: PracticeSession, pool: readonly PracticeQuestion[]): { question: PracticeQuestion; order: number[]; chosen: number | null }[] {
  const byId = new Map(pool.map(question => [question.id, question]));
  return session.items.map((item, index) => {
    const question = byId.get(item.questionId);
    if (!question) throw new Error(`Unknown practice question ${item.questionId}`);
    return { question, order: item.order, chosen: session.answers[index] };
  });
}

/** Presented options for the current question, with original indexes. */
export function currentOptions(session: PracticeSession, pool: readonly PracticeQuestion[]) {
  const entry = sessionQuestions(session, pool)[session.current];
  return entry ? presentQuestion(entry.question, entry.order) : [];
}

/**
 * Records the learner's choice for the current question. A question can be checked only
 * once: a second call for an answered question returns the store unchanged, so a
 * double-click or a reload cannot change a recorded answer.
 */
export function recordAnswer(store: PracticeStore, chosenIndex: number): PracticeStore {
  const session = store.session;
  if (!session || session.completed || session.answers[session.current] !== null) return store;
  const answers = [...session.answers];
  answers[session.current] = chosenIndex;
  return { ...store, session: { ...session, answers } };
}

/** Moves to the next question, or completes the session after the last answered question. */
export function advanceSession(store: PracticeStore): PracticeStore {
  const session = store.session;
  if (!session || session.completed || session.answers[session.current] === null) return store;
  if (session.current + 1 < session.items.length) {
    return { ...store, session: { ...session, current: session.current + 1 } };
  }
  return { ...store, session: { ...session, completed: true } };
}

export type PracticeCompletion = {
  mode: string;
  /** When the session was completed (ISO). Also the date of its quizHistory entry. */
  completedAt: string;
  score: number;
  total: number;
  percentage: number;
  mistakes: MistakeRecord[];
  summary: PracticeSummary;
};

/** The record added once when a session completes. Built from the stored answers only. */
/** The mode label shown in quiz history, e.g. "Unlimited · Grammar · Beginner". */
export function sessionMode(session: Pick<PracticeSession, 'category' | 'difficulty'>): string {
  return `Unlimited · ${session.category} · ${session.difficulty}`;
}

export function completionRecord(session: PracticeSession, pool: readonly PracticeQuestion[], date: string): PracticeCompletion {
  const entries = sessionQuestions(session, pool);
  const summary = summarize(entries.map(entry => ({ question: entry.question, chosen: entry.chosen })));
  const mistakes: MistakeRecord[] = entries
    .filter(entry => entry.chosen !== null && entry.chosen !== entry.question.answer)
    .map(entry => ({
      questionId: entry.question.id,
      selected: entry.chosen as number,
      correct: entry.question.answer,
      date,
      prompt: entry.question.prompt,
      explanation: entry.question.explanation,
    }));
  return {
    mode: sessionMode(session),
    completedAt: date,
    score: summary.correct,
    total: summary.total,
    percentage: summary.accuracy,
    mistakes,
    summary,
  };
}

/**
 * Saves the answer detail of a completed session, once. Calling it again for the same session,
 * or for a session that is not complete, returns the store unchanged.
 */
export function archiveCompletedSession(store: PracticeStore, pool: readonly PracticeQuestion[], completedAt: string): PracticeStore {
  const session = store.session;
  if (!session || !session.completed) return store;
  if (store.reviews.some(review => review.id === session.id)) return store;
  const items: PracticeReviewItem[] = sessionQuestions(session, pool).map(entry => {
    const question = entry.question;
    const item: PracticeReviewItem = {
      questionId: question.id,
      topic: question.topic,
      format: question.format,
      prompt: question.prompt,
      explanation: question.explanation,
      options: [...question.options],
      answer: question.answer,
      chosen: entry.chosen,
    };
    if (question.passage !== undefined) item.passage = question.passage;
    if (question.example !== undefined) item.example = question.example;
    return item;
  });
  const review: PracticeReview = {
    id: session.id,
    completedAt,
    mode: sessionMode(session),
    category: session.category,
    difficulty: session.difficulty,
    length: session.length,
    shortfall: session.shortfall,
    items,
  };
  return { ...store, reviews: [review, ...store.reviews].slice(0, MAX_PRACTICE_REVIEWS) };
}

export function discardSession(store: PracticeStore): PracticeStore {
  return { ...store, session: null };
}
