// Automated checks for the daily word suggestion (review-first, one per day).
// Run with:
//   node --experimental-strip-types tests/daily-word.check.mts
//
// Real TypeScript modules load through Vite's SSR loader. localStorage, fetch and the
// dictionary lookup are in-memory fakes, so no test reaches the network or a browser.
// The UI card is only checked for its static branches (loading, unavailable, dismissed).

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
  get length() { return this.values.size; }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  getItem(key: string) { return this.values.has(key) ? (this.values.get(key) as string) : null; }
  setItem(key: string, value: string) { this.values.set(key, String(value)); }
  removeItem(key: string) { this.values.delete(key); }
  clear() { this.values.clear(); }
  keys() { return [...this.values.keys()]; }
}

const storage = new MemoryStorage();
globalThis.localStorage = storage as unknown as Storage;
// Keep fetch closed: any real request would fail the test run.
globalThis.fetch = (async () => { throw new TypeError('network disabled in tests'); }) as typeof fetch;

type Mod = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
let daily: Mod;
let storageMod: Mod;
let react: Mod;
let server: Awaited<ReturnType<typeof createServer>>;

before(async () => {
  server = await createServer({ root, configFile: path.join(root, 'vite.config.ts'), server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'silent' });
  daily = await server.ssrLoadModule('/src/lib/dailyWord.ts');
  storageMod = await server.ssrLoadModule('/src/lib/storage.ts');
  react = await server.ssrLoadModule('/src/components/DictionaryUI.tsx');
});
after(async () => { await server.close(); });

const entryFor = (word: string) => ({
  word,
  phonetic: '/x/',
  audioUrl: '',
  partsOfSpeech: ['verb'],
  senses: [{ partOfSpeech: 'verb', definition: `Definition of ${word}.`, example: `Use ${word} carefully.` }],
  synonyms: ['alpha'],
  antonyms: ['omega'],
  examples: [`Use ${word} carefully.`],
  sources: [{ name: 'Test source', url: 'https://example.invalid', license: 'CC BY-SA', licenseUrl: 'https://example.invalid' }],
});

function fakeDeps(words: string[], lookups: Record<string, 'found' | 'not-found' | 'unavailable'> = {}) {
  const picks: string[] = [];
  const lookedUp: string[] = [];
  let i = 0;
  return {
    picks,
    lookedUp,
    deps: {
      pick: async () => { const w = words[Math.min(i, words.length - 1)]; i += 1; picks.push(w); return w; },
      lookup: async (word: string) => {
        lookedUp.push(word);
        const outcome = lookups[word] ?? 'found';
        if (outcome === 'found') return { status: 'found' as const, entry: entryFor(word), fromCache: false };
        if (outcome === 'not-found') return { status: 'not-found' as const, word, message: 'none' };
        return { status: 'unavailable' as const, word, message: 'down' };
      },
    },
  };
}

const DAY = '2026-12-31';
const NEXT = '2027-01-01';
const stateKey = 'lexiflow-state-v1';

beforeEach(() => { storage.clear(); });

// 1. Suggestion generated
test('1. a suggestion is generated for the day and stored under the daily key', async () => {
  const { deps, picks } = fakeDeps(['abstain']);
  const record = await daily.ensureDailyWord(DAY, deps, { storage });
  assert.deepEqual(record, { day: DAY, status: 'suggested', word: 'abstain' });
  assert.equal(picks.length, 1);
  assert.equal(storage.getItem(daily.dailyWordKey(DAY)) !== null, true);
});

// 2. Not auto-saved
test('2. generating a suggestion does not write My Words or the main state key', async () => {
  storage.setItem(stateKey, JSON.stringify({ customWords: [] }));
  const before = storage.getItem(stateKey);
  const { deps } = fakeDeps(['abstain']);
  await daily.ensureDailyWord(DAY, deps, { storage });
  assert.equal(storage.getItem(stateKey), before);
  assert.deepEqual(storage.keys().filter((k: string) => k !== daily.dailyWordKey(DAY)), [stateKey]);
});

// 3. Details shown (data path). The card's rendered details need a browser; see the report.
test('3. the enriched entry carries the details the card displays', async () => {
  const { deps } = fakeDeps(['abstain']);
  const outcome = await daily.chooseDailyWord(deps);
  assert.ok(outcome);
  assert.equal(outcome.word, 'abstain');
  assert.equal(outcome.senses.length, 1);
  assert.ok(outcome.synonyms.length > 0 && outcome.antonyms.length > 0);
  assert.ok(outcome.examples.length > 0);
  assert.ok(outcome.sources.length > 0);
});

// 4. Save adds correctly
test('4. Save produces an enriched My Words entry with the right category and enrichment', async () => {
  const { deps } = fakeDeps(['abstain']);
  const record = await daily.ensureDailyWord(DAY, deps, { storage });
  const entry = entryFor('abstain');
  const plan = daily.planDailySave(record, entry, false, new Set<string>(['custom-x']));
  assert.ok(plan.add);
  assert.equal(plan.alreadySaved, false);
  assert.equal(plan.add.word, 'Abstain'); // displayWord capitalises, as for all My Words entries
  assert.equal(plan.add.category, 'From dictionary');
  assert.equal(plan.add.enrichmentStatus, 'enriched');
  assert.equal(plan.add.meaning, 'Definition of abstain.');
  assert.deepEqual(plan.add.synonyms, ['alpha']);
  assert.deepEqual(plan.add.antonyms, ['omega']);
  assert.equal(plan.record.status, 'saved');
  assert.equal(daily.readDailyWord(DAY, storage)?.status ?? 'suggested', 'suggested', 'planning alone does not persist');
});

// 5. Dismiss adds nothing
test('5. Dismiss adds nothing and marks the record dismissed', async () => {
  const { deps } = fakeDeps(['abstain']);
  const record = await daily.ensureDailyWord(DAY, deps, { storage });
  const dismissed = daily.dismissDailyWord(record);
  assert.equal(dismissed.status, 'dismissed');
  assert.equal(dismissed.word, 'abstain');
  daily.writeDailyWord(dismissed, storage);
  assert.equal(daily.readDailyWord(DAY, storage)?.status, 'dismissed');
  assert.equal(storage.getItem(stateKey), null, 'no main state write');
});

// 6. Refresh keeps suggestion
test('6. a refresh on the same day returns the same suggestion without a new pick', async () => {
  const first = fakeDeps(['abstain', 'other']);
  const a = await daily.ensureDailyWord(DAY, first.deps, { storage });
  const second = fakeDeps(['other']);
  const b = await daily.ensureDailyWord(DAY, second.deps, { storage });
  assert.deepEqual(b, a);
  assert.equal(second.picks.length, 0);
  assert.equal(second.lookedUp.length, 0, 'no lookup on refresh');
});

// 7. Refresh keeps saved or dismissed status
test('7. saved and dismissed statuses survive a reload and block a new pick', async () => {
  for (const status of ['saved', 'dismissed'] as const) {
    storage.clear();
    daily.writeDailyWord({ day: DAY, status, word: 'abstain' }, storage);
    const probe = fakeDeps(['other']);
    const record = await daily.ensureDailyWord(DAY, probe.deps, { storage });
    assert.equal(record.status, status);
    assert.equal(record.word, 'abstain');
    assert.equal(probe.picks.length, 0);
  }
});

// 8. Next day generates new suggestion
test('8. the next day generates a new suggestion and removes the old day record', async () => {
  const { deps: d1 } = fakeDeps(['abstain']);
  await daily.ensureDailyWord(DAY, d1, { storage });
  const { deps: d2, picks } = fakeDeps(['candid']);
  const next = await daily.ensureDailyWord(NEXT, d2, { storage });
  assert.equal(next.word, 'candid');
  assert.equal(picks.length, 1);
  daily.pruneDailyWords(NEXT, storage);
  assert.equal(storage.getItem(daily.dailyWordKey(DAY)), null);
  assert.notEqual(storage.getItem(daily.dailyWordKey(NEXT)), null);
});

// 9. Existing duplicates handled
test('9. a word already in My Words is not added twice', async () => {
  const { deps } = fakeDeps(['abstain']);
  const record = await daily.ensureDailyWord(DAY, deps, { storage });
  const plan = daily.planDailySave(record, entryFor('abstain'), true, new Set<string>());
  assert.equal(plan.add, null);
  assert.equal(plan.alreadySaved, true);
  assert.equal(plan.record.status, 'saved');
});

test('9b. a new entry whose id is taken gets a unique id', async () => {
  const { deps } = fakeDeps(['abstain']);
  const record = await daily.ensureDailyWord(DAY, deps, { storage });
  const taken = new Set<string>(['custom-abstain']);
  const plan = daily.planDailySave(record, entryFor('abstain'), false, taken);
  assert.ok(plan.add);
  assert.notEqual(plan.add.id, 'custom-abstain');
});

// 10. Lookup failures handled safely
test('10. when the dictionary is unavailable the day is marked unavailable, with no word and no save', async () => {
  const { deps, lookedUp } = fakeDeps(['abstain', 'candid'], { abstain: 'unavailable', candid: 'unavailable' });
  const record = await daily.ensureDailyWord(DAY, deps, { storage });
  assert.deepEqual(record, { day: DAY, status: 'unavailable', word: null });
  assert.equal(lookedUp.length, 1, 'stops after the first unavailable answer');
  assert.equal(storage.getItem(stateKey), null);
});

test('10b. not-found words are skipped; an unenriched word is never returned', async () => {
  const { deps } = fakeDeps(['zzqx', 'qqvv', 'abstain'], { zzqx: 'not-found', qqvv: 'not-found' });
  const record = await daily.ensureDailyWord(DAY, deps, { storage });
  assert.equal(record.word, 'abstain');
  const bad = fakeDeps(['zzqx', 'qqvv', 'abstain'], { zzqx: 'not-found', qqvv: 'not-found', abstain: 'not-found' });
  const none = await daily.ensureDailyWord(NEXT, bad.deps, { storage });
  assert.deepEqual(none, { day: NEXT, status: 'unavailable', word: null });
});

test('10c. unavailable is retried only on request, and a retry can succeed', async () => {
  const down = fakeDeps(['abstain'], { abstain: 'unavailable' });
  await daily.ensureDailyWord(DAY, down.deps, { storage });
  const again = await daily.ensureDailyWord(DAY, fakeDeps(['candid']).deps, { storage });
  assert.equal(again.status, 'unavailable', 'a plain refresh does not retry');
  const up = fakeDeps(['candid']);
  const retried = await daily.ensureDailyWord(DAY, up.deps, { storage, retry: true });
  assert.deepEqual(retried, { day: DAY, status: 'suggested', word: 'candid' });
});

test('10d. a corrupted or foreign record is treated as no suggestion', () => {
  storage.setItem(daily.dailyWordKey(DAY), '{not json');
  assert.equal(daily.readDailyWord(DAY, storage), null);
  storage.setItem(daily.dailyWordKey(DAY), JSON.stringify({ day: NEXT, status: 'saved', word: 'x' }));
  assert.equal(daily.readDailyWord(DAY, storage), null);
  storage.setItem(daily.dailyWordKey(DAY), JSON.stringify({ day: DAY, status: 'weird', word: 'x' }));
  assert.equal(daily.readDailyWord(DAY, storage), null);
});

test('10e. StrictMode double effect runs share one pick', async () => {
  const { deps, picks } = fakeDeps(['abstain']);
  const [a, b] = await Promise.all([
    daily.ensureDailyWord(DAY, deps, { storage }),
    daily.ensureDailyWord(DAY, deps, { storage }),
  ]);
  assert.deepEqual(a, b);
  assert.equal(picks.length, 1);
});

// 11. Other daily-vocabulary behaviour unaffected
test('11. the new key does not touch other daily keys or the old auto-word keys', async () => {
  storage.setItem('lexiflow-last-auto-word', '2026-12-30');
  storage.setItem('lexiflow-last-auto-word-attempt', '123');
  storage.setItem('lexiflow-daily-practice-2026-12-31', '{"x":1}');
  storage.setItem('lexiflow-reading-completed-2026-12-31', '{"y":1}');
  const { deps } = fakeDeps(['abstain']);
  await daily.ensureDailyWord(DAY, deps, { storage });
  daily.pruneDailyWords(NEXT, storage);
  assert.equal(storage.getItem('lexiflow-last-auto-word'), '2026-12-30');
  assert.equal(storage.getItem('lexiflow-last-auto-word-attempt'), '123');
  assert.equal(storage.getItem('lexiflow-daily-practice-2026-12-31'), '{"x":1}');
  assert.equal(storage.getItem('lexiflow-reading-completed-2026-12-31'), '{"y":1}');
  assert.ok(!daily.dailyWordKey(DAY).startsWith('lexiflow-daily-practice-'));
});

// 12. Storage and backup compatibility
test('12. the daily key is owned (cleared on reset) and is not part of the main state key', () => {
  const key = daily.dailyWordKey(DAY);
  assert.equal(storageMod.isLexiFlowKey(key), true);
  assert.equal(key.startsWith('lexiflow-state-v1'), false);
  assert.equal(storageMod.isLexiFlowKey('lexiflow-state-v1'), true);
  assert.equal(storageMod.isLexiFlowKey('lexiflow-background-tone'), true);
  assert.equal(key, 'lexiflow-daily-word-2026-12-31');
});

test('12b. the day key follows the existing local-date convention', () => {
  assert.equal(daily.todayKey(new Date(2026, 11, 31, 23, 59)), '2026-12-31');
  assert.equal(daily.todayKey(new Date(2027, 0, 1, 0, 1)), '2027-01-01');
});

// Static UI branches of the card (no effects run during server rendering).
test('card: loading, unavailable and dismissed branches render as specified', async () => {
  const card = (record: unknown) => renderToStaticMarkup(createElement(react.DailySuggestionCard, { record, alreadySaved: false, onSave() {}, onDismiss() {}, onRetry() {}, onSpeak() {} }));
  assert.match(card(null), /Finding today/);
  assert.match(card({ day: DAY, status: 'unavailable', word: null }), /Try again/);
  assert.equal(card({ day: DAY, status: 'dismissed', word: 'abstain' }), '');
});
