// Automated checks for Practice History and previous session review: archiving completed
// sessions, review data, unanswered questions, ordering and reading review, older data without
// detail, persistence and restoration, history display values, and unchanged scoring.
// Run with:
//   node --experimental-strip-types tests/practice-history.check.mts
// Modules load through Vite's SSR loader. localStorage is an in-memory fake. No browser is used.

import { createServer, type ViteDevServer } from 'vite';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { after, before, beforeEach, test } from 'node:test';
import type { PracticeCategory, PracticeDifficulty, PracticeQuestion } from '../src/lib/practiceEngine.ts';
import type { PracticeReview, PracticeStore, PracticeSession } from '../src/lib/practiceSession.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

class MemoryStorage {
  private values = new Map<string, string>();
  get length() { return this.values.size; }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  getItem(key: string) { return this.values.has(key) ? (this.values.get(key) as string) : null; }
  setItem(key: string, value: string) { this.values.set(key, String(value)); }
  removeItem(key: string) { this.values.delete(key); }
  clear() { this.values.clear(); }
}
const storage = new MemoryStorage();
globalThis.localStorage = storage as unknown as Storage;

type Session = typeof import('../src/lib/practiceSession.ts');
type History = typeof import('../src/lib/practiceHistory.ts');
type Component = typeof import('../src/components/PracticeHistory.tsx');
type Engine = typeof import('../src/lib/practiceEngine.ts');

let server: ViteDevServer;
let session: Session;
let history: History;
let component: Component;
let engine: Engine;
let pool: PracticeQuestion[];
const NOW = new Date(2026, 11, 31, 10, 0, 0);

before(async () => {
  server = await createServer({ root, configFile: path.join(root, 'vite.config.ts'), server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'silent' });
  session = (await server.ssrLoadModule('/src/lib/practiceSession.ts')) as Session;
  history = (await server.ssrLoadModule('/src/lib/practiceHistory.ts')) as History;
  component = (await server.ssrLoadModule('/src/components/PracticeHistory.tsx')) as Component;
  engine = (await server.ssrLoadModule('/src/lib/practiceEngine.ts')) as Engine;
  pool = session.buildPool();
});
after(async () => { await server.close(); });
beforeEach(() => { storage.clear(); });

/** Runs a full session. `choose` returns the option index to pick for each question, by position. */
function runSession(
  store: PracticeStore,
  category: PracticeCategory,
  difficulty: PracticeDifficulty,
  length: 5 | 10 | 15,
  choose: (question: PracticeQuestion, position: number) => number,
  completedAt = '2026-12-31T10:00:00.000Z',
): { store: PracticeStore; completion: ReturnType<Session['completionRecord']>; archived: PracticeStore } {
  const started = session.startPracticeSession(store, pool, { category, difficulty, length, now: NOW });
  assert.equal(started.ok, true, 'session starts');
  let current = started.store;
  const questions = session.sessionQuestions(current.session as PracticeSession, pool).map(entry => entry.question);
  questions.forEach((question, position) => {
    current = session.recordAnswer(current, choose(question, position));
    current = session.advanceSession(current);
  });
  assert.equal(current.session?.completed, true);
  const completion = session.completionRecord(current.session as PracticeSession, pool, completedAt);
  const archived = session.archiveCompletedSession(current, pool, completedAt);
  return { store: current, completion, archived };
}

const correctChoice = (question: PracticeQuestion) => question.answer;
const wrongChoice = (question: PracticeQuestion) => (question.answer + 1) % question.options.length;

// ---------------------------------------------------------------------------
// Archiving completed sessions
// ---------------------------------------------------------------------------
test('archive: a completed session is saved with every question, its options, and the learner’s choices', () => {
  const run = runSession(session.EMPTY_PRACTICE_STORE, 'Grammar', 'Beginner', 5, (q, i) => (i < 3 ? correctChoice(q) : wrongChoice(q)));
  assert.equal(run.archived.reviews.length, 1);
  const review = run.archived.reviews[0];
  assert.equal(review.items.length, 5);
  assert.equal(review.category, 'Grammar');
  assert.equal(review.difficulty, 'Beginner');
  assert.equal(review.mode, 'Unlimited · Grammar · Beginner');
  assert.equal(review.completedAt, '2026-12-31T10:00:00.000Z');
  review.items.forEach((item, i) => {
    assert.equal(item.chosen, i < 3 ? item.answer : (item.answer + 1) % item.options.length);
    assert.ok(item.options.length >= 2);
    assert.equal(item.options[item.answer].length > 0, true);
  });
});

test('archive: saving the same completed session twice keeps one record', () => {
  const run = runSession(session.EMPTY_PRACTICE_STORE, 'Vocabulary', 'Beginner', 5, correctChoice);
  const again = session.archiveCompletedSession(run.archived, pool, '2026-12-31T11:00:00.000Z');
  assert.equal(again.reviews.length, 1);
  assert.equal(again, run.archived, 'an already archived session returns the same store');
});

test('archive: an unfinished session is not saved', () => {
  const started = session.startPracticeSession(session.EMPTY_PRACTICE_STORE, pool, { category: 'Grammar', difficulty: 'Beginner', length: 5, now: NOW });
  const recorded = session.recordAnswer(started.store, 0);
  assert.equal(session.archiveCompletedSession(recorded, pool, 'x'), recorded);
  assert.equal(session.archiveCompletedSession(started.store, pool, 'x').reviews.length, 0);
});

test('archive: starting a new session keeps earlier reviews', () => {
  const first = runSession(session.EMPTY_PRACTICE_STORE, 'Grammar', 'Beginner', 5, correctChoice);
  const next = session.startPracticeSession(first.archived, pool, { category: 'Vocabulary', difficulty: 'Beginner', length: 5, now: NOW });
  assert.equal(next.store.reviews.length, 1, 'existing review survives a new session');
  assert.equal(next.store.reviews[0].id, first.archived.reviews[0].id);
});

test('archive: only the newest 30 reviews are kept', () => {
  let store = session.EMPTY_PRACTICE_STORE;
  for (let i = 0; i < 31; i += 1) {
    const run = runSession(store, 'Grammar', 'Beginner', 5, correctChoice, `2026-12-${String(1 + (i % 28)).padStart(2, '0')}T0${i % 10}:00:00.000Z`);
    store = session.archiveCompletedSession(run.store, pool, `2026-12-01T00:00:${String(i).padStart(2, '0')}.000Z`);
    store = session.startPracticeSession(store, pool, { category: 'Grammar', difficulty: 'Beginner', length: 5, now: new Date(NOW.getTime() + i * 1000) }).store;
  }
  assert.equal(store.reviews.length, session.MAX_PRACTICE_REVIEWS);
  assert.equal(session.MAX_PRACTICE_REVIEWS, 30);
  assert.equal(store.reviews[0].completedAt, '2026-12-01T00:00:30.000Z', 'newest first');
});

// ---------------------------------------------------------------------------
// Correct, incorrect, unanswered, ordering, and reading review
// ---------------------------------------------------------------------------
test('review: correct and incorrect answers are counted from the saved choices', () => {
  const run = runSession(session.EMPTY_PRACTICE_STORE, 'Idioms & phrasal verbs', 'Intermediate', 5, (q, i) => (i % 2 === 0 ? correctChoice(q) : wrongChoice(q)));
  const counts = history.reviewCounts(run.archived.reviews[0]);
  assert.equal(counts.total, 5);
  assert.equal(counts.correct, 3);
  assert.equal(counts.incorrect, 2);
  assert.equal(counts.unanswered, 0);
  assert.equal(counts.accuracy, 60);
});

test('review: unanswered questions are reported separately and are never counted as incorrect', () => {
  const run = runSession(session.EMPTY_PRACTICE_STORE, 'Error detection', 'Beginner', 5, correctChoice);
  const review: PracticeReview = { ...run.archived.reviews[0], items: run.archived.reviews[0].items.map((item, i) => (i < 2 ? { ...item, chosen: null } : item)) };
  const counts = history.reviewCounts(review);
  assert.equal(counts.unanswered, 2);
  assert.equal(counts.correct, 3);
  assert.equal(counts.incorrect, 0, 'unanswered questions are not incorrect');
  assert.equal(counts.accuracy, 100, 'accuracy uses answered questions');
  assert.equal(history.itemStatus(review.items[0]), 'unanswered');
});

test('review: a saved unanswered item is accepted on restore and shown as not answered', () => {
  const run = runSession(session.EMPTY_PRACTICE_STORE, 'Error detection', 'Beginner', 5, correctChoice);
  const review = run.archived.reviews[0];
  const raw = { ...run.archived, reviews: [{ ...review, items: review.items.map((item, i) => (i === 0 ? { ...item, chosen: null } : item)) }] };
  const parsed = session.readPracticeStore(JSON.stringify(raw));
  assert.equal(parsed.reviews.length, 1);
  assert.equal(parsed.reviews[0].items[0].chosen, null);
  const html = renderToStaticMarkup(createElement(component.ReviewScreen, { row: history.historyRow({ date: review.completedAt, score: 4, total: 5, percentage: 100, mode: review.mode }, 0, parsed.reviews), review: parsed.reviews[0], onBack: () => undefined }));
  assert.ok(html.includes('ph-badge-unanswered'), 'unanswered badge');
  assert.ok(html.includes('Not answered'));
});

test('review: ordering questions show the submitted sequence and the correct sequence', () => {
  const ordering = pool.filter(q => q.format === 'ordering' && q.category === 'Sentence arrangement' && q.difficulty === 'Beginner');
  assert.ok(ordering.length >= 1);
  const run = runSession(session.EMPTY_PRACTICE_STORE, 'Sentence arrangement', 'Beginner', 5, (q, i) => (i === 0 ? wrongChoice(q) : correctChoice(q)));
  const item = run.archived.reviews[0].items.find(entry => entry.format === 'ordering');
  assert.ok(item, 'an ordering item is in the session');
  assert.notEqual(item.chosen, item.answer);
  assert.equal(history.answerNoun(item), 'sequence');
  assert.equal(history.chosenText(item), item.options[item.chosen as number]);
  assert.equal(item.options[item.answer].length > 0, true);
});

test('review: reading comprehension keeps the passage with its question', () => {
  const run = runSession(session.EMPTY_PRACTICE_STORE, 'Reading comprehension', 'Advanced', 5, correctChoice);
  const items = run.archived.reviews[0].items;
  for (const item of items) {
    assert.equal(item.format, 'passage');
    assert.ok(typeof item.passage === 'string' && item.passage.length > 100, 'passage saved with the item');
  }
  const html = renderToStaticMarkup(createElement(component.ReviewScreen, { row: history.historyRow({ date: run.archived.reviews[0].completedAt, score: 5, total: 5, percentage: 100, mode: run.archived.reviews[0].mode }, 0, run.archived.reviews), review: run.archived.reviews[0], onBack: () => undefined }));
  assert.ok(html.includes('PASSAGE'), 'passage label is shown');
  assert.ok(html.includes(items[0].prompt.slice(0, 20).replace(/'/g, '&#x27;')) || html.includes(items[0].prompt.slice(0, 20)), 'question is shown');
});

test('review: a question that was answered wrongly shows both the learner’s answer and the correct answer', () => {
  const run = runSession(session.EMPTY_PRACTICE_STORE, 'Grammar', 'Intermediate', 5, wrongChoice);
  const item = run.archived.reviews[0].items[0];
  const html = renderToStaticMarkup(createElement(component.ReviewScreen, { row: history.historyRow({ date: run.archived.reviews[0].completedAt, score: 0, total: 5, percentage: 0, mode: run.archived.reviews[0].mode }, 0, run.archived.reviews), review: run.archived.reviews[0], onBack: () => undefined }));
  assert.ok(html.includes('Your answer'));
  assert.ok(html.includes('Correct answer'));
  assert.ok(html.includes(item.options[item.answer].replace(/'/g, '&#x27;').slice(0, 15)) || html.includes(item.options[item.answer].slice(0, 15)));
  assert.equal((html.match(/ph-badge-incorrect/g) ?? []).length, 5);
});

// ---------------------------------------------------------------------------
// Older data and validation
// ---------------------------------------------------------------------------
test('older data: a store saved before reviews existed loads with an empty review list and keeps its session', () => {
  const started = session.startPracticeSession(session.EMPTY_PRACTICE_STORE, pool, { category: 'Grammar', difficulty: 'Beginner', length: 5, now: NOW });
  const old = { counter: started.store.counter, seen: started.store.seen, session: started.store.session };
  const parsed = session.readPracticeStore(JSON.stringify(old));
  assert.deepEqual(parsed.reviews, []);
  assert.equal(parsed.session?.id, started.store.session?.id, 'active session is kept');
});

test('older data: invalid saved reviews are skipped and valid ones are kept', () => {
  const run = runSession(session.EMPTY_PRACTICE_STORE, 'Grammar', 'Beginner', 5, correctChoice);
  const good = run.archived.reviews[0];
  const bad = { ...good, id: 'bad', items: [{ ...good.items[0], answer: 99 }] };
  const wrongCategory = { ...good, id: 'bad2', category: 'Music' };
  const parsed = session.readPracticeStore(JSON.stringify({ counter: 1, seen: {}, session: null, reviews: [bad, 'x', wrongCategory, good] }));
  assert.equal(parsed.reviews.length, 1);
  assert.equal(parsed.reviews[0].id, good.id);
});

test('older data: a review with an out-of-range choice is rejected', () => {
  const run = runSession(session.EMPTY_PRACTICE_STORE, 'Grammar', 'Beginner', 5, correctChoice);
  const good = run.archived.reviews[0];
  const bad = { ...good, items: [{ ...good.items[0], chosen: 42 }, ...good.items.slice(1)] };
  assert.equal(session.readPracticeStore(JSON.stringify({ counter: 0, seen: {}, session: null, reviews: [bad] })).reviews.length, 0);
});

test('older data: quiz history entries without a saved review still show their full summary', () => {
  const entry = { date: '2026-12-01T09:00:00.000Z', score: 3, total: 5, percentage: 60, mode: 'Grammar' };
  const row = history.historyRow(entry, 0, []);
  assert.equal(row.review, null);
  assert.equal(row.title, 'Grammar');
  assert.equal(row.category, null);
  assert.equal(row.correct, 3);
  assert.equal(row.incorrect, 2);
  assert.equal(row.unanswered, 0);
  assert.equal(row.accuracy, 60);
});

test('linking: a review is matched to its quiz history entry by date and mode only', () => {
  const run = runSession(session.EMPTY_PRACTICE_STORE, 'Vocabulary', 'Advanced', 5, correctChoice, '2026-12-20T08:00:00.000Z');
  const review = run.archived.reviews[0];
  const match = { date: review.completedAt, score: 5, total: 5, percentage: 100, mode: review.mode };
  assert.equal(history.findReview(match, run.archived.reviews)?.id, review.id);
  assert.equal(history.findReview({ ...match, date: '2026-12-20T08:00:01.000Z' }, run.archived.reviews), null);
  assert.equal(history.findReview({ ...match, mode: 'Unlimited · Grammar · Advanced' }, run.archived.reviews), null);
});

test('mode parsing: only well-formed Unlimited labels are read as sessions', () => {
  assert.deepEqual(history.parseUnlimitedMode('Unlimited · Grammar · Beginner'), { category: 'Grammar', difficulty: 'Beginner' });
  assert.equal(history.parseUnlimitedMode('Unlimited · Music · Beginner'), null);
  assert.equal(history.parseUnlimitedMode('Unlimited · Grammar'), null);
  assert.equal(history.parseUnlimitedMode('Mixed practice'), null);
});

test('display: an unreadable date shows a clear fallback rather than “Invalid Date”', () => {
  const parts = history.formatDateParts('not a date');
  assert.equal(parts.date, 'Date not recorded');
  assert.equal(parts.time, '');
  const valid = history.formatDateParts('2026-12-31T10:00:00.000Z');
  assert.ok(valid.date.includes('2026'));
});

// ---------------------------------------------------------------------------
// Persistence, restoration, scoring, and XP
// ---------------------------------------------------------------------------
test('persistence: saved reviews are restored after a reload with the same answers', () => {
  const run = runSession(session.EMPTY_PRACTICE_STORE, 'Paragraph arrangement', 'Beginner', 5, (q, i) => (i % 2 ? wrongChoice(q) : correctChoice(q)));
  assert.equal(session.savePracticeStore(run.archived), true);
  const reloaded = session.loadPracticeStore();
  assert.deepEqual(reloaded.reviews, run.archived.reviews);
});

test('scoring: the completion record matches the saved review and is unchanged by archiving', () => {
  const run = runSession(session.EMPTY_PRACTICE_STORE, 'Grammar', 'Beginner', 5, (q, i) => (i < 3 ? correctChoice(q) : wrongChoice(q)));
  assert.equal(run.completion.score, 3);
  assert.equal(run.completion.total, 5);
  assert.equal(run.completion.percentage, 60);
  assert.equal(run.completion.completedAt, '2026-12-31T10:00:00.000Z', 'the history date is the completion timestamp');
  assert.equal(run.completion.mistakes.length, 2, 'wrong answers still feed the mistake notebook');
  const counts = history.reviewCounts(run.archived.reviews[0]);
  assert.equal(counts.correct, run.completion.score);
  assert.equal(counts.accuracy, run.completion.percentage);
});

test('history rows: a completed session row shows category, level, counts, accuracy, and review availability', () => {
  const run = runSession(session.EMPTY_PRACTICE_STORE, 'Sentence improvement', 'Advanced', 5, (q, i) => (i < 4 ? correctChoice(q) : wrongChoice(q)), '2026-12-30T18:45:00.000Z');
  const entry = { date: run.completion.completedAt, score: run.completion.score, total: run.completion.total, percentage: run.completion.percentage, mode: run.completion.mode };
  const row = history.historyRow(entry, 2, run.archived.reviews);
  assert.equal(row.index, 2);
  assert.equal(row.category, 'Sentence improvement');
  assert.equal(row.difficulty, 'Advanced');
  assert.equal(row.correct, 4);
  assert.equal(row.incorrect, 1);
  assert.equal(row.total, 5);
  assert.equal(row.accuracy, 80);
  assert.ok(row.review !== null);
  assert.ok(row.dateLabel.length > 0 && row.timeLabel.length > 0);
});

test('history panel: with no sessions it shows a useful empty state', () => {
  const html = renderToStaticMarkup(createElement(component.PracticeHistory, { history: [], onPractice: () => undefined }));
  assert.ok(html.includes('No completed practice sessions yet'));
  assert.ok(html.includes('Start a practice session'));
});

test('history panel: rows show score details, and only sessions with saved detail are reviewable', () => {
  const run = runSession(session.EMPTY_PRACTICE_STORE, 'Grammar', 'Beginner', 5, correctChoice, '2026-12-31T10:00:00.000Z');
  session.savePracticeStore(run.archived);
  const entries = [
    { date: run.completion.completedAt, score: 5, total: 5, percentage: 100, mode: run.completion.mode },
    { date: '2026-11-01T10:00:00.000Z', score: 2, total: 5, percentage: 40, mode: 'Vocabulary' },
  ];
  const html = renderToStaticMarkup(createElement(component.PracticeHistory, { history: entries, onPractice: () => undefined }));
  assert.ok(html.includes('Grammar · Beginner'));
  assert.ok(html.includes('Review Grammar'), 'detailed session can be opened');
  assert.ok(html.includes('Score only'), 'older session says detail is not saved');
  assert.ok(html.includes('100%') && html.includes('40%'));
  assert.ok(html.includes('2 sessions'));
});

test('compatibility: the history list keeps existing quiz history entries in order and unchanged', () => {
  const entries = [
    { date: '2026-12-02T10:00:00.000Z', score: 4, total: 5, percentage: 80, mode: 'Mixed practice' },
    { date: '2026-12-01T10:00:00.000Z', score: 1, total: 5, percentage: 20, mode: 'Grammar' },
  ];
  const rows = entries.map((entry, index) => history.historyRow(entry, index, []));
  assert.deepEqual(rows.map(row => row.accuracy), [80, 20]);
  assert.deepEqual(rows.map(row => row.title), ['Mixed practice', 'Grammar']);
});

test('engine: the question validator still accepts every pool question used in these tests', () => {
  for (const question of pool.slice(0, 50)) assert.deepEqual(engine.questionProblems(question), [], question.id);
});
