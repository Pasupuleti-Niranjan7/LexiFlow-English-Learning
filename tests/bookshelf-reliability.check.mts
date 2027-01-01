// Automated checks for the Phase 5 corrections: chapter completion rules, save-failure handling
// (retry, no duplicates, no lost newest data, visible failures), and midnight refresh.
// Run with:
//   node tests/bookshelf-reliability.check.mts
// IndexedDB is provided by fake-indexeddb. Timers and clocks are fakes, so no real waiting happens.

import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import { after, before, beforeEach, test } from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SECOND = 1_000;
const MINUTE = 60 * SECOND;

type Loaded = Record<string, any>;
let server: Awaited<ReturnType<typeof createServer>>;
let dbModule: Loaded;
let repoModule: Loaded;
let visits: Loaded;
let writes: Loaded;
let localDay: Loaded;
let sessionModule: Loaded;
let errors: Loaded;
let db: IDBDatabase;
let factory: IDBFactory;
let name: string;
let repo: Loaded;

before(async () => {
  server = await createServer({ root, server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'silent' });
  const load = (id: string) => server.ssrLoadModule(path.join(root, id));
  dbModule = await load('src/bookshelf/db.ts');
  repoModule = await load('src/bookshelf/repository.ts');
  visits = await load('src/bookshelf/chapterVisits.ts');
  writes = await load('src/bookshelf/durableWrites.ts');
  localDay = await load('src/bookshelf/localDay.ts');
  sessionModule = await load('src/bookshelf/readingSession.ts');
  errors = await load('src/bookshelf/errors.ts');
});

after(async () => {
  db?.close();
  await server.close();
});

beforeEach(async () => {
  db?.close();
  factory = new IDBFactory();
  name = `reliability-${Math.random()}`;
  db = await dbModule.openBookshelfDb(factory, name);
  repo = new repoModule.BookshelfRepository(db);
});

/** Runs `fn` with a timezone, then restores the previous one. Node applies TZ changes at runtime. */
function withTimezone<T>(zone: string, fn: () => T): T {
  const previous = process.env.TZ;
  process.env.TZ = zone;
  try {
    return fn();
  } finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
}

const local = (year: number, month: number, day: number, hour = 0, minute = 0, second = 0): number =>
  new Date(year, month - 1, day, hour, minute, second).getTime();

// ---------------------------------------------------------------------------------------------
// Chapter completion
// ---------------------------------------------------------------------------------------------

const AT_START = { atStart: true, atEnd: false };
const MIDDLE = { atStart: false, atEnd: false };
const AT_END = { atStart: false, atEnd: true };
const ONE_SCREEN = { atStart: true, atEnd: true };

test('sequential reading completes each chapter once, at its end, after the dwell time', () => {
  const tracker = new visits.ChapterVisitTracker(0);
  let t = 0;
  const completed: number[] = [];
  for (let section = 0; section < 3; section += 1) {
    // Entering a chapter from its beginning is the first report of each visit.
    const entry = tracker.report(section, AT_START, t);
    assert.equal(entry, null, 'moving on does not complete the previous chapter by itself');
    t += 5 * SECOND;
    assert.equal(tracker.report(section, MIDDLE, t), null);
    t += 20 * SECOND;
    const done = tracker.report(section, AT_END, t);
    if (done !== null) completed.push(done);
    assert.equal(tracker.report(section, AT_END, t + SECOND), null, 'a second report of the same visit completes nothing new');
    t += 2 * SECOND;
  }
  assert.deepEqual(completed, [0, 1, 2]);
});

test('opening or leaving a chapter without reaching its end completes nothing', () => {
  const tracker = new visits.ChapterVisitTracker(0);
  assert.equal(tracker.report(0, AT_START, 0), null);
  assert.equal(tracker.report(0, MIDDLE, 30 * SECOND), null);
  assert.equal(tracker.report(1, AT_START, 60 * SECOND), null, 'moving to chapter 2 does not finish chapter 1');
  assert.equal(tracker.check(10 * MINUTE), null, 'a later timer cannot complete an unfinished chapter');
});

test('reaching the end before the dwell time waits for the dwell, then completes', () => {
  const tracker = new visits.ChapterVisitTracker(0);
  tracker.report(0, AT_START, 0);
  assert.equal(tracker.report(0, AT_END, 2 * SECOND), null, 'too soon after entering');
  assert.equal(tracker.waitMs(2 * SECOND), visits.CHAPTER_DWELL_MS - 2 * SECOND);
  assert.equal(tracker.check(9 * SECOND), null);
  assert.equal(tracker.check(visits.CHAPTER_DWELL_MS), 0, 'the timer check completes the chapter once the dwell is met');
  assert.equal(tracker.waitMs(visits.CHAPTER_DWELL_MS), null, 'nothing is waiting after completion');
});

test('skipped chapters are not completed: a jump to chapter 5 completes only chapter 5', () => {
  const tracker = new visits.ChapterVisitTracker(0);
  tracker.report(0, AT_START, 0);
  assert.equal(tracker.report(4, AT_START, 5 * SECOND), null, 'a jump from the contents list completes nothing');
  assert.equal(tracker.report(4, AT_END, 20 * SECOND), 4, 'reading chapter 5 to its end completes it');
  const read = new visits.ChapterVisitTracker(0, [4]);
  assert.equal(read.report(4, AT_START, 0), null, 'a chapter already completed is not completed again');
  assert.equal(read.report(4, AT_END, 30 * SECOND), null);
});

test('backward navigation never completes a chapter, even when it lands at the end', () => {
  const tracker = new visits.ChapterVisitTracker(5);
  tracker.report(5, AT_START, 0);
  assert.equal(tracker.report(4, AT_END, 5 * SECOND), null, 'going back to chapter 5 lands at its end');
  assert.equal(tracker.report(4, AT_END, 60 * SECOND), null, 'staying there does not complete it');
  assert.equal(tracker.check(10 * MINUTE), null);
});

test('going back and then reading forward through a chapter from its start does not complete it either', () => {
  const tracker = new visits.ChapterVisitTracker(2);
  assert.equal(tracker.report(1, AT_END, 0), null, 'backward entry');
  assert.equal(tracker.report(1, MIDDLE, 5 * SECOND), null);
  assert.equal(tracker.report(1, AT_END, 60 * SECOND), null, 'the visit began backward, so it never qualifies');
});

test('a contents-list jump to a chapter start, then reading to its end, completes it', () => {
  const tracker = new visits.ChapterVisitTracker(0);
  tracker.report(0, AT_START, 0);
  assert.equal(tracker.report(3, AT_START, 10 * SECOND), null);
  assert.equal(tracker.report(3, AT_END, 90 * SECOND), 3);
});

test('a contents-list jump into the middle of a chapter does not complete it', () => {
  const tracker = new visits.ChapterVisitTracker(0);
  tracker.report(0, AT_START, 0);
  assert.equal(tracker.report(3, MIDDLE, 5 * SECOND), null, 'the anchor lands mid-chapter');
  assert.equal(tracker.report(3, AT_END, 120 * SECOND), null, 'reading to the end does not count for a mid-chapter visit');
});

test('jumping from the contents list to a neighbouring chapter does not complete the one left', () => {
  const tracker = new visits.ChapterVisitTracker(0);
  tracker.report(0, AT_START, 0);
  assert.equal(tracker.report(1, AT_START, 2 * SECOND), null, 'contents jump to chapter 2');
  assert.equal(tracker.report(2, AT_START, 4 * SECOND), null, 'then straight to chapter 3');
  assert.equal(tracker.check(10 * MINUTE), null, 'neither chapter was read to its end');
});

test('a resumed mid-chapter position does not complete that chapter for this visit', () => {
  const tracker = new visits.ChapterVisitTracker(7);
  assert.equal(tracker.report(7, MIDDLE, 0), null, 'the book reopened in the middle of chapter 8');
  assert.equal(tracker.report(7, AT_END, 120 * SECOND), null);
});

test('a one-screen chapter needs the dwell time, so passing through it instantly does not count', () => {
  const tracker = new visits.ChapterVisitTracker(0);
  tracker.report(0, AT_START, 0);
  assert.equal(tracker.report(1, ONE_SCREEN, 200), null);
  assert.equal(tracker.report(2, AT_START, 400), null, 'moved on at once');
  assert.equal(tracker.check(10 * MINUTE), null, 'chapter 2 was visited for under a second');
  assert.equal(tracker.report(3, ONE_SCREEN, 500), null);
  assert.equal(tracker.check(500 + visits.CHAPTER_DWELL_MS), 3, 'staying long enough completes it');
});

test('chapters already completed for the book are skipped, and one completion is reported per visit', () => {
  const tracker = new visits.ChapterVisitTracker(0, [0, 2]);
  assert.equal(tracker.report(0, AT_START, 0), null);
  assert.equal(tracker.report(0, AT_END, 30 * SECOND), null, 'chapter 1 was completed in an earlier visit');
  tracker.report(1, AT_START, 40 * SECOND);
  assert.equal(tracker.report(1, AT_END, 90 * SECOND), 1);
  assert.equal(tracker.check(10 * MINUTE), null, 'the same visit is never completed twice');
  tracker.report(1, AT_START, 11 * MINUTE);
  assert.equal(tracker.report(1, AT_END, 12 * MINUTE), null, 'reopening a completed chapter records nothing new');
});

test('completion records are unique per book and section even if the rule fires twice', async () => {
  await addBook('book-1');
  const record = { id: 'book-1:1', bookId: 'book-1', sectionIndex: 1, date: '2026-12-31', completedAt: '2026-12-31T10:00:00.000Z' };
  assert.equal(await repo.recordChapterCompletion(record), true);
  assert.equal(await repo.recordChapterCompletion(record), false);
  assert.equal((await repo.listChapterCompletions()).length, 1);
});

// ---------------------------------------------------------------------------------------------
// Durable writes: retries, newest version, no duplicates, visible failures
// ---------------------------------------------------------------------------------------------

/** A scheduler whose timers are fired by the test, in the order they were set. */
function manualScheduler() {
  const queue: { handle: number; callback: () => void; ms: number }[] = [];
  let counter = 0;
  return {
    scheduler: {
      set: (callback: () => void, ms: number) => {
        counter += 1;
        queue.push({ handle: counter, callback, ms });
        return counter;
      },
      clear: (handle: unknown) => {
        const index = queue.findIndex(item => item.handle === handle);
        if (index >= 0) queue.splice(index, 1);
      },
    },
    pending: () => queue.length,
    delays: () => queue.map(item => item.ms),
    fireNext(): void {
      const next = queue.shift();
      assert.ok(next, 'a retry timer was expected');
      next.callback();
    },
  };
}

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const flush = async (): Promise<void> => {
  for (let i = 0; i < 20; i += 1) await new Promise(resolve => setImmediate(resolve));
};

test('a write that succeeds first time is saved once', async () => {
  const timers = manualScheduler();
  const writer = new writes.DurableWriter(timers.scheduler);
  let calls = 0;
  const outcome = await writer.save('session:a', async () => {
    calls += 1;
  });
  assert.equal(outcome, 'saved');
  assert.equal(calls, 1);
  assert.equal(timers.pending(), 0);
  assert.equal(writer.status().pending, 0);
});

test('a failed write is retried after the first backoff delay and then saved', async () => {
  const timers = manualScheduler();
  const writer = new writes.DurableWriter(timers.scheduler);
  let calls = 0;
  const attempt = async () => {
    calls += 1;
    if (calls === 1) throw new errors.BookshelfError('storage', 'disk busy');
  };
  const first = writer.save('session:a', attempt);
  assert.equal(await first, 'pending', 'the caller learns the write is still pending');
  assert.equal(writer.status().pending, 1, 'the failure is visible, not dropped');
  assert.equal(writer.status().lastError, 'disk busy');
  assert.deepEqual(timers.delays(), [writes.RETRY_DELAYS_MS[0]]);
  timers.fireNext();
  await flush();
  assert.equal(calls, 2);
  assert.equal(writer.status().pending, 0, 'saved on retry');
});

test('a newer version replaces the queued older one, so a retry never writes stale totals', async () => {
  const timers = manualScheduler();
  const writer = new writes.DurableWriter(timers.scheduler);
  const written: number[] = [];
  let failNext = true;
  const versioned = (total: number) => async () => {
    if (failNext) {
      failNext = false;
      throw new errors.BookshelfError('storage', 'busy');
    }
    written.push(total);
  };
  void writer.save('session:a', versioned(100));
  await flush();
  void writer.save('session:a', versioned(300));
  void writer.save('session:a', versioned(500));
  await flush();
  assert.equal(timers.pending(), 0, 'the newer save cancelled the old retry timer');
  // The first write (100) failed and was never saved. 300 ran at once (nothing was in flight), then 500.
  assert.deepEqual(written, [300, 500], 'no stale total is written after a newer one, and the failed 100 never saved');
  assert.equal(writer.status().pending, 0);
});

test('a version saved while a write is in flight is written after it, in order', async () => {
  const timers = manualScheduler();
  const writer = new writes.DurableWriter(timers.scheduler);
  const order: string[] = [];
  const firstGate = deferred();
  const first = writer.save('session:a', async () => {
    order.push('first-start');
    await firstGate.promise;
    order.push('first-end');
  });
  const second = writer.save('session:a', async () => {
    order.push('second');
  });
  await flush();
  assert.deepEqual(order, ['first-start'], 'the second write waits for the first');
  firstGate.resolve();
  assert.equal(await first, 'saved');
  assert.equal(await second, 'saved');
  assert.deepEqual(order, ['first-start', 'first-end', 'second']);
});

test('a permanent error drops the record and reports it, with no retry', async () => {
  const timers = manualScheduler();
  const writer = new writes.DurableWriter(timers.scheduler);
  const outcome = await writer.save('session:ghost', async () => {
    throw new errors.BookshelfError('not-found', 'This book is no longer in your library.');
  });
  assert.equal(outcome, 'dropped');
  assert.equal(timers.pending(), 0, 'no retry is scheduled for a permanent error');
  assert.deepEqual(writer.status(), { pending: 0, dropped: 1, lastError: 'This book is no longer in your library.' });
});

test('after the automatic retries are used up the record waits, and "Try again" retries it', async () => {
  const timers = manualScheduler();
  const writer = new writes.DurableWriter(timers.scheduler);
  let failures = writes.RETRY_DELAYS_MS.length + 1;
  let saved = 0;
  const attempt = async () => {
    if (failures > 0) {
      failures -= 1;
      throw new errors.BookshelfError('storage', 'still busy');
    }
    saved += 1;
  };
  assert.equal(await writer.save('session:a', attempt), 'pending');
  for (let i = 0; i < writes.RETRY_DELAYS_MS.length; i += 1) {
    timers.fireNext();
    await flush();
  }
  assert.equal(timers.pending(), 0, 'no more automatic retries');
  assert.equal(writer.status().pending, 1, 'the record is still kept');
  writer.retryNow();
  await flush();
  assert.equal(saved, 1);
  assert.equal(writer.status().pending, 0);
});

test('records with different keys are independent', async () => {
  const timers = manualScheduler();
  const writer = new writes.DurableWriter(timers.scheduler);
  const results = await Promise.all([
    writer.save('session:a', async () => {
      throw new errors.BookshelfError('storage', 'busy');
    }),
    writer.save('session:b', async () => undefined),
  ]);
  assert.deepEqual(results, ['pending', 'saved']);
  assert.equal(writer.status().pending, 1);
});

test('subscribers see the current status straight away and after every change', async () => {
  const timers = manualScheduler();
  const writer = new writes.DurableWriter(timers.scheduler);
  const seen: number[] = [];
  const unsubscribe = writer.subscribe((status: { pending: number }) => seen.push(status.pending));
  await writer.save('session:a', async () => {
    throw new errors.BookshelfError('storage', 'busy');
  });
  assert.deepEqual(seen.slice(0, 1), [0], 'the current status is shared straight away');
  assert.equal(seen[seen.length - 1], 1, 'the failure is reported to subscribers');
  unsubscribe();
  const before = seen.length;
  timers.fireNext();
  await flush();
  assert.equal(seen.length, before, 'no updates after unsubscribing');
});

// A repository wrapper that fails the first N writes with a storage error, as a full or busy database would.
function flakyRepo(inner: Loaded, failures: number) {
  let remaining = failures;
  const maybeFail = () => {
    if (remaining > 0) {
      remaining -= 1;
      throw new errors.BookshelfError('storage', 'Your change could not be saved. Nothing was changed.');
    }
  };
  return {
    putReadingSession: async (session: unknown) => {
      maybeFail();
      return inner.putReadingSession(session);
    },
    recordChapterCompletion: async (record: unknown) => {
      maybeFail();
      return inner.recordChapterCompletion(record);
    },
  };
}

/** Mirrors how the reader saves a session: each snapshot is queued under the session id. */
function saveSnapshot(writer: Loaded, target: Loaded, snapshot: Record<string, unknown>) {
  return writer.save(`session:${snapshot.id}`, async () => {
    await target.putReadingSession(snapshot);
  });
}

function snapshotOf(id: string, bookId: string, totalMs: number, updated: string) {
  return { id, bookId, startedAt: '2026-06-01T08:00:00.000Z', updatedAt: updated, open: true, days: { '2026-06-01': totalMs } };
}

test('a session whose saves fail twice is stored exactly once, with the latest total', async () => {
  await addBook('book-1');
  const timers = manualScheduler();
  const writer = new writes.DurableWriter(timers.scheduler);
  const target = flakyRepo(repo, 2);
  const first = saveSnapshot(writer, target, snapshotOf('s1', 'book-1', MINUTE, '2026-06-01T08:01:00.000Z'));
  assert.equal(await first, 'pending');
  saveSnapshot(writer, target, snapshotOf('s1', 'book-1', 3 * MINUTE, '2026-06-01T08:03:00.000Z'));
  await flush();
  // The newer snapshot replaced the failed one and has its own attempt; make it retry past the injected failure.
  while (writer.status().pending > 0 && timers.pending() > 0) {
    timers.fireNext();
    await flush();
  }
  writer.retryNow();
  await flush();
  const rows = await repo.listReadingSessions();
  assert.equal(rows.length, 1, 'no duplicate session row');
  assert.equal(sessionModule.totalMs(rows[0].days), 3 * MINUTE, 'the newest total is stored');
  assert.equal(writer.status().pending, 0);
});

test('a retry after a failed save writes the same session id, so no second row appears', async () => {
  await addBook('book-1');
  const timers = manualScheduler();
  const writer = new writes.DurableWriter(timers.scheduler);
  const target = flakyRepo(repo, 1);
  assert.equal(await saveSnapshot(writer, target, snapshotOf('s2', 'book-1', 2 * MINUTE, '2026-06-01T08:02:00.000Z')), 'pending');
  timers.fireNext();
  await flush();
  assert.equal(writer.status().pending, 0);
  const rows = await repo.listReadingSessions();
  assert.deepEqual(rows.map((row: { id: string }) => row.id), ['s2']);
});

test('a failed chapter completion is retried and recorded exactly once', async () => {
  await addBook('book-1');
  const timers = manualScheduler();
  const writer = new writes.DurableWriter(timers.scheduler);
  const target = flakyRepo(repo, 1);
  const record = { id: 'book-1:0', bookId: 'book-1', sectionIndex: 0, date: '2026-12-31', completedAt: '2026-12-31T10:00:00.000Z' };
  const outcome = writer.save(`completion:${record.id}`, async () => {
    await target.recordChapterCompletion(record);
  });
  assert.equal(await outcome, 'pending');
  timers.fireNext();
  await flush();
  assert.equal((await repo.listChapterCompletions()).length, 1);
});

test('a record whose book was deleted while it waited is dropped, and no ghost row is created', async () => {
  const timers = manualScheduler();
  const writer = new writes.DurableWriter(timers.scheduler);
  const target = flakyRepo(repo, 0);
  const outcome = await saveSnapshot(writer, target, snapshotOf('s3', 'deleted-book', MINUTE, '2026-06-01T08:01:00.000Z'));
  assert.equal(outcome, 'dropped');
  assert.equal((await repo.listReadingSessions()).length, 0);
  assert.equal(writer.status().dropped, 1);
});

test('time is never invented: a session with no observed time saves nothing, even when writes fail', () => {
  const saved: unknown[] = [];
  const controller = sessionModule.createSessionController({
    id: 's4',
    bookId: 'book-1',
    now: 0,
    visible: false,
    save: (row: unknown) => saved.push(row),
  });
  controller.heartbeat(10 * MINUTE);
  controller.stop(10 * MINUTE);
  assert.equal(saved.length, 0);
});

// ---------------------------------------------------------------------------------------------
// Midnight: the local day rolls over while the page stays open
// ---------------------------------------------------------------------------------------------

/** A fake clock and timers. Timers fire in time order as the clock advances. */
function fakeClock(start: number) {
  let now = start;
  let counter = 0;
  const timers = new Map<number, { at: number; callback: () => void }>();
  return {
    now: () => now,
    timer: {
      set: (callback: () => void, ms: number) => {
        counter += 1;
        timers.set(counter, { at: now + ms, callback });
        return counter;
      },
      clear: (handle: unknown) => {
        timers.delete(handle as number);
      },
    },
    pending: () => timers.size,
    advance(ms: number): void {
      const target = now + ms;
      for (;;) {
        let due: { id: number; at: number; callback: () => void } | null = null;
        for (const [id, timer] of timers) {
          if (timer.at <= target && (due === null || timer.at < due.at)) due = { id, ...timer };
        }
        if (due === null) break;
        timers.delete(due.id);
        now = due.at;
        due.callback();
      }
      now = target;
    },
    /** Moves the clock without firing timers, as a device that slept does. */
    jump(ms: number): void {
      now += ms;
    },
  };
}

test('the day changes at local midnight, once, and the next midnight is scheduled with no polling', () => {
  withTimezone('America/New_York', () => {
    const clock = fakeClock(local(2026, 12, 31, 23, 0));
    const changes: string[] = [];
    const watcher = localDay.createDayWatcher({ now: clock.now, timer: clock.timer, onChange: (day: string) => changes.push(day) });
    watcher.start();
    assert.equal(watcher.current(), '2026-12-31');
    assert.equal(clock.pending(), 1, 'exactly one timer is set');
    clock.advance(59 * MINUTE);
    assert.deepEqual(changes, [], 'no change before midnight');
    clock.advance(2 * MINUTE);
    assert.deepEqual(changes, ['2027-01-01'], 'one change at midnight, across the year boundary');
    assert.equal(clock.pending(), 1, 'the next midnight is scheduled again');
    clock.advance(24 * 60 * MINUTE);
    assert.deepEqual(changes, ['2027-01-01', '2027-01-02']);
    watcher.stop();
    assert.equal(clock.pending(), 0, 'stopping clears the timer');
  });
});

test('a timer that fires slightly early does not change the day and is rescheduled for midnight', () => {
  withTimezone('America/New_York', () => {
    let now = local(2026, 3, 7, 23, 59, 30);
    const scheduled: { callback: () => void; ms: number }[] = [];
    const changes: string[] = [];
    const watcher = localDay.createDayWatcher({
      now: () => now,
      timer: {
        set: (callback: () => void, ms: number) => {
          scheduled.push({ callback, ms });
          return scheduled.length;
        },
        clear: () => undefined,
      },
      onChange: (day: string) => changes.push(day),
    });
    watcher.start();
    assert.equal(scheduled.length, 1);
    assert.equal(scheduled[0].ms, 31 * SECOND, 'midnight is 30 s away, plus the 1 s margin');
    // The timer fires while the clock still reads 23:59:59, before midnight.
    now = local(2026, 3, 7, 23, 59, 59);
    scheduled[0].callback();
    assert.deepEqual(changes, [], 'the day has not changed yet, so nothing is reported');
    assert.equal(scheduled.length, 2, 'the next attempt is scheduled');
    assert.equal(scheduled[1].ms, 2 * SECOND, 'it is aimed just past midnight');
    now = local(2026, 3, 8, 0, 0, 2);
    scheduled[1].callback();
    assert.deepEqual(changes, ['2026-03-08']);
  });
});

test('a daylight-saving spring-forward day still rolls over at the correct midnight', () => {
  withTimezone('America/New_York', () => {
    const clock = fakeClock(local(2026, 3, 8, 1, 0));
    const changes: string[] = [];
    const watcher = localDay.createDayWatcher({ now: clock.now, timer: clock.timer, onChange: (day: string) => changes.push(day) });
    watcher.start();
    // From 01:00 EST the day is 23 real hours long, so 23:59 local is 21 h 59 min later.
    clock.advance(21 * 60 * MINUTE + 59 * MINUTE);
    assert.deepEqual(changes, [], 'still 8 March at 23:59 local');
    clock.advance(2 * MINUTE);
    assert.deepEqual(changes, ['2026-03-09']);
  });
});

test('a daylight-saving fall-back day (25 hours) rolls over only after its full length', () => {
  withTimezone('America/New_York', () => {
    const clock = fakeClock(local(2026, 11, 1, 0, 0));
    const changes: string[] = [];
    const watcher = localDay.createDayWatcher({ now: clock.now, timer: clock.timer, onChange: (day: string) => changes.push(day) });
    watcher.start();
    clock.advance(24 * 60 * MINUTE);
    assert.deepEqual(changes, [], 'at 23:00 the same day is still running');
    clock.advance(61 * MINUTE);
    assert.deepEqual(changes, ['2026-11-02']);
  });
});

test('a timezone that skipped a whole day (Samoa, 2011) moves straight from 29 to 31 December', () => {
  withTimezone('Pacific/Apia', () => {
    const clock = fakeClock(local(2011, 12, 29, 23, 0));
    const changes: string[] = [];
    const watcher = localDay.createDayWatcher({ now: clock.now, timer: clock.timer, onChange: (day: string) => changes.push(day) });
    watcher.start();
    assert.equal(watcher.current(), '2011-12-29');
    clock.advance(61 * MINUTE);
    assert.deepEqual(changes, ['2011-12-31'], 'the skipped day does not exist in this timezone');
  });
});

test('a device that slept across several midnights catches up with one change when checked', () => {
  withTimezone('Asia/Kolkata', () => {
    const clock = fakeClock(local(2026, 12, 30, 12, 0));
    const changes: string[] = [];
    const watcher = localDay.createDayWatcher({ now: clock.now, timer: clock.timer, onChange: (day: string) => changes.push(day) });
    watcher.start();
    clock.jump(3 * 24 * 60 * MINUTE);
    watcher.refresh();
    assert.deepEqual(changes, ['2027-01-02'], 'one change to the current day, not one per missed day');
    watcher.refresh();
    assert.deepEqual(changes, ['2027-01-02'], 'a repeated check changes nothing');
    assert.equal(clock.pending(), 1, 'the next midnight is scheduled after the catch-up');
  });
});

test('the day watcher does nothing after it is stopped', () => {
  withTimezone('UTC', () => {
    const clock = fakeClock(local(2026, 6, 1, 23, 0));
    const changes: string[] = [];
    const watcher = localDay.createDayWatcher({ now: clock.now, timer: clock.timer, onChange: (day: string) => changes.push(day) });
    watcher.start();
    watcher.stop();
    clock.advance(2 * 60 * MINUTE);
    watcher.refresh();
    assert.deepEqual(changes, []);
    assert.equal(clock.pending(), 0);
  });
});

test('the dashboard totals roll over when the day changes: today empties and the streak stays', async () => {
  const statsModule = await server.ssrLoadModule(path.join(root, 'src/bookshelf/readingStats.ts'));
  const goalsModule = await server.ssrLoadModule(path.join(root, 'src/bookshelf/readingGoals.ts'));
  const book = { id: 'b', title: 'B', author: '', language: 'en', description: '', format: 'epub', fileName: 'b.epub', fileSize: 1, contentHash: 'h', addedAt: '2026-01-01T00:00:00.000Z', lastOpenedAt: null, status: 'current', hasCover: false, sectionCount: 3, warnings: [] };
  const sessions = [
    { id: 's1', bookId: 'b', startedAt: '2026-12-31T08:00:00.000Z', updatedAt: '2026-12-31T08:30:00.000Z', open: false, days: { '2026-12-30': 10 * MINUTE, '2026-12-31': 30 * MINUTE } },
  ];
  const base = { books: [book], progress: new Map(), sessions, completions: [] };
  const sameDay = statsModule.summarise({ ...base, today: '2026-12-31' });
  const nextDay = statsModule.summarise({ ...base, today: '2027-01-01' });
  assert.equal(sameDay.today.minutes, 30);
  assert.equal(nextDay.today.minutes, 0, 'today starts again at zero');
  assert.equal(nextDay.days[5].minutes, 30, 'yesterday keeps its time');
  assert.equal(nextDay.streak.current, 2, 'the streak continues into the new day');
  const goal = goalsModule.goalStatus({ enabled: true, target: 30 }, nextDay.today.minutes);
  assert.equal(goal.remaining, 30, 'the daily goal starts again');
});

// ---------------------------------------------------------------------------------------------
// Helpers

async function addBook(id: string): Promise<void> {
  const record = {
    id,
    title: `Book ${id}`,
    author: 'A',
    language: 'en',
    description: '',
    format: 'epub' as const,
    fileName: `${id}.epub`,
    fileSize: 4,
    contentHash: `hash-${id}`,
    addedAt: '2026-01-01T00:00:00.000Z',
    lastOpenedAt: null,
    status: 'current' as const,
    hasCover: false,
    sectionCount: 10,
    warnings: [],
  };
  await repo.addBookBundle({ book: record, file: { bookId: id, data: new Uint8Array([1, 2, 3, 4]).buffer, mediaType: 'application/epub+zip' }, cover: null });
}

test('legacy book rows remain visible when newer optional metadata fields are absent', async () => {
  const legacyName = `legacy-books-${Math.random()}`;
  const legacyDb = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = factory.open(legacyName, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('books', { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const write = legacyDb.transaction('books', 'readwrite');
  write.objectStore('books').put({
    id: 'legacy-book', title: 'Older Book', author: 'A. Writer', format: 'epub', fileName: 'older.epub',
    fileSize: 1234, addedAt: '2025-01-01T00:00:00.000Z', status: 'want', hasCover: false,
  });
  await new Promise<void>((resolve, reject) => {
    write.oncomplete = () => resolve();
    write.onerror = () => reject(write.error);
    write.onabort = () => reject(write.error);
  });
  legacyDb.close();

  const upgraded = await dbModule.openBookshelfDb(factory, legacyName);
  const upgradedRepo = new repoModule.BookshelfRepository(upgraded);
  const books = await upgradedRepo.listBooks();
  assert.equal(books.length, 1);
  assert.equal(books[0].id, 'legacy-book');
  assert.equal(books[0].sectionCount, 1);
  assert.deepEqual(books[0].warnings, []);
  const report = await upgradedRepo.checkIntegrity();
  assert.deepEqual(report.booksDamaged, []);
  upgraded.close();
});

test('existing books store receives missing indexes during upgrade and accepts new books', async () => {
  const legacyName = `legacy-index-${Math.random()}`;
  const legacyDb = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = factory.open(legacyName, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('books', { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  legacyDb.close();
  const upgraded = await dbModule.openBookshelfDb(factory, legacyName);
  const store = upgraded.transaction('books', 'readonly').objectStore('books');
  assert.equal(store.indexNames.contains('contentHash'), true);
  assert.equal(store.indexNames.contains('status'), true);
  const upgradedRepo = new repoModule.BookshelfRepository(upgraded);
  await upgradedRepo.addBookBundle({
    book: { id: 'new-book', title: 'New Book', author: '', language: '', description: '', format: 'epub', fileName: 'new.epub', fileSize: 4, contentHash: 'hash-new', addedAt: new Date().toISOString(), lastOpenedAt: null, status: 'want', hasCover: false, sectionCount: 1, warnings: [] },
    file: { bookId: 'new-book', data: new ArrayBuffer(4), mediaType: 'application/epub+zip' },
    cover: null,
  });
  assert.equal((await upgradedRepo.listBooks()).some(book => book.id === 'new-book'), true);
  upgraded.close();
});
