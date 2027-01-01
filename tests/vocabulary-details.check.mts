// Saved-word details: synonyms, antonyms, examples, and type show when stored; legacy records,
// placeholders, and duplicates are handled without inventing any information.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wordDetailLists, visiblePhonetic, PLACEHOLDER_PHONETIC } from '../src/lib/vocabularyEnrichment.ts';

test('V1 a full saved word keeps all of its details in order', () => {
  const lists = wordDetailLists({
    type: 'adjective',
    synonyms: ['fast', 'rapid'],
    antonyms: ['slow'],
    examples: ['She gave a quick reply.'],
    senses: [{ example: 'a quick walk' }],
  });
  assert.deepEqual(lists, { type: 'adjective', synonyms: ['fast', 'rapid'], antonyms: ['slow'], examples: ['She gave a quick reply.'] });
});

test('V2 a legacy record with no detail fields gives empty lists, not errors', () => {
  assert.deepEqual(wordDetailLists({}), { type: '', synonyms: [], antonyms: [], examples: [] });
  assert.deepEqual(wordDetailLists({ type: 'word' }), { type: '', synonyms: [], antonyms: [], examples: [] });
});

test('V3 placeholder and blank values are never shown', () => {
  const lists = wordDetailLists({
    type: 'word',
    synonyms: ['', '  ', 'Not added', 'n/a', 'fast'],
    antonyms: ['Unavailable', 'slow'],
    examples: ['none', 'A real sentence.'],
  });
  assert.deepEqual(lists.synonyms, ['fast']);
  assert.deepEqual(lists.antonyms, ['slow']);
  assert.deepEqual(lists.examples, ['A real sentence.']);
  assert.equal(lists.type, '');
});

test('V4 duplicates are removed case-insensitively, and examples already under a meaning are not repeated', () => {
  const lists = wordDetailLists({
    synonyms: ['Fast', 'fast', '  rapid  '],
    examples: ['A quick walk.', 'a QUICK walk.', 'She ran quickly.'],
    senses: [{ example: 'a quick walk.' }],
  });
  assert.deepEqual(lists.synonyms, ['Fast', 'rapid']);
  assert.deepEqual(lists.examples, ['She ran quickly.']);
});

test('V5 the pronunciation placeholder is hidden for every stored form', () => {
  assert.equal(visiblePhonetic('Pronunciation not added'), '');
  assert.equal(visiblePhonetic('Pronunciation unavailable'), '');
  assert.equal(visiblePhonetic('  '), '');
  assert.equal(visiblePhonetic('/kwɪk/'), '/kwɪk/');
  assert.ok(PLACEHOLDER_PHONETIC.has('Pronunciation not added'));
});
