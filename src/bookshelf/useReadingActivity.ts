// Loads reading sessions, chapter completions, and goals for the Bookshelf dashboard, and saves goals.
// Components never open IndexedDB directly.

import { useCallback, useEffect, useRef, useState } from 'react';
import { getBookshelfRepository } from './useBookshelf';
import { DEFAULT_GOALS, type ReadingGoals } from './readingGoals';
import type { ChapterCompletionRecord, ReadingSessionRecord } from './types';

export type ActivityState = {
  loaded: boolean;
  error: string | null;
  sessions: ReadingSessionRecord[];
  completions: ChapterCompletionRecord[];
  goals: ReadingGoals;
};

const EMPTY: ActivityState = { loaded: false, error: null, sessions: [], completions: [], goals: DEFAULT_GOALS };

export function useReadingActivity(ready: boolean) {
  const [state, setState] = useState<ActivityState>(EMPTY);
  const mounted = useRef(false);

  const refresh = useCallback(async (): Promise<void> => {
    try {
      const repo = await getBookshelfRepository();
      // Sessions left open by an earlier interruption are closed first, so they are shown as finished.
      await repo.closeStaleReadingSessions(new Date());
      const [sessions, completions, goals] = await Promise.all([repo.listReadingSessions(), repo.listChapterCompletions(), repo.getReadingGoals()]);
      if (mounted.current) setState({ loaded: true, error: null, sessions, completions, goals });
    } catch {
      if (mounted.current) setState(previous => ({ ...previous, loaded: true, error: 'Reading activity could not be loaded. Your books are unaffected.' }));
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    if (ready) void refresh();
    return () => {
      mounted.current = false;
    };
  }, [ready, refresh]);

  /** Saves goals. Returns an error message, or null on success. */
  const saveGoals = useCallback(async (goals: ReadingGoals): Promise<string | null> => {
    try {
      const repo = await getBookshelfRepository();
      await repo.putReadingGoals(goals);
      const saved = await repo.getReadingGoals();
      if (mounted.current) setState(previous => ({ ...previous, goals: saved }));
      return null;
    } catch {
      return 'Your goals could not be saved. Nothing was changed.';
    }
  }, []);

  return { ...state, refresh, saveGoals };
}
