// Automated checks for the dictionary service, vocabulary enrichment, reading selection,
// and data compatibility. Run with:
//   node --experimental-strip-types tests/dictionary-vocabulary.check.mts
//
// The real TypeScript modules are loaded through Vite's SSR loader (so extensionless
// imports resolve). fetch and localStorage are replaced with in-memory fakes: no test
// reaches the network, and no test checks the UI in a browser.

import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// ---------------------------------------------------------------------------
// Fakes
// ---------------------------------------------------------------------------

class MemoryStorage {
  private values = new Map<string, string>();
  get length() { return this.values.size; }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  getItem(key: string) { return this.values.has(key) ? (this.values.get(key) as string) : null; }
  setItem(key: string, value: string) { this.values.set(key, String(value)); }
  removeItem(key: string) { this.values.delete(key); }
  clear() { this.values.clear(); }
}

type Reply = { status: number; body: unknown } | { text: string } | 'network';
let routes: (url: URL) => Reply = () => ({ status: 404, body: null });
let fetchLog: string[] = [];

globalThis.fetch = (async (input: string | URL | Request) => {
  const url = new URL(String(input));
  fetchLog.push(url.toString());
  const reply = routes(url);
  if (reply === 'network') throw new TypeError('fetch failed');
  if ('text' in reply) return new Response(reply.text, { status: 200, headers: { 'content-type': 'text/html' } });
  return new Response(reply.body === null ? '' : JSON.stringify(reply.body), { status: reply.status, headers: { 'content-type': 'application/json' } });
}) as typeof fetch;

const storage = new MemoryStorage();
globalThis.localStorage = storage as unknown as Storage;

// ---------------------------------------------------------------------------
// Fixtures (shapes follow the documented responses of each source)
// ---------------------------------------------------------------------------

const freeAbstain = [{
  word: 'abstain',
  phonetic: '/əbˈsteɪn/',
  phonetics: [
    { text: '/əbˈsteɪn/', audio: 'https://ssl.gstatic.com/dictionary/static/sounds/oxford/abstain--_us_1.mp3' },
  ],
  meanings: [
    {
      partOfSpeech: 'verb',
      definitions: [{ definition: 'To deliberately choose not to do something.', example: 'He decided to abstain from voting.', synonyms: ['refrain'], antonyms: [] }],
      synonyms: ['refrain', 'avoid'],
      antonyms: ['indulge'],
    },
    {
      partOfSpeech: 'noun',
      definitions: [{ definition: 'A person who abstains from something.' }],
    },
  ],
  license: { name: 'CC BY-SA 3.0', url: 'https://creativecommons.org/licenses/by-sa/3.0' },
  sourceUrls: ['https://en.wiktionary.org/wiki/abstain'],
}];

const wiktionaryAbstain = {
  en: [{
    partOfSpeech: 'Verb',
    language: 'English',
    definitions: [{ definition: 'To <a href="./refrain">refrain</a> from doing something.', examples: ['She <b>abstained</b> from the vote.'] }],
  }],
  fr: [{ partOfSpeech: 'Verb', language: 'French', definitions: [{ definition: 'ignored, not English' }] }],
};

function serve(free: Reply, wiktionary: Reply) {
  routes = url => {
    if (url.hostname === 'api.dictionaryapi.dev') return free as Exclude<Reply, { text: string }>;
    if (url.hostname === 'en.wiktionary.org' && url.pathname.startsWith('/api/rest_v1')) return wiktionary as Exclude<Reply, { text: string }>;
    return { status: 404, body: null };
  };
}

// ---------------------------------------------------------------------------
// Module loading
// ---------------------------------------------------------------------------

const server = await createServer({
  configFile: false,
  root,
  logLevel: 'silent',
  appType: 'custom',
  server: { middlewareMode: true, hmr: false },
});
const service = await server.ssrLoadModule('/src/lib/dictionaryService.ts');
const enrich = await server.ssrLoadModule('/src/lib/vocabularyEnrichment.ts');
const schema = await server.ssrLoadModule('/src/lib/stateSchema.ts');
const storageModule = await server.ssrLoadModule('/src/lib/storage.ts');
const backup = await server.ssrLoadModule('/src/lib/backup.ts');
const content = await server.ssrLoadModule('/src/data/content.ts');
const { lookupWord, clearDictionaryCache, DICTIONARY_CACHE_KEY, parseFreeDictionary, parseWiktionary, mergeEntries, normalizeWord, suggestFromWords, fetchRemoteSuggestions, readEntry } = service;
const { findExistingWord, newWordFromEntry, enrichWordFromEntry, wordFromSelection, sentenceAround, passageSentence, uniqueWordId } = enrich;
const { customWord, readField } = schema;
const { planRestore } = backup;
const { vocabulary } = content;
const builtInIds = new Set<string>(vocabulary.map((word: { id: string }) => word.id));

const ui = await server.ssrLoadModule('/src/components/DictionaryUI.tsx');
const { renderToStaticMarkup } = await import('react-dom/server');
const { createElement } = await import('react');
const render = (element: unknown) => renderToStaticMarkup(element as Parameters<typeof renderToStaticMarkup>[0]);


before(() => {
  for (const key of ['lexiflow-background-tone']) storage.removeItem(key);
});
beforeEach(() => {
  storage.clear();
  clearDictionaryCache();
  fetchLog = [];
  serve({ status: 200, body: freeAbstain }, { status: 200, body: wiktionaryAbstain });
});
after(async () => {
  await server.close();
});

type Entry = Exclude<Awaited<ReturnType<typeof lookupWord>>, { status: 'invalid' }> extends infer R
  ? R extends { status: 'found'; entry: infer E } ? E : never
  : never;
function foundEntry(result: { status: string }): Entry {
  assert.equal(result.status, 'found', `expected found, got ${JSON.stringify(result)}`);
  return (result as unknown as { entry: Entry }).entry;
}

// ---------------------------------------------------------------------------
// Dictionary service
// ---------------------------------------------------------------------------

test('D1 successful lookup returns a normalised entry with source and licence', async () => {
  const entry = foundEntry(await lookupWord('Abstain'));
  assert.equal(entry.word, 'abstain');
  assert.equal(entry.phonetic, '/əbˈsteɪn/');
  assert.match(entry.audioUrl, /^https:\/\//);
  assert.ok(entry.senses.length >= 2);
  const free = entry.sources.find(source => source.name === 'Free Dictionary API');
  assert.equal(free?.license, 'CC BY-SA 3.0');
  assert.ok(entry.sources.some(source => source.name === 'Wiktionary' && source.license === 'CC BY-SA 4.0'));
});

test('D2 multiple definitions and parts of speech are kept, grouped by part of speech', async () => {
  const entry = foundEntry(await lookupWord('abstain'));
  assert.deepEqual([...new Set(entry.partsOfSpeech)].sort(), ['noun', 'verb']);
  assert.ok(entry.senses.filter(sense => sense.partOfSpeech === 'verb').length >= 1);
  assert.ok(entry.senses.filter(sense => sense.partOfSpeech === 'noun').length >= 1);
});

test('D3 a missing pronunciation is left empty, not invented', async () => {
  serve({ status: 200, body: [{ word: 'quiet', meanings: [{ partOfSpeech: 'adjective', definitions: [{ definition: 'Making little noise.' }] }] }] }, { status: 404, body: null });
  const entry = foundEntry(await lookupWord('quiet'));
  assert.equal(entry.phonetic, '');
  assert.equal(entry.audioUrl, '');
});

test('D4 and D5 missing synonyms and antonyms give empty lists, not placeholders', async () => {
  serve({ status: 200, body: [{ word: 'quiet', meanings: [{ partOfSpeech: 'adjective', definitions: [{ definition: 'Making little noise.' }] }] }] }, { status: 404, body: null });
  const entry = foundEntry(await lookupWord('quiet'));
  assert.deepEqual(entry.synonyms, []);
  assert.deepEqual(entry.antonyms, []);
  assert.deepEqual(entry.examples, []);
});

test('D6 unavailable sources give an "unavailable" result, not a false "not found"', async () => {
  serve('network', 'network');
  const result = await lookupWord('abstain');
  assert.equal(result.status, 'unavailable');
  assert.match((result as { message: string }).message, /could not be reached/);
});

test('D6b one source down still returns the other source', async () => {
  serve('network', { status: 200, body: wiktionaryAbstain });
  const entry = foundEntry(await lookupWord('abstain'));
  assert.deepEqual(entry.sources.map(source => source.name), ['Wiktionary']);
});

test('D6c a source that answers "not found" while the other fails is reported as unavailable', async () => {
  serve({ status: 404, body: null }, 'network');
  const result = await lookupWord('abstain');
  assert.equal(result.status, 'unavailable');
});

test('D6d a word that both sources answer as missing is reported as not found', async () => {
  serve({ status: 404, body: { title: 'No Definitions Found' } }, { status: 404, body: null });
  const result = await lookupWord('zzqxv');
  assert.equal(result.status, 'not-found');
});

test('D7 an invalid API response (not JSON) is rejected, not shown as an entry', async () => {
  serve({ text: '<html>maintenance</html>' }, { status: 200, body: wiktionaryAbstain });
  const entry = foundEntry(await lookupWord('abstain'));
  assert.deepEqual(entry.sources.map(source => source.name), ['Wiktionary']);
  serve({ text: '<html>maintenance</html>' }, { text: '<html>down</html>' });
  storage.clear();
  clearDictionaryCache();
  const result = await lookupWord('abstain');
  assert.equal(result.status, 'unavailable');
  assert.match((result as { message: string }).message, /could not read/);
});

test('D7b an unexpected JSON shape is ignored rather than producing an entry', () => {
  assert.throws(() => parseFreeDictionary({ unexpected: true }, 'abstain'));
  assert.equal(parseFreeDictionary(null, 'abstain'), null);
  assert.equal(parseWiktionary({ fr: [] }, 'abstain'), null);
  assert.equal(parseFreeDictionary([{ word: 'abstain', meanings: [] }], 'abstain'), null, 'no definitions means no entry');
});

test('D8 a successful lookup is cached: the second search makes no network calls', async () => {
  await lookupWord('abstain');
  const callsAfterFirst = fetchLog.length;
  const second = await lookupWord('abstain');
  assert.equal(second.status, 'found');
  assert.equal((second as { fromCache: boolean }).fromCache, true);
  assert.equal(fetchLog.length, callsAfterFirst);
});

test('D9 concurrent lookups for the same word share one request', async () => {
  const results = await Promise.all([lookupWord('abstain'), lookupWord('ABSTAIN'), lookupWord(' abstain ')]);
  assert.ok(results.every(result => result.status === 'found'));
  assert.equal(fetchLog.length, 2, 'one request per source, not one per caller');
});

test('D10 lookups are case-insensitive and use one normalised key', async () => {
  await lookupWord('AbStAiN');
  assert.ok(fetchLog.every(url => url.includes('/abstain')), fetchLog.join(' '));
  assert.equal(normalizeWord('Don’t'), "don't");
  assert.equal(normalizeWord('abc123'), null);
  assert.equal(normalizeWord('two words'), null);
});

test('D11 search suggestions are prefix matches, case-insensitive, relevant first', () => {
  const words = ['Absent', 'abstinence', 'Abstain', 'abstract', 'Abstinent', 'educate', 'Abstain'];
  // Exact matches first, then shorter words first: Abstain (7), abstract (8), Abstinent (9), abstinence (10).
  assert.deepEqual(suggestFromWords('abst', words).slice(0, 3), ['Abstain', 'abstract', 'Abstinent']);
  assert.ok(!suggestFromWords('abst', words).includes('Absent'));
  assert.deepEqual(suggestFromWords('ABST', words).filter(word => word.toLowerCase() === 'abstain').length, 1, 'duplicates removed');
});

test('D11b remote suggestions use the Wiktionary OpenSearch shape and keep only prefix matches', async () => {
  routes = url => {
    if (url.pathname === '/w/api.php') return { status: 200, body: ['abst', ['Abstain', 'Abstinence', 'Abstinent', 'Absent', 'abstain']] };
    return { status: 404, body: null };
  };
  const words = await fetchRemoteSuggestions('abst');
  assert.ok(fetchLog.some(url => url.includes('origin=*')), 'browser CORS parameter is sent');
  assert.deepEqual(words, ['abstain', 'abstinence', 'abstinent']);
});

test('D12b empty suggestions: an unknown prefix returns nothing, and a failed source does not throw', async () => {
  assert.deepEqual(suggestFromWords('zzq', ['abstain']), []);
  routes = () => 'network';
  assert.deepEqual(await fetchRemoteSuggestions('zzq'), []);
});

test('D13 empty search: an invalid or empty query is rejected without a network call', async () => {
  const result = await lookupWord('   ');
  assert.equal(result.status, 'invalid');
  assert.equal(fetchLog.length, 0);
});

test('D-cache failed lookups are never cached, so a later retry reaches the network', async () => {
  serve('network', 'network');
  assert.equal((await lookupWord('abstain')).status, 'unavailable');
  serve({ status: 200, body: freeAbstain }, { status: 200, body: wiktionaryAbstain });
  assert.equal((await lookupWord('abstain')).status, 'found');
});

test('D-cache a successful entry survives a reload through the single cache key', async () => {
  await lookupWord('abstain');
  clearDictionaryCache();
  const callsBefore = fetchLog.length;
  const result = await lookupWord('abstain');
  assert.equal((result as { fromCache: boolean }).fromCache, true);
  assert.equal(fetchLog.length, callsBefore);
  assert.ok(storage.getItem(DICTIONARY_CACHE_KEY));
});

test('D-cache expired entries are fetched again', async () => {
  await lookupWord('abstain');
  const stored = JSON.parse(storage.getItem(DICTIONARY_CACHE_KEY) as string) as Record<string, { savedAt: number }>;
  stored.abstain.savedAt = Date.now() - 31 * 24 * 60 * 60 * 1000;
  storage.setItem(DICTIONARY_CACHE_KEY, JSON.stringify(stored));
  clearDictionaryCache();
  const before = fetchLog.length;
  assert.equal((await lookupWord('abstain')).status, 'found');
  assert.ok(fetchLog.length > before);
});

test('D-cache is capped at 200 words', async () => {
  for (let index = 0; index < 205; index += 1) {
    const word = `word${String.fromCharCode(97 + (index % 26))}${String.fromCharCode(97 + Math.floor(index / 26))}x`;
    serve({ status: 200, body: [{ word, meanings: [{ partOfSpeech: 'noun', definitions: [{ definition: `Definition ${index}.` }] }] }] }, { status: 404, body: null });
    await lookupWord(word);
  }
  const stored = JSON.parse(storage.getItem(DICTIONARY_CACHE_KEY) as string) as Record<string, unknown>;
  assert.ok(Object.keys(stored).length <= 200, `kept ${Object.keys(stored).length}`);
});

test('D-merge combining both sources removes duplicate senses', () => {
  const free = parseFreeDictionary(freeAbstain, 'abstain');
  const wiki = parseWiktionary(wiktionaryAbstain, 'abstain');
  assert.ok(free && wiki);
  const merged = mergeEntries(free, wiki);
  const definitions = merged.senses.map(sense => sense.definition.toLowerCase());
  assert.equal(new Set(definitions).size, definitions.length);
  assert.ok(merged.senses.some(sense => sense.definition === 'To refrain from doing something.'), 'HTML is stripped');
});

test('D-readEntry ignores malformed cached data', () => {
  assert.equal(readEntry(null), null);
  assert.equal(readEntry({ word: 42 }), null);
  const cleaned = readEntry({ word: 'abstain', senses: [{ partOfSpeech: 'verb', definition: 'Ok.' }, { bad: true }], synonyms: ['a', 3] });
  assert.equal(cleaned?.senses.length, 1);
  assert.deepEqual(cleaned?.synonyms, ['a']);
});

// ---------------------------------------------------------------------------
// Vocabulary enrichment
// ---------------------------------------------------------------------------

async function sampleEntry(word = 'abstain') {
  return foundEntry(await lookupWord(word));
}

test('V14 adding an enriched word stores senses, source, audio, and status', async () => {
  const entry = await sampleEntry();
  const word = newWordFromEntry('abstain', entry, { category: 'From dictionary', takenIds: builtInIds, now: new Date('2026-12-31T10:00:00Z') });
  assert.equal(word.enrichmentStatus, 'enriched');
  assert.equal(word.word, 'Abstain');
  assert.ok(word.senses && word.senses.length >= 2);
  assert.equal(word.addedAt, '2026-12-31T10:00:00.000Z');
  assert.ok(word.sources?.some(source => source.license === 'CC BY-SA 3.0'));
  assert.ok(word.audioUrl?.startsWith('https://'));
});

test('V15 a manually entered word keeps its existing shape and validates', () => {
  const manual = {
    id: 'custom-lucid', word: 'Lucid', phonetic: 'Pronunciation not added', type: 'adjective', level: 'Intermediate',
    category: 'My words', meaning: 'Clear and easy to understand.', detail: 'A word added to your personal vocabulary.',
    telugu: '', synonyms: [], antonyms: [], examples: ['Her explanation was lucid.'], note: 'Add your own note or example to remember how this word is used.',
  };
  const validated = customWord(manual, 'customWords[0]');
  assert.deepEqual(validated, manual);
});

test('V16 duplicate prevention is case-insensitive and covers built-in and custom words', () => {
  const custom = [newWordFromEntry('lucid', null, { category: 'My words', takenIds: builtInIds })];
  assert.equal(findExistingWord('ABSTAIN', vocabulary, [])?.builtIn, true);
  assert.equal(findExistingWord('Lucid', vocabulary, custom)?.builtIn, false);
  assert.equal(findExistingWord('lucids', vocabulary, custom), null);
  const taken = new Set(['custom-a-b', 'custom-a-b-2']);
  assert.equal(uniqueWordId('a b', taken), 'custom-a-b-3', 'ids never clash');
});

test('V17 selected synonyms are saved with a link to the original word', async () => {
  const entry = await sampleEntry();
  const selected = entry.synonyms.slice(0, 1);
  const saved = selected.map(synonym => newWordFromEntry(synonym, null, { category: 'From dictionary', related: `Synonym of “${entry.word}”`, takenIds: builtInIds }));
  assert.equal(saved.length, 1);
  assert.equal(saved[0].related, `Synonym of “abstain”`);
  assert.equal(saved[0].enrichmentStatus, 'pending');
});

test('V18 selected antonyms are saved with a link to the original word', async () => {
  const entry = await sampleEntry();
  assert.ok(entry.antonyms.includes('indulge'));
  const word = newWordFromEntry('indulge', null, { category: 'From dictionary', related: 'Antonym of “abstain”', takenIds: builtInIds });
  assert.equal(word.related, 'Antonym of “abstain”');
});

test('V19 enrichment keeps the learner\'s note', () => {
  const mine = newWordFromEntry('lucid', null, { category: 'My words', note: 'Use it for explanations.', takenIds: builtInIds });
  const after = enrichWordFromEntry(mine, { word: 'lucid', phonetic: '/ˈluːsɪd/', audioUrl: '', partsOfSpeech: ['adjective'], senses: [{ partOfSpeech: 'adjective', definition: 'Clear.' }], synonyms: [], antonyms: [], examples: [], sources: [] });
  assert.equal(after.note, 'Use it for explanations.');
});

test('V20 enriching an existing entry fills only empty fields and never overwrites user content', async () => {
  const entry = await sampleEntry();
  const mine = {
    ...newWordFromEntry('abstain', null, { category: 'Daily-use', note: 'My note', fallbackMeaning: 'My own meaning', fallbackTelugu: 'తెలుగు', takenIds: new Set<string>() }),
    examples: ['My own example.'],
    synonyms: ['shun'],
  };
  const after = enrichWordFromEntry(mine, entry);
  assert.equal(after.meaning, 'My own meaning');
  assert.equal(after.telugu, 'తెలుగు');
  assert.equal(after.category, 'Daily-use');
  assert.equal(after.note, 'My note');
  assert.deepEqual(after.examples.slice(0, 1), ['My own example.']);
  assert.ok(after.synonyms.includes('shun') && after.synonyms.includes('refrain'), 'lists gain items but keep existing ones');
  assert.equal(after.phonetic, '/əbˈsteɪn/', 'placeholder pronunciation is replaced');
  assert.equal(after.enrichmentStatus, 'enriched');
});

test('V21 unavailable dictionary details: the word is saved as pending with no invented definition', () => {
  const word = newWordFromEntry('lucid', null, { category: 'My words', takenIds: builtInIds });
  assert.equal(word.enrichmentStatus, 'pending');
  assert.equal(word.senses, undefined);
  assert.equal(word.meaning, '');
  assert.equal(word.phonetic, 'Pronunciation not added');
  assert.equal(word.audioUrl, undefined);
});

// ---------------------------------------------------------------------------
// Reading and passage selection
// ---------------------------------------------------------------------------

test('R22 a selected word is extracted, ignoring surrounding quotes and punctuation', () => {
  assert.equal(wordFromSelection('  meticulous '), 'meticulous');
  assert.equal(wordFromSelection('“meticulous.”'), 'meticulous');
  assert.equal(wordFromSelection("don’t"), "don’t");
  assert.equal(wordFromSelection('two words'), null);
  assert.equal(wordFromSelection(''), null);
  assert.equal(wordFromSelection('123'), null);
});

test('R23 the sentence around the selected word is extracted', () => {
  const paragraph = 'Careful work matters. The team was meticulous about every detail. Results followed.';
  const start = paragraph.indexOf('meticulous');
  assert.equal(sentenceAround(paragraph, start, 'meticulous'.length), 'The team was meticulous about every detail.');
  const located = passageSentence([paragraph], 'Careful');
  assert.equal(located.sentence, 'Careful work matters.');
  assert.equal(located.location, 'Paragraph 1');
  assert.equal(passageSentence([paragraph], 'absent').sentence, '');
});

test('R24 book and passage references are preserved on the saved word and survive validation', () => {
  const context = { title: 'The importance of clear instructions', sentence: 'Instructions are useful only when people can understand them.', location: 'Paragraph 1' };
  const word = newWordFromEntry('clarity', null, { category: 'Reading', context, takenIds: builtInIds });
  const reread = customWord(JSON.parse(JSON.stringify(word)), 'customWords[0]');
  assert.deepEqual(reread.context, context);
});

test('R25 an enriched reading word keeps its reading category and context', async () => {
  const entry = await sampleEntry();
  const context = { title: 'A test passage', sentence: 'He chose to abstain.', location: 'Paragraph 2' };
  const word = newWordFromEntry('abstain', entry, { category: 'Reading', context, takenIds: builtInIds });
  assert.equal(word.category, 'Reading');
  assert.deepEqual(word.context, context);
  assert.equal(word.enrichmentStatus, 'enriched');
});

test('R26 a reading word is still saved when enrichment fails, using only the passage\'s own meaning', () => {
  const word = newWordFromEntry('clarity', null, { category: 'Reading', fallbackMeaning: 'The quality of being clear.', fallbackTelugu: 'స్పష్టత', takenIds: builtInIds });
  assert.equal(word.enrichmentStatus, 'pending');
  assert.equal(word.meaning, 'The quality of being clear.');
  assert.equal(word.senses, undefined);
});

test('R27 a second collection of the same reading word does not create a duplicate', () => {
  const first = newWordFromEntry('clarity', null, { category: 'Reading', takenIds: builtInIds });
  assert.equal(findExistingWord('Clarity', vocabulary, [first])?.word.id, first.id);
});

test('R28 pending enrichment can be retried later and then completes without losing data', async () => {
  const pending = newWordFromEntry('abstain', null, { category: 'Reading', note: 'keep me', takenIds: builtInIds });
  const retried = enrichWordFromEntry(pending, await sampleEntry());
  assert.equal(retried.enrichmentStatus, 'enriched');
  assert.equal(retried.note, 'keep me');
  assert.equal(retried.category, 'Reading');
  assert.ok(retried.senses && retried.senses.length > 0);
});

// ---------------------------------------------------------------------------
// Data integrity
// ---------------------------------------------------------------------------

test('I29 existing vocabulary entries without the new fields stay valid and unchanged', () => {
  const legacy = {
    id: 'web-erroneous', word: 'Erroneous', phonetic: 'Pronunciation unavailable', type: 'word', level: 'Intermediate',
    category: 'From dictionary', meaning: 'Wrong.', detail: 'Longer.', telugu: '', synonyms: ['wrong'], antonyms: [], examples: ['An erroneous claim.'],
    note: 'Definitions collected from: Free Dictionary API.',
  };
  const validated = customWord(legacy, 'customWords[0]');
  assert.deepEqual(validated, legacy);
  assert.equal(validated.senses, undefined);
});

test('I29b built-in vocabulary objects still match the extended type without changes', () => {
  assert.ok(vocabulary.length > 0);
  for (const word of vocabulary.slice(0, 5)) {
    assert.equal(typeof word.word, 'string');
    assert.equal(word.enrichmentStatus, undefined);
  }
});

test('I30 an exported backup (raw AppState) with enriched words is accepted', () => {
  const state = {
    ...storageModule.initialState,
    customWords: [newWordFromEntry('abstain', null, { category: 'Reading', context: { title: 'T', sentence: 'S.', location: 'P1' }, takenIds: builtInIds })],
  };
  const plan = planRestore(JSON.stringify(state), storageModule.initialState, builtInIds);
  assert.equal(plan.ok, true, plan.ok ? '' : plan.error);
  assert.equal(plan.ok && plan.summary.customWords, 1);
  assert.deepEqual(Object.keys(state).sort(), Object.keys(storageModule.initialState).sort(), 'no new top-level field is added to the export');
});

test('I31 a backup from before this milestone is still imported', () => {
  const legacyBackup = { ...storageModule.initialState, customWords: [{ id: 'custom-x', word: 'X', phonetic: '', type: 'word', level: 'Beginner', category: 'My words', meaning: 'A letter.', detail: '', telugu: '', synonyms: [], antonyms: [], examples: [], note: '' }] };
  const plan = planRestore(JSON.stringify(legacyBackup), storageModule.initialState, builtInIds);
  assert.equal(plan.ok, true, plan.ok ? '' : plan.error);
});

test('I31b invalid enrichment fields are dropped without rejecting the backup or the word', () => {
  const bad = {
    id: 'custom-y', word: 'Y', phonetic: '', type: 'word', level: 'Intermediate', category: 'My words', meaning: 'A letter.', detail: '', telugu: '',
    synonyms: [], antonyms: [], examples: [], note: '',
    audioUrl: 'http://insecure.example/a.mp3', enrichmentStatus: 'maybe', addedAt: 'not a date',
    senses: [{ partOfSpeech: 'noun' }, { partOfSpeech: 'noun', definition: 'A letter.' }],
    sources: [{ url: 'https://x.example' }],
  };
  const plan = planRestore(JSON.stringify({ ...storageModule.initialState, customWords: [bad] }), storageModule.initialState, builtInIds);
  assert.equal(plan.ok, true, plan.ok ? '' : plan.error);
  const word = customWord(bad, 'customWords[0]');
  assert.equal(word.audioUrl, undefined);
  assert.equal(word.enrichmentStatus, undefined);
  assert.equal(word.addedAt, undefined);
  assert.equal(word.senses?.length, 1);
  assert.equal(word.sources, undefined);
});

test('I31c field-level validation of customWords still rejects non-list values', () => {
  assert.throws(() => readField({ customWords: 'nope' }, storageModule.initialState, 'customWords'));
});

test('I32 only the dictionary cache key is added, and it is owned by LexiFlow', async () => {
  storage.setItem('other-app-setting', 'keep');
  storage.setItem('lexiflow-background-tone', 'violet');
  await lookupWord('abstain');
  const keys = [...Array.from({ length: storage.length }, (_, index) => storage.key(index) as string)].sort();
  assert.deepEqual(keys, ['lexiflow-background-tone', 'other-app-setting', DICTIONARY_CACHE_KEY].sort());
  assert.equal(storageModule.isLexiFlowKey(DICTIONARY_CACHE_KEY), true, 'reset clears the cache key');
  assert.equal(storageModule.isLexiFlowKey('other-app-setting'), false, 'unrelated keys are not owned');
});

// ---------------------------------------------------------------------------
// Static markup checks (server render only; no browser, no interaction)
// ---------------------------------------------------------------------------


test('U1 the entry view shows meanings, synonyms, antonyms, examples, and sources', async () => {
  const entry = await sampleEntry();
  const html = render(createElement(ui.DictionaryEntryView, {
    entry, existing: null, onSave: () => {}, onOpenExisting: () => {}, onLookup: () => {}, onSaveRelated: () => {}, onSpeak: () => {},
  }));
  assert.match(html, /SYNONYMS/);
  assert.match(html, /ANTONYMS/);
  assert.match(html, /indulge/);
  assert.match(html, /SOURCES AND LICENCE/);
  assert.match(html, /CC BY-SA 3.0/);
  assert.match(html, /Review and save/);
});

test('U2 empty sections are not displayed to fill space', async () => {
  const entry = { ...(await sampleEntry()), synonyms: [], antonyms: [], examples: [] };
  const html = render(createElement(ui.DictionaryEntryView, {
    entry, existing: null, onSave: () => {}, onOpenExisting: () => {}, onLookup: () => {}, onSaveRelated: () => {}, onSpeak: () => {},
  }));
  assert.doesNotMatch(html, /SYNONYMS/);
  assert.doesNotMatch(html, /ANTONYMS/);
  assert.doesNotMatch(html, /EXAMPLES FROM SOURCES/);
});

test('U3 a word already in My Words shows "Open" instead of a second save action', async () => {
  const entry = await sampleEntry();
  const existing = { word: newWordFromEntry('abstain', entry, { category: 'My words', takenIds: new Set<string>() }), builtIn: false };
  const html = render(createElement(ui.DictionaryEntryView, {
    entry, existing, onSave: () => {}, onOpenExisting: () => {}, onLookup: () => {}, onSaveRelated: () => {}, onSpeak: () => {},
  }));
  assert.match(html, /In My Words/);
  assert.doesNotMatch(html, /Review and save/);
});

test('U4 the search box exposes combobox semantics and suggestions when typing', () => {
  const idle = render(createElement(ui.WordSearchBox, { value: '', onChange: () => {}, onSubmit: () => {}, localWords: ['abstain'], busy: false }));
  assert.match(idle, /role="combobox"/);
  assert.match(idle, /aria-autocomplete="list"/);
  assert.doesNotMatch(idle, /role="listbox"/, 'no list until the learner types');
});

test('U5 a saved word that has no dictionary details offers a retry, and keeps the note editor', () => {
  const pending = newWordFromEntry('lucid', null, { category: 'My words', takenIds: builtInIds });
  const html = render(createElement(ui.SavedWordDetails, { word: pending, custom: true, onEnrich: () => {}, onSaveNote: () => {}, onSpeak: () => {} }));
  assert.match(html, /Look up dictionary details/);
  assert.match(html, /YOUR NOTE/);
});

test('U6 a built-in word with no details at all renders nothing extra', () => {
  const bare = { ...vocabulary[0], phonetic: '', type: '', synonyms: [], antonyms: [], examples: [], senses: [], sources: [], audioUrl: undefined, context: undefined };
  const html = render(createElement(ui.SavedWordDetails, { word: bare, custom: false, onEnrich: () => {}, onSaveNote: () => {}, onSpeak: () => {} }));
  assert.equal(html, '');
});

test('U6b a built-in word shows its stored synonyms, antonyms, examples, and type', () => {
  const html = render(createElement(ui.SavedWordDetails, { word: vocabulary[0], custom: false, onEnrich: () => {}, onSaveNote: () => {}, onSpeak: () => {} }));
  assert.match(html, /SYNONYMS/);
  assert.match(html, /WORD TYPE/);
  assert.ok((vocabulary[0].synonyms ?? []).length > 0, 'fixture must have synonyms');
  assert.match(html, new RegExp(vocabulary[0].synonyms![0]));
});

test('U7 the review dialog for a word already in the library offers to open it, not to save it again', async () => {
  const entry = await sampleEntry();
  const existing = { word: newWordFromEntry('abstain', entry, { category: 'My words', takenIds: new Set<string>() }), builtIn: false };
  const html = render(createElement(ui.WordReviewDialog, {
    word: 'abstain', existing, takenIds: builtInIds, onSave: () => {}, onOpenExisting: () => {}, onEnrichExisting: () => {}, onSpeak: () => {}, onClose: () => {},
  }));
  assert.match(html, /already in My Words/);
  assert.match(html, /Open entry/);
  assert.doesNotMatch(html, /Save to My Words/);
});

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------
console.log('Dictionary and vocabulary checks finished.');
