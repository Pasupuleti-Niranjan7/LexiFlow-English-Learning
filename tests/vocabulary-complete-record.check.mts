import test from 'node:test';
import assert from 'node:assert/strict';
import { newWordFromEntry, completeVocabularyRecord } from '../src/lib/vocabularyEnrichment.ts';
import { vocabulary } from '../src/data/content.ts';
import { customWord, readField, readStoredState } from '../src/lib/stateSchema.ts';
import { initialState } from '../src/lib/storage.ts';
import { planRestore } from '../src/lib/backup.ts';
import { isPdfBytes } from '../src/bookshelf/pdf/magic.ts';
import { normalizeBookRecord } from '../src/bookshelf/validate.ts';

const context = { title: 'A sample book', sentence: 'She made a careful decision.', location: 'Page 4', source: 'bookshelf' as const, bookId: 'book-1', page: 4 };

test('every new source record carries the complete vocabulary field shape without invented data', () => {
  const word = newWordFromEntry('careful', null, { category: 'Bookshelf', context, takenIds: new Set<string>() });
  assert.equal(word.word, 'Careful');
  assert.equal(word.type, '');
  assert.equal(word.meaning, '');
  assert.equal(word.telugu, '');
  assert.deepEqual(word.synonyms, []);
  assert.deepEqual(word.antonyms, []);
  assert.deepEqual(word.examples, []);
  assert.deepEqual(word.realLifeSentences, [context.sentence]);
  assert.equal('usageTip' in word, false);
  assert.equal(word.synonymsStatus, 'not-provided');
  assert.equal(word.antonymsStatus, 'not-provided');
});

test('dictionary examples provide real-life sentences when no reading context exists', () => {
  const entry = {
    word: 'careful', phonetic: '/ˈkeə.fəl/', audioUrl: '', partsOfSpeech: ['adjective'],
    senses: [{ partOfSpeech: 'adjective', definition: 'Taking care to avoid harm or mistakes.' }],
    synonyms: ['cautious'], antonyms: [], examples: ['Be careful with the glass.'], sources: [],
  };
  const word = newWordFromEntry('careful', entry, { category: 'Dictionary', takenIds: new Set<string>() });
  assert.deepEqual(word.examples, ['Be careful with the glass.']);
  assert.deepEqual(word.realLifeSentences, ['Be careful with the glass.']);
  assert.equal(word.synonymsStatus, 'available');
  assert.equal(word.antonymsStatus, 'not-listed');
});

test('the canonical pipeline keeps actual dictionary and learner-supplied content', () => {
  const word = completeVocabularyRecord({
    id: 'custom-careful', word: 'Careful', phonetic: '/ˈkeə.fəl/', type: 'adjective', level: 'Intermediate', category: 'My words',
    meaning: 'Giving attention to avoid mistakes.', detail: '', telugu: 'జాగ్రత్తగా', synonyms: ['cautious'], antonyms: [],
    examples: ['Be careful when crossing the road.'], note: '', realLifeSentences: ['I am careful with my spending.'], antonymsStatus: 'no-established-antonym',
  });
  assert.equal(word.type, 'adjective');
  assert.equal(word.telugu, 'జాగ్రత్తగా');
  assert.deepEqual(word.synonyms, ['cautious']);
  assert.deepEqual(word.antonyms, []);
  assert.equal(word.antonymsStatus, 'no-established-antonym');
  assert.equal('usageTip' in word, false);
  assert.deepEqual(word.realLifeSentences, ['I am careful with my spending.']);
  assert.equal('usageTip' in word, false);
  const legacyWithTip = completeVocabularyRecord({ ...word, usageTip: 'legacy usage field' } as typeof word & { usageTip: string });
  assert.equal('usageTip' in legacyWithTip, false);
});

test('complete records survive schema validation and the backup custom-word restore path', () => {
  const record = newWordFromEntry('careful', null, {
    category: 'Bookshelf', context, fallbackMeaning: 'Taking care to avoid mistakes.', fallbackTelugu: 'జాగ్రత్తగా',
    fallbackType: 'adjective', fallbackExamples: ['Be careful with the glass.'], takenIds: new Set<string>(),
  });
  const validated = customWord(record, 'customWords[0]');
  assert.deepEqual(validated.realLifeSentences, [context.sentence]);
  assert.equal('usageTip' in validated, false);
  const restored = readField({ customWords: [record] }, {} as never, 'customWords');
  assert.deepEqual(restored[0].realLifeSentences, [context.sentence]);
  assert.equal('usageTip' in restored[0], false);
  assert.equal(restored[0].antonymsStatus, 'not-provided');
});

test('backup restore preserves all complete vocabulary enrichment fields', () => {
  const record = newWordFromEntry('careful', null, {
    category: 'Bookshelf', context, fallbackMeaning: 'Taking care to avoid mistakes.', fallbackTelugu: 'జాగ్రత్తగా',
    fallbackType: 'adjective', fallbackExamples: ['Be careful with the glass.'], takenIds: new Set<string>(),
  });
  const plan = planRestore(JSON.stringify({ ...initialState, customWords: [record] }), initialState, new Set<string>());
  assert.equal(plan.ok, true);
  if (!plan.ok) return;
  const restored = plan.state.customWords[0];
  assert.equal(restored.type, 'adjective');
  assert.equal(restored.telugu, 'జాగ్రత్తగా');
  assert.deepEqual(restored.realLifeSentences, [context.sentence]);
  assert.deepEqual(restored.examples, ['Be careful with the glass.']);
  assert.equal('usageTip' in restored, false);
  assert.equal(restored.antonymsStatus, 'not-provided');
});

test('backup restore preserves the legacy writing prompt and phrasal-verb progress', () => {
  const source = {
    ...initialState,
    writingPrompt: 'Describe a memorable day.',
    writingPromptSelectedAt: 1735689600000,
    phrasalVerbProgress: { 'give-up': { attempts: 3, correct: 2 } },
  };
  const plan = planRestore(JSON.stringify(source), initialState, new Set<string>());
  assert.equal(plan.ok, true);
  if (!plan.ok) return;
  assert.equal(plan.state.writingPrompt, source.writingPrompt);
  assert.equal(plan.state.writingPromptSelectedAt, source.writingPromptSelectedAt);
  assert.deepEqual(plan.state.phrasalVerbProgress, source.phrasalVerbProgress);
});

test('legacy saved words gain explicit empty enrichment fields and retain captured reading context', () => {
  const legacy = customWord({
    id: 'custom-legacy', word: 'Legacy', phonetic: '', type: 'word', level: 'Intermediate', category: 'Reading',
    meaning: 'A retained meaning.', detail: '', telugu: '', synonyms: [], antonyms: [], examples: [], note: '', context,
  }, 'customWords[0]');
  assert.equal(legacy.type, '');
  assert.deepEqual(legacy.realLifeSentences, [context.sentence]);
  assert.equal('usageTip' in legacy, false);
  assert.equal(legacy.antonymsStatus, 'not-provided');
  assert.equal(legacy.meaning, 'A retained meaning.');
});

test('PDF detection tolerates a short preamble but not an unrelated file', () => {
  assert.equal(isPdfBytes(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31])), true);
  assert.equal(isPdfBytes(new Uint8Array([0xef, 0xbb, 0xbf, 0x25, 0x50, 0x44, 0x46, 0x2d])), true);
  assert.equal(isPdfBytes(new Uint8Array([1, 2, 3, 4, 5, 6])), false);
});

test('recoverable legacy Bookshelf metadata infers format from the linked file media type', () => {
  const recovered = normalizeBookRecord({ id: 'legacy-1', title: 'Legacy title' }, 'application/epub+zip');
  assert.ok(recovered);
  assert.equal(recovered.format, 'epub');
  assert.equal(recovered.title, 'Legacy title');
  assert.equal(recovered.fileName, 'Legacy title.epub');
  const missingTitle = normalizeBookRecord({ id: 'legacy-2', title: 42 }, 'application/pdf');
  assert.equal(missingTitle?.format, 'pdf');
  assert.equal(missingTitle?.title, 'Recovered PDF book');
  assert.ok(missingTitle?.warnings.includes('The original title was unavailable; a recovery title is shown.'));
});


test('built-in vocabulary edits are stored as ID-preserving overrides in app state and backups', () => {
  const base = vocabulary[0];
  const override = completeVocabularyRecord({ ...base, meaning: 'A learner-updated meaning.' });
  const current = { ...initialState, savedWords: [base.id], reviews: { [base.id]: { dueAt: 123, intervalDays: 2, repetitions: 1, lapses: 0 } } };
  const plan = planRestore(JSON.stringify({ ...current, wordOverrides: [override] }), current, new Set(vocabulary.map(word => word.id)));
  assert.equal(plan.ok, true);
  if (!plan.ok) return;
  assert.equal(plan.state.wordOverrides.length, 1);
  assert.equal(plan.state.wordOverrides[0].id, base.id);
  assert.equal(plan.state.wordOverrides[0].meaning, 'A learner-updated meaning.');
  assert.deepEqual(plan.state.savedWords, [base.id]);
  assert.deepEqual(plan.state.reviews[base.id], current.reviews[base.id]);
  const startup = readStoredState({ ...current, wordOverrides: [override] }, initialState, new Set(vocabulary.map(word => word.id)));
  assert.equal(startup.state.wordOverrides[0].meaning, 'A learner-updated meaning.');
});


test('startup state rejects an override ID that is not a bundled vocabulary record', () => {
  const base = vocabulary[0];
  const invalid = { ...base, id: 'custom-not-a-built-in' };
  const loaded = readStoredState({ wordOverrides: [invalid] }, initialState, new Set(vocabulary.map(word => word.id)));
  assert.deepEqual(loaded.state.wordOverrides, []);
  assert.ok(loaded.problems.some(problem => /not a built-in vocabulary ID/i.test(problem)));
});
