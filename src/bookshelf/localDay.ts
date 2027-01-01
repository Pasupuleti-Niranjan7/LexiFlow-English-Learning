// Tracks the user's local calendar day while the page stays open. One timer is set for the next
// local midnight, and it is set again after it fires. There is no polling. A re-check on demand
// (when the page becomes visible again) covers timers that were throttled or a device that slept.

import { localDateKey, nextLocalMidnight } from './localDate';

/** Added to the midnight delay, so a timer that fires a little early still lands on the new day. */
export const MIDNIGHT_MARGIN_MS = 1_000;

/** Longest delay a browser timer reliably supports. A day is far below it; this is a safety cap. */
const MAX_TIMER_MS = 2_147_483_647;

export type DayTimer = {
  set: (callback: () => void, ms: number) => unknown;
  clear: (handle: unknown) => void;
};

export type DayWatcher = {
  /** Starts watching, and reports the current day if it has already changed. */
  start(): void;
  /** Re-checks the day now. Cheap, so it is safe to call on every visibility change. */
  refresh(): void;
  stop(): void;
  current(): string;
};

export function delayUntilNextMidnight(now: number): number {
  return Math.min(nextLocalMidnight(now) - now + MIDNIGHT_MARGIN_MS, MAX_TIMER_MS);
}

export function createDayWatcher(options: { now: () => number; timer: DayTimer; onChange: (day: string) => void }): DayWatcher {
  let day = localDateKey(options.now());
  let handle: unknown = null;
  let running = false;

  const clearTimer = (): void => {
    if (handle !== null) options.timer.clear(handle);
    handle = null;
  };

  const schedule = (): void => {
    clearTimer();
    handle = options.timer.set(() => {
      handle = null;
      check();
    }, delayUntilNextMidnight(options.now()));
  };

  function check(): void {
    const key = localDateKey(options.now());
    if (key !== day) {
      day = key;
      options.onChange(key);
    }
    if (running) schedule();
  }

  return {
    start() {
      running = true;
      check();
    },
    refresh() {
      if (running) check();
    },
    stop() {
      running = false;
      clearTimer();
    },
    current() {
      return day;
    },
  };
}
