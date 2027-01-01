import type { VocabularyWord } from '../data/content';
import { isKnownStateKey, isRecord, readStoredState } from './stateSchema';
import { DICTIONARY_CACHE_KEY } from './dictionaryService';

export type MistakeRecord = { questionId: string; selected: number; correct: number; date: string; prompt: string; explanation: string };
export type ReviewRecord = { dueAt: number; intervalDays: number; repetitions: number; lapses: number };
export type QuizRecord = { date: string; score: number; total: number; percentage: number; mode: string };
export type PhrasalVerbProgressRecord = { attempts: number; correct: number };
export type AppState = {
  savedWords: string[];
  learnedWords: string[];
  completedLessons: string[];
  reviews: Record<string, ReviewRecord>;
  mistakes: MistakeRecord[];
  quizHistory: QuizRecord[];
  dailyGoal: number;
  dailyCompleted: number;
  lastActiveDay: string;
  streak: number;
  theme: 'dark' | 'light';
  displayName: string;
  level: string;
  activityByDate: Record<string, number>;
  writingDraft: string;
  customWords: VocabularyWord[];
  /** Edited copies of built-in words, keyed by their original IDs to preserve progress. */
  wordOverrides: VocabularyWord[];
  hiddenWordIds: string[];
  /** Preserved learning prompt and progress fields from earlier app releases. */
  writingPrompt: string;
  writingPromptSelectedAt: number | null;
  phrasalVerbProgress: Record<string, PhrasalVerbProgressRecord>;
};

export const initialState: AppState = {
  savedWords: [],
  learnedWords: [],
  completedLessons: [],
  reviews: {},
  mistakes: [],
  quizHistory: [],
  dailyGoal: 20,
  dailyCompleted: 0,
  lastActiveDay: '',
  streak: 0,
  theme: 'dark',
  displayName: 'Learner',
  level: 'Intermediate',
  activityByDate: {},
  writingDraft: '',
  customWords: [],
  wordOverrides: [],
  hiddenWordIds: [],
  writingPrompt: '',
  writingPromptSelectedAt: null,
  phrasalVerbProgress: {},
};

// ---------------------------------------------------------------------------
// LexiFlow-owned localStorage keys. Reset removes exactly these; any other key
// (including other apps on the same origin) is never touched.
// ---------------------------------------------------------------------------
const KEY = 'lexiflow-state-v1';
export const RECOVERY_PREFIX = 'lexiflow-state-v1-recovered-';
const OWNED_EXACT_KEYS = [
  KEY,
  'lexiflow-last-auto-word',
  'lexiflow-last-auto-word-attempt',
  'lexiflow-background-tone',
  DICTIONARY_CACHE_KEY, // cached dictionary lookups (rebuildable, cleared on reset)
  'lexiflow-practice-v1', // Unlimited Practice: question history and the active session (PRACTICE_STORE_KEY)
  'lexiflow-learning-content-v1',
  'lexiflow-daily-greek-word-v1',
  'lexiflow-learning-arrangement-sentence-arrangement-v1',
  'lexiflow-learning-arrangement-paragraph-arrangement-v1',
];
export const DAILY_WORD_PREFIX = 'lexiflow-daily-word-'; // lexiflow-daily-word-YYYY-MM-DD (one suggestion per day)
const OWNED_KEY_PREFIXES = [
  DAILY_WORD_PREFIX,
  'lexiflow-daily-practice-', // lexiflow-daily-practice-YYYY-MM-DD
  'lexiflow-reading-completed-', // lexiflow-reading-completed-YYYY-MM-DD
  RECOVERY_PREFIX, // lexiflow-state-v1-recovered-<timestamp>
];

export function isLexiFlowKey(key: string): boolean {
  return OWNED_EXACT_KEYS.includes(key) || OWNED_KEY_PREFIXES.some(prefix => key.startsWith(prefix));
}

// ---------------------------------------------------------------------------
// Startup loading
// ---------------------------------------------------------------------------
export type StartupLoad = {
  state: AppState;
  /** False when stored data must not be overwritten (it could not be preserved first). */
  canPersist: boolean;
  /** Plain-language explanation shown to the user when recovery or a fallback happened. */
  notice: string | null;
  /** Problems found in stored data (empty when the stored data was fully valid). */
  problems: string[];
};

function isQuotaError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { name, code } = error as { name?: unknown; code?: unknown };
  return name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED' || code === 22 || code === 1014;
}

/**
 * Stores a copy of unreadable or partly invalid data before the app is allowed to
 * overwrite it. Reuses an existing identical copy, so repeated startups with the
 * same corrupt value do not create duplicates.
 */
function preserveOriginal(raw: string): { key: string | null; failed: boolean } {
  try {
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (key && key.startsWith(RECOVERY_PREFIX) && localStorage.getItem(key) === raw) return { key, failed: false };
    }
    let key = `${RECOVERY_PREFIX}${Date.now()}`;
    for (let suffix = 1; localStorage.getItem(key) !== null; suffix += 1) {
      key = `${RECOVERY_PREFIX}${Date.now()}-${suffix}`;
    }
    localStorage.setItem(key, raw);
    return { key, failed: false };
  } catch {
    return { key: null, failed: true };
  }
}

function describeProblems(problems: string[]): string {
  const shown = problems.slice(0, 3).join('; ');
  const more = problems.length > 3 ? ` and ${problems.length - 3} more` : '';
  return `${shown}${more}`;
}

/**
 * Loads AppState at startup. Never throws. Valid stored fields are kept. Invalid
 * data is preserved in a recovery copy and replaced with defaults for the invalid
 * parts only. Nothing in storage is written by this function.
 */
export function loadStartupState(builtInWordIds: ReadonlySet<string>): StartupLoad {
  let raw: string | null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {
    return {
      state: initialState,
      canPersist: false,
      notice: 'Browser storage is unavailable, so your progress cannot be saved in this session.',
      problems: [],
    };
  }
  if (raw === null) return { state: initialState, canPersist: true, notice: null, problems: [] };

  let parsed: unknown;
  let problems: string[];
  let state: AppState;
  let unknownFields: string[] = [];
  try {
    parsed = JSON.parse(raw);
  } catch {
    parsed = undefined;
  }

  if (!isRecord(parsed)) {
    problems = ['the saved data is not valid LexiFlow data'];
    state = initialState;
  } else {
    const result = readStoredState(parsed, initialState, builtInWordIds);
    problems = result.problems;
    state = result.state;
    unknownFields = Object.keys(parsed).filter(key => !isKnownStateKey(key));
  }

  if (problems.length === 0 && unknownFields.length === 0) {
    return { state, canPersist: true, notice: null, problems: [] };
  }

  const copy = preserveOriginal(raw);
  if (copy.failed) {
    return {
      state,
      canPersist: false,
      notice: 'Some saved data could not be read, and a recovery copy could not be made. LexiFlow will not overwrite the original data, so changes this session will not be saved.',
      problems,
    };
  }
  const notice = problems.length
    ? `Some saved data could not be read (${describeProblems(problems)}). Valid progress was kept and the original data was preserved as a recovery copy in Settings. Nothing was deleted.`
    : `Unrecognised fields in your saved data (${unknownFields.slice(0, 3).join(', ')}) were ignored. The original data was preserved as a recovery copy in Settings.`;
  return { state, canPersist: true, notice, problems };
}

// ---------------------------------------------------------------------------
// Saving
// ---------------------------------------------------------------------------
export type SaveResult =
  | { ok: true }
  | { ok: false; reason: 'quota' | 'unavailable' | 'resetting' };

let resetInProgress = false;

export function isResetInProgress(): boolean {
  return resetInProgress;
}

/**
 * Writes the complete state in one operation. Never trims data. If the write
 * fails, the browser keeps the previously stored value unchanged.
 */
export function saveAppState(state: AppState): SaveResult {
  if (resetInProgress) return { ok: false, reason: 'resetting' };
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: isQuotaError(error) ? 'quota' : 'unavailable' };
  }
}

// ---------------------------------------------------------------------------
// Recovery copies and reset
// ---------------------------------------------------------------------------
export function listRecoveryKeys(): string[] {
  try {
    const keys: string[] = [];
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (key && key.startsWith(RECOVERY_PREFIX)) keys.push(key);
    }
    return keys.sort();
  } catch {
    return [];
  }
}

export type ClearResult = { ok: true; removed: number } | { ok: false; failed: string[] };

/**
 * Removes every LexiFlow-owned key. Other keys are untouched. On success the
 * persistence block stays in place so that no pending write can recreate data
 * before the page reloads. On failure, persistence is re-enabled.
 */
export function clearLocalData(): ClearResult {
  resetInProgress = true;
  let owned: string[];
  try {
    owned = [];
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (key && isLexiFlowKey(key)) owned.push(key);
    }
  } catch {
    resetInProgress = false;
    return { ok: false, failed: ['(storage unavailable)'] };
  }

  const failed: string[] = [];
  let removed = 0;
  for (const key of owned) {
    try {
      localStorage.removeItem(key);
      if (localStorage.getItem(key) !== null) failed.push(key);
      else removed += 1;
    } catch {
      failed.push(key);
    }
  }

  if (failed.length > 0) {
    resetInProgress = false;
    return { ok: false, failed };
  }
  return { ok: true, removed };
}

export function localDayKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
}
