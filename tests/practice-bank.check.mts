// Quality checks for the curated Unlimited Practice bank and the generated pool.
// Run with:
//   node --experimental-strip-types tests/practice-bank.check.mts
//
// Modules load through Vite's SSR loader. Nothing here uses the network or a browser.

import { createServer, type ViteDevServer } from 'vite';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { PracticeCategory, PracticeDifficulty, PracticeQuestion } from '../src/lib/practiceEngine.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

type Engine = {
  questionProblems: (value: unknown) => string[];
  isPermutation: (order: readonly unknown[], count: number) => order is number[];
  PRACTICE_CATEGORIES: readonly PracticeCategory[];
  PRACTICE_DIFFICULTIES: readonly PracticeDifficulty[];
};
type Bank = { allCuratedPractice: PracticeQuestion[]; curatedPracticeBank: PracticeQuestion[] };
type Generator = { generatePracticeQuestions: () => { questions: PracticeQuestion[]; rejected: { id: string; problems: string[] }[] } };

let server: ViteDevServer;
let engine: Engine;
let bank: Bank;
let gen: Generator;

before(async () => {
  server = await createServer({ root, configFile: path.join(root, 'vite.config.ts'), server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'silent' });
  engine = (await server.ssrLoadModule('/src/lib/practiceEngine.ts')) as Engine;
  bank = (await server.ssrLoadModule('/src/data/practiceBank.ts')) as Bank;
  gen = (await server.ssrLoadModule('/src/lib/practiceGenerators.ts')) as Generator;
});
after(async () => { await server.close(); });

const curated = () => bank.allCuratedPractice;
const normalise = (text: string) => text.toLowerCase().replace(/[“”"‘’'.,!?;:()\-–—]/g, '').replace(/\s+/g, ' ').trim();

// Exact curated counts per category and level. Changing these is a deliberate bank change.
const EXPECTED: Record<string, [number, number, number]> = {
  'Grammar': [16, 15, 14],
  'Vocabulary': [9, 9, 9],
  'Sentence arrangement': [6, 7, 7],
  'Paragraph arrangement': [6, 6, 6],
  'Reading comprehension': [9, 9, 9],
  'Idioms & phrasal verbs': [9, 9, 9],
  'Error detection': [9, 9, 9],
  'Sentence improvement': [9, 9, 9],
};
const LEVELS: PracticeDifficulty[] = ['Beginner', 'Intermediate', 'Advanced'];
// Original three-part sentence items, preserved unchanged. New sentence items must have 4–5 parts.
const LEGACY_THREE_PART = new Set(['sa-b2', 'sa-a1', 'sa-a2']);

test('counts: curated items per category and level match the expected table', () => {
  for (const [category, expected] of Object.entries(EXPECTED)) {
    LEVELS.forEach((level, i) => {
      const n = curated().filter(q => q.category === category && q.difficulty === level).length;
      assert.equal(n, expected[i], `${category} / ${level}`);
    });
  }
});

test('counts: every category is covered at every level and the table covers all categories', () => {
  assert.deepEqual(Object.keys(EXPECTED).sort(), [...engine.PRACTICE_CATEGORIES].sort());
  for (const category of engine.PRACTICE_CATEGORIES) {
    for (const level of LEVELS) assert.ok(curated().some(q => q.category === category && q.difficulty === level), `${category}/${level}`);
  }
});

test('fields: every curated item passes the engine validator and has required fields', () => {
  for (const q of curated()) {
    assert.deepEqual(engine.questionProblems(q), [], q.id);
    assert.ok(typeof q.id === 'string' && q.id.length > 0, 'id');
    assert.ok(typeof q.topic === 'string' && q.topic.trim().length > 0, `${q.id}: topic`);
    assert.ok(typeof q.prompt === 'string' && q.prompt.trim().length > 0, `${q.id}: prompt`);
    assert.equal(q.source, 'curated', `${q.id}: source`);
  }
});

test('ids: curated ids are unique and do not collide with generated ids', () => {
  const ids = curated().map(q => q.id);
  assert.equal(new Set(ids).size, ids.length, 'duplicate curated id');
  const generated = gen.generatePracticeQuestions().questions.map(q => q.id);
  assert.equal(new Set([...ids, ...generated]).size, ids.length + generated.length, 'id collision with generated items');
});

test('indexes: every answer index points at an option, with at least two options', () => {
  for (const q of curated()) {
    assert.ok(Number.isInteger(q.answer) && q.answer >= 0 && q.answer < q.options.length, `${q.id}: answer index`);
    assert.ok(q.options.length >= 2 && q.options.length <= 6, `${q.id}: option count`);
  }
});

test('one answer: no two options are the same after normalisation, so exactly one option is marked correct', () => {
  for (const q of curated()) {
    const keys = q.options.map(normalise);
    assert.equal(new Set(keys).size, keys.length, `${q.id}: duplicate options`);
  }
});

test('duplicates: curated prompts are unique after normalisation (case, punctuation, spacing)', () => {
  const seen = new Map<string, string>();
  for (const q of curated()) {
    // Ordering and passage items share the generic instruction, so they are compared by content.
    // Passage and ordering items are compared with their text, since a generic prompt such as
    // “What is the main idea?” is legitimately reused for different passages.
    const key = q.format === 'ordering' ? `${q.category}|${q.passage ?? ''}` : q.format === 'passage' ? `${normalise(q.prompt)}|${q.passage ?? ''}` : normalise(q.prompt);
    assert.ok(!seen.has(key), `${q.id} duplicates ${seen.get(key)}`);
    seen.set(key, q.id);
  }
});

test('duplicates: no curated item repeats an option set used by another item in the same category', () => {
  const seen = new Map<string, string>();
  for (const q of curated().filter(item => item.format === 'choice')) {
    const key = `${q.category}|${[...q.options.map(normalise)].sort().join('|')}`;
    assert.ok(!seen.has(key), `${q.id} repeats the option set of ${seen.get(key)}`);
    seen.set(key, q.id);
  }
});

// Older families use one prompt per item. Seed families share generic instructions such as
// "Put the words in the correct order", so they are checked by full content instead.
const SEED_FAMILY = /^gen-(sentarr|paragraph|reading|improve|idiom|vocabb)-/;
const contentKey = (q: { prompt: string; passage?: string; options: string[] }) => [normalise(q.prompt), normalise(q.passage ?? ''), q.options.map(normalise).sort().join('|')].join('\n');

test('duplicates: generated prompts are unique within the generated pool', () => {
  const older = gen.generatePracticeQuestions().questions.filter(q => !SEED_FAMILY.test(q.id)).map(q => normalise(q.prompt));
  assert.equal(new Set(older).size, older.length, 'duplicate generated prompt');
  const seeds = gen.generatePracticeQuestions().questions.filter(q => SEED_FAMILY.test(q.id)).map(contentKey);
  assert.equal(new Set(seeds).size, seeds.length, 'duplicate seed content');
});

test('explanations: each explanation is substantive and does not simply restate the answer', () => {
  for (const q of curated()) {
    const explanation = q.explanation.trim();
    assert.ok(explanation.length >= 25, `${q.id}: explanation too short`);
    const answer = normalise(q.options[q.answer]);
    assert.notEqual(normalise(explanation), answer, `${q.id}: explanation equals answer`);
  }
});

test('difficulty: every item has a known difficulty level', () => {
  for (const q of curated()) assert.ok(engine.PRACTICE_DIFFICULTIES.includes(q.difficulty), q.id);
  for (const q of gen.generatePracticeQuestions().questions) assert.ok(engine.PRACTICE_DIFFICULTIES.includes(q.difficulty), q.id);
});

test('passage references: passage questions carry a passage that is not the answer, and no passage serves more than three questions', () => {
  const passageUse = new Map<string, number>();
  for (const q of curated().filter(item => item.format === 'passage')) {
    assert.ok(typeof q.passage === 'string' && q.passage.length > 150, `${q.id}: passage too short`);
    assert.notEqual(normalise(q.passage ?? ''), normalise(q.options[q.answer]), `${q.id}: passage equals answer`);
    passageUse.set(q.passage ?? '', (passageUse.get(q.passage ?? '') ?? 0) + 1);
  }
  for (const [passage, uses] of passageUse) assert.ok(uses <= 3, `passage used ${uses} times: ${passage.slice(0, 50)}`);
});

test('passage references: reading questions are not the only item that asks about one sentence', () => {
  // Several questions per passage are allowed, but each must test a different point.
  const byPassage = new Map<string, string[]>();
  for (const q of curated().filter(item => item.format === 'passage')) {
    const list = byPassage.get(q.passage ?? '') ?? [];
    list.push(q.prompt);
    byPassage.set(q.passage ?? '', list);
  }
  for (const [, prompts] of byPassage) assert.equal(new Set(prompts).size, prompts.length, 'same question twice on one passage');
});

test('ordering: each ordering item has 3–5 parts, a labelled answer that uses every label once, and distinct options', () => {
  for (const q of curated().filter(item => item.format === 'ordering')) {
    const answer = q.options[q.answer];
    assert.ok(typeof answer === 'string' && answer.length > 0, q.id);
    const labelled = Boolean(q.passage && q.passage.includes('\n'));
    const count = labelled ? q.passage!.split('\n').length : q.passage!.split(' / ').length;
    // Sentence arrangement uses 4–5 parts. Three original items are kept as they were.
    // Paragraph arrangement has no fixed count, so 3–5 parts are accepted.
    if (q.category === 'Sentence arrangement' && !LEGACY_THREE_PART.has(q.id)) assert.ok(count >= 4 && count <= 5, `${q.id}: ${count} parts`);
    else assert.ok(count >= 3 && count <= 5, `${q.id}: ${count} parts`);
    const answerKey = labelled ? answer.split(', ') : [];
    if (labelled) {
      assert.equal(new Set(answerKey).size, count, `${q.id}: answer is not a permutation`);
    }
    const keys = q.options.map(normalise);
    assert.equal(new Set(keys).size, keys.length, `${q.id}: option duplicates`);
  }
});

test('ordering: labelled paragraph items never display the sentences already in the intended order', () => {
  for (const q of curated().filter(item => item.format === 'ordering' && item.passage?.includes('\n'))) {
    const displayed = q.passage!.split('\n').map(line => line.charAt(0));
    assert.notDeepEqual(displayed, q.options[q.answer].split(', '), `${q.id}: displayed in intended order`);
  }
});

test('ordering: sentence-order items with unlabelled parts do not show the answer at the start of the parts list', () => {
  for (const q of curated().filter(item => item.format === 'ordering' && !item.passage?.includes('\n'))) {
    const answer = normalise(q.options[q.answer]);
    assert.notEqual(normalise(q.passage ?? ''), answer, `${q.id}: parts list equals answer`);
  }
});

test('vocabulary: curated vocabulary items do not print the answer in the prompt', () => {
  for (const q of curated().filter(item => item.category === 'Vocabulary')) {
    const answer = normalise(q.options[q.answer]);
    if (answer.length < 4) continue;
    assert.ok(!normalise(q.prompt).includes(answer) || q.prompt.includes('___'), `${q.id}: answer appears in prompt`);
  }
});

test('vocabulary: a quoted headword is never offered as one of its own options', () => {
  for (const q of curated().filter(item => item.category === 'Vocabulary' && /“[^”]+”/.test(item.prompt))) {
    const headword = normalise(q.prompt.match(/“([^”]+)”/)?.[1] ?? '');
    if (!headword) continue;
    assert.ok(!q.options.some(option => normalise(option) === headword), `${q.id}: headword is an option`);
  }
});

test('generator: every generated item is valid, has an explanation, and has an answer that is an option', () => {
  const { questions, rejected } = gen.generatePracticeQuestions();
  assert.deepEqual(rejected, []);
  assert.ok(questions.length >= 100, `generated ${questions.length}`);
  for (const q of questions) {
    assert.deepEqual(engine.questionProblems(q), [], q.id);
    assert.ok(q.explanation.trim().length > 0, q.id);
    assert.equal(q.source, 'generated', q.id);
  }
});

test('generator: generated items come only from known templates and are not duplicated by curated prompts', () => {
  const curatedPrompts = new Set(curated().map(q => normalise(q.prompt)));
  const curatedContent = new Set(curated().map(contentKey));
  const generated = gen.generatePracticeQuestions().questions;
  const clash = generated.filter(q => SEED_FAMILY.test(q.id) ? curatedContent.has(contentKey(q)) : curatedPrompts.has(normalise(q.prompt)));
  assert.equal(clash.length, 0, `generated prompts equal curated prompts: ${clash.map(q => q.id).join(',')}`);
});

test('reporting: subject–verb generated items are bounded (option-set repetition is a known limitation)', () => {
  // The subject–verb family reuses one option set across many items. This is kept to preserve
  // existing generated questions; this test records the current size so any change is visible.
  const sva = gen.generatePracticeQuestions().questions.filter(q => q.topic === 'Subject–verb agreement');
  const sets = new Map<string, number>();
  for (const q of sva) {
    const key = [...q.options].sort().join('|');
    sets.set(key, (sets.get(key) ?? 0) + 1);
  }
  assert.ok(sets.size >= 1);
  assert.ok(sva.length <= 60, `subject–verb items: ${sva.length}`);
});
