// Active reading time, kept as a pure state machine so it can be tested with a fake clock.
//
// Rules:
// - Time counts only while the reader is open, the page is visible, and the user is not idle.
// - Idle means no input for IDLE_LIMIT_MS. Time after the last input is counted only up to that limit.
// - Each counted span is split at local midnight, so every millisecond is filed under the day it happened.
// - Nothing is ever estimated: a span is counted only between two real clock readings we observed.
// - A session is saved as a snapshot (`days` totals) on every heartbeat. A crash loses at most one
//   heartbeat of time, and never creates time that was not observed.

import { localDateKey, nextLocalMidnight } from './localDate';
import type { ReadingSessionRecord } from './types';

export const IDLE_LIMIT_MS = 5 * 60_000;
export const HEARTBEAT_MS = 30_000;
/** An open session that has not been updated for this long was interrupted (crash, closed tab). */
export const STALE_SESSION_MS = 3 * 60_000;

export type Tracker = {
  startedAt: number;
  /** Start of the counted span not yet filed into `days`, or null while paused. */
  segmentStart: number | null;
  /** Last user input, in ms. Used for the idle limit. */
  lastActivity: number;
  /** Active milliseconds per local date key. */
  days: Record<string, number>;
};

export function createTracker(now: number, visible: boolean): Tracker {
  return { startedAt: now, segmentStart: visible ? now : null, lastActivity: now, days: {} };
}

/** Files [start, end) into per-day totals, splitting at every local midnight it crosses. */
export function addSpan(days: Record<string, number>, start: number, end: number): void {
  let cursor = start;
  while (cursor < end) {
    const stop = Math.min(end, nextLocalMidnight(cursor));
    if (stop <= cursor) break; // defensive: cannot happen with real calendars
    const key = localDateKey(cursor);
    days[key] = (days[key] ?? 0) + (stop - cursor);
    cursor = stop;
  }
}

/** Files the counted span up to `now` (capped by the idle limit) and keeps counting from `now`. */
export function credit(tracker: Tracker, now: number): void {
  if (tracker.segmentStart === null) return;
  const end = Math.min(now, tracker.lastActivity + IDLE_LIMIT_MS);
  if (end > tracker.segmentStart) addSpan(tracker.days, tracker.segmentStart, end);
  tracker.segmentStart = now;
}

/** Stops counting (page hidden or reader closed). Time up to `now` is filed first. */
export function pause(tracker: Tracker, now: number): void {
  credit(tracker, now);
  tracker.segmentStart = null;
}

/** Starts counting again (page visible). Returning to the page counts as activity. */
export function resume(tracker: Tracker, now: number): void {
  if (tracker.segmentStart !== null) return;
  tracker.segmentStart = now;
  tracker.lastActivity = now;
}

/** Records user input. Input while paused is ignored, so it cannot restart a hidden page. */
export function touch(tracker: Tracker, now: number): void {
  if (tracker.segmentStart === null) return;
  credit(tracker, now);
  tracker.lastActivity = now;
}

export function totalMs(days: Readonly<Record<string, number>>): number {
  return Object.values(days).reduce((sum, value) => sum + value, 0);
}

// ---- Session controller: owns one reader session, keeps the snapshot, and avoids duplicates ----

export type SessionSnapshot = ReadingSessionRecord;

export type SessionController = {
  /** Records input. */
  activity(now: number): void;
  /** Page visibility changed. */
  visibility(visible: boolean, now: number): void;
  /** Periodic checkpoint, usually driven by a timer. */
  heartbeat(now: number): void;
  /** Ends the session. Safe to call more than once. */
  stop(now: number): void;
};

/**
 * Creates one session. `save` receives a snapshot whenever the counted total has changed. Calls
 * after `stop` are ignored, so a closed reader cannot add time or create a second record.
 */
export function createSessionController(options: {
  id: string;
  bookId: string;
  now: number;
  visible: boolean;
  save: (snapshot: SessionSnapshot) => void;
}): SessionController {
  const tracker = createTracker(options.now, options.visible);
  let stopped = false;
  let savedTotal = -1;

  const snapshot = (now: number, open: boolean): SessionSnapshot => ({
    id: options.id,
    bookId: options.bookId,
    startedAt: new Date(tracker.startedAt).toISOString(),
    updatedAt: new Date(now).toISOString(),
    open,
    days: { ...tracker.days },
  });

  const checkpoint = (now: number, open: boolean, force: boolean): void => {
    const total = totalMs(tracker.days);
    if (total <= 0) return; // no observed time: nothing is written, nothing is invented
    if (!force && total === savedTotal) return;
    savedTotal = total;
    options.save(snapshot(now, open));
  };

  return {
    activity(now) {
      if (stopped) return;
      touch(tracker, now);
    },
    visibility(visible, now) {
      if (stopped) return;
      if (visible) resume(tracker, now);
      else {
        pause(tracker, now);
        checkpoint(now, true, false);
      }
    },
    heartbeat(now) {
      if (stopped) return;
      credit(tracker, now);
      checkpoint(now, true, false);
    },
    stop(now) {
      if (stopped) return;
      pause(tracker, now);
      stopped = true;
      checkpoint(now, false, true);
    },
  };
}
