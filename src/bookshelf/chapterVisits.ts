// Chapter completion rule, kept pure so it can be tested with a fake clock.
//
// A chapter counts as finished only when ALL of these hold for one visit to it:
//   1. The visit began at the chapter's beginning. Opening a book at a saved mid-chapter position,
//      or jumping from the contents list to a place inside a chapter, does not qualify.
//   2. The visit was not a backward move. Going back to a chapter (which lands at its end) never
//      completes it.
//   3. The reader reached the end of the chapter during that visit.
//   4. The reader stayed on the chapter for at least CHAPTER_DWELL_MS. This stops a chapter from
//      counting because the reader passed through it instantly.
//
// Opening a chapter, moving to another one, or jumping from the contents list never completes
// anything by itself. Each chapter is completed at most once per book (see `alreadyCompleted`).

export const CHAPTER_DWELL_MS = 10_000;

/** Where the reader is inside the current chapter, as reported by the EPUB view. */
export type PositionEdges = { atStart: boolean; atEnd: boolean };

type Direction = 'start' | 'forward' | 'jump' | 'backward';

type Visit = {
  section: number;
  eligible: boolean;
  enteredAt: number;
  reachedEnd: boolean;
  done: boolean;
};

export function directionOf(previous: number | null, next: number): Direction {
  if (previous === null) return 'start';
  if (next === previous + 1) return 'forward';
  return next > previous ? 'jump' : 'backward';
}

export class ChapterVisitTracker {
  private visit: Visit | null = null;
  private last: number | null;
  private readonly completed: Set<number>;

  /** `alreadyCompleted` holds the sections already recorded for this book, so they are not recorded again. */
  constructor(startSection: number, alreadyCompleted: Iterable<number> = []) {
    this.last = startSection;
    this.completed = new Set(alreadyCompleted);
  }

  /**
   * Records a reported position. Returns the section that was just completed, or null.
   * Reports for the same visit only update its state, so repeated scroll events are cheap.
   */
  report(section: number, edges: PositionEdges, now: number): number | null {
    if (this.visit === null || this.visit.section !== section) this.enter(section, edges, now);
    else if (this.visit.eligible && edges.atEnd) this.visit.reachedEnd = true;
    return this.check(now);
  }

  /** Completes the current visit once its conditions are met. Called after a report, and by a timer. */
  check(now: number): number | null {
    const visit = this.visit;
    if (visit === null || !visit.eligible || !visit.reachedEnd || visit.done) return null;
    if (this.completed.has(visit.section)) return null;
    if (now - visit.enteredAt < CHAPTER_DWELL_MS) return null;
    visit.done = true;
    this.completed.add(visit.section);
    return visit.section;
  }

  /** Milliseconds until `check` could complete the current visit, or null if only reading is left. */
  waitMs(now: number): number | null {
    const visit = this.visit;
    if (visit === null || !visit.eligible || !visit.reachedEnd || visit.done || this.completed.has(visit.section)) return null;
    return Math.max(0, visit.enteredAt + CHAPTER_DWELL_MS - now);
  }

  private enter(section: number, edges: PositionEdges, now: number): void {
    // The first visit of a tracker is where reading starts, so it is never a move.
    const direction = this.visit === null ? 'start' : directionOf(this.last, section);
    this.last = section;
    const eligible = direction !== 'backward' && edges.atStart;
    this.visit = { section, eligible, enteredAt: now, reachedEnd: eligible && edges.atEnd, done: false };
  }
}
