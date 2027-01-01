import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EMPTY_LEARNING_CONTENT, LEARNING_CONTENT_KEY, addPhraseItem, addRelationItem,
  loadLearningContent, removeLearningItem, saveLearningContent,
} from '../src/lib/learningContent.ts';

class MemoryStorage {
  private values = new Map<string, string>();
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
  removeItem(key: string) { this.values.delete(key); }
}

test('synonym and antonym collections persist independently and refuse duplicates', () => {
  const storage = new MemoryStorage() as unknown as Storage;
  let state = addRelationItem(EMPTY_LEARNING_CONTENT, 'synonyms', { headword: 'bright', relatedWord: 'brilliant', meaning: 'shining strongly' });
  state = addRelationItem(state, 'antonyms', { headword: 'bright', relatedWord: 'dim', meaning: 'not bright' });
  const afterDuplicate = addRelationItem(state, 'synonyms', { headword: 'BRIGHT', relatedWord: 'BRILLIANT', meaning: 'duplicate' });
  assert.equal(afterDuplicate, state);
  assert.equal(saveLearningContent(state, storage), true);
  const loaded = loadLearningContent(storage);
  assert.equal(loaded.canPersist, true);
  assert.equal(loaded.state.synonyms.length, 1);
  assert.equal(loaded.state.antonyms.length, 1);
  assert.equal(loaded.state.synonyms[0].relatedWord, 'brilliant');
});

test('idiom and phrasal-verb forms persist Telugu meanings and examples without duplicates', () => {
  const storage = new MemoryStorage() as unknown as Storage;
  let state = addPhraseItem(EMPTY_LEARNING_CONTENT, 'idioms', { phrase: 'break the ice', meaning: 'make a social situation less awkward', telugu: 'మాటలు కలపడం', examples: ['She told a joke to break the ice.'] });
  state = addPhraseItem(state, 'phrasalVerbs', { phrase: 'look into', meaning: 'investigate', telugu: 'విచారణ చేయడం', examples: ['We will look into the issue.'] });
  state = addPhraseItem(state, 'idioms', { phrase: 'BREAK THE ICE', meaning: 'duplicate', telugu: '', examples: [] });
  assert.equal(state.idioms.length, 1);
  assert.equal(state.phrasalVerbs.length, 1);
  saveLearningContent(state, storage);
  const raw = storage.getItem(LEARNING_CONTENT_KEY);
  assert.ok(raw);
  const loaded = loadLearningContent(storage);
  assert.equal(loaded.state.idioms[0].telugu, 'మాటలు కలపడం');
  assert.deepEqual(loaded.state.phrasalVerbs[0].examples, ['We will look into the issue.']);
});

test('removing a saved item only affects its own learning section', () => {
  let state = addRelationItem(EMPTY_LEARNING_CONTENT, 'synonyms', { headword: 'quick', relatedWord: 'fast', meaning: 'moving rapidly' });
  state = addRelationItem(state, 'antonyms', { headword: 'quick', relatedWord: 'slow', meaning: 'moving without speed' });
  const id = state.synonyms[0].id;
  const result = removeLearningItem(state, 'synonyms', id);
  assert.equal(result.synonyms.length, 0);
  assert.equal(result.antonyms.length, 1);
});

test('malformed saved learning data is preserved instead of overwritten', () => {
  const storage = new MemoryStorage() as unknown as Storage;
  storage.setItem(LEARNING_CONTENT_KEY, '{not-json');
  const loaded = loadLearningContent(storage);
  assert.equal(loaded.canPersist, false);
  assert.match(loaded.notice || '', /original data was preserved/i);
  assert.equal(storage.getItem(LEARNING_CONTENT_KEY), '{not-json');
});
