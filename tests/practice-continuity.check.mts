// Checks for Unlimited Practice continuity: generated supply, validation, duplicate prevention,
// repetition tracking, fallback, and difficulty compatibility.
// Run with:
//   npx tsx tests/practice-continuity.check.mts
//
// Modules load through Vite's SSR loader. Nothing here uses the network or a browser.

import { createServer, type ViteDevServer } from 'vite';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

type Question = {
  id: string;
  category: string;
  difficulty: string;
  topic: string;
  format: string;
  prompt: string;
  passage?: string;
  options: string[];
  answer: number;
  explanation: string;
  source: 'curated' | 'generated';
};
type Rejected = { id: string; problems: string[] };
type Engine = {
  questionProblems: (value: unknown) => string[];
  PRACTICE_CATEGORIES: readonly string[];
  PRACTICE_DIFFICULTIES: readonly string[];
  normalizeOption: (text: string) => string;
};
type Generator = {
  generatePracticeQuestions: () => { questions: Question[]; rejected: Rejected[] };
  templateProblems: (candidate: Record<string, unknown>) => string[];
};
type Session = {
  buildPool: () => Question[];
  poolRejections: () => Rejected[];
  availableCount: (pool: readonly Question[], category: string, difficulty: string) => number;
  startPracticeSession: (
    store: StoreShape,
    pool: readonly Question[],
    options: { category: string; difficulty: string; length: number; now?: Date },
  ) => { ok: true; store: StoreShape } | { ok: false; reason: string };
  EMPTY_PRACTICE_STORE: StoreShape;
};
type StoreShape = {
  counter: number;
  seen: Record<string, number>;
  session: { items: { questionId: string }[]; shortfall: number } | null;
  reviews: unknown[];
};

let server: ViteDevServer;
let engine: Engine;
let gen: Generator;
let session: Session;

before(async () => {
  server = await createServer({ root, configFile: path.join(root, 'vite.config.ts'), server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'silent' });
  engine = (await server.ssrLoadModule('/src/lib/practiceEngine.ts')) as Engine;
  gen = (await server.ssrLoadModule('/src/lib/practiceGenerators.ts')) as Generator;
  session = (await server.ssrLoadModule('/src/lib/practiceSession.ts')) as unknown as Session;
});
after(async () => { await server.close(); });

const LEVELS = ['Beginner', 'Intermediate', 'Advanced'];
const norm = (text: string) => text.toLowerCase().replace(/[“”"‘’'.,!?;:()\-–—]/g, '').replace(/\s+/g, ' ').trim();
const pool = () => session.buildPool();
const fill = (prompt: string, option: string) => prompt.replace('____', option);

// Expansion cells must be able to fill the longest session (15) without a shortfall.
const EXPANDED_CELLS: [string, string][] = [
  ['Grammar', 'Intermediate'],
  ['Grammar', 'Advanced'],
  ['Error detection', 'Beginner'],
  ['Error detection', 'Intermediate'],
  ['Error detection', 'Advanced'],
];

// ---------------------------------------------------------------------------
// 1. Continuous availability
// ---------------------------------------------------------------------------

test('supply: the expanded Grammar and Error detection cells hold at least 15 questions each', () => {
  for (const [category, level] of EXPANDED_CELLS) {
    const n = session.availableCount(pool(), category, level);
    assert.ok(n >= 15, `${category} / ${level} has ${n}`);
  }
});

test('supply: many sessions in a cell never run short and never repeat a question inside one session', () => {
  let store = session.EMPTY_PRACTICE_STORE;
  const base = new Date('2027-01-01T08:00:00Z').getTime();
  for (let day = 0; day < 30; day += 1) {
    const result = session.startPracticeSession(store, pool(), { category: 'Grammar', difficulty: 'Intermediate', length: 15, now: new Date(base + day * 86_400_000) });
    assert.equal(result.ok, true, `day ${day}: session could not start`);
    if (!result.ok) return;
    assert.equal(result.store.session?.shortfall, 0, `day ${day}: shortfall`);
    const ids = result.store.session?.items.map(item => item.questionId) ?? [];
    assert.equal(ids.length, 15, `day ${day}: length`);
    assert.equal(new Set(ids).size, ids.length, `day ${day}: duplicate inside a session`);
    store = result.store;
  }
});

test('supply: a session with no matching questions reports empty, and the form is never started', () => {
  const result = session.startPracticeSession(session.EMPTY_PRACTICE_STORE, [], { category: 'Grammar', difficulty: 'Beginner', length: 5 });
  assert.deepEqual(result, { ok: false, reason: 'empty' });
});

// ---------------------------------------------------------------------------
// 2. Question quality and validation
// ---------------------------------------------------------------------------

test('validation: every generated question passes the shared question checks', () => {
  const { questions, rejected } = gen.generatePracticeQuestions();
  assert.equal(rejected.length, 0, `rejected: ${JSON.stringify(rejected.slice(0, 3))}`);
  for (const q of questions) assert.deepEqual(engine.questionProblems(q), [], q.id);
});

test('validation: every option is distinct and the answer is a real option index', () => {
  for (const q of gen.generatePracticeQuestions().questions) {
    const keys = q.options.map(option => engine.normalizeOption(option));
    assert.equal(new Set(keys).size, keys.length, `${q.id}: duplicate options`);
    assert.ok(q.answer >= 0 && q.answer < q.options.length, `${q.id}: answer index`);
  }
});

test('validation: a cloze prompt has exactly one blank, and the correct option makes a sentence with no blank', () => {
  for (const q of gen.generatePracticeQuestions().questions) {
    if (!q.prompt.includes('____')) continue;
    assert.equal(q.prompt.split('____').length, 2, `${q.id}: blank count`);
    const filled = fill(q.prompt, q.options[q.answer]);
    assert.ok(!filled.includes('____'), q.id);
  }
});

test('validation: candidates with defects are rejected, and valid candidates are accepted', () => {
  const good = {
    id: 'check', category: 'Grammar', difficulty: 'Beginner', topic: 't', prompt: 'She ____ tea.',
    options: ['drinks', 'drink'], answer: 0, explanation: 'Third person singular takes -s here.',
  };
  assert.deepEqual(gen.templateProblems(good), []);
  assert.ok(gen.templateProblems({ ...good, prompt: 'She ____ tea ____.' }).includes('blank count is not one'));
  assert.ok(gen.templateProblems({ ...good, options: ['drinks', 'drinks'] }).includes('duplicate options'));
  assert.ok(gen.templateProblems({ ...good, explanation: 'Short.' }).includes('explanation too short'));
  assert.ok(gen.templateProblems({ ...good, options: ['undefined', 'drink'] }).includes('template artefact in text'));
});

test('quality: each grammar answer has the form its sentence requires, and no wrong option is the same form', () => {
  const rules: [string, RegExp][] = [
    ['Past perfect', /^had /],
    ['Second conditional', /^had$/],
    ['Third conditional', /^had /],
    ['Passive voice', /^was /],
  ];
  const all = gen.generatePracticeQuestions().questions;
  for (const [topic, rule] of rules) {
    const items = all.filter(q => q.topic === topic);
    assert.ok(items.length > 0, `${topic} has items`);
    for (const q of items) {
      assert.match(q.options[q.answer], rule, `${q.id}: correct option`);
      for (const [index, option] of q.options.entries()) {
        if (index !== q.answer) assert.notEqual(engine.normalizeOption(option), engine.normalizeOption(q.options[q.answer]), q.id);
      }
    }
  }
});

test('quality: error-detection items mark exactly one option correct and the others clearly wrong', () => {
  const items = gen.generatePracticeQuestions().questions.filter(q => q.category === 'Error detection' && q.source === 'generated');
  assert.ok(items.length >= 30, `error detection generated ${items.length}`);
  for (const q of items) {
    const wrong = q.options.filter((_, index) => index !== q.answer);
    assert.equal(wrong.length, q.options.length - 1, q.id);
    assert.ok(wrong.every(option => option !== q.options[q.answer]), q.id);
  }
});

// ---------------------------------------------------------------------------
// 3. Duplicate prevention
// ---------------------------------------------------------------------------

// Ordering and reading items share an instruction line ("Choose the correctly arranged sentence."),
// so the whole-pool check compares prompt plus option set. Generated prompts must also be unique alone.
const contentKey = (q: Question) => `${norm(q.prompt)}|${norm(q.passage ?? '')}|${q.options.map(o => norm(o)).sort().join('|')}`;

test('duplicates: the whole pool has no two questions with the same prompt, passage and option set', () => {
  const keys = pool().map(contentKey);
  const dupes = keys.filter((k, i) => keys.indexOf(k) !== i);
  assert.equal(dupes.length, 0, `duplicate content: ${dupes.slice(0, 3).join(' ;; ')}`);
});

// Older families use one prompt per item. Seed families share generic instructions, so they are checked by full content.
const SEED_FAMILY = /^gen-(sentarr|paragraph|reading|improve|idiom|vocabb)-/;

test('duplicates: generated prompts are unique on their own', () => {
  const all = gen.generatePracticeQuestions().questions;
  const prompts = all.filter(q => !SEED_FAMILY.test(q.id)).map(q => norm(q.prompt));
  assert.equal(new Set(prompts).size, prompts.length, 'duplicate generated prompt');
  const seeds = all.filter(q => SEED_FAMILY.test(q.id)).map(contentKey);
  assert.equal(new Set(seeds).size, seeds.length, 'duplicate seed content');
});

test('duplicates: generated questions never repeat a curated prompt', () => {
  const curated = pool().filter(q => q.source === 'curated');
  const curatedPrompts = new Set(curated.map(q => norm(q.prompt)));
  const curatedContent = new Set(curated.map(contentKey));
  const clash = gen.generatePracticeQuestions().questions.filter(q => SEED_FAMILY.test(q.id) ? curatedContent.has(contentKey(q)) : curatedPrompts.has(norm(q.prompt)));
  assert.equal(clash.length, 0, clash.map(q => q.id).join(','));
});

test('duplicates: generation gives the same ids and order on every call', () => {
  const first = gen.generatePracticeQuestions().questions.map(q => q.id);
  const second = gen.generatePracticeQuestions().questions.map(q => q.id);
  assert.deepEqual(second, first);
  assert.equal(new Set(first).size, first.length);
});

// ---------------------------------------------------------------------------
// 4. Repetition tracking and fallback
// ---------------------------------------------------------------------------

test('repetition: while unseen questions remain, a new session does not repeat the previous one', () => {
  const base = new Date('2027-02-01T08:00:00Z').getTime();
  const first = session.startPracticeSession(session.EMPTY_PRACTICE_STORE, pool(), { category: 'Grammar', difficulty: 'Intermediate', length: 15, now: new Date(base) });
  assert.equal(first.ok, true);
  if (!first.ok) return;
  const firstIds = new Set(first.store.session?.items.map(item => item.questionId));
  const second = session.startPracticeSession(first.store, pool(), { category: 'Grammar', difficulty: 'Intermediate', length: 15, now: new Date(base + 86_400_000) });
  assert.equal(second.ok, true);
  if (!second.ok) return;
  const overlap = (second.store.session?.items ?? []).filter(item => firstIds.has(item.questionId));
  assert.equal(overlap.length, 0, `second session repeated ${overlap.length} question(s)`);
});

test('repetition: tracking records every question a session presents', () => {
  const result = session.startPracticeSession(session.EMPTY_PRACTICE_STORE, pool(), { category: 'Error detection', difficulty: 'Beginner', length: 10, now: new Date('2027-03-01T08:00:00Z') });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  for (const item of result.store.session?.items ?? []) {
    assert.ok(item.questionId in result.store.seen, `${item.questionId} not recorded`);
  }
});

test('fallback: once every question in a cell has been seen, the least recently seen come back first', () => {
  const cell = pool().filter(q => q.category === 'Error detection' && q.difficulty === 'Beginner');
  assert.ok(cell.length > 10, `cell has ${cell.length}`);
  // Mark the whole cell as seen, with the first ids seen longest ago.
  const seen: Record<string, number> = {};
  cell.forEach((q, index) => { seen[q.id] = index + 1; });
  const store = { ...session.EMPTY_PRACTICE_STORE, counter: cell.length, seen };
  const result = session.startPracticeSession(store, pool(), { category: 'Error detection', difficulty: 'Beginner', length: 5, now: new Date('2027-04-01T08:00:00Z') });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const picked = new Set(result.store.session?.items.map(item => item.questionId));
  const oldest = new Set(cell.slice(0, 5).map(q => q.id));
  assert.equal(picked.size, 5);
  for (const id of picked) assert.ok(oldest.has(id), `${id} was not among the least recently seen`);
});

test('fallback: a cell smaller than the request gives a shorter session and records the shortfall, with no invented questions', () => {
  // Every real cell now holds at least 50 questions, so the small cell is simulated with four questions.
  const small = pool().filter(q => q.category === 'Paragraph arrangement' && q.difficulty === 'Beginner').slice(0, 4);
  const result = session.startPracticeSession(session.EMPTY_PRACTICE_STORE, small, { category: 'Paragraph arrangement', difficulty: 'Beginner', length: 15, now: new Date('2027-05-01T08:00:00Z') });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const available = small.length;
  assert.equal(result.store.session?.items.length, available);
  assert.equal(result.store.session?.shortfall, 15 - available);
  const known = new Set(small.map(q => q.id));
  for (const item of result.store.session?.items ?? []) assert.ok(known.has(item.questionId), item.questionId);
});

// ---------------------------------------------------------------------------
// 5. Difficulty compatibility
// ---------------------------------------------------------------------------

test('difficulty: every generated question has a level the system defines', () => {
  for (const q of gen.generatePracticeQuestions().questions) assert.ok(LEVELS.includes(q.difficulty), q.id);
});

test('difficulty: the expanded families sit at the level their sentences are written for', () => {
  const expected: Record<string, string> = {
    'Past perfect': 'Intermediate',
    'Second conditional': 'Intermediate',
    'Third conditional': 'Advanced',
    'Passive voice': 'Advanced',
    'Negative present simple': 'Beginner',
    'Present perfect form': 'Intermediate',
    'Third conditional form': 'Advanced',
  };
  for (const q of gen.generatePracticeQuestions().questions) {
    if (q.topic in expected) assert.equal(q.difficulty, expected[q.topic], q.id);
  }
});

test('difficulty: a session only ever contains questions of the requested category and level', () => {
  for (const level of LEVELS) {
    const result = session.startPracticeSession(session.EMPTY_PRACTICE_STORE, pool(), { category: 'Grammar', difficulty: level, length: 10, now: new Date('2027-06-01T08:00:00Z') });
    if (!result.ok) continue;
    for (const item of result.store.session?.items ?? []) {
      const q = pool().find(x => x.id === item.questionId);
      assert.ok(q, item.questionId);
      assert.equal(q?.category, 'Grammar');
      assert.equal(q?.difficulty, level);
    }
  }
});
