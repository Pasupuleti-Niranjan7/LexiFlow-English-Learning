// Calendar-date helpers for reading activity. Days are local calendar days (YYYY-MM-DD in the
// user's timezone), so a reading session is counted on the day the user actually read. Timestamps
// elsewhere are stored as UTC ISO strings. Day arithmetic works on whole days, so DST changes
// cannot shift a date by an hour.

const DAY_MS = 86_400_000;
const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

/** True for a well-formed YYYY-MM-DD key. Does not check that the day exists. */
export function isDateKey(value: unknown): value is string {
  return typeof value === 'string' && DATE_KEY.test(value);
}

/** Local calendar date of an instant, as YYYY-MM-DD. */
export function localDateKey(instant: Date | number): string {
  const date = new Date(instant);
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Whole days since 1970-01-01 for a date key. Used only for differences between dates. */
export function dayNumber(key: string): number {
  const [year, month, day] = key.split('-').map(Number);
  return Math.round(Date.UTC(year, month - 1, day) / DAY_MS);
}

export function keyFromDayNumber(number: number): string {
  const date = new Date(number * DAY_MS);
  return `${String(date.getUTCFullYear()).padStart(4, '0')}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}

export function addDays(key: string, days: number): string {
  return keyFromDayNumber(dayNumber(key) + days);
}

/** Monday of the week containing the date key (weeks start on Monday). */
export function weekStartKey(key: string): string {
  // 1970-01-01 was a Thursday. With Monday as index 0, Thursday is 3.
  const index = (((dayNumber(key) + 3) % 7) + 7) % 7;
  return addDays(key, -index);
}

/** The first instant of the next local calendar day after `instant`. DST-safe. */
export function nextLocalMidnight(instant: number): number {
  const date = new Date(instant);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime();
}
