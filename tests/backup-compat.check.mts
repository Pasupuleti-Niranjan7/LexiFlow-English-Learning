// Backup compatibility after consolidation: older backups still restore, the new optional
// "practice" section (Unlimited Practice and Daily Practice history) round-trips, and damaged
// sections are rejected without changing anything.
// Run with: node tests/backup-compat.check.mts
// Modules load through Vite's SSR loader; no browser or network is used.
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let server: Awaited<ReturnType<typeof createServer>>;
/* eslint-disable @typescript-eslint/no-explicit-any -- modules loaded through the SSR loader */
let backup: any;
let storage: any;
let practice: any;
let daily: any;

before(async () => {
  server = await createServer({ root, server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'silent' });
  backup = await server.ssrLoadModule('/src/lib/backup.ts');
  storage = await server.ssrLoadModule('/src/lib/storage.ts');
  practice = await server.ssrLoadModule('/src/lib/practiceSession.ts');
  daily = await server.ssrLoadModule('/src/lib/dailyPractice.ts');
});

after(async () => {
  await server?.close();
});

const current = () => storage.initialState;
const builtIn = new Set<string>();

const unlimitedStore = {
  counter: 4,
  seen: { 'q-1': 2, 'q-2': 1 },
  session: null,
  reviews: [],
};

test('an older backup without a practice section still restores, and practice is reported as absent', () => {
  const plan = backup.planRestore(JSON.stringify({ savedWords: ['a'], streak: 3 }), current(), builtIn);
  assert.equal(plan.ok, true);
  assert.equal(plan.practice, null);
  assert.deepEqual(plan.state.savedWords, ['a']);
  assert.equal(plan.state.streak, 3);
});

test('a backup with practice history restores both stores exactly as saved', () => {
  const text = JSON.stringify({
    savedWords: [],
    practice: { unlimited: unlimitedStore, daily: { lastPresented: { 'day-item': 5 }, session: null } },
  });
  const plan = backup.planRestore(text, current(), builtIn);
  assert.equal(plan.ok, true);
  assert.deepEqual(plan.practice.unlimited, practice.readPracticeStore(JSON.stringify(unlimitedStore)));
  assert.deepEqual(plan.practice.unlimited.seen, { 'q-1': 2, 'q-2': 1 });
  assert.equal(plan.practice.unlimited.counter, 4);
  assert.deepEqual(plan.practice.daily.lastPresented, { 'day-item': 5 });
});

test('the practice section is not reported as an unrecognised field', () => {
  const plan = backup.planRestore(JSON.stringify({ streak: 1, practice: { unlimited: unlimitedStore } }), current(), builtIn);
  assert.equal(plan.ok, true);
  assert.deepEqual(plan.ignoredFields, []);
});

test('a backup that holds only practice history is accepted', () => {
  const plan = backup.planRestore(JSON.stringify({ practice: { daily: { lastPresented: {}, session: null } } }), current(), builtIn);
  assert.equal(plan.ok, true);
  assert.equal(plan.practice.unlimited, null, 'a missing store keeps the current value');
  assert.deepEqual(plan.practice.daily, { lastPresented: {}, session: null });
});

test('a practice section that is not an object rejects the whole backup and changes nothing', () => {
  const plan = backup.planRestore(JSON.stringify({ streak: 9, practice: 'nope' }), current(), builtIn);
  assert.equal(plan.ok, false);
  assert.match(plan.error, /practice/);
  assert.match(plan.error, /Nothing was changed/);
});

test('damaged values inside a practice store are cleaned by the app’s own reader, not copied', () => {
  const plan = backup.planRestore(
    JSON.stringify({ practice: { unlimited: { counter: 'lots', seen: 'bad', session: 12, reviews: 'x' } } }),
    current(),
    builtIn,
  );
  assert.equal(plan.ok, true);
  assert.deepEqual(plan.practice.unlimited, practice.EMPTY_PRACTICE_STORE);
});

test('the restore confirmation tells the learner that practice history will be replaced where present', () => {
  const plan = backup.planRestore(JSON.stringify({ practice: { unlimited: unlimitedStore } }), current(), builtIn);
  const text = backup.restoreConfirmation(current(), plan.summary, null, plan.practice);
  assert.match(text, /Unlimited Practice and Daily Practice history/);
  const without = backup.restoreConfirmation(current(), plan.summary, null, null);
  assert.doesNotMatch(without, /Unlimited Practice and Daily Practice history/);
});

test('daily history reader keeps its defaults for a missing or broken value', () => {
  assert.deepEqual(daily.readDailyHistory(null), daily.EMPTY_DAILY_HISTORY);
  assert.deepEqual(daily.readDailyHistory('{not json'), daily.EMPTY_DAILY_HISTORY);
});
