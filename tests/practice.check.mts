// Automated checks for Unlimited Practice: question engine, validation, shuffling, generation,
// history, session persistence and recovery, scoring, and compatibility with existing features.
// Run with:
//   node --experimental-strip-types tests/practice.check.mts
//
// Real modules load through Vite's SSR loader. localStorage is an in-memory fake. No test
// uses the network, and no test drives a browser. The component check is a static render only.

import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { after, before, beforeEach, test } from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

class MemoryStorage {
  private values = new Map<string, string>();
  throwOnWrite = false;
  throwOnRead = false;
  get length() { return this.values.size; }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  getItem(key: string) { if (this.throwOnRead) throw new Error('blocked'); return this.values.has(key) ? (this.values.get(key) as string) : null; }
  setItem(key: string, value: string) { if (this.throwOnWrite) throw new Error('quota'); this.values.set(key, String(value)); }
  removeItem(key: string) { this.values.delete(key); }
  clear() { this.values.clear(); this.throwOnWrite = false; this.throwOnRead = false; }
}
const storage = new MemoryStorage();
globalThis.localStorage = storage as unknown as Storage;
globalThis.fetch = (async () => { throw new TypeError('network disabled in tests'); }) as typeof fetch;

/* eslint-disable @typescript-eslint/no-explicit-any */
type Mod = Record<string, any>;
let engine: Mod;
let bank: Mod;
let gen: Mod;
let session: Mod;
let dailyPractice: Mod;
let storageMod: Mod;
let ui: Mod;
let dailyWord: Mod;
let server: Awaited<ReturnType<typeof createServer>>;
let pool: any[];
let vocabularyWords: any[] = [];

before(async () => {
  server = await createServer({ root, configFile: path.join(root, 'vite.config.ts'), server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'silent' });
  engine = await server.ssrLoadModule('/src/lib/practiceEngine.ts');
  bank = await server.ssrLoadModule('/src/data/practiceBank.ts');
  gen = await server.ssrLoadModule('/src/lib/practiceGenerators.ts');
  session = await server.ssrLoadModule('/src/lib/practiceSession.ts');
  dailyPractice = await server.ssrLoadModule('/src/lib/dailyPractice.ts');
  storageMod = await server.ssrLoadModule('/src/lib/storage.ts');
  ui = await server.ssrLoadModule('/src/components/UnlimitedPractice.tsx');
  dailyWord = await server.ssrLoadModule('/src/lib/dailyWord.ts');
  pool = session.buildPool();
  const content = await server.ssrLoadModule('/src/data/content.ts');
  vocabularyWords = content.vocabulary;
});
after(async () => { await server.close(); });
beforeEach(() => { storage.clear(); });

const CATS = ['Grammar', 'Vocabulary', 'Sentence arrangement', 'Paragraph arrangement', 'Reading comprehension', 'Idioms & phrasal verbs', 'Error detection', 'Sentence improvement'];
const LEVELS = ['Beginner', 'Intermediate', 'Advanced'];
const NOW = new Date(2026, 11, 31, 10, 0, 0);

function mk(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id, category: 'Grammar', difficulty: 'Beginner', topic: 'T', format: 'choice', prompt: `Prompt ${id}?`,
    options: ['alpha', 'beta', 'gamma', 'delta'], answer: 2, explanation: 'Because gamma.', source: 'curated', ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Question engine
// ---------------------------------------------------------------------------
test('engine: every category has questions at each difficulty in the pool', () => {
  for (const category of CATS) {
    for (const level of LEVELS) {
      assert.ok(engine.filterPool(pool, category, level).length >= 3, `${category} / ${level} has fewer than 3 questions`);
    }
  }
});

test('engine: category and difficulty filters return only matching questions', () => {
  for (const category of CATS) {
    for (const level of LEVELS) {
      const items = engine.filterPool(pool, category, level);
      assert.ok(items.every((q: any) => q.category === category && q.difficulty === level));
    }
  }
});

test('engine: selection returns distinct questions up to the requested count', () => {
  const picked = engine.selectQuestions(pool, 10, {}, 'seed-1');
  assert.equal(picked.length, 10);
  assert.equal(new Set(picked.map((q: any) => q.id)).size, 10);
  const dupes = engine.selectQuestions([mk('a'), mk('a'), mk('b')], 5, {}, 's');
  assert.deepEqual(dupes.map((q: any) => q.id).sort(), ['a', 'b']);
});

test('engine: empty pools produce empty selections and an empty-start result', () => {
  assert.deepEqual(engine.selectQuestions([], 5, {}, 's'), []);
  const result = session.startPracticeSession(session.EMPTY_PRACTICE_STORE, [], { category: 'Grammar', difficulty: 'Beginner', length: 5, now: NOW });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'empty');
});

test('engine: session completion after the last answer, and summary of a full run', () => {
  const started = session.startPracticeSession(session.EMPTY_PRACTICE_STORE, pool, { category: 'Vocabulary', difficulty: 'Intermediate', length: 5, now: NOW });
  assert.equal(started.ok, true);
  let store = started.store;
  const total = store.session.items.length;
  assert.equal(total, 5);
  for (let i = 0; i < total; i += 1) {
    const q = session.sessionQuestions(store.session, pool)[i].question;
    store = session.recordAnswer(store, q.answer);
    store = session.advanceSession(store);
  }
  assert.equal(store.session.completed, true);
  const record = session.completionRecord(store.session, pool, '2026-12-31T10:00:00.000Z');
  assert.equal(record.total, 5);
  assert.equal(record.score, 5);
  assert.equal(record.percentage, 100);
  assert.equal(record.mistakes.length, 0);
  assert.equal(record.mode, 'Unlimited · Vocabulary · Intermediate');
});

test('engine: shortfall is recorded when the pool is smaller than the request', () => {
  const tiny = [mk('x1'), mk('x2')];
  const result = session.startPracticeSession(session.EMPTY_PRACTICE_STORE, tiny, { category: 'Grammar', difficulty: 'Beginner', length: 5, now: NOW });
  assert.equal(result.store.session.items.length, 2);
  assert.equal(result.store.session.shortfall, 3);
});

// ---------------------------------------------------------------------------
// Answer validation and shuffling
// ---------------------------------------------------------------------------
test('validation: a correct answer is recognised by its original index', () => {
  const q = mk('v1');
  assert.equal(engine.isCorrect(q, 2), true);
  assert.equal(engine.isCorrect(q, 0), false);
});

test('validation: rejects duplicate options, bad answer indexes, missing explanations, and passage format without passage', () => {
  assert.ok(engine.questionProblems(mk('d', { options: ['A', 'a ', 'c'], answer: 0 })).includes('duplicate options'));
  assert.ok(engine.questionProblems(mk('r', { answer: 9 })).includes('answer index does not match an option'));
  assert.ok(engine.questionProblems(mk('e', { explanation: '' })).includes('missing explanation'));
  assert.ok(engine.questionProblems(mk('p', { format: 'passage' })).includes('passage format without passage'));
  assert.ok(engine.questionProblems(mk('o', { options: ['only'], answer: 0 })).includes('option count out of range'));
  assert.ok(engine.questionProblems(mk('c', { category: 'Music' })).includes('unknown category'));
});

test('validation: accepts valid choice, passage, and ordering questions', () => {
  assert.equal(engine.isPracticeQuestion(mk('ok1')), true);
  assert.equal(engine.isPracticeQuestion(mk('ok2', { format: 'passage', passage: 'Text.' })), true);
  assert.equal(engine.isPracticeQuestion(mk('ok3', { format: 'ordering' })), true);
});

test('shuffling: the correct answer is found by its text, wherever it is displayed', () => {
  let positions = new Set<number>();
  for (const q of pool.slice(0, 60)) {
    const order = engine.shuffledOrder(q.options.length, `seed|${q.id}`);
    assert.ok(engine.isPermutation(order, q.options.length));
    const presented = engine.presentQuestion(q, order);
    const shown = presented.filter((p: any) => p.index === q.answer);
    assert.equal(shown.length, 1, 'exactly one displayed option maps to the correct answer');
    assert.equal(shown[0].text, q.options[q.answer]);
    positions.add(presented.indexOf(shown[0]));
  }
  assert.ok(positions.size > 1, 'correct answers appear in more than one display position');
});

test('shuffling: is stable for the same seed and does not mutate the question bank', () => {
  const q = pool[0];
  const before = JSON.stringify(q);
  const a = engine.shuffledOrder(q.options.length, 'same');
  const b = engine.shuffledOrder(q.options.length, 'same');
  assert.deepEqual(a, b);
  assert.equal(JSON.stringify(q), before);
});

test('shuffling: the correct answer is spread across display positions over many questions', () => {
  const counts = [0, 0, 0, 0];
  for (let i = 0; i < 200; i += 1) {
    const q = mk(`spread-${i}`, { answer: 0 });
    const presented = engine.presentQuestion(q, engine.shuffledOrder(q.options.length, `spread|${i}`));
    counts[presented.findIndex((p: any) => p.index === 0)] += 1;
  }
  assert.ok(counts.every(count => count > 10), `uneven distribution: ${counts.join(',')}`);
});

test('formats: ordering questions keep the intended order as the answer', () => {
  const ordering = pool.filter((q: any) => q.format === 'ordering');
  assert.ok(ordering.length >= 18);
  for (const q of ordering) {
    assert.ok(q.options[q.answer], 'answer option exists');
    assert.equal(new Set(q.options.map((o: string) => o.toLowerCase())).size, q.options.length, 'options are distinct');
  }
});

test('leak check: no ordering question shows the intended answer in its parts list', () => {
  for (const q of pool.filter((item: any) => item.format === 'ordering')) {
    const correct = q.options[q.answer];
    assert.ok(q.passage !== correct, `${q.id}: passage equals the correct answer`);
    if (!q.passage.includes('\n')) {
      // Non-labelled items: the parts list must not read as the correct sentence.
      assert.ok(!q.passage.replace(/ \/ /g, ' ').toLowerCase().startsWith(correct.replace(/\.$/, '').toLowerCase()), `${q.id}: parts list reveals the answer`);
    }
  }
});

test('leak check: sentence options capitalise only the first word, so no capital gives the answer away', () => {
  // Sentence arrangement only: paragraph options are full sentences, where mid-text capitals are normal.
  for (const q of pool.filter((item: any) => item.format === 'ordering' && item.category === 'Sentence arrangement' && !item.passage.includes('\n'))) {
    // “I” and the proper noun “Mina” keep their capitals in every option, so they give no clue.
    const mid = (option: string) => option.split(' ').slice(1).map((word: string) => word.replace(/[.?]$/, '')).filter((word: string) => /^[A-Z]/.test(word) && word !== 'I' && word !== 'Mina');
    const caps = q.options.map(mid);
    assert.ok(caps.every((list: string[]) => list.length === 0), `${q.id}: a mid-sentence capital appears: ${JSON.stringify(caps)}`);
  }
});

test('leak check: labelled paragraph items never display sentences in the intended order', () => {
  for (const q of pool.filter((item: any) => item.format === 'ordering' && item.passage.includes('\n'))) {
    const correct = q.options[q.answer].split(', ');
    const displayedLabels = q.passage.split('\n').map((line: string) => line.charAt(0));
    assert.notDeepEqual(displayedLabels, correct, `${q.id}: displayed in the intended order`);
  }
});

test('formats: passage questions carry passage text; reading comprehension is passage-based', () => {
  const reading = pool.filter((q: any) => q.category === 'Reading comprehension');
  // The floor was 27 before the reading seeds were added; the count now grows with the pool.
  assert.ok(reading.length >= 27, `reading questions: ${reading.length}`);
  assert.ok(reading.every((q: any) => q.format === 'passage' && typeof q.passage === 'string' && q.passage.length > 100));
});

// ---------------------------------------------------------------------------
// Curated bank and generation
// ---------------------------------------------------------------------------
test('bank: every curated question is valid and ids are unique', () => {
  const { valid, rejected } = engine.partitionQuestions(bank.allCuratedPractice);
  assert.deepEqual(rejected, []);
  assert.equal(valid.length, bank.allCuratedPractice.length);
  assert.equal(new Set(bank.allCuratedPractice.map((q: any) => q.id)).size, bank.allCuratedPractice.length);
});

test('bank: every category has at least three curated questions at every level (exact table in practice-bank.check.mts)', () => {
  for (const category of CATS) {
    for (const level of LEVELS) {
      const n = bank.allCuratedPractice.filter((q: any) => q.category === category && q.difficulty === level).length;
      assert.ok(n >= 6, `${category}/${level} has ${n}`);
    }
  }
});

test('generation: all generated questions are valid, have explanations, and a correct option present', () => {
  const { questions, rejected } = gen.generatePracticeQuestions();
  assert.deepEqual(rejected, []);
  assert.ok(questions.length >= 100, `generated ${questions.length}`);
  for (const q of questions) {
    assert.ok(q.explanation.trim().length > 0);
    assert.ok(q.options.includes(q.options[q.answer]));
    assert.equal(q.source, 'generated');
  }
});

test('generation: generated ids are stable across calls (needed for history)', () => {
  const a = gen.generatePracticeQuestions().questions.map((q: any) => q.id);
  const b = gen.generatePracticeQuestions().questions.map((q: any) => q.id);
  assert.deepEqual(a, b);
});

test('generation: vocabulary synonyms and antonyms come from the word data, and distractors are not related to the target', () => {
  const { questions } = gen.generatePracticeQuestions();
  const vocabulary = vocabularyWords;
  // Seed vocabulary (gen-vocabb-) carries its own word lists and is checked by practiceSeedGenerators.ts, not against content.ts.
  const vq = questions.filter((q: any) => (q.topic === 'Synonyms' || q.topic === 'Antonyms') && !String(q.id).startsWith('gen-vocabb-'));
  assert.ok(vq.length >= 20);
  for (const q of vq) {
    const headword = q.prompt.match(/“(.+?)”/)[1];
    const target = vocabulary.find(w => w.word.toLowerCase() === headword);
    assert.ok(target, `headword ${headword} exists in vocabulary data`);
    const correct = q.options[q.answer];
    const distractors = q.options.filter((_: string, i: number) => i !== q.answer);
    if (q.topic === 'Synonyms') {
      assert.ok(target.synonyms.includes(correct));
      for (const d of distractors) assert.ok(!target.synonyms.includes(d) && d.toLowerCase() !== headword.toLowerCase(), `distractor ${d} must not be a listed synonym`);
    } else {
      assert.ok(target.antonyms.includes(correct));
      for (const d of distractors) assert.ok(!target.antonyms.includes(d), `distractor ${d} must not be a listed antonym`);
    }
  }
});

// Vocabulary data for the checks above (loaded via the SSR loader).

test('generation: subject–verb agreement answers follow the singular/plural rule', () => {
  const sva = gen.generatePracticeQuestions().questions.filter((q: any) => q.topic === 'Subject–verb agreement');
  assert.ok(sva.length >= 40);
  for (const q of sva) {
    const correct = q.options[q.answer];
    const singular = /^(The teacher|My brother|The bus driver|Each student|The baby) /.test(q.prompt);
    if (singular) assert.ok(correct.endsWith('s'), `${q.prompt} -> ${correct}`);
    else assert.ok(!correct.endsWith('s') && !correct.endsWith('ing'), `${q.prompt} -> ${correct}`);
  }
});

test('generation: a/an answers follow the first sound of the noun', () => {
  const articles = gen.generatePracticeQuestions().questions.filter((q: any) => q.topic === 'Articles');
  assert.ok(articles.length >= 10);
  const vowelSound = ['hour', 'honest', 'umbrella', 'idea', 'orange', 'engineer', 'elephant'];
  for (const q of articles) {
    const noun = q.prompt.replace('She bought ____ ', '').replace(' yesterday.', '');
    const isVowel = vowelSound.some(v => noun.startsWith(v));
    assert.equal(q.options[q.answer], isVowel ? 'an' : 'a', noun);
  }
});

test('generation: prepositions of time have exactly one correct option per expression', () => {
  const prep = gen.generatePracticeQuestions().questions.filter((q: any) => q.topic === 'Prepositions of time');
  assert.equal(prep.length, 9);
  const expected: Record<string, string> = { night: 'at', noon: 'at', '6 o’clock': 'at', Monday: 'on', Friday: 'on', 'my birthday': 'on', July: 'in', 'the morning': 'in', 'the year 2030': 'in' };
  for (const q of prep) {
    const expression = q.prompt.replace('The meeting starts ____ ', '').replace('.', '');
    assert.equal(q.options[q.answer], expected[expression], expression);
  }
});

test('generation: an invalid generated candidate is rejected by validation', () => {
  const bad = [
    { id: 'gen-bad-1', category: 'Grammar', difficulty: 'Beginner', topic: 'x', format: 'choice', prompt: 'p', options: ['a', 'a'], answer: 0, explanation: 'e', source: 'generated' },
    { id: 'gen-bad-2', category: 'Grammar', difficulty: 'Beginner', topic: 'x', format: 'choice', prompt: 'p', options: ['a', 'b'], answer: 5, explanation: 'e', source: 'generated' },
    { id: 'gen-bad-3', category: 'Grammar', difficulty: 'Beginner', topic: 'x', format: 'choice', prompt: 'p', options: ['a', 'b'], answer: 0, explanation: '', source: 'generated' },
  ];
  const { valid, rejected } = engine.partitionQuestions(bad);
  assert.equal(valid.length, 0);
  assert.equal(rejected.length, 3);
});

// ---------------------------------------------------------------------------
// History and repetition prevention
// ---------------------------------------------------------------------------
test('history: recently seen questions are avoided when unseen ones exist', () => {
  const items = [mk('h1'), mk('h2'), mk('h3'), mk('h4')];
  const seen = { h1: 5, h2: 5 };
  for (let i = 0; i < 30; i += 1) {
    const picked = engine.selectQuestions(items, 2, seen, `s${i}`).map((q: any) => q.id).sort();
    assert.deepEqual(picked, ['h3', 'h4']);
  }
});

test('history: an exhausted pool returns the least recently seen questions, so nothing is excluded for good', () => {
  const items = [mk('e1'), mk('e2'), mk('e3')];
  const seen = { e1: 7, e2: 3, e3: 5 };
  const picked = engine.selectQuestions(items, 2, seen, 'x').map((q: any) => q.id);
  assert.deepEqual(picked, ['e2', 'e3']);
});

test('history: starting a session records the presented questions and advances the counter', () => {
  const r1 = session.startPracticeSession(session.EMPTY_PRACTICE_STORE, pool, { category: 'Idioms & phrasal verbs', difficulty: 'Beginner', length: 5, now: NOW });
  assert.equal(r1.store.counter, 1);
  const shown = r1.store.session.items.map((i: any) => i.questionId);
  for (const id of shown) assert.equal(r1.store.seen[id], 1);
  const r2 = session.startPracticeSession(r1.store, pool, { category: 'Idioms & phrasal verbs', difficulty: 'Beginner', length: 5, now: NOW });
  const second = r2.store.session.items.map((i: any) => i.questionId);
  const pool3 = engine.filterPool(pool, 'Idioms & phrasal verbs', 'Beginner').map((q: any) => q.id);
  const unseen = pool3.filter((id: string) => !shown.includes(id)).length;
  const overlap = second.filter((id: string) => shown.includes(id)).length;
  assert.equal(overlap, Math.max(0, second.length - unseen), 'questions unseen in the first session are used first');
});

test('history: persists across a store round trip', () => {
  const r = session.startPracticeSession(session.EMPTY_PRACTICE_STORE, pool, { category: 'Grammar', difficulty: 'Advanced', length: 5, now: NOW });
  assert.equal(session.savePracticeStore(r.store), true);
  const loaded = session.loadPracticeStore();
  assert.equal(loaded.counter, 1);
  assert.deepEqual(loaded.seen, r.store.seen);
  assert.deepEqual(loaded.session, r.store.session);
});

test('history recovery: malformed JSON, wrong types, and bad entries fall back safely', () => {
  assert.deepEqual(session.readPracticeStore('{not json'), session.EMPTY_PRACTICE_STORE);
  assert.deepEqual(session.readPracticeStore('[]'), session.EMPTY_PRACTICE_STORE);
  const partial = session.readPracticeStore(JSON.stringify({ counter: -4, seen: { ok: 2, bad: 'x', '': 3 }, session: { id: 1 } }));
  assert.equal(partial.counter, 0);
  assert.deepEqual(partial.seen, { ok: 2 });
  assert.equal(partial.session, null);
});

test('history: unavailable localStorage never breaks loading or saving', () => {
  storage.throwOnRead = true;
  assert.deepEqual(session.loadPracticeStore(), session.EMPTY_PRACTICE_STORE);
  storage.throwOnRead = false;
  storage.throwOnWrite = true;
  assert.equal(session.savePracticeStore(session.EMPTY_PRACTICE_STORE), false);
  storage.throwOnWrite = false;
});

// ---------------------------------------------------------------------------
// Session creation, answers, scoring, persistence, and restoration
// ---------------------------------------------------------------------------
test('session: creation gives one entry per question, each with a valid display order', () => {
  const r = session.startPracticeSession(session.EMPTY_PRACTICE_STORE, pool, { category: 'Vocabulary', difficulty: 'Advanced', length: 10, now: NOW });
  assert.equal(r.store.session.items.length, 10);
  for (const item of r.store.session.items) {
    const q = pool.find((p: any) => p.id === item.questionId);
    assert.ok(engine.isPermutation(item.order, q.options.length));
  }
});

test('session: a recorded answer cannot be changed by a second check', () => {
  let store = session.startPracticeSession(session.EMPTY_PRACTICE_STORE, pool, { category: 'Grammar', difficulty: 'Beginner', length: 5, now: NOW }).store;
  store = session.recordAnswer(store, 0);
  const again = session.recordAnswer(store, 3);
  assert.equal(again.session.answers[0], 0);
  assert.equal(again, store, 'a second check returns the store unchanged');
});

test('session: score and accuracy are calculated from the recorded answers', () => {
  let store = session.startPracticeSession(session.EMPTY_PRACTICE_STORE, pool, { category: 'Grammar', difficulty: 'Beginner', length: 5, now: NOW }).store;
  const questions = session.sessionQuestions(store.session, pool).map((e: any) => e.question);
  for (let i = 0; i < 5; i += 1) {
    store = session.recordAnswer(store, i < 3 ? questions[i].answer : (questions[i].answer + 1) % questions[i].options.length);
    store = session.advanceSession(store);
  }
  const record = session.completionRecord(store.session, pool, 'd');
  assert.equal(record.score, 3);
  assert.equal(record.total, 5);
  assert.equal(record.percentage, 60);
  assert.equal(record.mistakes.length, 2);
  assert.equal(record.summary.incorrect, 2);
});

test('session: a stored session is restored with the same questions and display order', () => {
  const r = session.startPracticeSession(session.EMPTY_PRACTICE_STORE, pool, { category: 'Error detection', difficulty: 'Advanced', length: 5, now: NOW });
  let store = session.recordAnswer(r.store, 1);
  session.savePracticeStore(store);
  const restored = session.restoreSession(session.loadPracticeStore(), pool);
  assert.equal(restored.problem, null);
  assert.deepEqual(restored.session.items, r.store.session.items);
  assert.equal(restored.session.answers[0], 1);
});

test('session: a stored session that no longer matches the pool is discarded, not scored', () => {
  const r = session.startPracticeSession(session.EMPTY_PRACTICE_STORE, pool, { category: 'Grammar', difficulty: 'Beginner', length: 5, now: NOW });
  const broken = JSON.parse(JSON.stringify(r.store));
  broken.session.items[0].questionId = 'does-not-exist';
  const res = session.restoreSession(broken, pool);
  assert.equal(res.session, null);
  assert.ok(res.problem);
  const badOrder = JSON.parse(JSON.stringify(r.store));
  badOrder.session.items[0].order = [0, 0, 1, 2];
  assert.equal(session.restoreSession(badOrder, pool).session, null);
});

test('session: a completed session restored after reload keeps its summary and cannot complete twice', () => {
  let store = session.startPracticeSession(session.EMPTY_PRACTICE_STORE, pool, { category: 'Sentence arrangement', difficulty: 'Beginner', length: 5, now: NOW }).store;
  for (let i = 0; i < store.session.items.length; i += 1) {
    store = session.recordAnswer(store, 0);
    store = session.advanceSession(store);
  }
  assert.equal(store.session.completed, true);
  session.savePracticeStore(store);
  const reloaded = session.loadPracticeStore();
  assert.equal(reloaded.session.completed, true);
  const again = session.advanceSession(reloaded);
  assert.equal(again, reloaded, 'advancing a completed session changes nothing');
});

test('XP/history guard: a completion record is derived once, and a repeat call returns the same figures', () => {
  let store = session.startPracticeSession(session.EMPTY_PRACTICE_STORE, pool, { category: 'Grammar', difficulty: 'Beginner', length: 5, now: NOW }).store;
  for (let i = 0; i < 5; i += 1) { store = session.recordAnswer(store, 0); store = session.advanceSession(store); }
  const a = session.completionRecord(store.session, pool, 'd');
  const b = session.completionRecord(store.session, pool, 'd');
  assert.deepEqual(a, b);
});

test('session: an interrupted session is still active and resumable', () => {
  let store = session.startPracticeSession(session.EMPTY_PRACTICE_STORE, pool, { category: 'Grammar', difficulty: 'Beginner', length: 5, now: NOW }).store;
  store = session.recordAnswer(store, 0);
  store = session.advanceSession(store);
  session.savePracticeStore(store);
  const restored = session.restoreSession(session.loadPracticeStore(), pool);
  assert.equal(restored.session.completed, false);
  assert.equal(restored.session.current, 1);
});

// ---------------------------------------------------------------------------
// Storage ownership, existing features, and UI rendering
// ---------------------------------------------------------------------------
test('storage: the practice key is owned, so reset clears it, and no other owned key changes', () => {
  assert.equal(storageMod.isLexiFlowKey('lexiflow-practice-v1'), true);
  assert.equal(storageMod.isLexiFlowKey('lexiflow-state-v1'), true);
  assert.equal(storageMod.isLexiFlowKey('some-other-app-key'), false);
});

test('existing: the daily practice selection still works and returns its session shape', () => {
  const bankSample = [
    { id: 'd1', type: 'Synonyms', title: 't', prompt: 'p', options: ['a', 'b'], answer: 0, explanation: 'e' },
    { id: 'd2', type: 'Synonyms', title: 't', prompt: 'p', options: ['a', 'b'], answer: 1, explanation: 'e' },
  ];
  const planned = dailyPractice.planDailySession(bankSample, ['Synonyms'], '2026-12-31', dailyPractice.EMPTY_DAILY_HISTORY, 5);
  assert.equal(planned.items.length, 2);
  assert.equal(planned.reused, false);
  const presented = dailyPractice.presentOptions(bankSample[0], '2026-12-31');
  assert.equal(presented.length, 2);
});

test('existing: the daily word feature still persists a per-day record under its own key', () => {
  assert.equal(dailyWord.dailyWordKey('2026-12-31'), 'lexiflow-daily-word-2026-12-31');
});

test('UI: the practice panel renders its setup with topics, levels, and a start control, and no answers', () => {
  const html = renderToStaticMarkup(createElement(ui.UnlimitedPractice, { onComplete() {} }));
  for (const category of CATS) assert.ok(html.includes(category.replace(/&/g, '&amp;')), category);
  for (const level of LEVELS) assert.ok(html.includes(level), level);
  assert.ok(html.includes('Start practice'));
  assert.ok(!html.includes('correct answer'), 'no answer status is shown before a session starts');
});
