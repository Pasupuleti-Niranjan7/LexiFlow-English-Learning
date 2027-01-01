// Automated checks for showing Bookshelf reading context in My Words.
// Run with:
//   node tests/bookshelf-reading-context.check.mts
// Components are rendered to static markup with react-dom/server, so no browser is needed.
// Each check also confirms the saved word object is not changed by display.

import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

type Loaded = Record<string, any>;
let server: Awaited<ReturnType<typeof createServer>>;
let view: Loaded;
let ui: Loaded;
let renderToStaticMarkup: (element: unknown) => string;
let createElement: (type: unknown, props: unknown) => unknown;

before(async () => {
  server = await createServer({ root, server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'silent' });
  const load = (id: string) => server.ssrLoadModule(path.join(root, id));
  view = await load('src/lib/readingContext.ts');
  ui = await load('src/components/DictionaryUI.tsx');
  const server_ = await import('react-dom/server');
  renderToStaticMarkup = server_.renderToStaticMarkup as (element: unknown) => string;
  createElement = (await import('react')).createElement as (type: unknown, props: unknown) => unknown;
});

after(async () => {
  await server.close();
});

const BOOKSHELF_CONTEXT = {
  title: 'The Little Garden',
  sentence: 'Her face lit with pure serendipity when the bus came.',
  location: 'Chapter 2 · Paragraph 7',
  source: 'bookshelf' as const,
  bookId: 'book-1',
  chapterId: 'OEBPS/ch2.xhtml',
  chapterTitle: 'Chapter Two',
  paragraph: 7,
};

function savedWord(context?: Record<string, unknown>) {
  return {
    id: 'custom-serendipity',
    word: 'serendipity',
    phonetic: '/ˌserənˈdɪpɪti/',
    type: 'noun',
    level: 'Advanced',
    category: 'Bookshelf',
    meaning: 'my own meaning',
    detail: 'my detail',
    telugu: 'నా అర్థం',
    note: 'my private note',
    synonyms: [],
    antonyms: [],
    examples: [],
    senses: [],
    enrichmentStatus: 'enriched',
    ...(context === undefined ? {} : { context }),
  } as Record<string, any>;
}

function render(word: Record<string, any>): string {
  return renderToStaticMarkup(
    createElement(ui.SavedWordDetails, {
      word,
      custom: true,
      onEnrich: () => undefined,
      onSaveNote: () => undefined,
      onSpeak: () => undefined,
    }),
  );
}

// ---------- Display data ----------

test('a Bookshelf context gives every field needed for the Reading Context section', () => {
  const result = view.readingContextView(BOOKSHELF_CONTEXT);
  assert.deepEqual(result, {
    fromBookshelf: true,
    bookTitle: 'The Little Garden',
    chapterTitle: 'Chapter Two',
    location: 'Chapter 2 · Paragraph 7',
    sentence: 'Her face lit with pure serendipity when the bus came.',
  });
});

test('a missing location falls back to the saved paragraph number', () => {
  const result = view.readingContextView({ ...BOOKSHELF_CONTEXT, location: '' });
  assert.equal(result.location, 'Paragraph 7');
});

test('incomplete Bookshelf context gives null fields instead of failing', () => {
  const result = view.readingContextView({ title: '', sentence: '   ', location: '', source: 'bookshelf' });
  assert.equal(result.fromBookshelf, true);
  assert.equal(result.bookTitle, null);
  assert.equal(result.chapterTitle, null);
  assert.equal(result.location, null);
  assert.equal(result.sentence, null);
});

test('whitespace in saved text is tidied for display only', () => {
  const result = view.readingContextView({ ...BOOKSHELF_CONTEXT, sentence: '  Her   face\nlit  up. ' });
  assert.equal(result.sentence, 'Her face lit up.');
});

test('no context, or empty older context, gives nothing to show', () => {
  assert.equal(view.readingContextView(undefined), null);
  assert.equal(view.readingContextView({ title: '', sentence: '', location: '' }), null);
});

test('older Reading page context is not treated as Bookshelf context', () => {
  const legacy = view.readingContextView({ title: 'Passage 2', sentence: 'x', location: 'Paragraph 1' });
  assert.equal(legacy.fromBookshelf, false, 'no source marker means not Bookshelf');
  const bookish = view.readingContextView({ title: 'Passage 2', sentence: 'x', location: 'Paragraph 1', source: 'reading' });
  assert.equal(bookish.fromBookshelf, false);
});

// ---------- Rendering in My Words ----------

test('a Bookshelf word shows the Reading Context section with book, chapter, location, sentence, and source', () => {
  const word = savedWord(BOOKSHELF_CONTEXT);
  const html = render(word);
  assert.match(html, /aria-label="Reading context"/);
  assert.match(html, />READING CONTEXT</);
  assert.match(html, /From your Bookshelf/);
  assert.match(html, /The Little Garden/);
  assert.match(html, /Chapter: Chapter Two/);
  assert.match(html, /Chapter 2 · Paragraph 7/);
  assert.match(html, /Her face lit with pure serendipity when the bus came\./);
  assert.doesNotMatch(html, /FROM YOUR READING/, 'the older block is not shown for Bookshelf words');
});

test('a Bookshelf word with missing parts shows clear fallbacks, not blanks', () => {
  const html = render(savedWord({ title: '', sentence: '', location: '', source: 'bookshelf' }));
  assert.match(html, /Book title not saved/);
  assert.match(html, /Chapter title not saved/);
  assert.match(html, /The original sentence was not saved for this word\./);
  assert.match(html, /From your Bookshelf/);
});

test('an older word with Reading page context keeps the existing block and no Bookshelf section', () => {
  const html = render(savedWord({ title: 'Passage 2', sentence: 'A sentence.', location: 'Paragraph 1' }));
  assert.match(html, /FROM YOUR READING/);
  assert.match(html, /A sentence\./);
  assert.doesNotMatch(html, /READING CONTEXT/);
  assert.doesNotMatch(html, /From your Bookshelf/);
});

test('a word with no context renders no reading section at all', () => {
  const html = render(savedWord());
  assert.doesNotMatch(html, /READING CONTEXT|FROM YOUR READING|From your Bookshelf/);
});

// ---------- Backward compatibility and data safety ----------

test('display does not change the saved word, its notes, meaning, Telugu, or category', () => {
  const word = savedWord(BOOKSHELF_CONTEXT);
  const before = JSON.stringify(word);
  const html = render(word);
  assert.equal(JSON.stringify(word), before);
  assert.match(html, /my private note/, 'the learner note is still shown in its editor');
  assert.equal(word.meaning, 'my own meaning');
  assert.equal(word.telugu, 'నా అర్థం');
  assert.equal(word.category, 'Bookshelf');
});

test('a word saved without any context renders exactly as before this change', () => {
  const word = savedWord();
  const before = JSON.stringify(word);
  render(word);
  assert.equal(JSON.stringify(word), before);
});
