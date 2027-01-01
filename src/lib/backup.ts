import type { AppState } from './storage';
import { isKnownStateKey, isRecord, readField, SchemaError, STATE_KEYS } from './stateSchema';
import { BACKUP_BOOKSHELF_KEY, parseBookshelfBackup, type BookshelfBackup } from '../bookshelf/backupData';
import { readPracticeStore, type PracticeStore } from './practiceSession';
import { readDailyHistory, type DailyHistory } from './dailyPractice';

// Optional section for the practice stores that live outside AppState (Unlimited Practice and
// Daily Practice). Older backups do not have it, and restoring them leaves these stores unchanged.
export const BACKUP_PRACTICE_KEY = 'practice';
export type PracticeBackup = { unlimited: PracticeStore | null; daily: DailyHistory | null };

// Backups are the raw AppState JSON written by Settings → Export data.
// Every field is validated before anything is applied. Fields absent from a
// backup (for example, from an older version) keep their current values, and
// unrecognised fields are ignored rather than copied into application state.

export type BackupSummary = {
  savedWords: number;
  learnedWords: number;
  customWords: number;
  completedLessons: number;
  quizSessions: number;
};

export type RestorePlan =
  | { ok: true; state: AppState; summary: BackupSummary; ignoredFields: string[]; bookshelf: BookshelfBackup | null; practice: PracticeBackup | null }
  | { ok: false; error: string };

function rejected(reason: string): RestorePlan {
  return { ok: false, error: `Backup rejected: ${reason}. Nothing was changed.` };
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new SchemaError('the file is not valid JSON');
  }
}

/**
 * Validates backup text against the current state without modifying anything.
 * Returns the complete state to apply only when every supplied field is valid.
 */
export function planRestore(text: string, current: AppState, builtInWordIds: ReadonlySet<string>): RestorePlan {
  try {
    if (text.trim() === '') return rejected('the file is empty');
    const parsed = parseJson(text);
    if (!isRecord(parsed)) return rejected('the file does not contain a LexiFlow data object');
    if (!STATE_KEYS.some(key => parsed[key] !== undefined) && parsed[BACKUP_BOOKSHELF_KEY] === undefined && parsed[BACKUP_PRACTICE_KEY] === undefined) {
      return rejected('the file does not contain any LexiFlow data fields');
    }

    const state: AppState = {
      savedWords: readField(parsed, current, 'savedWords'),
      learnedWords: readField(parsed, current, 'learnedWords'),
      completedLessons: readField(parsed, current, 'completedLessons'),
      reviews: readField(parsed, current, 'reviews'),
      mistakes: readField(parsed, current, 'mistakes'),
      quizHistory: readField(parsed, current, 'quizHistory'),
      dailyGoal: readField(parsed, current, 'dailyGoal'),
      dailyCompleted: readField(parsed, current, 'dailyCompleted'),
      lastActiveDay: readField(parsed, current, 'lastActiveDay'),
      streak: readField(parsed, current, 'streak'),
      theme: readField(parsed, current, 'theme'),
      displayName: readField(parsed, current, 'displayName'),
      level: readField(parsed, current, 'level'),
      activityByDate: readField(parsed, current, 'activityByDate'),
      writingDraft: readField(parsed, current, 'writingDraft'),
      customWords: readField(parsed, current, 'customWords'),
      wordOverrides: readField(parsed, current, 'wordOverrides'),
      hiddenWordIds: readField(parsed, current, 'hiddenWordIds'),
      writingPrompt: readField(parsed, current, 'writingPrompt'),
      writingPromptSelectedAt: readField(parsed, current, 'writingPromptSelectedAt'),
      phrasalVerbProgress: readField(parsed, current, 'phrasalVerbProgress'),
    };

    const clash = state.customWords.findIndex(word => builtInWordIds.has(word.id));
    const invalidOverride = state.wordOverrides.findIndex(word => !builtInWordIds.has(word.id));
    // The practice section is optional. Each store is read with the same tolerant reader the app uses at
    // startup. A section that is not an object rejects the whole backup, so nothing is half-applied.
    let practice: PracticeBackup | null = null;
    if (parsed[BACKUP_PRACTICE_KEY] !== undefined) {
      const section = parsed[BACKUP_PRACTICE_KEY];
      if (!isRecord(section)) return rejected('the "practice" section is damaged');
      practice = {
        unlimited: section.unlimited === undefined ? null : readPracticeStore(JSON.stringify(section.unlimited)),
        daily: section.daily === undefined ? null : readDailyHistory(JSON.stringify(section.daily)),
      };
    }
    // The Bookshelf section is optional. A damaged one rejects the whole backup, so nothing is half-applied.
    let bookshelf: BookshelfBackup | null = null;
    if (parsed[BACKUP_BOOKSHELF_KEY] !== undefined) {
      const section = parseBookshelfBackup(parsed[BACKUP_BOOKSHELF_KEY]);
      if (!section.ok) return rejected(section.error);
      bookshelf = section.value;
    }
    if (clash !== -1) return rejected(`"customWords[${clash}].id" clashes with a built-in word`);
    if (invalidOverride !== -1) return rejected(`"wordOverrides[${invalidOverride}].id" is not a built-in vocabulary ID`);

    return {
      ok: true,
      state,
      summary: {
        savedWords: state.savedWords.length,
        learnedWords: state.learnedWords.length,
        customWords: state.customWords.length,
        completedLessons: state.completedLessons.length,
        quizSessions: state.quizHistory.length,
      },
      ignoredFields: Object.keys(parsed).filter(key => !isKnownStateKey(key) && key !== BACKUP_BOOKSHELF_KEY && key !== BACKUP_PRACTICE_KEY),
      bookshelf,
      practice,
    };
  } catch (error) {
    if (error instanceof SchemaError) return rejected(error.message);
    return rejected('an unexpected error occurred while reading the file');
  }
}

export function restoreConfirmation(current: AppState, summary: BackupSummary, bookshelf: BookshelfBackup | null = null, practice: PracticeBackup | null = null): string {
  return [
    'Restore this backup?',
    '',
    `This replaces the progress currently saved on this device (${current.savedWords.length} saved words, ${current.learnedWords.length} learned, ${current.customWords.length} custom words) with the backup contents (${summary.savedWords} saved, ${summary.learnedWords} learned, ${summary.customWords} custom words).`,
    '',
    'Fields that the backup does not contain keep their current values.',
    ...(practice === null ? [] : ['', 'The backup also holds Unlimited Practice and Daily Practice history. The parts it contains replace the matching history on this device.']),
    ...(bookshelf === null ? [] : ['', `The backup also holds reading records for ${bookshelf.books.length} book${bookshelf.books.length === 1 ? '' : 's'} (bookmarks, notes, journal entries, progress, and reading time). They are added only where nothing matches them already. Existing entries are kept.`]),
    '',
    'Press OK to restore, or Cancel to keep your current data unchanged.',
  ].join('\n');
}
