// Reading activity on the Bookshelf page: daily goals, statistics, recent activity, and reading
// history. Everything shown is calculated from stored records (see readingStats.ts). Reading time
// is never estimated, so an empty result is shown as an empty state, not as a guess.

import { useMemo, useState, type FormEvent } from 'react';
import { CalendarDays, Flame, Pencil, Play, Target, X } from 'lucide-react';
import { useLocalDay } from '../useLocalDay';
import { useWriteStatus } from '../useWriteStatus';
import { readingWrites } from '../durableWrites';
import { summarise, bookHistory, recentSessions, type ActivityInput } from '../readingStats';
import { GOAL_LIMITS, goalStatus, validateTarget, type GoalKind, type ReadingGoals } from '../readingGoals';
import type { ActivityState } from '../useReadingActivity';
import type { BookRecord, ProgressRecord } from '../types';

type Props = {
  books: BookRecord[];
  progress: ReadonlyMap<string, ProgressRecord>;
  activity: ActivityState;
  onSaveGoals: (goals: ReadingGoals) => Promise<string | null>;
  onResume: (bookId: string) => void;
};

export function formatMinutes(total: number): string {
  if (total < 60) return `${total} min`;
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  return minutes === 0 ? `${hours} h` : `${hours} h ${minutes} min`;
}

/** "Mon 12 Jan" style label for a local date key. Built from parts, so no timezone shift occurs. */
export function dayLabel(key: string): string {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}

function dateTimeLabel(iso: string | null): string {
  if (!iso) return 'Not read yet';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? 'Not read yet' : date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

export function ReadingDashboard({ books, progress, activity, onSaveGoals, onResume }: Props) {
  const [editing, setEditing] = useState(false);
  // The local day changes at midnight even while the page stays open, so today's goals and activity roll over.
  const today = useLocalDay();
  const writes = useWriteStatus();
  const input = useMemo<ActivityInput>(
    () => ({ books, progress, sessions: activity.sessions, completions: activity.completions, today }),
    [books, progress, activity.sessions, activity.completions, today],
  );
  const summary = useMemo(() => summarise(input), [input]);
  const history = useMemo(() => bookHistory(input), [input]);
  const recent = useMemo(() => recentSessions(input), [input]);
  const bookById = useMemo(() => new Map(books.map(book => [book.id, book])), [books]);

  return (
    <section className="rd" aria-label="Reading activity">
      <div className="bs-section-head"><h3>Reading activity</h3></div>

      {!activity.loaded && <p className="bs-state">Loading reading activity…</p>}
      {activity.error && <p className="bs-notice warning" role="alert">{activity.error}</p>}
      {writes.pending > 0 && (
        <div className="bs-notice warning" role="status">
          <p>{writes.pending} reading {writes.pending === 1 ? 'record is' : 'records are'} waiting to be saved. Reading is not affected, and saving is retried automatically.</p>
          <button type="button" className="btn-secondary" onClick={() => readingWrites.retryNow()}>Try again</button>
        </div>
      )}
      {writes.dropped > 0 && (
        <p className="bs-notice warning" role="alert">
          {writes.dropped} reading {writes.dropped === 1 ? 'record' : 'records'} could not be saved and {writes.dropped === 1 ? 'was' : 'were'} discarded{writes.lastError ? `: ${writes.lastError}` : '.'}
        </p>
      )}

      {activity.loaded && (
        <>
          <div className="rd-grid">
            <GoalsCard goals={activity.goals} today={summary.today} editing={editing} onEdit={() => setEditing(true)} onClose={() => setEditing(false)} onSave={async goals => { const error = await onSaveGoals(goals); if (!error) setEditing(false); return error; }} />

            <div className="rd-card glass-card">
              <h4>Your reading</h4>
              {books.length === 0 ? (
                <p className="rd-empty">Add a book to start tracking your reading.</p>
              ) : (
                <dl className="rd-stats">
                  <Stat label="Books" value={summary.books.total} />
                  <Stat label="Reading now" value={summary.books.current} />
                  <Stat label="Completed" value={summary.books.completed} />
                  <Stat label="Not started" value={summary.books.notStarted} />
                  <Stat label="Time read" value={formatMinutes(summary.totalMinutes)} />
                  <Stat label="Sessions" value={summary.sessionCount} />
                  <Stat label="Chapters finished" value={summary.completedChapters} hint="EPUB only" />
                  <Stat label="Current streak" value={`${summary.streak.current} ${summary.streak.current === 1 ? 'day' : 'days'}`} />
                  <Stat label="Longest streak" value={`${summary.streak.longest} ${summary.streak.longest === 1 ? 'day' : 'days'}`} />
                </dl>
              )}
            </div>
          </div>

          <div className="rd-grid">
            <div className="rd-card glass-card">
              <h4><CalendarDays size={15} aria-hidden="true" /> Last 7 days</h4>
              {!summary.hasActivity ? (
                <p className="rd-empty">No reading time recorded yet. Time is counted while a book is open, the page is visible, and you are active.</p>
              ) : (
                <ol className="rd-days" aria-label="Minutes read per day">
                  {summary.days.map(day => {
                    const max = Math.max(1, ...summary.days.map(item => item.minutes));
                    return (
                      <li key={day.date} className="rd-day">
                        <div className="rd-bar-track" aria-hidden="true"><div className="rd-bar" style={{ height: `${Math.round((day.minutes / max) * 100)}%` }} /></div>
                        <span className="rd-day-label">{dayLabel(day.date)}</span>
                        <span className="rd-day-value">{day.minutes} min{day.chapters > 0 ? ` · ${day.chapters} ch` : ''}</span>
                      </li>
                    );
                  })}
                </ol>
              )}
            </div>

            <div className="rd-card glass-card">
              <h4><Flame size={15} aria-hidden="true" /> Weeks (Monday start)</h4>
              <ul className="rd-weeks">
                {summary.weeks.map(week => (
                  <li key={week.weekStart}>
                    <span>Week of {dayLabel(week.weekStart)}</span>
                    <strong>{formatMinutes(week.minutes)}</strong>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div className="rd-card glass-card rd-history">
            <h4>Reading history</h4>
            {history.length === 0 ? (
              <p className="rd-empty">{books.length === 0 ? 'Your reading history will appear here once you open a book.' : 'No books have been opened yet.'}</p>
            ) : (
              <ul className="rd-history-list">
                {history.map(item => (
                  <li key={item.book.id}>
                    <div className="rd-history-main">
                      <strong>{item.book.title}</strong>
                      <span className="rd-muted">
                        Last read {dateTimeLabel(item.lastReadAt)}
                        {item.position ? ` · ${item.book.format === 'pdf' ? `Page ${item.position.sectionIndex + 1} of ${item.book.sectionCount}` : `Chapter ${item.position.sectionIndex + 1} of ${item.book.sectionCount}`} · ${item.position.percent}%` : ''}
                      </span>
                      <span className="rd-muted">{formatMinutes(item.totalMinutes)} · {item.sessionCount} {item.sessionCount === 1 ? 'session' : 'sessions'}</span>
                    </div>
                    <button type="button" className="btn-secondary rd-resume" onClick={() => onResume(item.book.id)} aria-label={`Resume ${item.book.title}`}>
                      <Play size={14} aria-hidden="true" /> Resume
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {recent.length > 0 && (
              <>
                <h5>Recent sessions</h5>
                <ul className="rd-sessions">
                  {recent.map(item => (
                    <li key={item.startedAt + item.bookId}>
                      <span>{dayLabel(item.date)}</span>
                      <span className="rd-session-title">{bookById.has(item.bookId) ? item.title : 'Removed book'}</span>
                      <strong>{formatMinutes(item.minutes)}</strong>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </>
      )}
    </section>
  );
}

function Stat({ label, value, hint }: { label: string; value: number | string; hint?: string }) {
  return (
    <div className="rd-stat">
      <dt>{label}{hint ? <small> ({hint})</small> : null}</dt>
      <dd>{value}</dd>
    </div>
  );
}

const GOAL_LABELS: Record<GoalKind, { title: string; unit: string }> = {
  minutes: { title: 'Daily reading time', unit: 'min' },
  chapters: { title: 'Chapters a day', unit: 'ch' },
};

function GoalsCard({
  goals,
  today,
  editing,
  onEdit,
  onClose,
  onSave,
}: {
  goals: ReadingGoals;
  today: { minutes: number; chapters: number };
  editing: boolean;
  onEdit: () => void;
  onClose: () => void;
  onSave: (goals: ReadingGoals) => Promise<string | null>;
}) {
  return (
    <div className="rd-card glass-card">
      <div className="rd-card-head">
        <h4><Target size={15} aria-hidden="true" /> Daily goals</h4>
        {!editing && <button type="button" className="btn-secondary" onClick={onEdit}><Pencil size={14} aria-hidden="true" /> Edit goals</button>}
      </div>
      {editing ? <GoalForm goals={goals} onCancel={onClose} onSave={onSave} /> : (
        <div className="rd-goals">
          <GoalRow kind="minutes" setting={goals.minutes} done={today.minutes} />
          <GoalRow kind="chapters" setting={goals.chapters} done={today.chapters} />
        </div>
      )}
    </div>
  );
}

function GoalRow({ kind, setting, done }: { kind: GoalKind; setting: ReadingGoals[GoalKind]; done: number }) {
  const status = goalStatus(setting, done);
  const label = GOAL_LABELS[kind];
  if (!status.enabled) {
    return (
      <div className="rd-goal">
        <div className="rd-goal-head"><strong>{label.title}</strong><span className="rd-muted">Off</span></div>
        <p className="rd-muted">Turn a goal on to see today’s progress.</p>
      </div>
    );
  }
  return (
    <div className="rd-goal">
      <div className="rd-goal-head">
        <strong>{label.title}</strong>
        <span className={status.complete ? 'rd-done' : 'rd-muted'}>{status.complete ? 'Goal met today' : `${status.remaining} ${label.unit} to go`}</span>
      </div>
      <div className="rd-progress" role="progressbar" aria-label={`${label.title} today`} aria-valuemin={0} aria-valuemax={status.target} aria-valuenow={status.done}>
        <div className="rd-progress-fill" style={{ width: `${Math.round(status.fraction * 100)}%` }} />
      </div>
      <p className="rd-muted">{status.done} of {status.target} {label.unit} today</p>
    </div>
  );
}

function GoalForm({ goals, onCancel, onSave }: { goals: ReadingGoals; onCancel: () => void; onSave: (goals: ReadingGoals) => Promise<string | null> }) {
  const [minutesOn, setMinutesOn] = useState(goals.minutes.enabled);
  const [minutes, setMinutes] = useState(String(goals.minutes.target));
  const [chaptersOn, setChaptersOn] = useState(goals.chapters.enabled);
  const [chapters, setChapters] = useState(String(goals.chapters.target));
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsedMinutes = validateTarget('minutes', minutes);
    const parsedChapters = validateTarget('chapters', chapters);
    if (!parsedMinutes.ok) return setMessage(parsedMinutes.message);
    if (!parsedChapters.ok) return setMessage(parsedChapters.message);
    setSaving(true);
    const error = await onSave({
      minutes: { enabled: minutesOn, target: parsedMinutes.value },
      chapters: { enabled: chaptersOn, target: parsedChapters.value },
    });
    setSaving(false);
    setMessage(error);
  }

  return (
    <form className="rd-goal-form" onSubmit={event => void submit(event)}>
      <label className="rd-check"><input type="checkbox" checked={minutesOn} onChange={event => setMinutesOn(event.target.checked)} /> Daily reading time</label>
      <label className="rd-field">
        <span>Minutes a day ({GOAL_LIMITS.minutes.min}–{GOAL_LIMITS.minutes.max})</span>
        <input type="number" inputMode="numeric" min={GOAL_LIMITS.minutes.min} max={GOAL_LIMITS.minutes.max} value={minutes} onChange={event => setMinutes(event.target.value)} />
      </label>
      <label className="rd-check"><input type="checkbox" checked={chaptersOn} onChange={event => setChaptersOn(event.target.checked)} /> Chapters a day</label>
      <label className="rd-field">
        <span>Chapters a day ({GOAL_LIMITS.chapters.min}–{GOAL_LIMITS.chapters.max})</span>
        <input type="number" inputMode="numeric" min={GOAL_LIMITS.chapters.min} max={GOAL_LIMITS.chapters.max} value={chapters} onChange={event => setChapters(event.target.value)} />
      </label>
      {message && <p className="rd-error" role="alert">{message}</p>}
      <div className="rd-form-actions">
        <button type="submit" className="btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save goals'}</button>
        <button type="button" className="btn-secondary" onClick={onCancel}><X size={14} aria-hidden="true" /> Cancel</button>
      </div>
    </form>
  );
}
