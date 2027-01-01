// Small helpers that sit beside the shared dictionary service. Lookup, parsing,
// caching, and suggestions live in dictionaryService.ts.

import type { VocabularyWord } from '../data/content';
import { normalizeWord } from './dictionaryService';

const RANDOM_WORD_URL = 'https://random-word-api.vercel.app/api?words=1';
const REQUEST_TIMEOUT_MS = 8000;

export function isDuplicateWord(word: string, candidates: VocabularyWord[]): boolean {
  const normalized = word.trim().toLocaleLowerCase();
  return candidates.some(candidate => candidate.word.trim().toLocaleLowerCase() === normalized);
}

const OFFLINE_RANDOM_WORDS = [
  'abundant','adapt','ambition','authentic','brilliant','cautious','coherent','compassion',
  'contemplate','curious','deliberate','diligent','eloquent','emerge','empathy','endeavour',
  'essential','flourish','genuine','gratitude','hesitate','illustrate','improvise','insight',
  'integrity','journey','keen','maintain','mature','negotiate','observe','optimistic',
  'perceive','persistent','precise','priority','resilient','significant','sincere','subtle',
  'thrive','transform','versatile','vivid','wisdom','witness','yearn','zealous',
];

/** Prefer the free random-word source; fall back to a curated local list when offline. */
export async function fetchRandomWord(exclude: readonly string[] = []): Promise<string> {
  const blocked = new Set(exclude.map(item => normalizeWord(item) ?? item.trim().toLowerCase()));
  let lastError: unknown;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch(RANDOM_WORD_URL, { signal: controller.signal, headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error('The word service did not respond. Please try again.');
      const candidates: unknown = await response.json();
      const word = Array.isArray(candidates) && typeof candidates[0] === 'string' ? normalizeWord(candidates[0]) : null;
      if (word && !blocked.has(word)) return word;
      lastError = new Error('The random service returned a word already in your library.');
    } catch (error) {
      lastError = error;
      break;
    } finally {
      window.clearTimeout(timer);
    }
  }
  const fresh = OFFLINE_RANDOM_WORDS.filter(word => !blocked.has(word));
  if (fresh.length) return fresh[Math.floor(Math.random() * fresh.length)];
  if (lastError instanceof DOMException && lastError.name === 'AbortError') throw new Error('The word service took too long to respond. Please try again.');
  throw new Error('No new word is available right now. Try again after adding or removing a few saved words.');
}
