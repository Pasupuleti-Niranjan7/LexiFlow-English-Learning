// Automated checks for the dictionary search suggestions and for saving a word from the reader.
// Run with: npx tsx --test tests/dictionary-suggestions.check.mts
// Modules are loaded through Vite's SSR loader. No test reaches the network.
import { test } from 'node:test';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const server = await createServer({
  configFile: false,
  root,
  logLevel: 'silent',
  appType: 'custom',
  server: { middlewareMode: true, hmr: false },
});
const service = await server.ssrLoadModule('/src/lib/dictionaryService.ts');
const enrich = await server.ssrLoadModule('/src/lib/vocabularyEnrichment.ts');
const { suggestWords, suggestFromWords } = service;
const { newWordFromEntry, enrichWordFromEntry, findExistingWord, newWordsToSave } = enrich;

const words = ['abstain', 'abstract', 'Abstinent', 'absent', 'big', 'bigger', 'dig', 'Big'];

test('S1 prefix matches come first, then partial matches, each word once', () => {
  const result = suggestWords('big', words, []);
  assert.deepEqual(result.map(item => item.word), ['big', 'bigger']);
  assert.deepEqual(result.map(item => item.kind), ['prefix', 'prefix']);
  assert.deepEqual(suggestWords('igg', ['dig', 'bigger', 'bigot'], []).map(item => [item.word, item.kind]), [['bigger', 'partial']]);
  assert.equal(result.filter(item => item.word.toLowerCase() === 'big').length, 1, 'case-insensitive de-duplication');
});

test('S2 partial matching needs at least three letters', () => {
  assert.deepEqual(suggestWords('ig', words, []).map(item => item.word), []);
  assert.ok(suggestWords('igg', words, []).some(item => item.word === 'bigger'));
});

test('S3 related words come from synonyms and antonyms with their relation and source word', () => {
  const related = [
    { word: 'fast', relation: 'Synonym' as const, via: 'quick' },
    { word: 'slow', relation: 'Antonym' as const, via: 'quick' },
    { word: 'quicksand', relation: 'Synonym' as const, via: 'danger' },
  ];
  const result = suggestWords('qui', [], related);
  assert.deepEqual(result.map(item => item.word), ['quicksand']);
  const antonyms = suggestWords('slo', [], related);
  assert.deepEqual(antonyms, [{ word: 'slow', kind: 'related', relation: 'Antonym', via: 'quick' }]);
});

test('S4 a word found locally is not repeated as a related word', () => {
  const result = suggestWords('abst', ['abstain'], [{ word: 'Abstain', relation: 'Synonym', via: 'refrain' }]);
  assert.deepEqual(result.map(item => [item.word, item.kind]), [['abstain', 'prefix']]);
});

test('S5 limit and empty query', () => {
  assert.deepEqual(suggestWords('   ', words, []), []);
  assert.equal(suggestWords('b', words, [], 2).length, 2);
  assert.deepEqual(suggestWords('zzq', words, []), []);
});

test('S6 the older prefix helper keeps its behaviour', () => {
  assert.deepEqual(suggestFromWords('abst', words).slice(0, 3), ['abstain', 'abstract', 'Abstinent']);
});

test('R1 saving from the reader without dictionary details keeps the reading context and marks the word pending', () => {
  const context = { title: 'Book', sentence: 'A quick walk.', location: 'Chapter 1 · Paragraph 2', source: 'bookshelf' as const, chapterTitle: 'One', paragraph: 2 };
  const word = newWordFromEntry('quick', null, { category: 'Reading', context, note: 'my note', takenIds: new Set() });
  assert.equal(word.enrichmentStatus, 'pending');
  assert.deepEqual(word.context, context);
  assert.equal(word.note, 'my note');
  assert.equal(word.word, 'Quick');
});

test('R2 saving with dictionary details keeps pronunciation, parts of speech, senses, synonyms, antonyms, examples and sources', () => {
  const entry = {
    word: 'quick', phonetic: '/kwɪk/', audioUrl: 'https://example.org/a.mp3', partsOfSpeech: ['adjective'],
    senses: [{ partOfSpeech: 'adjective', definition: 'moving fast', example: 'a quick walk' }],
    synonyms: ['fast'], antonyms: ['slow'], examples: ['a quick walk'],
    sources: [{ name: 'Wiktionary', url: 'https://en.wiktionary.org/wiki/quick', license: 'CC BY-SA 4.0' }],
  };
  const word = newWordFromEntry('quick', entry as never, { category: 'Reading', takenIds: new Set(), context: { title: 'B', sentence: 's', location: 'l' } });
  assert.equal(word.phonetic, '/kwɪk/');
  assert.equal(word.type, 'adjective');
  assert.equal(word.meaning, 'moving fast');
  assert.deepEqual(word.synonyms, ['fast']);
  assert.deepEqual(word.antonyms, ['slow']);
  assert.deepEqual(word.examples, ['a quick walk']);
  assert.equal(word.audioUrl, 'https://example.org/a.mp3');
  assert.equal(word.sources?.[0].name, 'Wiktionary');
  assert.equal(word.enrichmentStatus, 'enriched');
});

test('R3 later enrichment never overwrites the learner\'s meaning, note, category or reading context', () => {
  const saved = newWordFromEntry('quick', null, {
    category: 'Reading', note: 'mine', fallbackMeaning: 'my meaning', context: { title: 'B', sentence: 's', location: 'l' }, takenIds: new Set(),
  });
  const entry = {
    word: 'quick', phonetic: '/kwɪk/', audioUrl: '', partsOfSpeech: ['adjective'],
    senses: [{ partOfSpeech: 'adjective', definition: 'dictionary meaning', example: '' }],
    synonyms: ['fast'], antonyms: [], examples: ['a quick walk'], sources: [],
  };
  const after = enrichWordFromEntry(saved, entry as never);
  assert.equal(after.meaning, 'my meaning');
  assert.equal(after.note, 'mine');
  assert.equal(after.category, 'Reading');
  assert.deepEqual(after.context, saved.context);
  assert.deepEqual(after.synonyms, ['fast'], 'empty lists gain dictionary items');
  assert.equal(after.enrichmentStatus, 'enriched');
});

test('R4 a saved word is found again, so saving twice is detected as a duplicate', () => {
  const saved = newWordFromEntry('quick', null, { category: 'Reading', takenIds: new Set() });
  assert.ok(findExistingWord('QUICK', [], [saved]));
});

test('D1 the saving service refuses a word that is already saved, in any letter case', () => {
  const saved = newWordFromEntry('quick', null, { category: 'Reading', takenIds: new Set() });
  const again = newWordFromEntry('Quick', null, { category: 'Reading', takenIds: new Set() });
  assert.deepEqual(newWordsToSave([again], [], [saved]), []);
});

test('D2 the saving service refuses built-in words and repeats inside one save', () => {
  const builtIn = [newWordFromEntry('abstain', null, { category: 'Core', takenIds: new Set() })];
  const a = newWordFromEntry('quick', null, { category: 'Reading', takenIds: new Set() });
  const b = newWordFromEntry('QUICK', null, { category: 'Reading', takenIds: new Set() });
  const c = newWordFromEntry('Abstain', null, { category: 'Reading', takenIds: new Set() });
  const accepted = newWordsToSave([a, b, c], builtIn, []);
  assert.deepEqual(accepted.map(word => word.word), ['Quick']);
});

test('D3 saving the same word twice leaves one record, and the first record is not changed', () => {
  const first = newWordFromEntry('quick', null, { category: 'Reading', note: 'mine', takenIds: new Set() });
  const second = newWordFromEntry('quick', null, { category: 'Reading', note: 'other', takenIds: new Set() });
  const saved = [first];
  const accepted = newWordsToSave([second], [], saved);
  assert.equal(accepted.length, 0);
  assert.equal(saved[0].note, 'mine');
});

test('D4 a pdf word keeps its page number and book title in the saved context', () => {
  const context = { title: 'My PDF', sentence: 'Hello there.', location: 'Page 3', source: 'bookshelf' as const, page: 3 };
  const word = newWordFromEntry('hello', null, { category: 'Reading', context, takenIds: new Set() });
  assert.equal(word.context?.page, 3);
  assert.equal(word.context?.location, 'Page 3');
});

test.after(async () => {
  await server.close();
});
