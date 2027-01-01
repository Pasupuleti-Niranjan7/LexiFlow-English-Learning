// Turns dictionary results into My Words entries, and merges new details into existing
// entries without overwriting anything the learner wrote. Pure functions only, so they
// can be tested without React or the network.

import type { VocabularyWord, WordContext, WordSense, WordSource } from '../data/content';
import type { DictionaryEntry } from './dictionaryService';

export const MAX_ENRICHED_SENSES = 10;
export const MAX_ENRICHED_EXAMPLES = 5;
const MAX_RELATED = 10;
const PENDING_PHONETIC = 'Pronunciation not added';
export const PLACEHOLDER_PHONETIC = new Set(['', PENDING_PHONETIC, 'Pronunciation unavailable']);
const PLACEHOLDER_PHONETICS = PLACEHOLDER_PHONETIC;
const PLACEHOLDER_TYPES = new Set(['', 'word']);

/**
 * The pronunciation to show for a saved word, or '' when only a placeholder is stored.
 * Every screen that shows a word uses this, so placeholder text never reaches the learner.
 */
export function visiblePhonetic(phonetic: string): string {
  const value = phonetic.trim();
  return PLACEHOLDER_PHONETICS.has(value) ? '' : value;
}

/** The part of speech to show, or '' when only the placeholder 'word' is stored. */
export function visibleType(type: string): string {
  const value = type.trim();
  return PLACEHOLDER_TYPES.has(value) ? '' : value;
}

/** Case-insensitive match against the built-in list and the learner's custom list. */
export function findExistingWord(word: string, builtIn: readonly VocabularyWord[], custom: readonly VocabularyWord[]): { word: VocabularyWord; builtIn: boolean } | null {
  const key = word.trim().toLocaleLowerCase();
  const fromBuiltIn = builtIn.find(item => item.word.trim().toLocaleLowerCase() === key);
  if (fromBuiltIn) return { word: fromBuiltIn, builtIn: true };
  const fromCustom = custom.find(item => item.word.trim().toLocaleLowerCase() === key);
  return fromCustom ? { word: fromCustom, builtIn: false } : null;
}

/** A unique id that does not clash with built-in or existing custom ids. */
export function uniqueWordId(word: string, takenIds: ReadonlySet<string>): string {
  const slug = word.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'word';
  let id = `custom-${slug}`;
  for (let index = 2; takenIds.has(id); index += 1) id = `custom-${slug}-${index}`;
  return id;
}

function displayWord(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

export type NewWordOptions = {
  category: string;
  note?: string;
  related?: string;
  context?: WordContext;
  /** Used when no dictionary entry is available. The word is saved as pending. */
  fallbackMeaning?: string;
  fallbackDetail?: string;
  fallbackTelugu?: string;
  fallbackType?: string;
  fallbackExamples?: string[];
  fallbackRealLifeSentences?: string[];
  takenIds: ReadonlySet<string>;
  now?: Date;
};

/** Creates a My Words entry. With no dictionary entry, it is saved as pending enrichment. */
export function newWordFromEntry(word: string, entry: DictionaryEntry | null, options: NewWordOptions): VocabularyWord {
  const senses = entry ? entry.senses.slice(0, MAX_ENRICHED_SENSES) : [];
  const sources: WordSource[] = entry ? entry.sources.map(source => ({ name: source.name, url: source.url, license: source.license })) : [];
  const result: VocabularyWord = {
    id: uniqueWordId(word, options.takenIds),
    word: displayWord(word),
    phonetic: entry?.phonetic || PENDING_PHONETIC,
    type: entry?.partsOfSpeech.join(' / ') || options.fallbackType?.trim() || '',
    level: 'Intermediate',
    category: options.category,
    meaning: senses[0]?.definition ?? options.fallbackMeaning ?? '',
    detail: senses.length > 1 ? `${senses.length} meanings are listed in this entry.` : (options.fallbackDetail ?? ''),
    telugu: options.fallbackTelugu ?? '',
    synonyms: entry?.synonyms.slice(0, MAX_RELATED) ?? [],
    antonyms: entry?.antonyms.slice(0, MAX_RELATED) ?? [],
    examples: entry?.examples.slice(0, MAX_ENRICHED_EXAMPLES) ?? (options.fallbackExamples ?? []).slice(0, MAX_ENRICHED_EXAMPLES),
    note: options.note ?? '',
    realLifeSentences: (options.fallbackRealLifeSentences ?? [
      ...(options.context?.sentence ? [options.context.sentence] : []),
      ...(!options.context?.sentence ? (entry?.examples ?? []) : []),
    ]).filter(Boolean).slice(0, MAX_ENRICHED_EXAMPLES),
    synonymsStatus: entry ? (entry.synonyms.length ? 'available' : 'not-listed') : 'not-provided',
    antonymsStatus: entry ? (entry.antonyms.length ? 'available' : 'not-listed') : 'not-provided',
    addedAt: (options.now ?? new Date()).toISOString(),
    enrichmentStatus: entry ? 'enriched' : 'pending',
  };
  if (entry?.audioUrl) result.audioUrl = entry.audioUrl;
  if (senses.length) result.senses = senses;
  if (sources.length) result.sources = sources;
  if (options.related) result.related = options.related;
  if (options.context) result.context = options.context;
  return completeVocabularyRecord(result);
}

/**
 * Canonical save shape shared by dictionary, reading, Bookshelf, and manual entry paths.
 * Empty values are explicit: this helper never guesses a translation, relationship, or example.
 */
export function completeVocabularyRecord(word: VocabularyWord): VocabularyWord {
  const cleanList = (items: readonly string[] | undefined): string[] => {
    const seen = new Set<string>();
    return (items ?? []).flatMap(item => {
      const value = typeof item === 'string' ? item.trim().replace(/\s+/g, ' ') : '';
      const key = value.toLocaleLowerCase();
      if (!value || seen.has(key)) return [];
      seen.add(key);
      return [value];
    });
  };
  const type = typeof word.type === 'string' ? word.type.trim() : '';
  // Strip the retired legacy field even when a pre-upgrade object reaches this pipeline.
  const { usageTip: _retiredUsageTip, ...source } = word as VocabularyWord & { usageTip?: unknown };
  return {
    ...source,
    phonetic: typeof word.phonetic === 'string' ? word.phonetic : '',
    type: type.toLowerCase() === 'word' ? '' : type,
    meaning: typeof word.meaning === 'string' ? word.meaning : '',
    telugu: typeof word.telugu === 'string' ? word.telugu : '',
    synonyms: cleanList(word.synonyms),
    antonyms: cleanList(word.antonyms),
    examples: cleanList(word.examples),
    realLifeSentences: cleanList(word.realLifeSentences ?? (word.context?.sentence ? [word.context.sentence] : [])),
    synonymsStatus: word.synonymsStatus ?? (word.synonyms.length ? 'available' : 'not-provided'),
    antonymsStatus: word.antonymsStatus ?? (word.antonyms.length ? 'available' : 'not-provided'),
  };
}

function appendMissing(current: readonly string[], additions: readonly string[], max: number): string[] {
  const seen = new Set(current.map(item => item.toLowerCase()));
  const merged = [...current];
  for (const item of additions) {
    const key = item.toLowerCase();
    if (seen.has(key) || merged.length >= max) continue;
    seen.add(key);
    merged.push(item);
  }
  return merged;
}

/**
 * Adds dictionary details to an existing entry. Only empty fields are filled, and lists
 * gain new items. The learner's meaning, note, category, Telugu text, examples, and
 * reading context are never replaced or removed.
 */
export function enrichWordFromEntry(word: VocabularyWord, entry: DictionaryEntry): VocabularyWord {
  const next: VocabularyWord = { ...word };
  if (PLACEHOLDER_PHONETICS.has(word.phonetic.trim()) && entry.phonetic) next.phonetic = entry.phonetic;
  if (!word.audioUrl && entry.audioUrl) next.audioUrl = entry.audioUrl;
  if (PLACEHOLDER_TYPES.has(word.type.trim()) && entry.partsOfSpeech.length) next.type = entry.partsOfSpeech.join(' / ');
  if (!word.meaning.trim() && entry.senses[0]) next.meaning = entry.senses[0].definition;

  const currentSenses: WordSense[] = word.senses ?? [];
  const seenDefinitions = new Set(currentSenses.map(sense => sense.definition.toLowerCase()));
  const addedSenses = entry.senses.filter(sense => !seenDefinitions.has(sense.definition.toLowerCase()));
  const senses = [...currentSenses, ...addedSenses].slice(0, MAX_ENRICHED_SENSES);
  if (senses.length) next.senses = senses;

  next.synonyms = appendMissing(word.synonyms, entry.synonyms, MAX_RELATED);
  next.synonymsStatus = next.synonyms.length ? 'available' : (word.synonymsStatus === 'no-established-synonym' ? 'no-established-synonym' : 'not-listed');
  next.antonyms = appendMissing(word.antonyms, entry.antonyms, MAX_RELATED);
  next.antonymsStatus = next.antonyms.length ? 'available' : (word.antonymsStatus === 'no-established-antonym' ? 'no-established-antonym' : 'not-listed');
  next.examples = appendMissing(word.examples, entry.examples, MAX_ENRICHED_EXAMPLES);

  const sourceNames = new Set((word.sources ?? []).map(source => source.name));
  const sources = [...(word.sources ?? []), ...entry.sources.filter(source => !sourceNames.has(source.name)).map(source => ({ name: source.name, url: source.url, license: source.license }))];
  if (sources.length) next.sources = sources.slice(0, 6);

  next.enrichmentStatus = 'enriched';
  return next;
}

/**
 * The words from `incoming` that can be added to My Words. A word is skipped when the built-in list or
 * the saved words already have it (case-insensitive), and when it repeats an earlier word in `incoming`.
 * Every save path uses this, so duplicates are refused in one place.
 */
export function newWordsToSave(
  incoming: readonly VocabularyWord[],
  builtIn: readonly VocabularyWord[],
  saved: readonly VocabularyWord[],
): VocabularyWord[] {
  const accepted: VocabularyWord[] = [];
  for (const word of incoming) {
    if (findExistingWord(word.word, builtIn, [...saved, ...accepted])) continue;
    accepted.push(word);
  }
  return accepted;
}

export function hasChanged(before: VocabularyWord, after: VocabularyWord): boolean {
  return JSON.stringify(before) !== JSON.stringify(after);
}

/** A single word from a text selection, or null when the selection is not one word. */
export function wordFromSelection(selected: string): string | null {
  // Surrounding quotes and punctuation are common when a word is selected in running text.
  const word = selected.trim().replace(/^[\s"'\u201C\u201D\u2018(\[]+|[\s"'\u201C\u201D\u2018.,;:!?)\]]+$/g, '');
  if (word.length < 1 || word.length > 40) return null;
  return /^[A-Za-z][A-Za-z'\u2019-]*$/.test(word) ? word : null;
}

const SENTENCE_END = '.!?';

/** The sentence around [start, start+length) in a paragraph. Long sentences are shortened. */
export function sentenceAround(paragraph: string, start: number, length: number): string {
  let begin = 0;
  for (let index = start - 1; index >= 0; index -= 1) {
    if (SENTENCE_END.includes(paragraph[index]) && /\s/.test(paragraph[index + 1] ?? '')) {
      begin = index + 1;
      break;
    }
  }
  let end = paragraph.length;
  for (let index = start + length; index < paragraph.length; index += 1) {
    if (SENTENCE_END.includes(paragraph[index]) && (index + 1 >= paragraph.length || /\s/.test(paragraph[index + 1]))) {
      end = index + 1;
      break;
    }
  }
  const sentence = paragraph.slice(begin, end).replace(/\s+/g, ' ').trim();
  return sentence.length > 300 ? `${sentence.slice(0, 297)}…` : sentence;
}

/** The first sentence in the passage that contains the word, or '' when the word is absent. */
export function passageSentence(paragraphs: readonly string[], word: string): { sentence: string; location: string } {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`(^|[^A-Za-z])${escaped}(?![A-Za-z])`, 'i');
  for (let index = 0; index < paragraphs.length; index += 1) {
    const match = pattern.exec(paragraphs[index]);
    if (match) {
      const start = match.index + match[1].length;
      return { sentence: sentenceAround(paragraphs[index], start, word.length), location: `Paragraph ${index + 1}` };
    }
  }
  return { sentence: '', location: '' };
}

/** Display lists for a saved word. Blank, placeholder, and duplicate values are removed. */
export type WordDetailLists = { type: string; synonyms: string[]; antonyms: string[]; examples: string[] };

const NON_VALUES = new Set(['', 'none', 'n/a', 'na', '-', 'unavailable', 'not added', 'pronunciation not added', 'pronunciation unavailable']);

function cleanValues(values: readonly string[] | undefined): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values ?? []) {
    if (typeof raw !== 'string') continue;
    const value = raw.trim().replace(/\s+/g, ' ');
    const key = value.toLocaleLowerCase();
    if (NON_VALUES.has(key) || seen.has(key)) continue;
    seen.add(key);
    out.push(value);
  }
  return out;
}

/**
 * What a saved word can show beyond its meanings. Example sentences already shown under a
 * meaning are not repeated. Missing fields from older records simply give empty lists.
 */
export function wordDetailLists(word: {
  type?: string;
  synonyms?: string[];
  antonyms?: string[];
  examples?: string[];
  senses?: readonly { example?: string }[];
}): WordDetailLists {
  const senseExamples = new Set((word.senses ?? []).map(sense => (sense.example ?? '').trim().toLocaleLowerCase()));
  return {
    type: visibleType(word.type ?? ''),
    synonyms: cleanValues(word.synonyms),
    antonyms: cleanValues(word.antonyms),
    examples: cleanValues(word.examples).filter(example => !senseExamples.has(example.toLocaleLowerCase())),
  };
}
