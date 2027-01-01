// Automated checks for Bookshelf Phase 2: word selection, sentence context, dictionary
// enrichment, duplicate prevention, explicit saving, and preservation of existing vocabulary.
// Run with:
//   node tests/bookshelf-vocabulary.check.mts
// Modules load through Vite's SSR loader. No browser, DOM, or network is used: dictionary
// responses are built in code, so these checks are deterministic.

import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

type Loaded = Record<string, any>;
let server: Awaited<ReturnType<typeof createServer>>;
let selection: Loaded;
let capture: Loaded;
let bridge: Loaded;
let vocab: Loaded;
let dictionaryUI: Loaded;
let stateSchema: Loaded;
let chipModule: Loaded;

before(async () => {
  server = await createServer({ root, server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'silent' });
  const load = (id: string) => server.ssrLoadModule(path.join(root, id));
  selection = await load('src/bookshelf/reading/wordSelection.ts');
  bridge = await load('src/bookshelf/reading/vocabularyBridge.ts');
  vocab = await load('src/lib/vocabularyEnrichment.ts');
  stateSchema = await load('src/lib/stateSchema.ts');
  chipModule = await load('src/bookshelf/components/EpubReader.tsx');
  dictionaryUI = await load('src/components/DictionaryUI.tsx');
  capture = selection;
});

after(async () => {
  await server.close();
});

const BOOK = { bookId: 'book-1', bookTitle: 'The Little Garden', chapterId: 'OEBPS/ch2.xhtml', chapterTitle: 'Chapter Two' };

function details(paragraph: string, offset: number, paragraphNumber = 3) {
  return { ...BOOK, chapterNumber: 2, paragraphNumber, paragraph, offset };
}

const TAKEN = new Set<string>(['custom-old']);

// ---------- 1. Selection and extraction ----------

test('a single word is extracted from selected text', () => {
  assert.equal(selection.singleWordFromSelection('serendipity'), 'serendipity');
  assert.equal(selection.singleWordFromSelection('  "Serendipity,"  '), 'Serendipity');
  assert.equal(selection.singleWordFromSelection('well-known'), 'well-known');
  assert.equal(selection.singleWordFromSelection("don't"), "don't");
});

test('phrases, numbers, empty text, and very long text are not treated as a word', () => {
  assert.equal(selection.singleWordFromSelection('two words'), null);
  assert.equal(selection.singleWordFromSelection('42'), null);
  assert.equal(selection.singleWordFromSelection('   '), null);
  assert.equal(selection.singleWordFromSelection('a'.repeat(41)), null);
  assert.equal(selection.singleWordFromSelection('café'), null);
});

test('the word is located by its offset, and falls back to the first whole-word match', () => {
  const paragraph = 'The cattle grazed. The cat slept.';
  assert.equal(selection.locateWord(paragraph, 'cat', 23), 23);
  assert.equal(selection.locateWord(paragraph, 'cat', 0), 23, 'cattle must not match cat');
  assert.equal(selection.locateWord(paragraph, 'dog', 0), null);
});

// ---------- 2. Sentence context ----------

test('the original sentence around the word is captured, not the whole paragraph', () => {
  const paragraph = 'The rain stopped. Her face lit with pure serendipity when the bus came. Nobody expected it.';
  const offset = paragraph.indexOf('serendipity');
  const result = selection.buildWordCapture('serendipity', details(paragraph, offset));
  assert.ok(result);
  assert.equal(result.word, 'serendipity');
  assert.equal(result.context.sentence, 'Her face lit with pure serendipity when the bus came.');
});

test('the saved context carries the book, chapter, paragraph, and the Bookshelf source marker', () => {
  const paragraph = 'A quiet morning.';
  const result = selection.buildWordCapture('morning', details(paragraph, 10, 7));
  assert.ok(result);
  const c = result.context;
  assert.equal(c.title, 'The Little Garden');
  assert.equal(c.location, 'Chapter 2 · Paragraph 7');
  assert.equal(c.source, 'bookshelf');
  assert.equal(c.bookId, 'book-1');
  assert.equal(c.chapterId, 'OEBPS/ch2.xhtml');
  assert.equal(c.chapterTitle, 'Chapter Two');
  assert.equal(c.paragraph, 7);
});

test('a word that is not in the paragraph produces no capture', () => {
  assert.equal(selection.buildWordCapture('missing', details('Only other words here.', 0)), null);
  assert.equal(selection.buildWordCapture('two words', details('two words here', 0)), null);
});

test('a very long sentence is shortened without losing the word', () => {
  const filler = 'and then '.repeat(60);
  const paragraph = `Start ${filler}the unusual word appears ${filler}end.`;
  const result = selection.buildWordCapture('unusual', details(paragraph, paragraph.indexOf('unusual')));
  assert.ok(result);
  assert.ok(result.context.sentence.length <= 300);
});

// ---------- 3. Dictionary integration and popup placement ----------

test('the lookup chip stays on screen and sits above the selection when there is room', () => {
  const above = chipModule.chipPosition({ top: 300, bottom: 320, left: 40 }, 400);
  assert.equal(above.top, 300 - 40 - 6);
  const nearTop = chipModule.chipPosition({ top: 80, bottom: 100, left: 40 }, 400);
  assert.equal(nearTop.top, 108, 'below the selection when there is no room above');
  const right = chipModule.chipPosition({ top: 300, bottom: 320, left: 380 }, 400);
  assert.ok(right.left <= 400 - 150, 'chip is kept inside the viewport on the right');
  const leftEdge = chipModule.chipPosition({ top: 300, bottom: 320, left: -20 }, 400);
  assert.equal(leftEdge.left, 8);
});

test('an enriched dictionary entry fills only empty fields and keeps the learner data', () => {
  const word = {
    id: 'custom-calm',
    word: 'calm',
    phonetic: '',
    type: 'word',
    level: 'Beginner' as const,
    category: 'Feelings',
    meaning: 'my own meaning',
    telugu: 'ప్రశాంతమైన',
    note: 'my note',
    examples: ['I was calm.'],
    synonyms: [],
    antonyms: [],
    context: { title: 'Saved book', sentence: 'Keep calm.', location: 'Chapter 1 · Paragraph 2', source: 'bookshelf' as const, bookId: 'b', paragraph: 2 },
  };
  const entry = {
    word: 'calm',
    phonetic: '/kɑːm/',
    audioUrl: '',
    partsOfSpeech: ['adjective'],
    senses: [{ partOfSpeech: 'adjective', definition: 'not agitated' }],
    synonyms: ['peaceful'],
    antonyms: ['agitated'],
    examples: ['She stayed calm.'],
    sources: [{ name: 'Test', url: 'https://example.com', license: 'CC BY-SA' }],
  };
  const next = vocab.enrichWordFromEntry(word, entry);
  assert.equal(next.meaning, 'my own meaning', 'existing meaning is kept');
  assert.equal(next.note, 'my note', 'note is kept');
  assert.equal(next.category, 'Feelings', 'category is kept');
  assert.equal(next.telugu, 'ప్రశాంతమైన', 'Telugu is kept');
  assert.deepEqual(next.context, word.context, 'reading context is kept');
  assert.equal(next.phonetic, '/kɑːm/', 'empty phonetic is filled');
  assert.equal(next.enrichmentStatus, 'enriched');
  assert.deepEqual(next.synonyms, ['peaceful']);
  assert.ok(next.examples.includes('I was calm.') && next.examples.includes('She stayed calm.'));
});

// ---------- 4. Duplicate prevention and explicit saving ----------

test('a duplicate is detected case-insensitively across built-in and saved words', () => {
  const builtIn = [{ id: 'b1', word: 'Hope' }] as any[];
  const custom = [{ id: 'custom-calm', word: 'calm' }] as any[];
  assert.equal(vocab.findExistingWord('hope', builtIn, custom)?.builtIn, true);
  assert.equal(vocab.findExistingWord('  CALM ', builtIn, custom)?.builtIn, false);
  assert.equal(vocab.findExistingWord('joy', builtIn, custom), null);
  assert.equal(bridge.saveStatusFor({ word: { id: 'x' } as any, builtIn: false }), 'duplicate');
  assert.equal(bridge.saveStatusFor(null), 'new');
});

test('a new word gets a unique id that does not clash with existing ids', () => {
  const id = vocab.uniqueWordId('Old', TAKEN);
  assert.notEqual(id, 'custom-old');
  assert.match(id, /^custom-old-\d+$/);
});

test('a new word from a dictionary entry keeps the reading context and marks its source', () => {
  const context = selection.buildWordCapture('serene', details('The lake was serene at dawn.', 13))!.context;
  const entry = {
    word: 'serene',
    phonetic: '/səˈriːn/',
    audioUrl: '',
    partsOfSpeech: ['adjective'],
    senses: [{ partOfSpeech: 'adjective', definition: 'calm and peaceful' }],
    synonyms: [],
    antonyms: [],
    examples: [],
    sources: [{ name: 'Wiktionary', url: 'https://en.wiktionary.org', license: 'CC BY-SA' }],
  };
  const word = vocab.newWordFromEntry('serene', entry, { category: 'Bookshelf', context, takenIds: TAKEN });
  assert.equal(word.word, 'Serene');
  assert.equal(word.enrichmentStatus, 'enriched');
  assert.equal(word.context.source, 'bookshelf');
  assert.equal(word.context.bookId, 'book-1');
  assert.equal(word.context.sentence, 'The lake was serene at dawn.');
});

// ---------- 5. Error handling and pending state ----------

test('without dictionary details a word is saved as pending, never with invented definitions', () => {
  const word = vocab.newWordFromEntry('quixotic', null, { category: 'Bookshelf', takenIds: TAKEN, fallbackMeaning: '' });
  assert.equal(word.enrichmentStatus, 'pending');
  assert.equal(word.meaning, '');
  assert.equal(word.senses, undefined);
});

test('a dictionary result is only merged into a word that exists; the saved meaning is never replaced', () => {
  const existing = vocab.newWordFromEntry('brisk', null, { category: 'Bookshelf', takenIds: TAKEN, fallbackMeaning: 'quick' });
  const entry = { word: 'brisk', phonetic: '', audioUrl: '', partsOfSpeech: ['adjective'], senses: [{ partOfSpeech: 'adjective', definition: 'fast' }], synonyms: [], antonyms: [], examples: [], sources: [] };
  const next = vocab.enrichWordFromEntry(existing, entry);
  assert.equal(next.meaning, 'quick');
  assert.equal(vocab.hasChanged(existing, next), true);
  assert.equal(vocab.hasChanged(next, vocab.enrichWordFromEntry(next, entry)), false, 'repeat enrichment changes nothing');
});

test('a saved word with a Bookshelf context survives schema validation', () => {
  const saved = {
    id: 'custom-brisk',
    word: 'brisk',
    phonetic: '',
    type: 'word',
    level: 'Intermediate',
    category: 'Bookshelf',
    meaning: 'quick',
    context: { title: 'The Little Garden', sentence: 'A brisk walk.', location: 'Chapter 2 · Paragraph 3', source: 'bookshelf', bookId: 'book-1', chapterId: 'OEBPS/ch2.xhtml', chapterTitle: 'Chapter Two', paragraph: 3, extra: 'dropped' },
  };
  const validated = stateSchema.customWord(saved, 'customWords[0]');
  assert.equal(validated.context.source, 'bookshelf');
  assert.equal(validated.context.bookId, 'book-1');
  assert.equal(validated.context.paragraph, 3);
  assert.equal('extra' in validated.context, false, 'unlisted context fields are not kept');
});

test('a malformed Bookshelf context does not reject the whole word', () => {
  const saved = {
    id: 'custom-brisk',
    word: 'brisk',
    level: 'Intermediate',
    category: 'Bookshelf',
    meaning: 'quick',
    context: { title: 'Book', sentence: 's', location: 'l', source: 'unknown', paragraph: 'three', bookId: 42 },
  };
  const validated = stateSchema.customWord(saved, 'customWords[0]');
  assert.equal(validated.context.title, 'Book');
  assert.equal(validated.context.source, undefined);
  assert.equal(validated.context.paragraph, undefined);
  assert.equal(validated.context.bookId, undefined);
});

test('shared dictionary helpers are exported for the Bookshelf popup', () => {
  assert.equal(typeof dictionaryUI.MeaningGroups, 'function');
  assert.equal(typeof dictionaryUI.SavedWordDetails, 'function');
  assert.equal(typeof dictionaryUI.WordReviewDialog, 'function');
  assert.equal(typeof dictionaryUI.useLookup, 'function');
  assert.equal(typeof dictionaryUI.playPronunciation, 'function');
});
