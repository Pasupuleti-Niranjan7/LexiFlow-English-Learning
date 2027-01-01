// Statistics and reading history, calculated from stored records. Pure functions, so they can be
// tested without a browser. All calendar grouping uses local dates.
//
// Definitions:
// - An active day is a local day with at least ACTIVE_DAY_MS of counted reading time.
// - A streak is consecutive active days. The current streak ends today, or yesterday if nothing has
//   been read yet today (the streak is not lost until the day is over).
// - Weeks run Monday to Sunday, in local time.
// - Only books that still exist in the library are counted.

import { addDays, dayNumber, localDateKey, weekStartKey } from './localDate';
import { totalMs } from './readingSession';
import type { BookRecord, ChapterCompletionRecord, ProgressRecord, ReadingSessionRecord } from './types';

export const ACTIVE_DAY_MS = 60_000;
export const ACTIVITY_DAYS = 7;
export const ACTIVITY_WEEKS = 4;
export const HISTORY_LIMIT = 8;
export const RECENT_SESSION_LIMIT = 10;

export type DayActivity = { date: string; minutes: number; chapters: number };
export type WeekActivity = { weekStart: string; minutes: number };

export type ReadingSummary = {
  books: { total: number; current: number; completed: number; notStarted: number };
  totalMinutes: number;
  sessionCount: number;
  /** Completed chapters of EPUB books. PDF pages are not counted as chapters. */
  completedChapters: number;
  today: { minutes: number; chapters: number };
  days: DayActivity[];
  weeks: WeekActivity[];
  streak: { current: number; longest: number };
  hasActivity: boolean;
};

export type BookHistory = {
  book: BookRecord;
  lastReadAt: string | null;
  totalMinutes: number;
  sessionCount: number;
  /** Zero-based section of the saved place, and the section count, for "Chapter n of m". */
  position: { sectionIndex: number; sectionCount: number; percent: number } | null;
};

export type RecentSession = { bookId: string; title: string; date: string; minutes: number; startedAt: string };

export type ActivityInput = {
  books: readonly BookRecord[];
  progress: ReadonlyMap<string, ProgressRecord>;
  sessions: readonly ReadingSessionRecord[];
  completions: readonly ChapterCompletionRecord[];
  today: string;
};

function sumByDay(sessions: readonly ReadingSessionRecord[]): Map<string, number> {
  const totals = new Map<string, number>();
  for (const session of sessions) {
    for (const [date, ms] of Object.entries(session.days)) totals.set(date, (totals.get(date) ?? 0) + ms);
  }
  return totals;
}

/** Longest run of consecutive day keys, and the run that ends at `today` (or yesterday). */
export function streaksFrom(activeDays: ReadonlySet<string>, today: string): { current: number; longest: number } {
  const numbers = [...activeDays].map(dayNumber).sort((a, b) => a - b);
  let longest = 0;
  let run = 0;
  let previous: number | null = null;
  for (const number of numbers) {
    run = previous !== null && number === previous + 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
    previous = number;
  }
  let start = activeDays.has(today) ? today : addDays(today, -1);
  let current = 0;
  while (activeDays.has(start)) {
    current += 1;
    start = addDays(start, -1);
  }
  return { current, longest };
}

/** Completed chapters are counted only for EPUB books that still exist. */
function epubBookIds(books: readonly BookRecord[]): Set<string> {
  return new Set(books.filter(book => book.format === 'epub').map(book => book.id));
}

export function summarise(input: ActivityInput): ReadingSummary {
  const bookIds = new Set(input.books.map(book => book.id));
  const sessions = input.sessions.filter(session => bookIds.has(session.bookId) && totalMs(session.days) > 0);
  const completions = input.completions.filter(item => bookIds.has(item.bookId) && epubBookIds(input.books).has(item.bookId));

  const dayTotals = sumByDay(sessions);
  const chaptersByDay = new Map<string, number>();
  for (const item of completions) chaptersByDay.set(item.date, (chaptersByDay.get(item.date) ?? 0) + 1);

  const days: DayActivity[] = [];
  for (let offset = ACTIVITY_DAYS - 1; offset >= 0; offset -= 1) {
    const date = addDays(input.today, -offset);
    days.push({ date, minutes: Math.floor((dayTotals.get(date) ?? 0) / 60_000), chapters: chaptersByDay.get(date) ?? 0 });
  }

  const thisWeek = weekStartKey(input.today);
  const weeks: WeekActivity[] = [];
  for (let index = ACTIVITY_WEEKS - 1; index >= 0; index -= 1) {
    const weekStart = addDays(thisWeek, -7 * index);
    let ms = 0;
    for (const [date, value] of dayTotals) if (weekStartKey(date) === weekStart) ms += value;
    weeks.push({ weekStart, minutes: Math.floor(ms / 60_000) });
  }

  const activeDays = new Set([...dayTotals].filter(([, ms]) => ms >= ACTIVE_DAY_MS).map(([date]) => date));
  const totalAll = sessions.reduce((sum, session) => sum + totalMs(session.days), 0);
  const books = input.books;
  const notStarted = books.filter(book => book.status === 'want').length;

  return {
    books: {
      total: books.length,
      current: books.filter(book => book.status === 'current').length,
      completed: books.filter(book => book.status === 'completed').length,
      notStarted,
    },
    totalMinutes: Math.floor(totalAll / 60_000),
    sessionCount: sessions.length,
    completedChapters: completions.length,
    today: {
      minutes: Math.floor((dayTotals.get(input.today) ?? 0) / 60_000),
      chapters: chaptersByDay.get(input.today) ?? 0,
    },
    days,
    weeks,
    streak: streaksFrom(activeDays, input.today),
    hasActivity: sessions.length > 0 || completions.length > 0,
  };
}

/** Per-book history: last reading date, time, sessions, and the saved place. Newest first. */
export function bookHistory(input: ActivityInput): BookHistory[] {
  const rows: BookHistory[] = [];
  for (const book of input.books) {
    const own = input.sessions.filter(session => session.bookId === book.id && totalMs(session.days) > 0);
    const latestSession = own.reduce<string | null>((latest, session) => (latest === null || session.updatedAt > latest ? session.updatedAt : latest), null);
    const lastReadAt = [book.lastOpenedAt, latestSession].filter((value): value is string => value !== null).sort().pop() ?? null;
    if (lastReadAt === null && own.length === 0) continue;
    const progress = input.progress.get(book.id);
    rows.push({
      book,
      lastReadAt,
      totalMinutes: Math.floor(own.reduce((sum, session) => sum + totalMs(session.days), 0) / 60_000),
      sessionCount: own.length,
      position: progress ? { sectionIndex: progress.sectionIndex, sectionCount: book.sectionCount, percent: Math.round(progress.percent) } : null,
    });
  }
  return rows.sort((a, b) => (b.lastReadAt ?? '').localeCompare(a.lastReadAt ?? '')).slice(0, HISTORY_LIMIT);
}

export function recentSessions(input: ActivityInput): RecentSession[] {
  const titles = new Map(input.books.map(book => [book.id, book.title]));
  return input.sessions
    .filter(session => titles.has(session.bookId) && totalMs(session.days) > 0)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
    .slice(0, RECENT_SESSION_LIMIT)
    .map(session => ({
      bookId: session.bookId,
      title: titles.get(session.bookId) ?? '',
      date: localDateKey(new Date(session.startedAt)),
      minutes: Math.floor(totalMs(session.days) / 60_000),
      startedAt: session.startedAt,
    }));
}
