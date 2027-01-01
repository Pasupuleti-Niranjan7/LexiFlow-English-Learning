export type RelationSection = 'synonyms' | 'antonyms';
export type PhraseSection = 'idioms' | 'phrasalVerbs';
export type RelationLearningItem = {
  id: string;
  headword: string;
  relatedWord: string;
  meaning: string;
  createdAt: string;
};
export type PhraseLearningItem = {
  id: string;
  phrase: string;
  meaning: string;
  telugu: string;
  examples: string[];
  createdAt: string;
};
export type LearningContentState = {
  synonyms: RelationLearningItem[];
  antonyms: RelationLearningItem[];
  idioms: PhraseLearningItem[];
  phrasalVerbs: PhraseLearningItem[];
};

export const LEARNING_CONTENT_KEY = 'lexiflow-learning-content-v1';
export const EMPTY_LEARNING_CONTENT: LearningContentState = {
  synonyms: [], antonyms: [], idioms: [], phrasalVerbs: [],
};

export type LearningContentLoad = { state: LearningContentState; canPersist: boolean; notice: string | null };

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
function cleanString(value: unknown, max = 500): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}
function cleanExamples(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.flatMap(raw => {
    const item = cleanString(raw, 500);
    const key = item.toLocaleLowerCase();
    if (!item || seen.has(key)) return [];
    seen.add(key);
    return [item];
  }).slice(0, 12);
}
function relationList(value: unknown): RelationLearningItem[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.flatMap(raw => {
    if (!isRecord(raw)) return [];
    const headword = cleanString(raw.headword, 80);
    const relatedWord = cleanString(raw.relatedWord, 80);
    if (!headword || !relatedWord) return [];
    const key = `${headword.toLocaleLowerCase()}|${relatedWord.toLocaleLowerCase()}`;
    if (seen.has(key)) return [];
    seen.add(key);
    return [{
      id: cleanString(raw.id, 100) || `relation-${key.replace(/[^a-z0-9]+/g, '-')}`,
      headword, relatedWord, meaning: cleanString(raw.meaning, 1000),
      createdAt: cleanString(raw.createdAt, 40) || new Date(0).toISOString(),
    }];
  });
}
function phraseList(value: unknown): PhraseLearningItem[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.flatMap(raw => {
    if (!isRecord(raw)) return [];
    const phrase = cleanString(raw.phrase, 120);
    const meaning = cleanString(raw.meaning, 1000);
    if (!phrase || !meaning) return [];
    const key = phrase.toLocaleLowerCase();
    if (seen.has(key)) return [];
    seen.add(key);
    return [{
      id: cleanString(raw.id, 100) || `phrase-${key.replace(/[^a-z0-9]+/g, '-')}`,
      phrase, meaning, telugu: cleanString(raw.telugu, 300),
      examples: cleanExamples(raw.examples),
      createdAt: cleanString(raw.createdAt, 40) || new Date(0).toISOString(),
    }];
  });
}

function storageOrNull(): Storage | null {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

/** Invalid stored JSON is left untouched rather than overwritten on startup. */
export function loadLearningContent(storage: Storage | null = storageOrNull()): LearningContentLoad {
  if (!storage) return { state: EMPTY_LEARNING_CONTENT, canPersist: false, notice: 'Learning-section storage is unavailable. New content may not persist in this browser.' };
  let raw: string | null;
  try { raw = storage.getItem(LEARNING_CONTENT_KEY); }
  catch { return { state: EMPTY_LEARNING_CONTENT, canPersist: false, notice: 'Learning-section storage could not be read. Existing content was left untouched.' }; }
  if (raw === null) return { state: EMPTY_LEARNING_CONTENT, canPersist: true, notice: null };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) throw new Error('Invalid content store');
    return {
      state: {
        synonyms: relationList(parsed.synonyms),
        antonyms: relationList(parsed.antonyms),
        idioms: phraseList(parsed.idioms),
        phrasalVerbs: phraseList(parsed.phrasalVerbs),
      },
      canPersist: true,
      notice: null,
    };
  } catch {
    return { state: EMPTY_LEARNING_CONTENT, canPersist: false, notice: 'Saved learning-section content could not be read. The original data was preserved and will not be overwritten.' };
  }
}

export function saveLearningContent(state: LearningContentState, storage: Storage | null = storageOrNull()): boolean {
  if (!storage) return false;
  try { storage.setItem(LEARNING_CONTENT_KEY, JSON.stringify(state)); return true; }
  catch { return false; }
}

export function addRelationItem(state: LearningContentState, section: RelationSection, item: Omit<RelationLearningItem, 'id' | 'createdAt'> & Partial<Pick<RelationLearningItem, 'id' | 'createdAt'>>): LearningContentState {
  const key = `${item.headword.trim().toLocaleLowerCase()}|${item.relatedWord.trim().toLocaleLowerCase()}`;
  if (!item.headword.trim() || !item.relatedWord.trim() || state[section].some(existing => `${existing.headword.toLocaleLowerCase()}|${existing.relatedWord.toLocaleLowerCase()}` === key)) return state;
  const next: RelationLearningItem = {
    id: item.id || `rel-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    headword: item.headword.trim(), relatedWord: item.relatedWord.trim(), meaning: item.meaning.trim(),
    createdAt: item.createdAt || new Date().toISOString(),
  };
  return { ...state, [section]: [...state[section], next] };
}

export function addPhraseItem(state: LearningContentState, section: PhraseSection, item: Omit<PhraseLearningItem, 'id' | 'createdAt'> & Partial<Pick<PhraseLearningItem, 'id' | 'createdAt'>>): LearningContentState {
  const key = item.phrase.trim().toLocaleLowerCase();
  if (!key || !item.meaning.trim() || state[section].some(existing => existing.phrase.toLocaleLowerCase() === key)) return state;
  const next: PhraseLearningItem = {
    id: item.id || `phrase-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    phrase: item.phrase.trim(), meaning: item.meaning.trim(), telugu: item.telugu.trim(),
    examples: cleanExamples(item.examples), createdAt: item.createdAt || new Date().toISOString(),
  };
  return { ...state, [section]: [...state[section], next] };
}

export function removeLearningItem(state: LearningContentState, section: keyof LearningContentState, id: string): LearningContentState {
  return { ...state, [section]: state[section].filter(item => item.id !== id) };
}
