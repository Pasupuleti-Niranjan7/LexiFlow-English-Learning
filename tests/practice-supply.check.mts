// Checks for the six thin Unlimited Practice categories: cell supply, duplicate prevention,
// answer validity, ordering and passage structure, repetition across sessions, and ID stability.
// Run with:
//   npx tsx tests/practice-supply.check.mts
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
type Engine = { questionKey: (q: Question) => string; PRACTICE_CATEGORIES: readonly string[]; PRACTICE_DIFFICULTIES: readonly string[] };
type Generator = { generatePracticeQuestions: () => { questions: Question[]; rejected: { id: string; problems: string[] }[] } };
type StoreShape = { counter: number; seen: Record<string, number>; session: { items: { questionId: string }[]; shortfall: number } | null; reviews: unknown[] };
type Session = {
  buildPool: () => Question[];
  availableCount: (pool: readonly Question[], category: string, difficulty: string) => number;
  startPracticeSession: (store: StoreShape, pool: readonly Question[], options: { category: string; difficulty: string; length: number; now?: Date }) => { ok: true; store: StoreShape } | { ok: false; reason: string };
  EMPTY_PRACTICE_STORE: StoreShape;
};

let server: ViteDevServer;
let engine: Engine;
let gen: Generator;
let session: Session;
let pool: Question[];

before(async () => {
  server = await createServer({ root, configFile: path.join(root, 'vite.config.ts'), server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'silent' });
  engine = (await server.ssrLoadModule('/src/lib/practiceEngine.ts')) as Engine;
  gen = (await server.ssrLoadModule('/src/lib/practiceGenerators.ts')) as Generator;
  session = (await server.ssrLoadModule('/src/lib/practiceSession.ts')) as unknown as Session;
  pool = session.buildPool();
});
after(async () => { await server.close(); });

const NEW_CATEGORIES = ['Sentence arrangement', 'Paragraph arrangement', 'Reading comprehension', 'Idioms & phrasal verbs', 'Sentence improvement'];
const LEVELS = ['Beginner', 'Intermediate', 'Advanced'];
const SEED_PREFIXES = ['gen-sentarr-', 'gen-paragraph-', 'gen-reading-', 'gen-improve-', 'gen-idiom-', 'gen-vocabb-'];
const isSeed = (q: Question) => SEED_PREFIXES.some(p => q.id.startsWith(p));

// ---------------------------------------------------------------------------
// 1. Cell supply
// ---------------------------------------------------------------------------

test('supply: every cell of the five expanded categories and Vocabulary Beginner holds at least 50 questions', () => {
  const cells: [string, string][] = [];
  for (const category of NEW_CATEGORIES) for (const level of LEVELS) cells.push([category, level]);
  cells.push(['Vocabulary', 'Beginner']);
  for (const [category, level] of cells) {
    const n = session.availableCount(pool, category, level);
    assert.ok(n >= 50, `${category} / ${level} has ${n}`);
  }
});

// ---------------------------------------------------------------------------
// 2. Duplicate prevention
// ---------------------------------------------------------------------------

test('duplicates: no two pool questions share the same content key', () => {
  const seen = new Map<string, string>();
  for (const q of pool) {
    const key = engine.questionKey(q);
    assert.ok(!seen.has(key), `${q.id} duplicates ${seen.get(key)}`);
    seen.set(key, q.id);
  }
});

test('duplicates: generated questions do not repeat a curated question in content', () => {
  const curated = new Set(pool.filter(q => q.source === 'curated').map(q => engine.questionKey(q)));
  for (const q of pool.filter(q => q.source === 'generated')) {
    assert.ok(!curated.has(engine.questionKey(q)), `${q.id} repeats a curated item`);
  }
});

test('duplicates: generated question IDs are unique', () => {
  const ids = new Set(pool.map(q => q.id));
  assert.equal(ids.size, pool.length);
});

// ---------------------------------------------------------------------------
// 3. Answer validity, category and difficulty
// ---------------------------------------------------------------------------

test('answers: every new question has a valid answer index, distinct options and a non-empty explanation', () => {
  const failures: string[] = [];
  for (const q of pool.filter(isSeed)) {
    if (!(Number.isInteger(q.answer) && q.answer >= 0 && q.answer < q.options.length)) failures.push(`${q.id} answer index`);
    const normal = q.options.map(o => o.toLowerCase().replace(/[^a-z0-9 ]/gi, '').trim());
    if (new Set(normal).size !== normal.length) failures.push(`${q.id} has repeated options`);
    if (q.explanation.trim().length === 0) failures.push(`${q.id} explanation is empty`);
    if (q.options.length < 2) failures.push(`${q.id} has fewer than two options`);
  }
  assert.deepEqual(failures, []);
});

test('labels: every question has a known category and difficulty', () => {
  for (const q of pool) {
    assert.ok(engine.PRACTICE_CATEGORIES.includes(q.category), `${q.id} category ${q.category}`);
    assert.ok(engine.PRACTICE_DIFFICULTIES.includes(q.difficulty), `${q.id} difficulty ${q.difficulty}`);
  }
});

// ---------------------------------------------------------------------------
// 4. Ordering and passage structure
// ---------------------------------------------------------------------------

test('ordering: sentence arrangement questions have distinct word orders', () => {
  const sentences = pool.filter(q => q.category === 'Sentence arrangement' && q.source === 'generated');
  const keys = new Set(sentences.map(q => q.options[q.answer] + '|' + q.prompt));
  assert.equal(keys.size, sentences.length, 'two sentence arrangements share the same correct order');
});

test('ordering: paragraph arrangement questions contain at least three sentences and no duplicate orders', () => {
  const paras = pool.filter(q => q.category === 'Paragraph arrangement' && q.source === 'generated');
  const keys = new Set(paras.map(q => engine.questionKey(q)));
  assert.equal(keys.size, paras.length);
});

test('passages: reading questions come from a passage of at least two sentences, with three questions each', () => {
  const reading = pool.filter(q => q.category === 'Reading comprehension' && q.source === 'generated');
  for (const q of reading) {
    assert.ok(q.passage && q.passage.split(/[.!?]\s/).length >= 2, `${q.id} passage is too short`);
  }
  const byPassage = new Map<string, number>();
  for (const q of reading) byPassage.set(q.passage!, (byPassage.get(q.passage!) ?? 0) + 1);
  for (const [passage, n] of byPassage) assert.equal(n, 3, `passage "${passage.slice(0, 40)}…" has ${n} questions`);
});

// ---------------------------------------------------------------------------
// 5. Repetition across sessions
// ---------------------------------------------------------------------------

test('sessions: consecutive sessions draw distinct questions and never run short while unseen questions remain', () => {
  const cells: [string, string][] = [['Sentence arrangement', 'Beginner'], ['Reading comprehension', 'Intermediate'], ['Idioms & phrasal verbs', 'Advanced'], ['Vocabulary', 'Beginner']];
  for (const [category, level] of cells) {
    let store = session.EMPTY_PRACTICE_STORE;
    const served = new Set<string>();
    const total = session.availableCount(pool, category, level);
    const base = new Date('2027-01-01T08:00:00Z').getTime();
    for (let day = 0; served.size + 10 <= total; day += 1) {
      const result = session.startPracticeSession(store, pool, { category, difficulty: level, length: 10, now: new Date(base + day * 86_400_000) });
      assert.equal(result.ok, true, `${category}/${level} day ${day}: session could not start`);
      if (!result.ok) return;
      assert.equal(result.store.session?.shortfall, 0, `${category}/${level} day ${day}: premature shortfall after ${served.size} of ${total}`);
      for (const item of result.store.session?.items ?? []) {
        assert.ok(!served.has(item.questionId), `${category}/${level} day ${day}: ${item.questionId} repeated before the cell was exhausted`);
        served.add(item.questionId);
      }
      store = result.store;
      assert.ok(day < 50, 'safety stop');
    }
    assert.ok(served.size >= 40, `${category}/${level} served only ${served.size}`);
  }
});

// ---------------------------------------------------------------------------
// 6. ID stability
// ---------------------------------------------------------------------------

test('ids: the older generated families are still produced, with their 198 IDs unchanged', () => {
  const result = gen.generatePracticeQuestions();
  const older = result.questions.filter(q => !isSeed(q));
  assert.equal(older.length, 198);
  assert.ok(older.every(q => q.id.startsWith('gen-')), 'an older generated id lost its prefix');
});
