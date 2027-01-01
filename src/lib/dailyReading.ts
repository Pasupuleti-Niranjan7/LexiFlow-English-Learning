/** How many passages the Daily Reading experience offers on one day. */
export const DAILY_READING_COUNT = 6;

/**
 * The passage ids offered on one day. The library is read as a circle and a window of `count`
 * consecutive passages starts further along on each day, so the selection rotates through the
 * whole library. Each day's window holds distinct passages (count is capped at the library size).
 * Same day, same result: a refresh keeps the day's passages.
 */
export function dailyReadingIds(ids: readonly string[], dayNumber: number, count: number = DAILY_READING_COUNT): string[] {
  const size = ids.length;
  if (size === 0 || !Number.isFinite(dayNumber)) return [];
  const window = Math.min(count, size);
  const start = (((Math.floor(dayNumber) * window) % size) + size) % size;
  return Array.from({ length: window }, (_, offset) => ids[(start + offset) % size]);
}
