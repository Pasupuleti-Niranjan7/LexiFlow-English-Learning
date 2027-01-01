import type { DailyActivity } from '../data/learning';

// Daily Practice selection and answer-option presentation.
//
// - Each day's session is chosen once and stored, so a refresh shows the same questions.
// - Recently presented questions are avoided for RECENT_WINDOW_DAYS when enough
//   alternatives exist; when they do not, the least recently presented ones are used.
// - Answer options are shuffled per question, per day. Each option keeps its
//   original index, so scoring compares against the original correct index.

/** Questions in one day's Daily Practice session. Shared across the categories. */
export const DAILY_TOTAL = 30;
export const RECENT_WINDOW_DAYS = 3;

export type DailyHistory = {
  /** Day number (days since 1970-01-01, local date) each question was last presented. */
  lastPresented: Record<string, number>;
  /** The question IDs chosen for one specific local day, in display order. */
  session: { day: string; ids: string[] } | null;
};

export const EMPTY_DAILY_HISTORY: DailyHistory = { lastPresented: {}, session: null };

export type PresentedOption = { text: string; index: number };

export type DailySession = {
  items: DailyActivity[];
  history: DailyHistory;
  /** True when today's stored session was reused unchanged. */
  reused: boolean;
};

const DAY_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function hash32(text: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

/** Returns a new array in a deterministic pseudo-random order for the given seed. */
export function seededShuffle<T>(items: readonly T[], seed: number): T[] {
  const output = [...items];
  const random = createRandom(seed);
  for (let index = output.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [output[index], output[other]] = [output[other], output[index]];
  }
  return output;
}

function normalizeText(text: string): string {
  return text.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** Day number for a YYYY-MM-DD local day key, or NaN when the key is malformed. */
export function dayNumber(dayKey: string): number {
  const match = DAY_KEY.exec(dayKey);
  if (!match) return Number.NaN;
  return Math.floor(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) / 86400000);
}

/**
 * Checks one bank entry. Invalid entries (missing text, bad answer index, fewer than
 * two distinct options) return null so they are skipped rather than shown.
 */
export function prepareActivity(value: unknown): DailyActivity | null {
  if (!isRecord(value)) return null;
  const { id, type, title, prompt, options, answer, explanation } = value;
  if (typeof id !== 'string' || id.trim() === '') return null;
  if (typeof type !== 'string' || typeof title !== 'string' || typeof prompt !== 'string') return null;
  if (typeof explanation !== 'string') return null;
  if (!Array.isArray(options) || !options.every(option => typeof option === 'string' && option.trim() !== '')) return null;
  if (typeof answer !== 'number' || !Number.isInteger(answer) || answer < 0 || answer >= options.length) return null;
  const item: DailyActivity = { id, type, title, prompt, options: [...options], answer, explanation };
  return presentOptions(item, '').length >= 2 ? item : null;
}

/** Usable questions only, in bank order. Duplicate IDs keep their first occurrence. */
export function usableActivities(bank: readonly unknown[]): DailyActivity[] {
  const seen = new Set<string>();
  const items: DailyActivity[] = [];
  for (const entry of bank) {
    const item = prepareActivity(entry);
    if (!item || seen.has(item.id)) continue;
    seen.add(item.id);
    items.push(item);
  }
  return items;
}

/**
 * The options for one question on one day, in shuffled order. Duplicate option
 * text is removed, keeping the correct option when text repeats. Each returned
 * option carries its original index, so exactly one entry matches `answer`.
 */
export function presentOptions(item: DailyActivity, dayKey: string): PresentedOption[] {
  const kept = new Map<string, PresentedOption>();
  item.options.forEach((text, index) => {
    const key = normalizeText(text);
    const current = kept.get(key);
    if (!current || (index === item.answer && current.index !== item.answer)) {
      kept.set(key, { text, index });
    }
  });
  const ordered = [...kept.values()].sort((a, b) => a.index - b.index);
  return seededShuffle(ordered, hash32(`${dayKey}|${item.id}`));
}

/** Parses stored history. Anything malformed becomes empty history, never an error. */
export function readDailyHistory(raw: string | null): DailyHistory {
  if (raw === null) return EMPTY_DAILY_HISTORY;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return EMPTY_DAILY_HISTORY;
  }
  if (!isRecord(parsed)) return EMPTY_DAILY_HISTORY;

  const lastPresented: Record<string, number> = {};
  if (isRecord(parsed.lastPresented)) {
    for (const [id, day] of Object.entries(parsed.lastPresented)) {
      if (typeof day === 'number' && Number.isInteger(day) && day >= 0) lastPresented[id] = day;
    }
  }

  let session: DailyHistory['session'] = null;
  const stored = parsed.session;
  if (
    isRecord(stored) &&
    typeof stored.day === 'string' &&
    DAY_KEY.test(stored.day) &&
    Array.isArray(stored.ids) &&
    stored.ids.every(id => typeof id === 'string')
  ) {
    session = { day: stored.day, ids: [...stored.ids] };
  }
  return { lastPresented, session };
}

/**
 * How many questions each category gets in a day. The total is split as evenly as possible,
 * and the earlier categories get the extra questions when the total does not divide evenly.
 */
export function dailyQuotas(categories: readonly string[], total: number = DAILY_TOTAL): Record<string, number> {
  const unique = [...new Set(categories)];
  const base = Math.floor(total / unique.length);
  const extra = total - base * unique.length;
  return Object.fromEntries(unique.map((category, index) => [category, base + (index < extra ? 1 : 0)]));
}

/**
 * Chooses the day's questions. Returns the stored session unchanged when one exists
 * for this day and every question in it is still available. Otherwise it selects
 * up to the category's quota (see `dailyQuotas`) of questions, preferring questions not presented in
 * the last RECENT_WINDOW_DAYS, and then the least recently presented ones.
 */
export function planDailySession(
  bank: readonly unknown[],
  categories: readonly string[],
  dayKey: string,
  history: DailyHistory,
  perCategory: number | Readonly<Record<string, number>> = dailyQuotas(categories),
): DailySession {
  const usable = usableActivities(bank);
  const byId = new Map(usable.map(item => [item.id, item]));
  const quotas = typeof perCategory === 'number'
    ? Object.fromEntries([...new Set(categories)].map(category => [category, perCategory]))
    : perCategory;
  const expectedCount = [...new Set(categories)].reduce((sum, category) => sum + Math.max(0, quotas[category] ?? 0), 0);

  if (history.session && history.session.day === dayKey && history.session.ids.length === expectedCount && expectedCount > 0) {
    const restored = history.session.ids
      .map(id => byId.get(id))
      .filter((item): item is DailyActivity => item !== undefined);
    if (restored.length === history.session.ids.length) {
      return { items: restored, history, reused: true };
    }
  }

  const today = dayNumber(dayKey);
  const isRecent = (id: string): boolean => {
    const last = history.lastPresented[id];
    return last !== undefined && Number.isFinite(today) && today - last >= 0 && today - last < RECENT_WINDOW_DAYS;
  };

  const items: DailyActivity[] = [];
  for (const category of new Set(categories)) {
    const pool = usable.filter(item => item.type === category);
    if (pool.length === 0) continue;

    const shuffled = seededShuffle(pool, hash32(`${dayKey}|${category}`));
    const fresh = shuffled.filter(item => !isRecent(item.id));
    // Stable sort: questions presented on the same day keep their shuffled order.
    const recent = shuffled
      .filter(item => isRecent(item.id))
      .sort((a, b) => (history.lastPresented[a.id] ?? 0) - (history.lastPresented[b.id] ?? 0));

    const quota = quotas[category] ?? 0;
    const chosen = [...fresh, ...recent].slice(0, Math.max(0, quota));
    items.push(...seededShuffle(chosen, hash32(`${dayKey}|order|${category}`)));
  }

  const lastPresented: Record<string, number> = {};
  for (const [id, day] of Object.entries(history.lastPresented)) {
    if (byId.has(id)) lastPresented[id] = day;
  }
  if (Number.isFinite(today)) {
    for (const item of items) lastPresented[item.id] = today;
  }

  return {
    items,
    history: { lastPresented, session: { day: dayKey, ids: items.map(item => item.id) } },
    reused: false,
  };
}

/**
 * Single local key for rotation history. It begins with `lexiflow-daily-practice-`,
 * so Settings reset already clears it; it never collides with the YYYY-MM-DD
 * completion keys.
 */
export const DAILY_HISTORY_KEY = 'lexiflow-daily-practice-history';

export function loadDailyHistory(): DailyHistory {
  try {
    return readDailyHistory(localStorage.getItem(DAILY_HISTORY_KEY));
  } catch {
    return EMPTY_DAILY_HISTORY;
  }
}

/** Returns false when the write fails; the session then simply is not reused after a reload. */
export function saveDailyHistory(history: DailyHistory): boolean {
  try {
    localStorage.setItem(DAILY_HISTORY_KEY, JSON.stringify(history));
    return true;
  } catch {
    return false;
  }
}
