// Automated checks for Bookshelf Phase 5: reading goals, statistics, reading history, and active
// reading-time tracking. Covers calendar and timezone rules, interruptions, duplicate prevention,
// persistence, invalid records, and deleted books. Run with:
//   node tests/bookshelf-activity.check.mts
// IndexedDB is provided by fake-indexeddb. No browser, network, or React rendering is needed. The
// React wiring (DOM listeners) is a thin layer over the controller tested here.

import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import { after, before, beforeEach, test } from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

type Loaded = Record<string, any>;
let server: Awaited<ReturnType<typeof createServer>>;
let db: Loaded;
let dbModule: Loaded;
let repoModule: Loaded;
let localDate: Loaded;
let sessionModule: Loaded;
let goalsModule: Loaded;
let statsModule: Loaded;
let factory: IDBFactory;
let name: string;
let repo: Loaded;

const MIN = 60_000;

before(async () => {
  server = await createServer({ root, server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'silent' });
  const load = (id: string) => server.ssrLoadModule(path.join(root, id));
  dbModule = await load('src/bookshelf/db.ts');
  repoModule = await load('src/bookshelf/repository.ts');
  localDate = await load('src/bookshelf/localDate.ts');
  sessionModule = await load('src/bookshelf/readingSession.ts');
  goalsModule = await load('src/bookshelf/readingGoals.ts');
  statsModule = await load('src/bookshelf/readingStats.ts');
});

after(async () => {
  db?.close();
  await server.close();
});

beforeEach(async () => {
  db?.close();
  factory = new IDBFactory();
  name = `activity-${Math.random()}`;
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

/** A local-time instant, built with the current TZ. */
const local = (year: number, month: number, day: number, hour = 0, minute = 0): number => new Date(year, month - 1, day, hour, minute).getTime();

function book(id = 'book-1', overrides: Record<string, unknown> = {}) {
  return {
    id,
    title: `Book ${id}`,
    author: 'A. Writer',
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
    ...overrides,
  };
}

async function addBook(id = 'book-1', overrides: Record<string, unknown> = {}) {
  const record = book(id, overrides);
  await repo.addBookBundle({ book: record, file: { bookId: id, data: new Uint8Array([1, 2, 3, 4]).buffer, mediaType: 'application/epub+zip' }, cover: null });
  return record;
}

function session(id: string, bookId: string, days: Record<string, number>, overrides: Record<string, unknown> = {}) {
  return {
    id,
    bookId,
    startedAt: '2026-06-01T08:00:00.000Z',
    updatedAt: '2026-06-01T08:30:00.000Z',
    open: false,
    days,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------------------------
// Calendar helpers and timezones
// ---------------------------------------------------------------------------------------------

test('local dates use the local calendar day, not UTC', () => {
  withTimezone('Pacific/Apia', () => {
    // 2026-12-31 10:00 in Samoa is still 2026-12-30 in UTC; the local day must win.
    assert.equal(localDate.localDateKey(new Date('2026-12-30T22:00:00Z')), '2026-12-31');
  });
  withTimezone('America/Los_Angeles', () => {
    assert.equal(localDate.localDateKey(new Date('2026-12-31T06:30:00Z')), '2026-12-30');
  });
});

test('day arithmetic crosses month and year boundaries', () => {
  assert.equal(localDate.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(localDate.addDays('2027-01-01', -1), '2026-12-31');
  assert.equal(localDate.addDays('2026-02-27', 2), '2026-03-01', '2026 is not a leap year');
  assert.equal(localDate.addDays('2028-02-28', 1), '2028-02-29', '2028 is a leap year');
});

test('weeks start on Monday, including across a year boundary', () => {
  assert.equal(localDate.weekStartKey('2026-12-31'), '2026-12-28', '31 Dec 2026 is a Thursday');
  assert.equal(localDate.weekStartKey('2027-01-03'), '2026-12-28', 'Sunday belongs to the week that began on the Monday before');
  assert.equal(localDate.weekStartKey('2027-01-04'), '2027-01-04');
});

test('the next local midnight is correct on a daylight-saving spring-forward day', () => {
  withTimezone('America/New_York', () => {
    const start = local(2026, 3, 8, 1, 30);
    const midnight = localDate.nextLocalMidnight(start);
    assert.equal(midnight, local(2026, 3, 9, 0, 0));
  });
});

test('isDateKey rejects anything that is not a YYYY-MM-DD key', () => {
  assert.equal(localDate.isDateKey('2026-12-31'), true);
  for (const bad of ['2026-1-1', '31/12/2026', '2026-12-31T00:00', 42, null]) assert.equal(localDate.isDateKey(bad), false);
});

// ---------------------------------------------------------------------------------------------
// Active reading time: the tracker rules
// ---------------------------------------------------------------------------------------------

test('counts active time while the user is active, with one input per minute', () => {
  withTimezone('UTC', () => {
    const start = Date.UTC(2026, 5, 1, 10, 0);
    const tracker = sessionModule.createTracker(start, true);
    for (let minute = 1; minute <= 10; minute += 1) {
      sessionModule.touch(tracker, start + minute * MIN);
    }
    sessionModule.pause(tracker, start + 10 * MIN);
    assert.equal(sessionModule.totalMs(tracker.days), 10 * MIN);
  });
});

test('time while the page is hidden is not counted', () => {
  withTimezone('UTC', () => {
    const start = Date.UTC(2026, 5, 1, 10, 0);
    const tracker = sessionModule.createTracker(start, true);
    sessionModule.pause(tracker, start + 2 * MIN); // tab hidden after 2 minutes
    sessionModule.resume(tracker, start + 12 * MIN); // back after 10 minutes away
    sessionModule.touch(tracker, start + 12 * MIN + 30_000);
    sessionModule.pause(tracker, start + 13 * MIN);
    assert.equal(sessionModule.totalMs(tracker.days), 2 * MIN + 30_000 + 30_000, '2 min before hiding, then 30 s and 30 s after returning');
  });
});

test('a page that starts hidden counts nothing until it becomes visible', () => {
  withTimezone('UTC', () => {
    const start = Date.UTC(2026, 5, 1, 10, 0);
    const tracker = sessionModule.createTracker(start, false);
    sessionModule.credit(tracker, start + 20 * MIN);
    assert.equal(sessionModule.totalMs(tracker.days), 0);
    sessionModule.resume(tracker, start + 20 * MIN);
    sessionModule.pause(tracker, start + 21 * MIN);
    assert.equal(sessionModule.totalMs(tracker.days), MIN);
  });
});

test('idle time is not counted beyond the idle limit', () => {
  withTimezone('UTC', () => {
    const start = Date.UTC(2026, 5, 1, 10, 0);
    const tracker = sessionModule.createTracker(start, true);
    // Heartbeats every 30 s for 20 minutes with no input: only the idle limit may count.
    for (let t = 30_000; t <= 20 * MIN; t += 30_000) sessionModule.credit(tracker, start + t);
    assert.equal(sessionModule.totalMs(tracker.days), sessionModule.IDLE_LIMIT_MS);
  });
});

test('activity after idle resumes counting without the idle gap', () => {
  withTimezone('UTC', () => {
    const start = Date.UTC(2026, 5, 1, 10, 0);
    const tracker = sessionModule.createTracker(start, true);
    for (let t = 30_000; t <= 20 * MIN; t += 30_000) sessionModule.credit(tracker, start + t);
    sessionModule.touch(tracker, start + 20 * MIN);
    sessionModule.pause(tracker, start + 21 * MIN);
    assert.equal(sessionModule.totalMs(tracker.days), sessionModule.IDLE_LIMIT_MS + MIN, 'idle gap of 15 min is excluded');
  });
});

test('input while hidden does not restart the clock', () => {
  withTimezone('UTC', () => {
    const start = Date.UTC(2026, 5, 1, 10, 0);
    const tracker = sessionModule.createTracker(start, true);
    sessionModule.pause(tracker, start + MIN);
    sessionModule.touch(tracker, start + 5 * MIN);
    sessionModule.resume(tracker, start + 6 * MIN);
    sessionModule.pause(tracker, start + 7 * MIN);
    assert.equal(sessionModule.totalMs(tracker.days), 2 * MIN, 'only the two visible minutes');
  });
});

test('a session that crosses local midnight is split between the two days', () => {
  withTimezone('Asia/Kolkata', () => {
    const tracker = sessionModule.createTracker(local(2026, 12, 31, 23, 50), true);
    for (let t = local(2026, 12, 31, 23, 51); t <= local(2027, 1, 1, 0, 20); t += MIN) sessionModule.touch(tracker, t);
    sessionModule.pause(tracker, local(2027, 1, 1, 0, 20));
    assert.deepEqual(tracker.days, { '2026-12-31': 10 * MIN, '2027-01-01': 20 * MIN });
  });
});

test('a session across the spring-forward gap counts only real elapsed time', () => {
  withTimezone('America/New_York', () => {
    // 01:30 to 03:30 local on 8 March 2026. The clock skips 02:00–03:00, so 1 hour really passed.
    const tracker = sessionModule.createTracker(local(2026, 3, 8, 1, 30), true);
    for (let t = local(2026, 3, 8, 1, 30) + MIN; t <= local(2026, 3, 8, 3, 30); t += MIN) {
      if (t > local(2026, 3, 8, 1, 30) + 90 * MIN) break;
      sessionModule.touch(tracker, t);
    }
    sessionModule.pause(tracker, local(2026, 3, 8, 3, 30));
    assert.equal(sessionModule.totalMs(tracker.days), 60 * MIN);
    assert.deepEqual(Object.keys(tracker.days), ['2026-03-08']);
  });
});

test('a session across the fall-back repeat counts the repeated hour as real time', () => {
  withTimezone('America/New_York', () => {
    // 00:30 EDT to 03:00 EST on 1 November 2026: 3.5 real hours.
    const startMs = Date.parse('2026-11-01T04:30:00Z');
    const endMs = Date.parse('2026-11-01T08:00:00Z');
    const tracker = sessionModule.createTracker(startMs, true);
    for (let t = startMs + MIN; t <= endMs; t += MIN) sessionModule.touch(tracker, t);
    sessionModule.pause(tracker, endMs);
    assert.equal(sessionModule.totalMs(tracker.days), 210 * MIN);
    assert.deepEqual(Object.keys(tracker.days), ['2026-11-01']);
  });
});

test('a session across the year boundary files time under both years', () => {
  withTimezone('UTC', () => {
    const tracker = sessionModule.createTracker(Date.UTC(2026, 11, 31, 23, 59), true);
    sessionModule.touch(tracker, Date.UTC(2026, 11, 31, 23, 59) + 30_000);
    sessionModule.pause(tracker, Date.UTC(2027, 0, 1, 0, 1));
    // 23:59:00–23:59:30 is 30 s, then 23:59:30–00:01:00 is 30 s on 31 Dec and 60 s on 1 Jan.
    assert.deepEqual(tracker.days, { '2026-12-31': 60_000, '2027-01-01': 60_000 });
  });
});

test('the same instant gives different local days in different timezones', () => {
  const instant = Date.parse('2026-12-31T20:00:00Z');
  assert.equal(withTimezone('Pacific/Apia', () => localDate.localDateKey(instant)), '2027-01-01');
  assert.equal(withTimezone('America/Los_Angeles', () => localDate.localDateKey(instant)), '2026-12-31');
});

// ---------------------------------------------------------------------------------------------
// Session controller: duplicates, background, interruptions
// ---------------------------------------------------------------------------------------------

test('a controller saves only when the counted total changes, never twice for one state', () => {
  withTimezone('UTC', () => {
    const saved: Record<string, unknown>[] = [];
    const start = Date.UTC(2026, 5, 1, 10, 0);
    const controller = sessionModule.createSessionController({ id: 's1', bookId: 'b', now: start, visible: true, save: (row: Record<string, unknown>) => saved.push(row) });
    controller.heartbeat(start + 30_000);
    controller.heartbeat(start + 30_000); // same instant: no new time, so nothing new is saved
    assert.equal(saved.length, 1, 'a heartbeat with time observed saves once; a repeat with no new time does not');
    assert.equal(saved[0].open, true);
  });
});

test('stopping twice, or acting after stop, does not create extra records or time', () => {
  withTimezone('UTC', () => {
    const saved: Record<string, any>[] = [];
    const start = Date.UTC(2026, 5, 1, 10, 0);
    const controller = sessionModule.createSessionController({ id: 's2', bookId: 'b', now: start, visible: true, save: (row: Record<string, unknown>) => saved.push(row) });
    controller.activity(start + MIN);
    controller.stop(start + 2 * MIN);
    const afterFirstStop = saved.length;
    controller.stop(start + 10 * MIN);
    controller.activity(start + 11 * MIN);
    controller.heartbeat(start + 12 * MIN);
    controller.visibility(false, start + 13 * MIN);
    assert.equal(saved.length, afterFirstStop, 'nothing is saved after the session has stopped');
    assert.equal(saved[saved.length - 1].open, false);
    assert.equal(sessionModule.totalMs(saved[saved.length - 1].days), 2 * MIN);
  });
});

test('a session that never observed any time writes nothing', () => {
  withTimezone('UTC', () => {
    const saved: unknown[] = [];
    const start = Date.UTC(2026, 5, 1, 10, 0);
    const controller = sessionModule.createSessionController({ id: 's3', bookId: 'b', now: start, visible: false, save: (row: unknown) => saved.push(row) });
    controller.heartbeat(start + 10 * MIN);
    controller.stop(start + 10 * MIN);
    assert.equal(saved.length, 0, 'a session opened in a hidden tab and never shown records nothing');
  });
});

test('hiding the page checkpoints the time so far, and hidden time is not added later', () => {
  withTimezone('UTC', () => {
    const saved: Record<string, any>[] = [];
    const start = Date.UTC(2026, 5, 1, 10, 0);
    const controller = sessionModule.createSessionController({ id: 's4', bookId: 'b', now: start, visible: true, save: (row: Record<string, unknown>) => saved.push(row) });
    controller.activity(start + 3 * MIN);
    controller.visibility(false, start + 4 * MIN);
    const atHide = saved[saved.length - 1];
    controller.heartbeat(start + 20 * MIN);
    controller.visibility(true, start + 20 * MIN);
    controller.stop(start + 21 * MIN);
    const last = saved[saved.length - 1];
    assert.equal(sessionModule.totalMs(atHide.days), 4 * MIN, 'time up to hiding');
    assert.equal(sessionModule.totalMs(last.days), 4 * MIN + MIN, 'the hidden 16 minutes are not counted; 1 minute after returning is');
  });
});

test('an unexpected interruption keeps only the checkpointed time, and closing the stale session invents nothing', async () => {
  await addBook('book-1');
  const start = Date.UTC(2026, 5, 1, 10, 0);
  const saved: Record<string, any>[] = [];
  const controller = sessionModule.createSessionController({ id: 'crash', bookId: 'book-1', now: start, visible: true, save: (row: Record<string, unknown>) => saved.push(row) });
  for (let t = 1; t <= 5; t += 1) controller.activity(start + t * MIN);
  controller.heartbeat(start + 5 * MIN + 30_000);
  // The tab dies here: no stop. The last checkpoint is the only thing that reached storage.
  await repo.putReadingSession(saved[saved.length - 1]);
  const checkpointed = sessionModule.totalMs(saved[saved.length - 1].days);
  const closed = await repo.closeStaleReadingSessions(new Date(start + 20 * MIN));
  assert.equal(closed, 1);
  const [row] = await repo.listReadingSessions();
  assert.equal(row.open, false, 'the interrupted session is closed');
  assert.equal(sessionModule.totalMs(row.days), checkpointed, 'no time is added during recovery');
});

test('a session that is still fresh is not closed by the recovery pass', async () => {
  await addBook('book-1');
  const start = Date.UTC(2026, 5, 1, 10, 0);
  await repo.putReadingSession(session('live', 'book-1', { '2026-06-01': MIN }, { open: true, updatedAt: new Date(start).toISOString() }));
  assert.equal(await repo.closeStaleReadingSessions(new Date(start + 60_000)), 0);
  assert.equal((await repo.listReadingSessions())[0].open, true);
});

// ---------------------------------------------------------------------------------------------
// Goals
// ---------------------------------------------------------------------------------------------

test('goal defaults are off, and malformed goals fall back per goal', () => {
  const defaults = goalsModule.sanitizeGoals(undefined);
  assert.deepEqual(defaults, goalsModule.DEFAULT_GOALS);
  assert.equal(defaults.minutes.enabled, false);
  const partly = goalsModule.sanitizeGoals({ minutes: { enabled: true, target: 45 }, chapters: { enabled: 'yes', target: 2.5 } });
  assert.deepEqual(partly, { minutes: { enabled: true, target: 45 }, chapters: { enabled: false, target: 1 } });
  assert.deepEqual(goalsModule.sanitizeGoals({ minutes: { enabled: true, target: 9999 } }).minutes, { enabled: true, target: 30 });
  assert.deepEqual(goalsModule.sanitizeGoals('nonsense'), goalsModule.DEFAULT_GOALS);
});

test('validateTarget accepts whole numbers within the limits and refuses the rest', () => {
  assert.deepEqual(goalsModule.validateTarget('minutes', ' 30 '), { ok: true, value: 30 });
  assert.deepEqual(goalsModule.validateTarget('chapters', '50'), { ok: true, value: 50 });
  for (const bad of ['', 'abc', '1.5', '-5', '4', '601', '1e2']) {
    assert.equal(goalsModule.validateTarget('minutes', bad).ok, false, `minutes rejects ${JSON.stringify(bad)}`);
  }
  assert.equal(goalsModule.validateTarget('chapters', '51').ok, false);
  assert.equal(goalsModule.validateTarget('chapters', '0').ok, false);
});

test('goal status reports done, remaining, and completion without going negative', () => {
  const partial = goalsModule.goalStatus({ enabled: true, target: 30 }, 12);
  assert.deepEqual([partial.done, partial.remaining, partial.complete], [12, 18, false]);
  assert.ok(Math.abs(partial.fraction - 0.4) < 1e-9);
  const met = goalsModule.goalStatus({ enabled: true, target: 30 }, 45);
  assert.deepEqual([met.remaining, met.complete, met.fraction], [0, true, 1]);
  const none = goalsModule.goalStatus({ enabled: true, target: 1 }, 0);
  assert.deepEqual([none.remaining, none.complete], [1, false]);
});

test('goals persist in the preferences store and survive a reload', async () => {
  await repo.putReadingGoals({ minutes: { enabled: true, target: 40 }, chapters: { enabled: true, target: 2 } });
  db.close();
  db = await dbModule.openBookshelfDb(factory, name);
  repo = new repoModule.BookshelfRepository(db);
  assert.deepEqual(await repo.getReadingGoals(), { minutes: { enabled: true, target: 40 }, chapters: { enabled: true, target: 2 } });
});

test('malformed stored goals fall back per field, and are never read as-is', async () => {
  const tx = db.transaction('preferences', 'readwrite');
  tx.objectStore('preferences').put({ key: 'readingGoals', value: { minutes: { enabled: true, target: 'lots' }, chapters: 'nope' } });
  await new Promise(resolve => {
    tx.oncomplete = resolve;
  });
  assert.deepEqual(await repo.getReadingGoals(), { minutes: { enabled: true, target: 30 }, chapters: goalsModule.DEFAULT_GOALS.chapters });
});

// ---------------------------------------------------------------------------------------------
// Statistics
// ---------------------------------------------------------------------------------------------

const TODAY = '2026-12-31';
const input = (overrides: Record<string, unknown> = {}) => ({ books: [], progress: new Map(), sessions: [], completions: [], today: TODAY, ...overrides });

test('an empty library with no activity gives zeros and no invented data', () => {
  const summary = statsModule.summarise(input());
  assert.deepEqual(summary.books, { total: 0, current: 0, completed: 0, notStarted: 0 });
  assert.equal(summary.totalMinutes, 0);
  assert.equal(summary.sessionCount, 0);
  assert.equal(summary.completedChapters, 0);
  assert.equal(summary.hasActivity, false);
  assert.deepEqual(summary.streak, { current: 0, longest: 0 });
  assert.equal(summary.days.length, 7);
  assert.equal(summary.days[6].date, TODAY);
  assert.ok(summary.days.every(day => day.minutes === 0 && day.chapters === 0));
  assert.equal(summary.weeks.length, 4);
  assert.ok(summary.weeks.every(week => week.minutes === 0));
});

test('book counts come from the shelf status, and not-started means status want', () => {
  const books = [book('a', { status: 'current' }), book('b', { status: 'completed' }), book('c', { status: 'want' }), book('d', { status: 'want' })];
  const summary = statsModule.summarise(input({ books }));
  assert.deepEqual(summary.books, { total: 4, current: 1, completed: 1, notStarted: 2 });
});

test('daily activity counts local dates, with seven days ending today', () => {
  const books = [book('a')];
  const sessions = [session('s1', 'a', { '2026-12-31': 25 * MIN, '2026-12-30': 10 * MIN }), session('s2', 'a', { '2026-12-31': 5 * MIN })];
  const summary = statsModule.summarise(input({ books, sessions }));
  assert.equal(summary.today.minutes, 30);
  assert.equal(summary.days[6].minutes, 30);
  assert.equal(summary.days[5].minutes, 10);
  assert.equal(summary.days[0].date, '2026-12-25');
  assert.equal(summary.totalMinutes, 40);
  assert.equal(summary.sessionCount, 2);
});

test('weekly totals group days into Monday-start weeks, including across the year end', () => {
  const books = [book('a')];
  const sessions = [session('s1', 'a', { '2026-12-27': 20 * MIN, '2026-12-28': 30 * MIN, '2027-01-03': 10 * MIN })];
  const summary = statsModule.summarise(input({ books, sessions }));
  const byWeek = Object.fromEntries(summary.weeks.map((week: { weekStart: string; minutes: number }) => [week.weekStart, week.minutes]));
  assert.equal(byWeek['2026-12-21'], 20, 'Sunday 27 Dec belongs to the week starting 21 Dec');
  assert.equal(byWeek['2026-12-28'], 40, 'Monday 28 Dec to Sunday 3 Jan (this week, in part)');
});

test('streaks count consecutive active days and ignore days under the threshold', () => {
  const books = [book('a')];
  const run = ['2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31'];
  const sessions = run.map((date, index) => session(`s${index}`, 'a', { [date]: MIN }));
  const summary = statsModule.summarise(input({ books, sessions }));
  assert.deepEqual(summary.streak, { current: 5, longest: 5 });

  const tooShort = statsModule.summarise(input({ books, sessions: [session('t', 'a', { '2026-12-31': 30_000 })] }));
  assert.deepEqual(tooShort.streak, { current: 0, longest: 0 }, 'thirty seconds is not an active day');
  assert.equal(tooShort.totalMinutes, 0, 'but its time is still shown as zero whole minutes');
});

test('the current streak is kept through today while today has no reading yet', () => {
  const books = [book('a')];
  const sessions = ['2026-12-28', '2026-12-29', '2026-12-30'].map((date, index) => session(`s${index}`, 'a', { [date]: 2 * MIN }));
  const summary = statsModule.summarise(input({ books, sessions }));
  assert.equal(summary.today.minutes, 0);
  assert.deepEqual(summary.streak, { current: 3, longest: 3 }, 'yesterday still counts until the day ends');
});

test('a gap breaks the current streak but the longest run is kept', () => {
  const books = [book('a')];
  const dates = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-29', '2026-12-30'];
  const sessions = dates.map((date, index) => session(`s${index}`, 'a', { [date]: MIN }));
  const summary = statsModule.summarise(input({ books, sessions }));
  assert.deepEqual(summary.streak, { current: 2, longest: 4 });
});

test('a streak across a DST change and a leap day is still consecutive', () => {
  const books = [book('a')];
  const spring = ['2026-03-07', '2026-03-08', '2026-03-09'];
  const leap = ['2028-02-28', '2028-02-29', '2028-03-01'];
  const spanning = statsModule.streaksFrom(new Set([...spring]), '2026-03-09');
  assert.deepEqual(spanning, { current: 3, longest: 3 });
  assert.deepEqual(statsModule.streaksFrom(new Set(leap), '2028-03-01'), { current: 3, longest: 3 });
  const summary = statsModule.summarise(input({ books, today: '2026-03-09', sessions: spring.map((date, index) => session(`s${index}`, 'a', { [date]: MIN })) }));
  assert.equal(summary.streak.current, 3);
});

test('completed chapters count EPUB finishes only, and ignore removed books', () => {
  const books = [book('epub-1'), book('pdf-1', { format: 'pdf' })];
  const completions = [
    { id: 'epub-1:0', bookId: 'epub-1', sectionIndex: 0, date: TODAY, completedAt: '2026-12-31T08:00:00.000Z' },
    { id: 'epub-1:1', bookId: 'epub-1', sectionIndex: 1, date: TODAY, completedAt: '2026-12-31T08:10:00.000Z' },
    { id: 'pdf-1:0', bookId: 'pdf-1', sectionIndex: 0, date: TODAY, completedAt: '2026-12-31T08:20:00.000Z' },
    { id: 'gone:0', bookId: 'gone', sectionIndex: 0, date: TODAY, completedAt: '2026-12-31T08:30:00.000Z' },
  ];
  const summary = statsModule.summarise(input({ books, completions }));
  assert.equal(summary.completedChapters, 2);
  assert.equal(summary.today.chapters, 2);
  assert.equal(summary.days[6].chapters, 2);
});

test('sessions of a book that no longer exists are ignored in every total', () => {
  const books = [book('kept')];
  const sessions = [session('a', 'kept', { [TODAY]: 10 * MIN }), session('b', 'removed', { [TODAY]: 50 * MIN })];
  const summary = statsModule.summarise(input({ books, sessions }));
  assert.equal(summary.totalMinutes, 10);
  assert.equal(summary.sessionCount, 1);
  assert.equal(summary.today.minutes, 10);
});

test('zero-duration sessions are not counted as sessions', () => {
  const books = [book('a')];
  const summary = statsModule.summarise(input({ books, sessions: [session('empty', 'a', {})] }));
  assert.equal(summary.sessionCount, 0);
  assert.equal(summary.hasActivity, false);
});

// ---------------------------------------------------------------------------------------------
// Reading history
// ---------------------------------------------------------------------------------------------

test('history lists recently read books first, with position and time', () => {
  const books = [
    book('old', { lastOpenedAt: '2026-11-01T09:00:00.000Z', sectionCount: 20 }),
    book('new', { lastOpenedAt: '2026-12-30T09:00:00.000Z', sectionCount: 8 }),
    book('never', { lastOpenedAt: null }),
  ];
  const progress = new Map([
    ['old', { bookId: 'old', sectionIndex: 4, fraction: 0.5, percent: 22.5, updatedAt: '2026-11-01T09:00:00.000Z' }],
    ['new', { bookId: 'new', sectionIndex: 7, fraction: 0, percent: 87.5, updatedAt: '2026-12-30T09:00:00.000Z' }],
  ]);
  const sessions = [session('s1', 'old', { '2026-11-01': 12 * MIN })];
  const rows = statsModule.bookHistory(input({ books, progress, sessions }));
  assert.deepEqual(rows.map((row: { book: { id: string } }) => row.book.id), ['new', 'old']);
  assert.equal(rows[1].totalMinutes, 12);
  assert.equal(rows[1].sessionCount, 1);
  assert.deepEqual(rows[1].position, { sectionIndex: 4, sectionCount: 20, percent: 23 });
  assert.equal(rows[0].position.percent, 88);
});

test('history uses the latest session time when it is later than the last opened date', () => {
  const books = [book('a', { lastOpenedAt: '2026-12-01T09:00:00.000Z' })];
  const sessions = [session('s1', 'a', { [TODAY]: MIN }, { updatedAt: '2026-12-31T07:00:00.000Z' })];
  assert.equal(statsModule.bookHistory(input({ books, sessions }))[0].lastReadAt, '2026-12-31T07:00:00.000Z');
});

test('history is empty for a library where nothing has been opened', () => {
  assert.deepEqual(statsModule.bookHistory(input({ books: [book('a')] })), []);
});

test('recent sessions are newest first, with their local start date, and skip removed books', () => {
  withTimezone('UTC', () => {
    const books = [book('a', { title: 'Alpha' })];
    const sessions = [
      session('old', 'a', { '2026-12-01': 5 * MIN }, { startedAt: '2026-12-01T10:00:00.000Z' }),
      session('new', 'a', { [TODAY]: 20 * MIN }, { startedAt: '2026-12-31T10:00:00.000Z' }),
      session('gone', 'removed', { [TODAY]: 99 * MIN }, { startedAt: '2026-12-31T11:00:00.000Z' }),
    ];
    const recent = statsModule.recentSessions(input({ books, sessions }));
    assert.deepEqual(recent.map((item: { title: string; minutes: number; date: string }) => [item.title, item.minutes, item.date]), [
      ['Alpha', 20, TODAY],
      ['Alpha', 5, '2026-12-01'],
    ]);
  });
});

// ---------------------------------------------------------------------------------------------
// IndexedDB: version 4, persistence, validation, deletion, integrity
// ---------------------------------------------------------------------------------------------

test('a fresh database has the activity stores at version 4', () => {
  assert.equal(db.version, 4);
  assert.ok(db.objectStoreNames.contains('readingSessions'));
  assert.ok(db.objectStoreNames.contains('chapterCompletions'));
});

test('a version 3 database upgrades without losing books, progress, bookmarks, notes, or journal entries', async () => {
  db.close();
  const legacyName = `v3-${Math.random()}`;
  const legacy = new IDBFactory();
  const v3 = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = legacy.open(legacyName, 3);
    request.onupgradeneeded = () => {
      const database = request.result;
      const books = database.createObjectStore('books', { keyPath: 'id' });
      books.createIndex('contentHash', 'contentHash', { unique: true });
      books.createIndex('status', 'status');
      books.createIndex('addedAt', 'addedAt');
      books.createIndex('lastOpenedAt', 'lastOpenedAt');
      database.createObjectStore('files', { keyPath: 'bookId' });
      database.createObjectStore('covers', { keyPath: 'bookId' });
      database.createObjectStore('progress', { keyPath: 'bookId' });
      database.createObjectStore('preferences', { keyPath: 'key' });
      const bookmarks = database.createObjectStore('bookmarks', { keyPath: 'id' });
      bookmarks.createIndex('bookId', 'bookId');
      bookmarks.createIndex('position', ['bookId', 'location.sectionIndex', 'positionBucket'], { unique: true });
      database.createObjectStore('notes', { keyPath: 'id' }).createIndex('bookId', 'bookId');
      database.createObjectStore('journal', { keyPath: 'id' }).createIndex('bookId', 'bookId');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const seed = v3.transaction(['books', 'progress', 'bookmarks', 'notes', 'journal'], 'readwrite');
  seed.objectStore('books').put(book('old', { sectionCount: 7 }));
  seed.objectStore('progress').put({ bookId: 'old', sectionIndex: 3, fraction: 0.5, percent: 60, updatedAt: '2026-02-01T00:00:00.000Z' });
  seed.objectStore('bookmarks').put({ id: 'bm', bookId: 'old', title: 'Keep me', location: { chapterId: 'c', chapterTitle: 'C', sectionIndex: 2, fraction: 0 }, positionBucket: 0, createdAt: '2026-02-01T00:00:00.000Z', updatedAt: '2026-02-01T00:00:00.000Z' });
  seed.objectStore('notes').put({ id: 'n', bookId: 'old', body: 'note', location: null, createdAt: '2026-02-01T00:00:00.000Z', updatedAt: '2026-02-01T00:00:00.000Z' });
  seed.objectStore('journal').put({ id: 'j', bookId: 'old', kind: 'reflection', body: 'entry', location: null, createdAt: '2026-02-01T00:00:00.000Z', updatedAt: '2026-02-01T00:00:00.000Z' });
  await new Promise(resolve => {
    seed.oncomplete = resolve;
  });
  v3.close();

  const upgraded = await dbModule.openBookshelfDb(legacy, legacyName);
  assert.equal(upgraded.version, 4);
  const upgradedRepo = new repoModule.BookshelfRepository(upgraded);
  assert.equal((await upgradedRepo.getBook('old'))?.sectionCount, 7);
  assert.equal((await upgradedRepo.getProgress('old'))?.sectionIndex, 3);
  assert.equal((await upgradedRepo.listBookmarks('old')).length, 1);
  assert.equal((await upgradedRepo.listNotes('old')).length, 1);
  assert.equal((await upgradedRepo.listJournal('old')).length, 1);
  assert.ok(upgraded.objectStoreNames.contains('readingSessions'));
  upgraded.close();
  db = await dbModule.openBookshelfDb(legacy, legacyName);
  repo = new repoModule.BookshelfRepository(db);
});

test('a session written before a reload is still there after reopening the database', async () => {
  await addBook('book-1');
  await repo.putReadingSession(session('s1', 'book-1', { [TODAY]: 12 * MIN }));
  db.close();
  db = await dbModule.openBookshelfDb(factory, name);
  repo = new repoModule.BookshelfRepository(db);
  const [row] = await repo.listReadingSessions();
  assert.equal(row.id, 's1');
  assert.equal(sessionModule.totalMs(row.days), 12 * MIN);
});

test('writing the same session id again replaces it, so it is never duplicated', async () => {
  await addBook('book-1');
  await repo.putReadingSession(session('s1', 'book-1', { [TODAY]: MIN }));
  await repo.putReadingSession(session('s1', 'book-1', { [TODAY]: 5 * MIN }));
  const rows = await repo.listReadingSessions();
  assert.equal(rows.length, 1);
  assert.equal(sessionModule.totalMs(rows[0].days), 5 * MIN);
});

test('a session for a missing book is refused and nothing is written', async () => {
  await assert.rejects(repo.putReadingSession(session('s1', 'ghost', { [TODAY]: MIN })), (error: { code?: string }) => error.code === 'not-found');
  assert.equal((await repo.listReadingSessions()).length, 0);
});

test('an invalid session is refused by validation', async () => {
  await addBook('book-1');
  await assert.rejects(repo.putReadingSession(session('bad', 'book-1', { '31/12/2026': MIN })), (error: { code?: string }) => error.code === 'validation');
  await assert.rejects(repo.putReadingSession(session('bad2', 'book-1', { [TODAY]: -1 })), (error: { code?: string }) => error.code === 'validation');
  assert.equal((await repo.listReadingSessions()).length, 0);
});

test('malformed stored rows are skipped when reading, and valid rows are still returned', async () => {
  await addBook('book-1');
  const tx = db.transaction('readingSessions', 'readwrite');
  tx.objectStore('readingSessions').put({ id: 'broken', bookId: 'book-1', startedAt: 'x', updatedAt: 'x', open: false, days: { nope: 'many' } });
  tx.objectStore('readingSessions').put(session('good', 'book-1', { [TODAY]: MIN }));
  await new Promise(resolve => {
    tx.oncomplete = resolve;
  });
  const rows = await repo.listReadingSessions();
  assert.deepEqual(rows.map((row: { id: string }) => row.id), ['good']);
});

test('a chapter completion is recorded once, and a second attempt is refused quietly', async () => {
  await addBook('book-1');
  const record = { id: 'book-1:2', bookId: 'book-1', sectionIndex: 2, date: TODAY, completedAt: '2026-12-31T08:00:00.000Z' };
  assert.equal(await repo.recordChapterCompletion(record), true);
  assert.equal(await repo.recordChapterCompletion(record), false);
  assert.equal((await repo.listChapterCompletions()).length, 1);
});

test('deleting a book removes its sessions and completions, and leaves other books alone', async () => {
  await addBook('book-1');
  await addBook('book-2');
  await repo.putReadingSession(session('s1', 'book-1', { [TODAY]: MIN }));
  await repo.putReadingSession(session('s2', 'book-2', { [TODAY]: 2 * MIN }));
  await repo.recordChapterCompletion({ id: 'book-1:0', bookId: 'book-1', sectionIndex: 0, date: TODAY, completedAt: '2026-12-31T08:00:00.000Z' });
  await repo.recordChapterCompletion({ id: 'book-2:0', bookId: 'book-2', sectionIndex: 0, date: TODAY, completedAt: '2026-12-31T08:00:00.000Z' });
  await repo.deleteBookBundle('book-1');
  assert.deepEqual((await repo.listReadingSessions()).map((row: { id: string }) => row.id), ['s2']);
  assert.deepEqual((await repo.listChapterCompletions()).map((row: { id: string }) => row.id), ['book-2:0']);
  assert.equal((await repo.getBook('book-2'))?.id, 'book-2');
});

test('the integrity check finds orphaned activity rows and repair removes them, but keeps real ones', async () => {
  await addBook('book-1');
  await repo.putReadingSession(session('real', 'book-1', { [TODAY]: MIN }));
  const tx = db.transaction(['readingSessions', 'chapterCompletions'], 'readwrite');
  tx.objectStore('readingSessions').put(session('orphan', 'gone', { [TODAY]: MIN }));
  tx.objectStore('readingSessions').put({ id: 'no-book-link', open: false, days: {} });
  tx.objectStore('chapterCompletions').put({ id: 'gone:0', bookId: 'gone', sectionIndex: 0, date: TODAY, completedAt: '2026-12-31T08:00:00.000Z' });
  await new Promise(resolve => {
    tx.oncomplete = resolve;
  });
  const report = await repo.checkIntegrity();
  assert.deepEqual(report.orphanSessions.sort(), ['no-book-link', 'orphan']);
  assert.deepEqual(report.orphanCompletions, ['gone:0']);
  const removed = await repo.repairOrphans(report);
  assert.equal(removed, 3, 'two orphaned sessions and one orphaned completion');
  assert.deepEqual((await repo.listReadingSessions()).map((row: { id: string }) => row.id), ['real']);
  assert.equal((await repo.checkIntegrity()).orphanSessions.length, 0);
});

test('closing stale sessions keeps their checkpointed time and leaves closed rows unchanged', async () => {
  await addBook('book-1');
  const old = '2026-06-01T08:00:00.000Z';
  await repo.putReadingSession(session('stale', 'book-1', { '2026-06-01': 7 * MIN }, { open: true, updatedAt: old }));
  await repo.putReadingSession(session('closed', 'book-1', { '2026-06-01': 3 * MIN }, { open: false, updatedAt: old }));
  const closed = await repo.closeStaleReadingSessions(new Date('2026-06-01T09:00:00.000Z'));
  assert.equal(closed, 1);
  const rows = new Map((await repo.listReadingSessions()).map((row: { id: string; open: boolean; days: Record<string, number> }) => [row.id, row]));
  assert.equal(rows.get('stale')?.open, false);
  assert.equal(sessionModule.totalMs(rows.get('stale')?.days ?? {}), 7 * MIN);
  assert.equal(rows.get('closed')?.open, false);
});

test('reading goals can be saved without changing the reader preferences or progress', async () => {
  await addBook('book-1');
  await repo.putProgress({ bookId: 'book-1', sectionIndex: 4, fraction: 0.25, percent: 40, updatedAt: '2026-12-31T08:00:00.000Z' });
  await repo.putPreferences({ mode: 'scroll', theme: 'dark', font: 'sans', fontSize: 22, lineHeight: 1.7, paragraphSpacing: 0.4, margin: 'wide' });
  await repo.putReadingGoals({ minutes: { enabled: true, target: 25 }, chapters: { enabled: false, target: 1 } });
  assert.equal((await repo.getProgress('book-1'))?.sectionIndex, 4);
  assert.equal((await repo.getPreferences()).theme, 'dark');
  assert.equal((await repo.getBook('book-1'))?.title, 'Book book-1');
});

test('deleted-book and empty-library behaviour through the repository', async () => {
  assert.deepEqual(await repo.listReadingSessions(), []);
  assert.deepEqual(await repo.listChapterCompletions(), []);
  assert.deepEqual(await repo.getReadingGoals(), goalsModule.DEFAULT_GOALS);
  const report = await repo.checkIntegrity();
  assert.equal(report.orphanSessions.length + report.orphanCompletions.length, 0);
});
