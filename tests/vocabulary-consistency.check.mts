// Vocabulary consistency: one saved word keeps the same information on every screen,
// enrichment only fills gaps, user-owned fields survive, and old records still load.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  enrichWordFromEntry,
  newWordFromEntry,
  visiblePhonetic,
  visibleType,
} from '../src/lib/vocabularyEnrichment.ts';
import { customWord } from '../src/lib/stateSchema.ts';
import type { DictionaryEntry } from '../src/lib/dictionaryService.ts';

const TAKEN = new Set<string>();
const NOW = new Date('2026-12-31T00:00:00Z');

const fullEntry: DictionaryEntry = {
  word: 'quick',
  phonetic: '/kwɪk/',
  audioUrl: 'https://example.invalid/quick.mp3',
  partsOfSpeech: ['adjective'],
  senses: [{ partOfSpeech: 'adjective', definition: 'moving fast', example: 'a quick walk' }],
  synonyms: ['fast', 'rapid'],
  antonyms: ['slow'],
  examples: ['She gave a quick reply.'],
  sources: [{ name: 'Free Dictionary', url: 'https://example.invalid/fd', license: 'CC BY-SA' }],
};

test('C1 a saved word from a full entry carries every stored detail', () => {
  const word = newWordFromEntry('quick', fullEntry, { category: 'Reading', takenIds: TAKEN, now: NOW });
  assert.equal(word.phonetic, '/kwɪk/');
  assert.equal(word.type, 'adjective');
  assert.equal(word.meaning, 'moving fast');
  assert.deepEqual(word.synonyms, ['fast', 'rapid']);
  assert.deepEqual(word.antonyms, ['slow']);
  assert.deepEqual(word.examples, ['She gave a quick reply.']);
  assert.equal(word.senses?.[0].example, 'a quick walk');
  assert.equal(word.audioUrl, 'https://example.invalid/quick.mp3');
  assert.equal(word.sources?.[0].name, 'Free Dictionary');
  assert.equal(word.enrichmentStatus, 'enriched');
});

test('C2 enrichment keeps the learner’s meaning, note, category, telugu, detail, and reading context', () => {
  const context = { title: 'My Book', sentence: 'A quick decision was made.', location: 'Page 4', source: 'bookshelf' as const, page: 4 };
  const mine = newWordFromEntry('quick', null, {
    category: 'Work',
    fallbackMeaning: 'fast, without delay',
    fallbackDetail: 'from my notes',
    fallbackTelugu: 'త్వరిత',
    note: 'used in emails',
    context,
    takenIds: TAKEN,
    now: NOW,
  });
  const enriched = enrichWordFromEntry(mine, fullEntry);
  assert.equal(enriched.meaning, 'fast, without delay', 'user meaning must not be replaced');
  assert.equal(enriched.category, 'Work');
  assert.equal(enriched.note, 'used in emails');
  assert.equal(enriched.detail, 'from my notes');
  assert.equal(enriched.telugu, 'త్వరిత');
  assert.deepEqual(enriched.context, context);
  assert.equal(enriched.id, mine.id);
  assert.equal(enriched.word, mine.word);
});

test('C3 enrichment fills only gaps and merges lists without duplicates', () => {
  const base = newWordFromEntry('quick', null, { category: 'Reading', takenIds: TAKEN, now: NOW });
  const withSome = { ...base, phonetic: '/my-own/', synonyms: ['fast'], examples: ['Mine.'] };
  const enriched = enrichWordFromEntry(withSome, fullEntry);
  assert.equal(enriched.phonetic, '/my-own/', 'a real stored pronunciation is kept');
  assert.deepEqual(enriched.synonyms, ['fast', 'rapid'], 'no duplicate synonym');
  assert.ok(enriched.examples.includes('Mine.') && enriched.examples.includes('She gave a quick reply.'));
});

test('C4 a partial dictionary response does not erase anything already saved', () => {
  const mine = newWordFromEntry('quick', fullEntry, { category: 'Reading', takenIds: TAKEN, now: NOW });
  const partial: DictionaryEntry = { ...fullEntry, phonetic: '', audioUrl: '', partsOfSpeech: [], senses: [], synonyms: [], antonyms: [], examples: [], sources: [] };
  const after = enrichWordFromEntry(mine, partial);
  assert.equal(after.phonetic, '/kwɪk/');
  assert.equal(after.meaning, 'moving fast');
  assert.deepEqual(after.synonyms, ['fast', 'rapid']);
  assert.equal(after.audioUrl, 'https://example.invalid/quick.mp3');
  assert.equal(after.sources?.length, 1);
});

test('C5 placeholder text is never shown as a pronunciation or part of speech', () => {
  const pending = newWordFromEntry('quick', null, { category: 'Reading', takenIds: TAKEN, now: NOW });
  assert.equal(pending.phonetic, 'Pronunciation not added');
  assert.equal(visiblePhonetic(pending.phonetic), '');
  assert.equal(visibleType(pending.type), '');
  assert.equal(visiblePhonetic(' /kwɪk/ '), '/kwɪk/');
  assert.equal(visibleType('adjective'), 'adjective');
});

test('C6 an older stored record without list fields loads with empty lists and can be enriched', () => {
  const legacy = { id: 'old-1', word: 'quick', level: 'Intermediate', meaning: 'my meaning' };
  const loaded = customWord(legacy, 'customWords[0]');
  assert.deepEqual(loaded.synonyms, []);
  assert.deepEqual(loaded.antonyms, []);
  assert.deepEqual(loaded.examples, []);
  assert.equal(loaded.note, '');
  const enriched = enrichWordFromEntry(loaded, fullEntry);
  assert.equal(enriched.meaning, 'my meaning');
  assert.deepEqual(enriched.synonyms, ['fast', 'rapid']);
});

test('C7 the same word keeps one id and one meaning through repeated enrichment', () => {
  const mine = newWordFromEntry('quick', null, { category: 'Reading', fallbackMeaning: 'mine', takenIds: TAKEN, now: NOW });
  const once = enrichWordFromEntry(mine, fullEntry);
  const twice = enrichWordFromEntry(once, fullEntry);
  assert.deepEqual(twice, once);
  assert.equal(twice.id, mine.id);
  assert.equal(twice.meaning, 'mine');
});
