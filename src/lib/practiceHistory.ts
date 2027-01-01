// Display helpers for Practice History. Pure functions only: they read quiz history entries and
// saved answer records and return the values the history screens show. Nothing is stored here.
//
// A quiz history entry (from `quizHistory` in the main state) is the source of the score. A saved
// review (from the practice store) is the source of the per-question detail. The two are linked
// by an exact match on `date` and `mode`, which the app writes from the same timestamp.

import type { AppState } from './storage';
import { PRACTICE_CATEGORIES, PRACTICE_DIFFICULTIES, type PracticeCategory, type PracticeDifficulty } from './practiceEngine';
import type { PracticeReview, PracticeReviewItem } from './practiceSession';

export type QuizEntry = AppState['quizHistory'][number];

export type ReviewStatus = 'correct' | 'incorrect' | 'unanswered';

export type HistoryRow = {
  /** Position in the quiz history list (newest first). */
  index: number;
  title: string;
  category: PracticeCategory | null;
  difficulty: PracticeDifficulty | null;
  dateLabel: string;
  timeLabel: string;
  total: number;
  correct: number;
  incorrect: number;
  unanswered: number;
  accuracy: number;
  review: PracticeReview | null;
};

/** Reads "Unlimited · Category · Level". Returns null for older quiz modes such as "Grammar". */
export function parseUnlimitedMode(mode: string): { category: PracticeCategory; difficulty: PracticeDifficulty } | null {
  const parts = mode.split(' · ');
  if (parts.length !== 3 || parts[0] !== 'Unlimited') return null;
  const category = (PRACTICE_CATEGORIES as readonly string[]).includes(parts[1]) ? (parts[1] as PracticeCategory) : null;
  const difficulty = (PRACTICE_DIFFICULTIES as readonly string[]).includes(parts[2]) ? (parts[2] as PracticeDifficulty) : null;
  return category && difficulty ? { category, difficulty } : null;
}

/** The saved review for a quiz history entry, or null when no detail was saved for it. */
export function findReview(entry: QuizEntry, reviews: readonly PracticeReview[]): PracticeReview | null {
  return reviews.find(review => review.completedAt === entry.date && review.mode === entry.mode) ?? null;
}

export function itemStatus(item: PracticeReviewItem): ReviewStatus {
  if (item.chosen === null) return 'unanswered';
  return item.chosen === item.answer ? 'correct' : 'incorrect';
}

/** Counts from a saved review. Unanswered items are never counted as incorrect. */
export function reviewCounts(review: PracticeReview): { total: number; correct: number; incorrect: number; unanswered: number; accuracy: number } {
  const statuses = review.items.map(itemStatus);
  const correct = statuses.filter(status => status === 'correct').length;
  const unanswered = statuses.filter(status => status === 'unanswered').length;
  const answered = review.items.length - unanswered;
  return {
    total: review.items.length,
    correct,
    incorrect: answered - correct,
    unanswered,
    accuracy: answered === 0 ? 0 : Math.round((correct / answered) * 100),
  };
}

/** Formats an ISO timestamp for display. Invalid values give a readable fallback instead of "NaN". */
export function formatDateParts(iso: string): { date: string; time: string } {
  const value = new Date(iso);
  if (Number.isNaN(value.getTime())) return { date: 'Date not recorded', time: '' };
  return {
    date: value.toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' }),
    time: value.toLocaleTimeString('en', { hour: '2-digit', minute: '2-digit' }),
  };
}

/**
 * One row of the history list. The score comes from the quiz history entry, so older entries
 * without a saved review still show their full summary. Incorrect is total minus correct, minus
 * any unanswered items recorded in the review.
 */
export function historyRow(entry: QuizEntry, index: number, reviews: readonly PracticeReview[]): HistoryRow {
  const review = findReview(entry, reviews);
  const parsed = parseUnlimitedMode(entry.mode);
  const unanswered = review ? reviewCounts(review).unanswered : 0;
  const { date, time } = formatDateParts(entry.date);
  return {
    index,
    title: parsed ? `${parsed.category} · ${parsed.difficulty}` : entry.mode,
    category: parsed?.category ?? null,
    difficulty: parsed?.difficulty ?? null,
    dateLabel: date,
    timeLabel: time,
    total: entry.total,
    correct: entry.score,
    incorrect: Math.max(0, entry.total - entry.score - unanswered),
    unanswered,
    accuracy: entry.percentage,
    review,
  };
}

/** Ordering items ask for a sequence, so the review uses "sequence" rather than "answer". */
export function answerNoun(item: PracticeReviewItem): 'sequence' | 'answer' {
  return item.format === 'ordering' ? 'sequence' : 'answer';
}

/** Text shown for the learner's choice, or null when the question was not answered. */
export function chosenText(item: PracticeReviewItem): string | null {
  return item.chosen === null ? null : item.options[item.chosen] ?? null;
}
