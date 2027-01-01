// Wires browser events into one reading session. All timing rules live in readingSession.ts; this
// file only connects them to the page: visibility, input, the heartbeat timer, and the close.

import { useEffect, useRef } from 'react';
import { getBookshelfRepository } from './useBookshelf';
import { newId } from './importer';
import { readingWrites } from './durableWrites';
import { createSessionController, HEARTBEAT_MS } from './readingSession';
import { localDateKey } from './localDate';
import type { ChapterCompletionRecord, ReadingSessionRecord } from './types';

const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;

/**
 * Queues the newest snapshot of a session. The snapshot carries the full total, so a retry or a
 * later snapshot simply replaces the earlier one (same id, so nothing is duplicated). Failures are
 * retried by the shared writer and shown to the user; they are never ignored.
 */
function saveSession(record: ReadingSessionRecord): Promise<unknown> {
  return readingWrites.save(`session:${record.id}`, async () => {
    const repo = await getBookshelfRepository();
    await repo.putReadingSession(record);
  });
}

/**
 * Counts active reading time while `enabled` (the reader is open and the book has loaded).
 * `onSettled` runs after the final save, so the caller can refresh statistics without a race.
 */
export function useReadingSession(bookId: string, enabled: boolean, onSettled?: () => void): void {
  const settledRef = useRef(onSettled);
  settledRef.current = onSettled;

  useEffect(() => {
    if (!enabled) return;
    let lastWrite: Promise<unknown> | null = null;
    const controller = createSessionController({
      id: newId(),
      bookId,
      now: Date.now(),
      visible: document.visibilityState !== 'hidden',
      save: snapshot => {
        lastWrite = saveSession(snapshot);
      },
    });

    const onActivity = (): void => controller.activity(Date.now());
    const onVisibility = (): void => controller.visibility(document.visibilityState !== 'hidden', Date.now());
    const onPageHide = (): void => controller.visibility(false, Date.now());
    const timer = window.setInterval(() => controller.heartbeat(Date.now()), HEARTBEAT_MS);
    ACTIVITY_EVENTS.forEach(name => window.addEventListener(name, onActivity, { passive: true }));
    window.addEventListener('scroll', onActivity, { capture: true, passive: true });
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);

    return () => {
      window.clearInterval(timer);
      ACTIVITY_EVENTS.forEach(name => window.removeEventListener(name, onActivity));
      window.removeEventListener('scroll', onActivity, { capture: true });
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      controller.stop(Date.now());
      const finished: Promise<unknown> = lastWrite ?? Promise.resolve();
      void finished.then(() => settledRef.current?.());
    };
  }, [bookId, enabled]);
}

/** Records that a chapter was finished. Duplicate records are refused by the repository. */
export function recordChapterFinished(bookId: string, sectionIndex: number, now: Date = new Date()): void {
  const record: ChapterCompletionRecord = {
    id: `${bookId}:${sectionIndex}`,
    bookId,
    sectionIndex,
    date: localDateKey(now),
    completedAt: now.toISOString(),
  };
  void readingWrites.save(`completion:${record.id}`, async () => {
    const repo = await getBookshelfRepository();
    // Returns false when the chapter was already recorded; that is a successful outcome.
    await repo.recordChapterCompletion(record);
  });
}
