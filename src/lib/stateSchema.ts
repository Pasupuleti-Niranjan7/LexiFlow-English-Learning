import { vocabulary as builtInVocabulary, type VocabularyWord, type WordContext, type WordSense, type WordSource } from '../data/content';
import type { AppState, MistakeRecord, QuizRecord, ReviewRecord } from './storage';

// Shared validation rules for AppState. Used by startup loading (lenient: invalid
// fields fall back to defaults and are reported) and by backup import (strict:
// the whole backup is rejected on the first invalid value).

export class SchemaError extends Error {}

export const STATE_KEYS: readonly (keyof AppState)[] = [
  'savedWords', 'learnedWords', 'completedLessons', 'reviews', 'mistakes', 'quizHistory',
  'dailyGoal', 'dailyCompleted', 'lastActiveDay', 'streak', 'theme', 'displayName', 'level',
  'activityByDate', 'writingDraft', 'customWords', 'wordOverrides', 'hiddenWordIds', 'writingPrompt', 'writingPromptSelectedAt', 'phrasalVerbProgress',
];

export function isKnownStateKey(key: string): boolean {
  return STATE_KEYS.some(known => known === key);
}

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;
const LEVELS = ['Beginner', 'Intermediate', 'Advanced'] as const;
const BUILT_IN_WORD_IDS = new Set(builtInVocabulary.map(word => word.id));

export function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function isLevel(value: string): value is VocabularyWord['level'] {
  return LEVELS.some(allowed => allowed === value);
}

function reject(path: string, expected: string): never {
  throw new SchemaError(`"${path}" must be ${expected}`);
}

function asRecord(value: unknown, path: string): Record<string, unknown> {
  if (!isRecord(value)) reject(path, 'an object');
  return value;
}

function asString(value: unknown, path: string): string {
  if (typeof value !== 'string') reject(path, 'text');
  return value;
}

function asNonEmptyString(value: unknown, path: string): string {
  const text = asString(value, path);
  if (text.trim() === '') reject(path, 'text that is not empty');
  return text;
}

function asNumber(value: unknown, path: string, min?: number, max?: number, integer = false): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) reject(path, 'a number');
  if (integer && !Number.isInteger(value)) reject(path, 'a whole number');
  if (min !== undefined && value < min) reject(path, `at least ${min}`);
  if (max !== undefined && value > max) reject(path, `at most ${max}`);
  return value;
}

function asArray<T>(value: unknown, path: string, item: (value: unknown, path: string) => T): T[] {
  if (!Array.isArray(value)) reject(path, 'a list');
  return value.map((entry, index) => item(entry, `${path}[${index}]`));
}

function asStringArray(value: unknown, path: string): string[] {
  return asArray(value, path, asString);
}

function asRecordOf<T>(
  value: unknown,
  path: string,
  item: (value: unknown, path: string) => T,
  keyPattern?: RegExp,
): Record<string, T> {
  const entries = Object.entries(asRecord(value, path));
  return Object.fromEntries(entries.map(([key, entry]) => {
    if (keyPattern && !keyPattern.test(key)) throw new SchemaError(`"${path}" has an invalid date key "${key}"`);
    return [key, item(entry, `${path}.${key}`)];
  }));
}

function optionalString(record: Record<string, unknown>, key: string, path: string, fallback: string): string {
  return record[key] === undefined ? fallback : asString(record[key], `${path}.${key}`);
}

function optionalStringArray(record: Record<string, unknown>, key: string, path: string): string[] {
  return record[key] === undefined ? [] : asStringArray(record[key], `${path}.${key}`);
}

function review(value: unknown, path: string): ReviewRecord {
  const record = asRecord(value, path);
  return {
    dueAt: asNumber(record.dueAt, `${path}.dueAt`, 0),
    intervalDays: asNumber(record.intervalDays, `${path}.intervalDays`, 0),
    repetitions: asNumber(record.repetitions, `${path}.repetitions`, 0, undefined, true),
    lapses: asNumber(record.lapses, `${path}.lapses`, 0, undefined, true),
  };
}

function mistake(value: unknown, path: string): MistakeRecord {
  const record = asRecord(value, path);
  return {
    questionId: asString(record.questionId, `${path}.questionId`),
    selected: asNumber(record.selected, `${path}.selected`, 0, undefined, true),
    correct: asNumber(record.correct, `${path}.correct`, 0, undefined, true),
    date: asString(record.date, `${path}.date`),
    prompt: asString(record.prompt, `${path}.prompt`),
    explanation: asString(record.explanation, `${path}.explanation`),
  };
}

function quizRecord(value: unknown, path: string): QuizRecord {
  const record = asRecord(value, path);
  return {
    date: asString(record.date, `${path}.date`),
    score: asNumber(record.score, `${path}.score`, 0, undefined, true),
    total: asNumber(record.total, `${path}.total`, 0, undefined, true),
    percentage: asNumber(record.percentage, `${path}.percentage`, 0, 100),
    mode: asString(record.mode, `${path}.mode`),
  };
}

export function customWord(value: unknown, path: string): VocabularyWord {
  const record = asRecord(value, path);
  const level = asString(record.level, `${path}.level`);
  if (!isLevel(level)) reject(`${path}.level`, 'Beginner, Intermediate, or Advanced');
  const type = optionalString(record, 'type', path, '');
  const context = lenientContext(record.context);
  const synonyms = optionalStringArray(record, 'synonyms', path);
  const antonyms = optionalStringArray(record, 'antonyms', path);
  const realLifeSentences = record.realLifeSentences === undefined
    ? (context?.sentence ? [context.sentence] : [])
    : optionalStringArray(record, 'realLifeSentences', path);
  return {
    id: asNonEmptyString(record.id, `${path}.id`),
    word: asNonEmptyString(record.word, `${path}.word`),
    phonetic: optionalString(record, 'phonetic', path, ''),
    type: type.trim().toLowerCase() === 'word' ? '' : type,
    level,
    category: optionalString(record, 'category', path, ''),
    meaning: asString(record.meaning, `${path}.meaning`),
    detail: optionalString(record, 'detail', path, ''),
    telugu: optionalString(record, 'telugu', path, ''),
    synonyms,
    antonyms,
    examples: optionalStringArray(record, 'examples', path),
    note: optionalString(record, 'note', path, ''),
    realLifeSentences,
    synonymsStatus: record.synonymsStatus === 'available' || record.synonymsStatus === 'not-listed' || record.synonymsStatus === 'no-established-synonym' || record.synonymsStatus === 'not-provided'
      ? record.synonymsStatus : (record.synonymsStatus === undefined ? (synonyms.length ? 'available' : 'not-provided') : undefined),
    antonymsStatus: record.antonymsStatus === 'available' || record.antonymsStatus === 'not-listed' || record.antonymsStatus === 'no-established-antonym' || record.antonymsStatus === 'not-provided'
      ? record.antonymsStatus : (record.antonymsStatus === undefined ? (antonyms.length ? 'available' : 'not-provided') : undefined),
    ...(record.related === undefined ? {} : { related: asString(record.related, `${path}.related`) }),
    ...enrichmentFields(record),
  };
}

function phrasalProgress(value: unknown, path: string): AppState['phrasalVerbProgress'][string] {
  const record = asRecord(value, path);
  const attempts = asNumber(record.attempts, `${path}.attempts`, 0, undefined, true);
  const correct = asNumber(record.correct, `${path}.correct`, 0, attempts, true);
  return { attempts, correct };
}

// Enrichment fields are optional and lenient: an unusable value is dropped instead of
// rejecting the whole word or backup, so older and newer entries both stay loadable.
function lenientText(value: unknown, max: number): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim().slice(0, max) : undefined;
}

function lenientSenses(value: unknown): WordSense[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const senses: WordSense[] = [];
  for (const item of value.slice(0, 10)) {
    if (!isRecord(item)) continue;
    const definition = lenientText(item.definition, 400);
    if (!definition) continue;
    const partOfSpeech = lenientText(item.partOfSpeech, 30) ?? 'word';
    const example = lenientText(item.example, 200);
    senses.push(example ? { partOfSpeech, definition, example } : { partOfSpeech, definition });
  }
  return senses.length ? senses : undefined;
}

function lenientAudio(value: unknown): string | undefined {
  const text = lenientText(value, 500);
  if (!text) return undefined;
  try {
    return new URL(text).protocol === 'https:' ? text : undefined;
  } catch {
    return undefined;
  }
}

function lenientContext(value: unknown): WordContext | undefined {
  if (!isRecord(value)) return undefined;
  const title = lenientText(value.title, 120);
  if (!title) return undefined;
  const context: WordContext = { title, sentence: lenientText(value.sentence, 400) ?? '', location: lenientText(value.location, 80) ?? '' };
  // Optional Bookshelf fields. Each is kept only when it has the right type, so nothing is trusted blindly.
  if (value.source === 'bookshelf' || value.source === 'reading') context.source = value.source;
  const bookId = lenientText(value.bookId, 80);
  if (bookId) context.bookId = bookId;
  const chapterId = lenientText(value.chapterId, 300);
  if (chapterId) context.chapterId = chapterId;
  const chapterTitle = lenientText(value.chapterTitle, 160);
  if (chapterTitle) context.chapterTitle = chapterTitle;
  if (typeof value.paragraph === 'number' && Number.isInteger(value.paragraph) && value.paragraph >= 1 && value.paragraph <= 100000) {
    context.paragraph = value.paragraph;
  }
  return context;
}

function lenientSources(value: unknown): WordSource[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const sources: WordSource[] = [];
  for (const item of value.slice(0, 6)) {
    if (!isRecord(item)) continue;
    const name = lenientText(item.name, 80);
    if (!name) continue;
    sources.push({ name, url: lenientAudio(item.url) ?? '', license: lenientText(item.license, 60) ?? '' });
  }
  return sources.length ? sources : undefined;
}

function enrichmentFields(record: Record<string, unknown>): Partial<VocabularyWord> {
  const fields: Partial<VocabularyWord> = {};
  const audioUrl = lenientAudio(record.audioUrl);
  if (audioUrl) fields.audioUrl = audioUrl;
  const senses = lenientSenses(record.senses);
  if (senses) fields.senses = senses;
  if (record.enrichmentStatus === 'enriched' || record.enrichmentStatus === 'pending') fields.enrichmentStatus = record.enrichmentStatus;
  const addedAt = lenientText(record.addedAt, 40);
  if (addedAt && !Number.isNaN(Date.parse(addedAt))) fields.addedAt = addedAt;
  const sources = lenientSources(record.sources);
  if (sources) fields.sources = sources;
  const context = lenientContext(record.context);
  if (context) fields.context = context;
  return fields;
}

// Strict: any invalid or duplicate entry rejects the whole list.
function strictCustomWords(value: unknown, path: string): VocabularyWord[] {
  const words = asArray(value, path, customWord);
  const seen = new Set<string>();
  words.forEach((word, index) => {
    if (seen.has(word.id)) throw new SchemaError(`"${path}[${index}].id" is duplicated ("${word.id}")`);
    seen.add(word.id);
  });
  return words;
}

// Edited built-in entries keep their original IDs so saved, learned, and review progress still points to them.
function strictWordOverrides(value: unknown, path: string): VocabularyWord[] {
  const words = asArray(value, path, customWord);
  const seen = new Set<string>();
  words.forEach((word, index) => {
    if (!BUILT_IN_WORD_IDS.has(word.id)) throw new SchemaError(`"${path}[${index}].id" is not a built-in vocabulary ID`);
    if (seen.has(word.id)) throw new SchemaError(`"${path}[${index}].id" is duplicated ("${word.id}")`);
    seen.add(word.id);
  });
  return words;
}

// One validator per AppState field, typed so a missing or mistyped field is a compile error.
export const FIELD_VALIDATORS: { [K in keyof AppState]: (value: unknown, path: string) => AppState[K] } = {
  savedWords: asStringArray,
  learnedWords: asStringArray,
  completedLessons: asStringArray,
  reviews: (value, path) => asRecordOf(value, path, review),
  mistakes: (value, path) => asArray(value, path, mistake),
  quizHistory: (value, path) => asArray(value, path, quizRecord),
  dailyGoal: (value, path) => asNumber(value, path, 5, 100, true),
  dailyCompleted: (value, path) => asNumber(value, path, 0, undefined, true),
  lastActiveDay: (value, path) => {
    const text = asString(value, path);
    if (text !== '' && !DATE_KEY.test(text)) reject(path, 'a date in YYYY-MM-DD form or empty');
    return text;
  },
  streak: (value, path) => asNumber(value, path, 0, undefined, true),
  theme: (value, path) => {
    if (value !== 'dark' && value !== 'light') reject(path, '"dark" or "light"');
    return value;
  },
  displayName: (value, path) => asString(value, path).trim() || 'Learner',
  level: (value, path) => asNonEmptyString(value, path).trim(),
  activityByDate: (value, path) => asRecordOf(value, path, (entry, entryPath) => asNumber(entry, entryPath, 0), DATE_KEY),
  writingDraft: (value, path) => asString(value, path),
  writingPrompt: (value, path) => asString(value, path),
  writingPromptSelectedAt: (value, path) => value === null ? null : asNumber(value, path, 0),
  phrasalVerbProgress: (value, path) => asRecordOf(value, path, phrasalProgress),
  customWords: strictCustomWords,
  wordOverrides: strictWordOverrides,
  hiddenWordIds: asStringArray,
};

/** Reads one field for an import: absent keeps the current value, present must be valid. */
export function readField<K extends keyof AppState>(raw: Record<string, unknown>, current: AppState, key: K): AppState[K] {
  const value = raw[key];
  if (value === undefined) return current[key];
  return FIELD_VALIDATORS[key](value, key);
}

export type StoredStateResult = {
  state: AppState;
  problems: string[];
};

type Item<T> = (value: unknown, path: string) => T;

// Lists and maps are filtered entry by entry, so one bad record does not discard
// the valid progress around it. Invalid entries are reported and left out.
function lenientList<T>(value: unknown, fallback: T[], path: string, item: Item<T>, problems: string[]): T[] {
  if (value === undefined) return fallback;
  if (!Array.isArray(value)) {
    problems.push(`"${path}" must be a list`);
    return fallback;
  }
  const out: T[] = [];
  value.forEach((entry, index) => {
    try {
      out.push(item(entry, `${path}[${index}]`));
    } catch (error) {
      if (error instanceof SchemaError) problems.push(error.message);
      else throw error;
    }
  });
  return out;
}

function lenientRecord<T>(
  value: unknown,
  fallback: Record<string, T>,
  path: string,
  item: Item<T>,
  problems: string[],
  keyPattern?: RegExp,
): Record<string, T> {
  if (value === undefined) return fallback;
  if (!isRecord(value)) {
    problems.push(`"${path}" must be an object`);
    return fallback;
  }
  const out: Record<string, T> = {};
  for (const [key, entry] of Object.entries(value)) {
    try {
      if (keyPattern && !keyPattern.test(key)) throw new SchemaError(`"${path}" has an invalid date key "${key}"`);
      out[key] = item(entry, `${path}.${key}`);
    } catch (error) {
      if (error instanceof SchemaError) problems.push(error.message);
      else throw error;
    }
  }
  return out;
}

/**
 * Lenient validation for data already in storage. Valid entries are kept and
 * invalid ones are dropped and reported. Scalar fields that are invalid fall back
 * to their default. Absent fields use defaults silently, because older versions
 * did not store every field. The original is preserved by the caller first.
 */
export function readStoredState(
  raw: Record<string, unknown>,
  defaults: AppState,
  builtInWordIds: ReadonlySet<string>,
): StoredStateResult {
  const problems: string[] = [];

  const scalar = <K extends ScalarKey>(key: K): AppState[K] => {
    const value = raw[key];
    if (value === undefined) return defaults[key];
    try {
      return FIELD_VALIDATORS[key](value, key);
    } catch (error) {
      if (error instanceof SchemaError) {
        problems.push(error.message);
        return defaults[key];
      }
      throw error;
    }
  };

  const state: AppState = {
    savedWords: lenientList(raw.savedWords, defaults.savedWords, 'savedWords', asString, problems),
    learnedWords: lenientList(raw.learnedWords, defaults.learnedWords, 'learnedWords', asString, problems),
    completedLessons: lenientList(raw.completedLessons, defaults.completedLessons, 'completedLessons', asString, problems),
    reviews: lenientRecord(raw.reviews, defaults.reviews, 'reviews', review, problems),
    mistakes: lenientList(raw.mistakes, defaults.mistakes, 'mistakes', mistake, problems),
    quizHistory: lenientList(raw.quizHistory, defaults.quizHistory, 'quizHistory', quizRecord, problems),
    activityByDate: lenientRecord(raw.activityByDate, defaults.activityByDate, 'activityByDate', (entry, path) => asNumber(entry, path, 0), problems, DATE_KEY),
    customWords: lenientCustomWords(raw.customWords, defaults.customWords, builtInWordIds, problems),
    wordOverrides: lenientWordOverrides(raw.wordOverrides, defaults.wordOverrides, builtInWordIds, problems),
    hiddenWordIds: lenientList(raw.hiddenWordIds, defaults.hiddenWordIds, 'hiddenWordIds', asString, problems),
    dailyGoal: scalar('dailyGoal'),
    dailyCompleted: scalar('dailyCompleted'),
    lastActiveDay: scalar('lastActiveDay'),
    streak: scalar('streak'),
    theme: scalar('theme'),
    displayName: scalar('displayName'),
    level: scalar('level'),
    writingDraft: scalar('writingDraft'),
    writingPrompt: scalar('writingPrompt'),
    writingPromptSelectedAt: scalar('writingPromptSelectedAt'),
    phrasalVerbProgress: lenientRecord(raw.phrasalVerbProgress, defaults.phrasalVerbProgress, 'phrasalVerbProgress', phrasalProgress, problems),
  };
  return { state, problems };
}

type ScalarKey = 'dailyGoal' | 'dailyCompleted' | 'lastActiveDay' | 'streak' | 'theme' | 'displayName' | 'level' | 'writingDraft' | 'writingPrompt' | 'writingPromptSelectedAt';

function lenientWordOverrides(
  value: unknown,
  fallback: VocabularyWord[],
  builtInWordIds: ReadonlySet<string>,
  problems: string[],
): VocabularyWord[] {
  if (value === undefined) return fallback;
  if (!Array.isArray(value)) {
    problems.push('"wordOverrides" must be a list');
    return fallback;
  }
  const seen = new Set<string>();
  const words: VocabularyWord[] = [];
  value.forEach((entry, index) => {
    const path = `wordOverrides[${index}]`;
    let word: VocabularyWord;
    try { word = customWord(entry, path); }
    catch (error) {
      if (error instanceof SchemaError) { problems.push(error.message); return; }
      throw error;
    }
    if (!builtInWordIds.has(word.id)) { problems.push(`"${path}.id" is not a built-in vocabulary ID`); return; }
    if (seen.has(word.id)) { problems.push(`"${path}.id" is duplicated ("${word.id}")`); return; }
    seen.add(word.id);
    words.push(word);
  });
  return words;
}

function lenientCustomWords(
  value: unknown,
  fallback: VocabularyWord[],
  builtInWordIds: ReadonlySet<string>,
  problems: string[],
): VocabularyWord[] {
  if (value === undefined) return fallback;
  if (!Array.isArray(value)) {
    problems.push('"customWords" must be a list');
    return fallback;
  }
  const seen = new Set<string>();
  const words: VocabularyWord[] = [];
  value.forEach((entry, index) => {
    const path = `customWords[${index}]`;
    let word: VocabularyWord;
    try {
      word = customWord(entry, path);
    } catch (error) {
      if (error instanceof SchemaError) {
        problems.push(error.message);
        return;
      }
      throw error;
    }
    if (builtInWordIds.has(word.id)) {
      problems.push(`"${path}.id" clashes with a built-in word`);
      return;
    }
    if (seen.has(word.id)) {
      problems.push(`"${path}.id" is duplicated ("${word.id}")`);
      return;
    }
    seen.add(word.id);
    words.push(word);
  });
  return words;
}
