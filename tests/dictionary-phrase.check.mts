import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizePhrase, lookupPhrase } from '../src/lib/dictionaryService.ts';

test('phrase dictionary normalisation accepts idioms and multi-word phrasal verbs', () => {
  assert.equal(normalizePhrase(' Break   the ice '), 'break the ice');
  assert.equal(normalizePhrase('look into'), 'look into');
  assert.equal(normalizePhrase('take someone’s word'), "take someone's word");
});

test('phrase dictionary lookup rejects empty or unsafe text without a network request', async () => {
  assert.equal(normalizePhrase(''), null);
  assert.equal(normalizePhrase('break the ice!'), null);
  const empty = await lookupPhrase('');
  assert.equal(empty.status, 'invalid');
});
