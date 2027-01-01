// Daily reading goals: a reading-time goal in minutes and a chapter goal. Both are optional and
// stored in the Bookshelf preferences store. Page-based goals are not offered, because EPUB page
// counts are not reliable.

export type GoalSetting = { enabled: boolean; target: number };

export type ReadingGoals = { minutes: GoalSetting; chapters: GoalSetting };

export type GoalKind = keyof ReadingGoals;

export const GOAL_LIMITS: Record<GoalKind, { min: number; max: number; unit: string }> = {
  minutes: { min: 5, max: 600, unit: 'minutes' },
  chapters: { min: 1, max: 50, unit: 'chapters' },
};

export const DEFAULT_GOALS: ReadingGoals = {
  minutes: { enabled: false, target: 30 },
  chapters: { enabled: false, target: 1 },
};

export const GOALS_KEY = 'readingGoals';

function isPlain(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValidTarget(kind: GoalKind, value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= GOAL_LIMITS[kind].min && value <= GOAL_LIMITS[kind].max;
}

/** Reads stored goals. Anything malformed falls back to the default for that goal only. */
export function sanitizeGoals(value: unknown): ReadingGoals {
  const read = (kind: GoalKind): GoalSetting => {
    const raw = isPlain(value) ? value[kind] : undefined;
    const fallback = DEFAULT_GOALS[kind];
    if (!isPlain(raw)) return { ...fallback };
    return {
      enabled: typeof raw.enabled === 'boolean' ? raw.enabled : fallback.enabled,
      target: isValidTarget(kind, raw.target) ? raw.target : fallback.target,
    };
  };
  return { minutes: read('minutes'), chapters: read('chapters') };
}

export type TargetResult = { ok: true; value: number } | { ok: false; message: string };

/** Validates a goal typed by the user. Whole numbers only, within the limits for that goal. */
export function validateTarget(kind: GoalKind, raw: string): TargetResult {
  const text = raw.trim();
  const limit = GOAL_LIMITS[kind];
  const label = kind === 'minutes' ? 'minutes a day' : 'chapters a day';
  if (!/^\d+$/.test(text)) return { ok: false, message: `Enter a whole number of ${label}.` };
  const value = Number(text);
  if (value < limit.min || value > limit.max) return { ok: false, message: `Choose between ${limit.min} and ${limit.max} ${limit.unit} a day.` };
  return { ok: true, value };
}

export type GoalStatus = {
  enabled: boolean;
  target: number;
  done: number;
  remaining: number;
  complete: boolean;
  /** 0 to 1, for the progress bar. */
  fraction: number;
};

/** Progress against one goal for today. `done` is whole units (minutes or chapters). */
export function goalStatus(setting: GoalSetting, done: number): GoalStatus {
  const safeDone = Math.max(0, Math.floor(done));
  return {
    enabled: setting.enabled,
    target: setting.target,
    done: safeDone,
    remaining: Math.max(0, setting.target - safeDone),
    complete: safeDone >= setting.target,
    fraction: Math.min(1, safeDone / setting.target),
  };
}
