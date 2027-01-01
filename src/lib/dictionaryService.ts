// Shared dictionary lookup service. Used by the Dictionary page, related-word
// lookups, and reading selections, so every entry point gets the same data shape.
//
// Sources (both free, no API key, no paid tier):
// - Free Dictionary API (dictionaryapi.dev): data from Wiktionary, CC BY-SA. Each
//   response names its licence, and that licence is kept with the entry.
// - Wiktionary REST definition endpoint (en section only): CC BY-SA 4.0.
// Both are optional. A failed source never blocks the other one, and an entry is
// shown only when at least one source returned real definitions.
//
// Caching: successful lookups are kept in memory and in one localStorage key
// (30-day expiry, at most 200 words). Failures and empty results are never cached.

import type { WordSense } from '../data/content';

export type DictionarySource = { name: string; url: string; license: string; licenseUrl: string };

export type DictionaryEntry = {
  word: string;
  phonetic: string;
  audioUrl: string;
  partsOfSpeech: string[];
  senses: WordSense[];
  synonyms: string[];
  antonyms: string[];
  examples: string[];
  sources: DictionarySource[];
};

export type LookupResult =
  | { status: 'found'; entry: DictionaryEntry; fromCache: boolean }
  | { status: 'not-found'; word: string; message: string }
  | { status: 'unavailable'; word: string; message: string }
  | { status: 'invalid'; message: string };

export const DICTIONARY_CACHE_KEY = 'lexiflow-dictionary-cache-v1';
export const DICTIONARY_ATTRIBUTION = 'Definitions come from Wiktionary (CC BY-SA) through the sources listed below.';

const REQUEST_TIMEOUT_MS = 8000;
const FREE_DICTIONARY_URL = 'https://api.dictionaryapi.dev/api/v2/entries/en/';
const WIKTIONARY_DEFINITION_URL = 'https://en.wiktionary.org/api/rest_v1/page/definition/';
const WIKTIONARY_API_URL = 'https://en.wiktionary.org/w/api.php';
const WIKTIONARY_LICENSE = { license: 'CC BY-SA 4.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/' };
const CACHE_LIMIT = 200;
const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_SENSES = 10;
const MAX_LIST = 10;
const MAX_EXAMPLES = 5;
const MAX_DEFINITION = 400;
const MAX_EXAMPLE = 200;
const WORD_PATTERN = /^[a-z][a-z'-]*$/;

// ---------------------------------------------------------------------------
// Input normalisation
// ---------------------------------------------------------------------------

/** Lower-case, trimmed, straight apostrophe. Returns null when the text is not a single English word. */
export function normalizeWord(raw: string): string | null {
  const word = raw.trim().replace(/\u2019/g, "'").toLowerCase();
  if (!word || word.length > 60 || !WORD_PATTERN.test(word)) return null;
  return word;
}

/** Normalises an idiom or phrasal verb for a phrase-level dictionary query. */
export function normalizePhrase(raw: string): string | null {
  const phrase = raw.trim().replace(/\u2019/g, "'").replace(/\s+/g, ' ').toLowerCase();
  if (!phrase || phrase.length > 80 || !/^[a-z][a-z' -]*[a-z]$/.test(phrase) || / {2,}/.test(phrase)) return null;
  return phrase;
}

/** Suggestion prefixes are shorter than full words, so they are checked separately. */
function normalizePrefix(raw: string): string | null {
  const prefix = raw.trim().replace(/\u2019/g, "'").toLowerCase();
  if (prefix.length < 2 || prefix.length > 40 || !WORD_PATTERN.test(prefix)) return null;
  return prefix;
}

// ---------------------------------------------------------------------------
// Response parsing (pure; tested with fixtures)
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/** Removes HTML tags and decodes common entities. Wiktionary text arrives as HTML. */
export function stripHtml(value: string): string {
  return value
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function textOf(value: unknown, max: number): string {
  return typeof value === 'string' ? stripHtml(value).slice(0, max).trim() : '';
}

function listOf(value: unknown, max = MAX_LIST): string[] {
  if (!Array.isArray(value)) return [];
  return value.map(item => textOf(item, 40)).filter(Boolean).slice(0, max);
}

function httpsUrl(value: unknown): string {
  if (typeof value !== 'string' || !value.startsWith('https://')) return '';
  try {
    return new URL(value).protocol === 'https:' ? value : '';
  } catch {
    return '';
  }
}

function wiktionaryPage(word: string): string {
  return `https://en.wiktionary.org/wiki/${encodeURIComponent(word)}`;
}

/**
 * Builds one normalised entry. Duplicates are removed, lists are capped, and
 * synonyms or antonyms that repeat the headword are dropped. Returns null when
 * there is no real definition, so an empty result is never shown as a success.
 */
function buildEntry(parts: {
  word: string;
  phonetic: string;
  audioUrl: string;
  partsOfSpeech: string[];
  senses: WordSense[];
  synonyms: string[];
  antonyms: string[];
  examples: string[];
  sources: DictionarySource[];
}): DictionaryEntry | null {
  const seen = new Set<string>();
  const senses: WordSense[] = [];
  for (const sense of parts.senses) {
    const key = sense.definition.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    senses.push(sense);
    if (senses.length === MAX_SENSES) break;
  }
  if (senses.length === 0) return null;

  const headword = parts.word.toLowerCase();
  const unique = (items: string[]) => [...new Set(items.filter(item => item.toLowerCase() !== headword))].slice(0, MAX_LIST);
  const partsOfSpeech = unique([...parts.partsOfSpeech, ...senses.map(sense => sense.partOfSpeech)]).slice(0, 6);
  const examples = [...new Set([...parts.examples, ...senses.flatMap(sense => (sense.example ? [sense.example] : []))])].slice(0, MAX_EXAMPLES);
  const sourceKeys = new Set<string>();
  const sources = parts.sources.filter(source => {
    if (sourceKeys.has(source.name)) return false;
    sourceKeys.add(source.name);
    return true;
  });
  return {
    word: parts.word,
    phonetic: parts.phonetic,
    audioUrl: parts.audioUrl,
    partsOfSpeech,
    senses,
    synonyms: unique(parts.synonyms),
    antonyms: unique(parts.antonyms),
    examples,
    sources,
  };
}

/**
 * Parses a Free Dictionary API response. `null` means the source has no entry for the
 * word (a 404 or the "No Definitions Found" body). Throws when the shape is not usable.
 */
export function parseFreeDictionary(json: unknown, word: string): DictionaryEntry | null {
  if (json === null) return null;
  if (!Array.isArray(json)) throw new Error('unexpected response shape');
  const senses: WordSense[] = [];
  const synonyms: string[] = [];
  const antonyms: string[] = [];
  const examples: string[] = [];
  const partsOfSpeech: string[] = [];
  let phonetic = '';
  let audioUrl = '';
  const sources: DictionarySource[] = [];

  for (const item of json) {
    if (!isRecord(item)) continue;
    const phonetics = Array.isArray(item.phonetics) ? item.phonetics.filter(isRecord) : [];
    phonetic ||= textOf(item.phonetic, 40) || phonetics.map(p => textOf(p.text, 40)).find(Boolean) || '';
    audioUrl ||= phonetics.map(p => httpsUrl(p.audio)).find(Boolean) || '';
    const license = isRecord(item.license) ? item.license : {};
    const sourceUrl = Array.isArray(item.sourceUrls) ? httpsUrl(item.sourceUrls[0]) : '';
    if (sources.length === 0) {
      sources.push({
        name: 'Free Dictionary API',
        url: sourceUrl || wiktionaryPage(word),
        license: textOf(license.name, 60),
        licenseUrl: httpsUrl(license.url),
      });
    }
    const meanings = Array.isArray(item.meanings) ? item.meanings.filter(isRecord) : [];
    for (const meaning of meanings) {
      const partOfSpeech = textOf(meaning.partOfSpeech, 30).toLowerCase();
      if (partOfSpeech) partsOfSpeech.push(partOfSpeech);
      synonyms.push(...listOf(meaning.synonyms));
      antonyms.push(...listOf(meaning.antonyms));
      const definitions = Array.isArray(meaning.definitions) ? meaning.definitions.filter(isRecord) : [];
      for (const definition of definitions) {
        const text = textOf(definition.definition, MAX_DEFINITION);
        if (!text) continue;
        const example = textOf(definition.example, MAX_EXAMPLE);
        senses.push(example ? { partOfSpeech: partOfSpeech || 'word', definition: text, example } : { partOfSpeech: partOfSpeech || 'word', definition: text });
        if (example) examples.push(example);
        synonyms.push(...listOf(definition.synonyms));
        antonyms.push(...listOf(definition.antonyms));
      }
    }
  }

  return buildEntry({ word, phonetic, audioUrl, partsOfSpeech, senses, synonyms, antonyms, examples, sources });
}

/**
 * Parses the Wiktionary definition response. The top-level keys are language codes,
 * so only the `en` list is read. `null` means no English section.
 */
export function parseWiktionary(json: unknown, word: string): DictionaryEntry | null {
  if (json === null) return null;
  if (!isRecord(json)) throw new Error('unexpected response shape');
  if (!Array.isArray(json.en)) return null;
  const senses: WordSense[] = [];
  const examples: string[] = [];
  const partsOfSpeech: string[] = [];
  for (const block of json.en) {
    if (!isRecord(block)) continue;
    const partOfSpeech = textOf(block.partOfSpeech, 30).toLowerCase() || 'word';
    partsOfSpeech.push(partOfSpeech);
    const definitions = Array.isArray(block.definitions) ? block.definitions.filter(isRecord) : [];
    for (const definition of definitions) {
      const text = textOf(definition.definition, MAX_DEFINITION);
      if (!text) continue;
      const example = Array.isArray(definition.examples) ? textOf(definition.examples[0], MAX_EXAMPLE) : '';
      senses.push(example ? { partOfSpeech, definition: text, example } : { partOfSpeech, definition: text });
      if (example) examples.push(example);
    }
  }
  return buildEntry({
    word,
    phonetic: '',
    audioUrl: '',
    partsOfSpeech,
    senses,
    synonyms: [],
    antonyms: [],
    examples,
    sources: [{ name: 'Wiktionary', url: wiktionaryPage(word), ...WIKTIONARY_LICENSE }],
  });
}

/** Combines results from both sources. Earlier values win for single fields. */
export function mergeEntries(primary: DictionaryEntry, secondary: DictionaryEntry): DictionaryEntry {
  return buildEntry({
    word: primary.word,
    phonetic: primary.phonetic || secondary.phonetic,
    audioUrl: primary.audioUrl || secondary.audioUrl,
    partsOfSpeech: [...primary.partsOfSpeech, ...secondary.partsOfSpeech],
    senses: [...primary.senses, ...secondary.senses],
    synonyms: [...primary.synonyms, ...secondary.synonyms],
    antonyms: [...primary.antonyms, ...secondary.antonyms],
    examples: [...primary.examples, ...secondary.examples],
    sources: [...primary.sources, ...secondary.sources],
  }) ?? primary;
}

/** Checks a value read back from localStorage. Anything malformed is ignored. */
export function readEntry(value: unknown): DictionaryEntry | null {
  if (!isRecord(value) || typeof value.word !== 'string') return null;
  const strings = (items: unknown) => (Array.isArray(items) ? items.filter((item): item is string => typeof item === 'string') : []);
  const senses = Array.isArray(value.senses)
    ? value.senses.flatMap((sense): WordSense[] => {
        if (!isRecord(sense) || typeof sense.partOfSpeech !== 'string' || typeof sense.definition !== 'string') return [];
        return [typeof sense.example === 'string' ? { partOfSpeech: sense.partOfSpeech, definition: sense.definition, example: sense.example } : { partOfSpeech: sense.partOfSpeech, definition: sense.definition }];
      })
    : [];
  const sources = Array.isArray(value.sources)
    ? value.sources.flatMap((source): DictionarySource[] => {
        if (!isRecord(source) || typeof source.name !== 'string') return [];
        return [{
          name: source.name,
          url: typeof source.url === 'string' ? source.url : '',
          license: typeof source.license === 'string' ? source.license : '',
          licenseUrl: typeof source.licenseUrl === 'string' ? source.licenseUrl : '',
        }];
      })
    : [];
  return buildEntry({
    word: value.word,
    phonetic: typeof value.phonetic === 'string' ? value.phonetic : '',
    audioUrl: typeof value.audioUrl === 'string' ? value.audioUrl : '',
    partsOfSpeech: strings(value.partsOfSpeech),
    senses,
    synonyms: strings(value.synonyms),
    antonyms: strings(value.antonyms),
    examples: strings(value.examples),
    sources,
  });
}

// ---------------------------------------------------------------------------
// Network with timeout
// ---------------------------------------------------------------------------

/** Returns null for a 404 (no entry). Other HTTP errors and bad JSON throw. */
async function getJson(url: string): Promise<unknown> {
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } finally {
    globalThis.clearTimeout(timer);
  }
}

function describeFailure(error: unknown): string {
  if (error instanceof DOMException && error.name === 'AbortError') return 'The dictionary took too long to respond. Check your connection and try again.';
  if (error instanceof Error && error.message === 'HTTP 429') return 'The dictionary service is busy. Please wait a moment and try again.';
  if (error instanceof SyntaxError || (error instanceof Error && error.message === 'unexpected response shape')) return 'The dictionary returned a response LexiFlow could not read.';
  return 'The dictionary could not be reached. You can still save the word and look it up later.';
}

// ---------------------------------------------------------------------------
// Cache (memory first, then one localStorage key)
// ---------------------------------------------------------------------------

type CachedEntry = { savedAt: number; entry: DictionaryEntry };
const memoryCache = new Map<string, CachedEntry>();
let persistedLoaded = false;

function storageOrNull(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function readPersisted(): Record<string, CachedEntry> {
  const storage = storageOrNull();
  if (!storage) return {};
  try {
    const raw = storage.getItem(DICTIONARY_CACHE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    if (!isRecord(parsed)) return {};
    const result: Record<string, CachedEntry> = {};
    for (const [word, value] of Object.entries(parsed)) {
      if (!isRecord(value) || typeof value.savedAt !== 'number') continue;
      const entry = readEntry(value.entry);
      if (entry) result[word] = { savedAt: value.savedAt, entry };
    }
    return result;
  } catch {
    return {};
  }
}

function loadPersistedOnce() {
  if (persistedLoaded) return;
  persistedLoaded = true;
  const now = Date.now();
  for (const [word, cached] of Object.entries(readPersisted())) {
    if (now - cached.savedAt < CACHE_TTL_MS && !memoryCache.has(word)) memoryCache.set(word, cached);
  }
}

function readCache(word: string): DictionaryEntry | null {
  loadPersistedOnce();
  const cached = memoryCache.get(word);
  if (!cached) return null;
  if (Date.now() - cached.savedAt >= CACHE_TTL_MS) {
    memoryCache.delete(word);
    return null;
  }
  return cached.entry;
}

function writeCache(word: string, entry: DictionaryEntry) {
  loadPersistedOnce();
  memoryCache.set(word, { savedAt: Date.now(), entry });
  // Keep the most recent entries only, so the stored data stays small.
  const kept = [...memoryCache.entries()]
    .sort((a, b) => b[1].savedAt - a[1].savedAt)
    .slice(0, CACHE_LIMIT);
  memoryCache.clear();
  kept.forEach(([key, value]) => memoryCache.set(key, value));
  const storage = storageOrNull();
  if (!storage) return;
  try {
    storage.setItem(DICTIONARY_CACHE_KEY, JSON.stringify(Object.fromEntries(kept)));
  } catch {
    // A full or unavailable storage must not break lookups; the memory cache still works.
  }
}

/** Test and maintenance hook: clears the in-memory cache and forgets the persisted copy. */
export function clearDictionaryCache() {
  memoryCache.clear();
  persistedLoaded = false;
}

// ---------------------------------------------------------------------------
// Lookup
// ---------------------------------------------------------------------------

const inFlight = new Map<string, Promise<LookupResult>>();

/**
 * Looks up one word. Repeated and concurrent requests for the same word share one
 * network call. Only successful entries are cached.
 */
export function lookupWord(raw: string): Promise<LookupResult> {
  const word = normalizeWord(raw);
  if (!word) {
    return Promise.resolve({ status: 'invalid', message: 'Enter a valid English word using letters, apostrophes, or hyphens.' });
  }
  const cached = readCache(word);
  if (cached) return Promise.resolve({ status: 'found', entry: cached, fromCache: true });
  const pending = inFlight.get(word);
  if (pending) return pending;
  const request = fetchFromSources(word).finally(() => inFlight.delete(word));
  inFlight.set(word, request);
  return request;
}

/** Phrase-aware lookup for idioms and phrasal verbs; ordinary word lookup remains strict. */
export function lookupPhrase(raw: string): Promise<LookupResult> {
  const phrase = normalizePhrase(raw);
  if (!phrase) return Promise.resolve({ status: 'invalid', message: 'Enter an English phrase using letters, spaces, apostrophes, or hyphens.' });
  const cached = readCache(phrase);
  if (cached) return Promise.resolve({ status: 'found', entry: cached, fromCache: true });
  const pending = inFlight.get(phrase);
  if (pending) return pending;
  const request = fetchFromSources(phrase).finally(() => inFlight.delete(phrase));
  inFlight.set(phrase, request);
  return request;
}

async function fetchFromSources(word: string): Promise<LookupResult> {
  const encoded = encodeURIComponent(word);
  const settled = await Promise.allSettled([
    getJson(`${FREE_DICTIONARY_URL}${encoded}`).then(json => parseFreeDictionary(json, word)),
    getJson(`${WIKTIONARY_DEFINITION_URL}${encoded}`).then(json => parseWiktionary(json, word)),
  ]);

  const entries: DictionaryEntry[] = [];
  const failures: unknown[] = [];
  for (const result of settled) {
    if (result.status === 'rejected') failures.push(result.reason);
    else if (result.value) entries.push(result.value);
  }

  if (entries.length > 0) {
    const entry = entries.reduce((combined, next) => mergeEntries(combined, next));
    writeCache(word, entry);
    return { status: 'found', entry, fromCache: false };
  }
  // A source that failed might still have had the word, so "not found" is only
  // reported when every source answered.
  if (failures.length > 0) {
    return { status: 'unavailable', word, message: describeFailure(failures[0]) };
  }
  return { status: 'not-found', word, message: `No dictionary definitions were found for “${word}”. Check the spelling or try another word.` };
}

// ---------------------------------------------------------------------------
// Suggestions
// ---------------------------------------------------------------------------

/**
 * Prefix suggestions from a local word list (built-in, custom, and reading words).
 * Case-insensitive. Exact matches come first, then shorter words, then alphabetical.
 */
export function suggestFromWords(query: string, words: readonly string[], limit = 8): string[] {
  const prefix = query.trim().toLowerCase();
  if (!prefix) return [];
  const matches = [...new Set(words.map(word => word.trim()).filter(word => word.toLowerCase().startsWith(prefix)))];
  matches.sort((a, b) => {
    const exactA = a.toLowerCase() === prefix ? 0 : 1;
    const exactB = b.toLowerCase() === prefix ? 0 : 1;
    return exactA - exactB || a.length - b.length || a.localeCompare(b);
  });
  return matches.slice(0, limit);
}

/** A word offered by the local suggestion list, and why it is offered. */
export type WordSuggestion = {
  word: string;
  /** prefix: starts with the typed text. partial: contains it. related: a synonym or antonym of a saved word. */
  kind: 'prefix' | 'partial' | 'related';
  relation?: 'Synonym' | 'Antonym';
  /** For related words, the saved word they belong to. */
  via?: string;
};

/** A synonym or antonym taken from a word the learner already has. */
export type RelatedWordEntry = { word: string; relation: 'Synonym' | 'Antonym'; via: string };

/**
 * Local suggestions for the dictionary search box. Purely local: no network call, and nothing is saved.
 * Order: prefix matches, then partial matches (query of 3+ letters), then related words.
 * Duplicates are removed case-insensitively, and the first reason a word appears wins.
 */
export function suggestWords(
  query: string,
  words: readonly string[],
  related: readonly RelatedWordEntry[] = [],
  limit = 8,
): WordSuggestion[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const out: WordSuggestion[] = [];
  const seen = new Set<string>();
  const add = (item: WordSuggestion) => {
    const key = item.word.trim().toLowerCase();
    if (!key || seen.has(key) || out.length >= limit) return;
    seen.add(key);
    out.push({ ...item, word: item.word.trim() });
  };
  // Case-insensitive de-duplication happens before the limit, so 'big' and 'Big' use one slot.
  const byKey = new Map<string, string>();
  for (const word of words) {
    const trimmed = word.trim();
    if (trimmed && !byKey.has(trimmed.toLowerCase())) byKey.set(trimmed.toLowerCase(), trimmed);
  }
  const unique = [...byKey.values()];
  for (const word of suggestFromWords(needle, unique, limit)) add({ word, kind: 'prefix' });
  if (needle.length >= 3) {
    const partial = unique
      .filter(word => word.toLowerCase().includes(needle) && !word.toLowerCase().startsWith(needle))
      .sort((a, b) => a.length - b.length || a.localeCompare(b));
    for (const word of partial) add({ word, kind: 'partial' });
  }
  const matchesRelated = (word: string) => {
    const lower = word.toLowerCase();
    return lower.startsWith(needle) || (needle.length >= 3 && lower.includes(needle));
  };
  for (const item of related) {
    if (matchesRelated(item.word)) add({ word: item.word, kind: 'related', relation: item.relation, via: item.via });
  }
  return out;
}

const suggestionCache = new Map<string, string[]>();

/**
 * Wiktionary's prefix search (OpenSearch), used when the local list has too few matches.
 * Browsers can call it directly (origin=*). Failures return an empty list, because
 * suggestions are optional.
 */
export async function fetchRemoteSuggestions(query: string, signal?: AbortSignal): Promise<string[]> {
  const prefix = normalizePrefix(query);
  if (!prefix) return [];
  const cached = suggestionCache.get(prefix);
  if (cached) return cached;
  const params = new URLSearchParams({ action: 'opensearch', search: prefix, limit: '8', namespace: '0', format: 'json', origin: '*' });
  try {
    const response = await fetch(`${WIKTIONARY_API_URL}?${params.toString()}`, { signal, headers: { Accept: 'application/json' } });
    if (!response.ok) return [];
    const json: unknown = await response.json();
    const titles = Array.isArray(json) && Array.isArray(json[1]) ? json[1] : [];
    const words = titles
      .filter((title): title is string => typeof title === 'string')
      .map(title => normalizeWord(title))
      .filter((word): word is string => word !== null && word.startsWith(prefix));
    const result = [...new Set(words)].slice(0, 8);
    if (suggestionCache.size > 100) suggestionCache.clear();
    suggestionCache.set(prefix, result);
    return result;
  } catch {
    return [];
  }
}
