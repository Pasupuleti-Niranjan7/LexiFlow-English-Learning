import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = globalThis;

const memory = new Map();
globalThis.localStorage = {
  get length() { return memory.size; },
  getItem(key) { return memory.has(key) ? memory.get(key) : null; },
  setItem(key, value) { memory.set(key, String(value)); },
  removeItem(key) { memory.delete(key); },
  key(index) { return [...memory.keys()][index] ?? null; },
  clear() { memory.clear(); },
};

const { fetchRandomWord } = await import('../src/lib/dictionary.ts');
const { chooseDailyWord } = await import('../src/lib/dailyWord.ts');
const { loadStartupState } = await import('../src/lib/storage.ts');
const { vocabulary } = await import('../src/data/content.ts');

test('Surprise Me falls back to a new local word when the network is unavailable', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new TypeError('offline'); };
  try {
    const result = await fetchRandomWord(['abundant', 'adapt', 'ambition', 'authentic', 'brilliant']);
    assert.ok(result);
    assert.equal(['abundant', 'adapt', 'ambition', 'authentic', 'brilliant'].includes(result), false);
  } finally { globalThis.fetch = originalFetch; }
});

test('Word of the Day falls back to a complete local vocabulary definition', async () => {
  const result = await chooseDailyWord({ pick: async () => { throw new TypeError('offline'); }, lookup: async () => ({ status: 'unavailable', word: 'x', message: 'offline' }) });
  assert.ok(result);
  assert.ok(result.word);
  assert.ok(result.senses.length > 0);
  assert.ok(result.senses[0].definition);
  assert.ok(vocabulary.some(item => item.word.toLowerCase() === result.word));
});

test('legacy writing and phrasal-verb progress fields survive startup migration', () => {
  const legacy = {
    savedWords: [], learnedWords: [], completedLessons: [], reviews: {}, mistakes: [], quizHistory: [],
    dailyGoal: 20, dailyCompleted: 0, lastActiveDay: '', streak: 0, theme: 'dark', displayName: 'Learner',
    level: 'Intermediate', activityByDate: {}, writingDraft: '', customWords: [],
    writingPrompt: 'Describe a memorable day.', writingPromptSelectedAt: 1735689600000,
    phrasalVerbProgress: { 'give-up': { attempts: 3, correct: 2 } },
  };
  localStorage.setItem('lexiflow-state-v1', JSON.stringify(legacy));
  const loaded = loadStartupState(new Set(vocabulary.map(item => item.id)));
  assert.equal(loaded.notice, null);
  assert.equal(loaded.state.writingPrompt, legacy.writingPrompt);
  assert.equal(loaded.state.writingPromptSelectedAt, legacy.writingPromptSelectedAt);
  assert.deepEqual(loaded.state.phrasalVerbProgress, legacy.phrasalVerbProgress);
});
