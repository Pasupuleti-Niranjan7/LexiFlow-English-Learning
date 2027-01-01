// Daily random word suggestion. One suggestion per local day, stored under its own key.
// The suggestion is never saved to My Words by itself: the learner must choose Save.
//
// Only the day, status, and chosen word are stored. Dictionary details come from the
// shared service and its cache, so a refresh does not re-request or re-pick the word.

import { vocabulary, type VocabularyWord } from '../data/content';
import { DAILY_WORD_PREFIX, localDayKey } from './storage';
import type { DictionaryEntry, LookupResult } from './dictionaryService';
import { newWordFromEntry } from './vocabularyEnrichment';
import { fetchRandomWord } from './dictionary';
import { lookupWord } from './dictionaryService';

export type DailyWordStatus = 'suggested' | 'saved' | 'dismissed' | 'unavailable';
export type DailyWordRecord = { day: string; status: DailyWordStatus; word: string | null };

export const DAILY_PICK_ATTEMPTS = 3;
const STATUSES: readonly DailyWordStatus[] = ['suggested', 'saved', 'dismissed', 'unavailable'];

export function dailyWordKey(day: string): string {
  return `${DAILY_WORD_PREFIX}${day}`;
}

export function todayKey(now: Date = new Date()): string {
  return localDayKey(now);
}

function storageOrNull(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/** Reads and checks the stored record. Anything unexpected is treated as "no suggestion yet". */
export function readDailyWord(day: string, storage: Storage | null = storageOrNull()): DailyWordRecord | null {
  try {
    const raw = storage?.getItem(dailyWordKey(day));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const value = parsed as Record<string, unknown>;
    const status = STATUSES.find(item => item === value.status);
    if (value.day !== day || !status) return null;
    if (status === 'unavailable') return { day, status, word: null };
    if (typeof value.word !== 'string' || value.word.trim() === '') return null;
    return { day, status, word: value.word };
  } catch {
    return null;
  }
}

export function writeDailyWord(record: DailyWordRecord, storage: Storage | null = storageOrNull()): boolean {
  if (!storage) return false;
  try {
    storage.setItem(dailyWordKey(record.day), JSON.stringify({ day: record.day, status: record.status, word: record.word }));
    return true;
  } catch {
    return false;
  }
}

/** Removes suggestion records from other days. Only keys with this feature's prefix are touched. */
export function pruneDailyWords(keepDay: string, storage: Storage | null = storageOrNull()): void {
  if (!storage) return;
  try {
    const keep = dailyWordKey(keepDay);
    const stale: string[] = [];
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (key && key.startsWith(DAILY_WORD_PREFIX) && key !== keep) stale.push(key);
    }
    stale.forEach(key => storage.removeItem(key));
  } catch {
    // Pruning is housekeeping only; a failure leaves old records in place.
  }
}

export type PickDependencies = {
  /** Returns a random English word. */
  pick: () => Promise<string>;
  /** Shared dictionary lookup. */
  lookup: (word: string) => Promise<LookupResult>;
};

/**
 * Picks a word with enrichment. A word the dictionary cannot describe is skipped and the
 * next one is tried. When the dictionary is unavailable, picking stops, so the service is
 * not hammered. Returns null when no usable word was found.
 */
function localDictionaryEntry(word: VocabularyWord): DictionaryEntry {
  const partOfSpeech = word.type || 'word';
  const senses = word.senses?.length ? word.senses : [{ partOfSpeech, definition: word.meaning, ...(word.examples[0] ? { example: word.examples[0] } : {}) }];
  return {
    word: word.word.toLowerCase(), phonetic: word.phonetic, audioUrl: word.audioUrl || '',
    partsOfSpeech: [partOfSpeech], senses, synonyms: word.synonyms, antonyms: word.antonyms,
    examples: word.examples, sources: [],
  };
}

export async function chooseDailyWord(deps: PickDependencies, attempts = DAILY_PICK_ATTEMPTS): Promise<DictionaryEntry | null> {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    let word: string;
    try {
      word = await deps.pick();
    } catch {
      // Offline fallback: a curated built-in entry still provides a complete meaning and example.
      const candidates = vocabulary.filter(item => item.meaning.trim());
      return candidates.length ? localDictionaryEntry(candidates[Math.floor(Math.random() * candidates.length)]) : null;
    }
    const result = await deps.lookup(word);
    if (result.status === 'found') return result.entry;
    if (result.status === 'unavailable') {
      const candidates = vocabulary.filter(item => item.meaning.trim() && item.word.toLowerCase() !== word.toLowerCase());
      return candidates.length ? localDictionaryEntry(candidates[Math.floor(Math.random() * candidates.length)]) : null;
    }
  }
  return null;
}

/** The live dependencies: the existing random-word source and the shared dictionary service. */
export const dailyWordDeps: PickDependencies = { pick: fetchRandomWord, lookup: lookupWord };

const inFlight = new Map<string, Promise<DailyWordRecord>>();

/**
 * Returns today's record, creating it when needed.
 * - An existing suggestion, saved, or dismissed record is returned without a new pick.
 * - An unavailable record is retried only when `retry` is set (the learner asked for it).
 * - Concurrent calls for the same day share one pick (React StrictMode runs effects twice).
 */
export function ensureDailyWord(day: string, deps: PickDependencies, options: { retry?: boolean; storage?: Storage | null } = {}): Promise<DailyWordRecord> {
  const storage = options.storage === undefined ? storageOrNull() : options.storage;
  const existing = readDailyWord(day, storage);
  if (existing && (existing.status !== 'unavailable' || !options.retry)) return Promise.resolve(existing);
  const running = inFlight.get(day);
  if (running) return running;
  const job = (async (): Promise<DailyWordRecord> => {
    const entry = await chooseDailyWord(deps);
    const record: DailyWordRecord = entry ? { day, status: 'suggested', word: entry.word } : { day, status: 'unavailable', word: null };
    writeDailyWord(record, storage);
    pruneDailyWords(day, storage);
    return record;
  })().finally(() => inFlight.delete(day));
  inFlight.set(day, job);
  return job;
}

export type DailySaveOutcome = {
  /** The entry to add to My Words, or null when the word is already saved (no duplicate is created). */
  add: VocabularyWord | null;
  record: DailyWordRecord;
  alreadySaved: boolean;
};

/** Decides what Save does. Pure: the caller applies the result. */
export function planDailySave(record: DailyWordRecord, entry: DictionaryEntry, alreadyInLibrary: boolean, takenIds: ReadonlySet<string>): DailySaveOutcome {
  const saved: DailyWordRecord = { ...record, status: 'saved' };
  if (alreadyInLibrary) return { add: null, record: saved, alreadySaved: true };
  const word = newWordFromEntry(entry.word, entry, { category: 'From dictionary', takenIds });
  return { add: word, record: saved, alreadySaved: false };
}

export function dismissDailyWord(record: DailyWordRecord): DailyWordRecord {
  return { ...record, status: 'dismissed' };
}
