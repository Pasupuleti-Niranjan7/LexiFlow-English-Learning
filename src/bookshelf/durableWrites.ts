// Reliable saving of reading activity while the page is open.
//
// - A failed write is retried with backoff (RETRY_DELAYS_MS). After the last automatic retry the
//   record stays queued and is retried on the next change or when the user asks (`retryNow`).
// - Each record has a key (for a session, its id). A newer version replaces any queued older one, so
//   a retry can never overwrite newer data with older totals, and a record is never duplicated.
// - Writes for one key never overlap. A version that arrives during a write is written next.
// - A permanent error (the book was removed, or the data is invalid) drops the record and counts it,
//   so it is reported instead of retried forever.
// - Nothing here invents data: each write carries a snapshot of time that was actually observed.

import { isBookshelfError, toBookshelfError } from './errors';

export type WriteOutcome = 'saved' | 'pending' | 'dropped';
export type WriteStatus = { pending: number; dropped: number; lastError: string | null };

/** Delay before each automatic retry. Kept short at first, then capped. */
export const RETRY_DELAYS_MS: readonly number[] = [2_000, 5_000, 15_000, 30_000, 60_000];

export type Scheduler = {
  set: (callback: () => void, ms: number) => unknown;
  clear: (handle: unknown) => void;
};

type Job = {
  key: string;
  latest: () => Promise<void>;
  running: boolean;
  /** A newer version arrived while a write was running. */
  dirty: boolean;
  retries: number;
  timer: unknown;
  waiters: Array<(outcome: WriteOutcome) => void>;
};

const defaultScheduler: Scheduler = {
  set: (callback, ms) => globalThis.setTimeout(callback, ms),
  clear: handle => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
};

function isPermanent(error: unknown): boolean {
  return isBookshelfError(error) && (error.code === 'validation' || error.code === 'not-found');
}

export class DurableWriter {
  private readonly jobs = new Map<string, Job>();
  private readonly listeners = new Set<(status: WriteStatus) => void>();
  private dropped = 0;
  private lastError: string | null = null;

  constructor(private readonly scheduler: Scheduler = defaultScheduler) {}

  status(): WriteStatus {
    return { pending: this.jobs.size, dropped: this.dropped, lastError: this.lastError };
  }

  /** Calls the listener now and after every change. Returns the unsubscribe function. */
  subscribe(listener: (status: WriteStatus) => void): () => void {
    this.listeners.add(listener);
    listener(this.status());
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * Queues the newest version of a record. The promise resolves with the outcome of the attempt for
   * this version: 'saved', 'pending' (kept for retry), or 'dropped' (permanent failure).
   */
  save(key: string, write: () => Promise<void>): Promise<WriteOutcome> {
    return new Promise<WriteOutcome>(resolve => {
      let job = this.jobs.get(key);
      if (job) {
        job.latest = write;
        job.dirty = job.running;
        job.retries = 0;
        if (job.timer !== null) {
          this.scheduler.clear(job.timer);
          job.timer = null;
        }
        job.waiters.push(resolve);
      } else {
        job = { key, latest: write, running: false, dirty: false, retries: 0, timer: null, waiters: [resolve] };
        this.jobs.set(key, job);
      }
      this.notify();
      if (!job.running) void this.run(job);
    });
  }

  /** Retries every record that is waiting, now. Used by the "Try again" action. */
  retryNow(): void {
    for (const job of this.jobs.values()) {
      if (job.running) continue;
      if (job.timer !== null) {
        this.scheduler.clear(job.timer);
        job.timer = null;
      }
      job.retries = 0;
      void this.run(job);
    }
  }

  private async run(job: Job): Promise<void> {
    job.running = true;
    job.dirty = false;
    const attempt = job.latest;
    try {
      await attempt();
    } catch (error: unknown) {
      job.running = false;
      if (isPermanent(error)) {
        this.dropped += 1;
        this.lastError = toBookshelfError(error).message;
        this.finish(job, 'dropped');
        return;
      }
      this.lastError = toBookshelfError(error, 'storage').message;
      if (job.dirty) {
        void this.run(job);
        return;
      }
      job.retries += 1;
      const delay = RETRY_DELAYS_MS[job.retries - 1];
      if (delay !== undefined) {
        job.timer = this.scheduler.set(() => {
          job.timer = null;
          void this.run(job);
        }, delay);
      }
      // After the last automatic retry the record stays queued until retryNow() or a new save.
      this.resolveWaiters(job, 'pending');
      this.notify();
      return;
    }
    job.running = false;
    if (job.dirty) {
      void this.run(job);
      return;
    }
    this.finish(job, 'saved');
  }

  private finish(job: Job, outcome: WriteOutcome): void {
    this.jobs.delete(job.key);
    this.resolveWaiters(job, outcome);
    this.notify();
  }

  private resolveWaiters(job: Job, outcome: WriteOutcome): void {
    const waiters = job.waiters.splice(0, job.waiters.length);
    for (const resolve of waiters) resolve(outcome);
  }

  private notify(): void {
    const status = this.status();
    for (const listener of this.listeners) listener(status);
  }
}

/** The one writer shared by the reader and the dashboard, so records survive closing the reader. */
export const readingWrites = new DurableWriter();
