// Reading panel: bookmarks, notes, and the reading journal for one book, in one dialog. It opens
// from the reader (above the text) or from book details. Every change goes through the annotation
// hook, and every failure is shown next to the form that caused it.

import { useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Bookmark, BookmarkCheck, X } from 'lucide-react';
import { BOOKMARK_TITLE_MAX, BODY_MAX, bookmarkIsHere, defaultBookmarkTitle, locationLabel, returnTargetFor } from '../annotations';
import type { Annotations } from '../useAnnotations';
import { JOURNAL_KINDS, JOURNAL_LABELS, type BookRecord, type JournalKind, type SavedLocation } from '../types';

export type PanelTab = 'bookmarks' | 'notes' | 'journal';

const TAB_LABELS: Record<PanelTab, string> = { bookmarks: 'Bookmarks', notes: 'Notes', journal: 'Journal' };

export type ReadingPanelProps = {
  book: BookRecord;
  annotations: Annotations;
  /** Current reading place, or null when the panel is opened from details rather than the reader. */
  location: SavedLocation | null;
  initialTab: PanelTab;
  onGoTo: (target: { sectionIndex: number; fraction: number }) => void;
  onClose: () => void;
};

function formatDate(value: string): string {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? '' : new Intl.DateTimeFormat('en', { dateStyle: 'medium' }).format(parsed);
}

export function ReadingPanel(props: ReadingPanelProps) {
  const { book, annotations, location, initialTab, onGoTo, onClose } = props;
  const [tab, setTab] = useState<PanelTab>(initialTab);

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === 'Escape') {
      event.stopPropagation();
      onClose();
    }
  }

  return createPortal(
    <div className="bs-scrim rp-scrim" role="presentation" onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="bs-dialog rp-dialog glass-card" role="dialog" aria-modal="true" aria-labelledby="rp-title" onKeyDown={onKeyDown}>
        <header className="bs-dialog-head">
          <div>
            <h2 id="rp-title">Bookmarks, notes &amp; journal</h2>
            <p className="rp-subtitle">{book.title}</p>
          </div>
          <button type="button" className="bs-icon-btn" aria-label="Close" onClick={onClose}><X size={18} /></button>
        </header>

        <div className="rp-tabs" role="tablist" aria-label="Reading tools">
          {(Object.keys(TAB_LABELS) as PanelTab[]).map(key => (
            <button
              key={key}
              type="button"
              role="tab"
              id={`rp-tab-${key}`}
              aria-selected={tab === key}
              aria-controls="rp-tabpanel"
              className={tab === key ? 'active' : ''}
              onClick={() => setTab(key)}
            >
              {TAB_LABELS[key]}
              <span className="rp-count">{annotations[key].length}</span>
            </button>
          ))}
        </div>

        <div id="rp-tabpanel" role="tabpanel" aria-labelledby={`rp-tab-${tab}`} className="rp-body">
          {annotations.status === 'loading' && <p className="bs-state">Loading…</p>}
          {annotations.status === 'error' && <p className="bs-error" role="alert">{annotations.error}</p>}
          {annotations.status === 'ready' && tab === 'bookmarks' && <BookmarksView book={book} annotations={annotations} location={location} onGoTo={onGoTo} />}
          {annotations.status === 'ready' && tab === 'notes' && <NotesView book={book} annotations={annotations} location={location} onGoTo={onGoTo} />}
          {annotations.status === 'ready' && tab === 'journal' && <JournalView book={book} annotations={annotations} location={location} onGoTo={onGoTo} />}
        </div>
      </section>
    </div>,
    document.body,
  );
}

type ViewProps = {
  book: BookRecord;
  annotations: Annotations;
  location: SavedLocation | null;
  onGoTo: (target: { sectionIndex: number; fraction: number }) => void;
};

/** Shows a short message that the learner can dismiss. Used for success and failure after an action. */
function Notice({ message, tone, onDismiss }: { message: string | null; tone: 'error' | 'ok'; onDismiss: () => void }) {
  if (!message) return null;
  return (
    <p className={tone === 'error' ? 'bs-error rp-notice' : 'rp-notice rp-ok'} role={tone === 'error' ? 'alert' : 'status'}>
      <span>{message}</span>
      <button type="button" className="btn-quiet" onClick={onDismiss}>Dismiss</button>
    </p>
  );
}

function ItemMeta({ location, book, createdAt }: { location: SavedLocation | null; book: BookRecord; createdAt: string }) {
  return (
    <small className="rp-meta">
      {location ? locationLabel(location, book) : 'Not linked to a place in the book'}
      {' · '}
      {formatDate(createdAt)}
    </small>
  );
}

function BookmarksView({ book, annotations, location, onGoTo }: ViewProps) {
  const [title, setTitle] = useState('');
  const [notice, setNotice] = useState<{ tone: 'error' | 'ok'; text: string } | null>(null);
  const [editing, setEditing] = useState<{ id: string; title: string } | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const here = location ? annotations.bookmarks.find(item => bookmarkIsHere(item, location)) ?? null : null;

  async function run(action: () => Promise<string | null>, success?: string) {
    setBusy(true);
    const error = await action();
    setBusy(false);
    setNotice(error ? { tone: 'error', text: error } : success ? { tone: 'ok', text: success } : null);
    return !error;
  }

  return (
    <div className="rp-view">
      {location ? (
        here ? (
          <div className="rp-here">
            <BookmarkCheck size={17} aria-hidden="true" />
            <div>
              <strong>Bookmarked here</strong>
              <small>{here.title}</small>
            </div>
            {confirming === here.id ? (
              <span className="rp-confirm">
                <button type="button" className="bs-danger-btn" disabled={busy} onClick={() => void run(() => annotations.removeBookmark(here.id), 'Bookmark removed.').then(() => setConfirming(null))}>Remove</button>
                <button type="button" className="btn-quiet" onClick={() => setConfirming(null)}>Keep</button>
              </span>
            ) : (
              <button type="button" className="btn-quiet" disabled={busy} onClick={() => setConfirming(here.id)}>Remove bookmark</button>
            )}
          </div>
        ) : (
          <form
            className="rp-form"
            onSubmit={event => {
              event.preventDefault();
              void run(() => annotations.addBookmark(location, title), 'Bookmark added.').then(ok => {
                if (ok) setTitle('');
              });
            }}
          >
            <label>
              <span>Bookmark this place <small className="rp-meta">(optional title)</small></span>
              <input
                value={title}
                maxLength={BOOKMARK_TITLE_MAX}
                placeholder={defaultBookmarkTitle(location, book)}
                onChange={event => setTitle(event.target.value)}
              />
            </label>
            <button type="submit" className="btn-primary" disabled={busy}>
              <Bookmark size={15} aria-hidden="true" /> Add bookmark
            </button>
          </form>
        )
      ) : (
        <p className="rp-hint">Open the book to bookmark the page you are reading.</p>
      )}

      <Notice message={notice?.text ?? null} tone={notice?.tone ?? 'ok'} onDismiss={() => setNotice(null)} />

      {annotations.bookmarks.length === 0 ? (
        <p className="rp-empty">No bookmarks yet. Bookmarks appear here in reading order.</p>
      ) : (
        <ul className="rp-list" aria-label="Bookmarks">
          {annotations.bookmarks.map(item => (
            <li key={item.id} className="rp-item">
              {editing?.id === item.id ? (
                <form
                  className="rp-inline"
                  onSubmit={event => {
                    event.preventDefault();
                    void run(() => annotations.renameBookmark(item.id, editing.title), 'Bookmark renamed.').then(ok => {
                      if (ok) setEditing(null);
                    });
                  }}
                >
                  <input value={editing.title} maxLength={BOOKMARK_TITLE_MAX} aria-label="Bookmark title" onChange={event => setEditing({ id: item.id, title: event.target.value })} />
                  <button type="submit" className="btn-primary" disabled={busy}>Save</button>
                  <button type="button" className="btn-quiet" onClick={() => setEditing(null)}>Cancel</button>
                </form>
              ) : (
                <>
                  <div className="rp-item-head">
                    <strong>{item.title}</strong>
                    <button type="button" className="btn-secondary rp-small" onClick={() => onGoTo(returnTargetFor(item.location))}>Open</button>
                  </div>
                  <ItemMeta location={item.location} book={book} createdAt={item.createdAt} />
                  <div className="rp-actions">
                    <button type="button" className="btn-quiet" onClick={() => setEditing({ id: item.id, title: item.title })}>Rename</button>
                    {confirming === item.id ? (
                      <span className="rp-confirm">
                        Delete this bookmark?
                        <button type="button" className="bs-danger-btn" disabled={busy} onClick={() => void run(() => annotations.removeBookmark(item.id), 'Bookmark deleted.').then(() => setConfirming(null))}>Delete</button>
                        <button type="button" className="btn-quiet" onClick={() => setConfirming(null)}>Keep</button>
                      </span>
                    ) : (
                      <button type="button" className="btn-quiet" onClick={() => setConfirming(item.id)}>Delete</button>
                    )}
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function NotesView({ book, annotations, location, onGoTo }: ViewProps) {
  const [body, setBody] = useState('');
  const [linked, setLinked] = useState(true);
  const [notice, setNotice] = useState<{ tone: 'error' | 'ok'; text: string } | null>(null);
  const [editing, setEditing] = useState<{ id: string; body: string } | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<string | null>, success?: string) {
    setBusy(true);
    const error = await action();
    setBusy(false);
    setNotice(error ? { tone: 'error', text: error } : success ? { tone: 'ok', text: success } : null);
    return !error;
  }

  return (
    <div className="rp-view">
      <form
        className="rp-form"
        onSubmit={event => {
          event.preventDefault();
          void run(() => annotations.addNote(body, linked && location ? location : null), 'Note saved.').then(ok => {
            if (ok) setBody('');
          });
        }}
      >
        <label>
          <span>New note</span>
          <textarea value={body} maxLength={BODY_MAX} rows={3} onChange={event => setBody(event.target.value)} placeholder="Write a note. It does not need a highlighted sentence." />
        </label>
        <label className="rp-check">
          <input type="checkbox" checked={linked && location !== null} disabled={location === null} onChange={event => setLinked(event.target.checked)} />
          {location ? `Link to this place (${location.chapterTitle})` : 'Open the book to link this note to a place'}
        </label>
        <button type="submit" className="btn-primary" disabled={busy || body.trim().length === 0}>Save note</button>
      </form>

      <Notice message={notice?.text ?? null} tone={notice?.tone ?? 'ok'} onDismiss={() => setNotice(null)} />

      {annotations.notes.length === 0 ? (
        <p className="rp-empty">No notes yet. Notes appear here in reading order.</p>
      ) : (
        <ul className="rp-list" aria-label="Notes">
          {annotations.notes.map(item => (
            <li key={item.id} className="rp-item">
              {editing?.id === item.id ? (
                <form
                  className="rp-form"
                  onSubmit={event => {
                    event.preventDefault();
                    void run(() => annotations.editNote(item.id, editing.body), 'Note updated.').then(ok => {
                      if (ok) setEditing(null);
                    });
                  }}
                >
                  <textarea value={editing.body} maxLength={BODY_MAX} rows={3} aria-label="Edit note" onChange={event => setEditing({ id: item.id, body: event.target.value })} />
                  <div className="rp-actions">
                    <button type="submit" className="btn-primary" disabled={busy}>Save</button>
                    <button type="button" className="btn-quiet" onClick={() => setEditing(null)}>Cancel</button>
                  </div>
                </form>
              ) : (
                <>
                  <p className="rp-body-text">{item.body}</p>
                  <ItemMeta location={item.location} book={book} createdAt={item.createdAt} />
                  <div className="rp-actions">
                    {item.location && <button type="button" className="btn-secondary rp-small" onClick={() => onGoTo(returnTargetFor(item.location!))}>Open place</button>}
                    <button type="button" className="btn-quiet" onClick={() => setEditing({ id: item.id, body: item.body })}>Edit</button>
                    {confirming === item.id ? (
                      <span className="rp-confirm">
                        Delete this note?
                        <button type="button" className="bs-danger-btn" disabled={busy} onClick={() => void run(() => annotations.removeNote(item.id), 'Note deleted.').then(() => setConfirming(null))}>Delete</button>
                        <button type="button" className="btn-quiet" onClick={() => setConfirming(null)}>Keep</button>
                      </span>
                    ) : (
                      <button type="button" className="btn-quiet" onClick={() => setConfirming(item.id)}>Delete</button>
                    )}
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function JournalView({ book, annotations, location, onGoTo }: ViewProps) {
  const [kind, setKind] = useState<JournalKind>('reflection');
  const [body, setBody] = useState('');
  const [linked, setLinked] = useState(true);
  const [notice, setNotice] = useState<{ tone: 'error' | 'ok'; text: string } | null>(null);
  const [editing, setEditing] = useState<{ id: string; kind: JournalKind; body: string } | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<string | null>, success?: string) {
    setBusy(true);
    const error = await action();
    setBusy(false);
    setNotice(error ? { tone: 'error', text: error } : success ? { tone: 'ok', text: success } : null);
    return !error;
  }

  return (
    <div className="rp-view">
      <form
        className="rp-form"
        onSubmit={event => {
          event.preventDefault();
          void run(() => annotations.addEntry(kind, body, linked && location ? location : null), 'Journal entry saved.').then(ok => {
            if (ok) setBody('');
          });
        }}
      >
        <label>
          <span>Entry type</span>
          <select value={kind} onChange={event => setKind(event.target.value as JournalKind)}>
            {JOURNAL_KINDS.map(item => <option key={item} value={item}>{JOURNAL_LABELS[item]}</option>)}
          </select>
        </label>
        <label>
          <span>Your writing</span>
          <textarea
            value={body}
            maxLength={BODY_MAX}
            rows={4}
            onChange={event => setBody(event.target.value)}
            placeholder={kind === 'quote' ? 'Paste or type the quote exactly as it appears.' : 'Write in your own words.'}
          />
        </label>
        <label className="rp-check">
          <input type="checkbox" checked={linked && location !== null} disabled={location === null} onChange={event => setLinked(event.target.checked)} />
          {location ? `Link to this place (${location.chapterTitle})` : 'Open the book to link this entry to a place'}
        </label>
        <button type="submit" className="btn-primary" disabled={busy || body.trim().length === 0}>Save entry</button>
      </form>

      <Notice message={notice?.text ?? null} tone={notice?.tone ?? 'ok'} onDismiss={() => setNotice(null)} />

      {annotations.journal.length === 0 ? (
        <p className="rp-empty">No journal entries yet. Entries appear here in the order you wrote them.</p>
      ) : (
        <ol className="rp-list" aria-label="Journal entries">
          {annotations.journal.map(item => (
            <li key={item.id} className="rp-item" data-kind={item.kind}>
              {editing?.id === item.id ? (
                <form
                  className="rp-form"
                  onSubmit={event => {
                    event.preventDefault();
                    void run(() => annotations.editEntry(item.id, editing.kind, editing.body), 'Journal entry updated.').then(ok => {
                      if (ok) setEditing(null);
                    });
                  }}
                >
                  <select value={editing.kind} aria-label="Entry type" onChange={event => setEditing({ ...editing, kind: event.target.value as JournalKind })}>
                    {JOURNAL_KINDS.map(option => <option key={option} value={option}>{JOURNAL_LABELS[option]}</option>)}
                  </select>
                  <textarea value={editing.body} maxLength={BODY_MAX} rows={4} aria-label="Edit entry" onChange={event => setEditing({ ...editing, body: event.target.value })} />
                  <div className="rp-actions">
                    <button type="submit" className="btn-primary" disabled={busy}>Save</button>
                    <button type="button" className="btn-quiet" onClick={() => setEditing(null)}>Cancel</button>
                  </div>
                </form>
              ) : (
                <>
                  <span className={`rp-kind rp-kind-${item.kind}`}>{JOURNAL_LABELS[item.kind]}</span>
                  {item.kind === 'quote' ? <blockquote className="rp-body-text">“{item.body}”</blockquote> : <p className="rp-body-text">{item.body}</p>}
                  <ItemMeta location={item.location} book={book} createdAt={item.createdAt} />
                  <div className="rp-actions">
                    {item.location && <button type="button" className="btn-secondary rp-small" onClick={() => onGoTo(returnTargetFor(item.location!))}>Open place</button>}
                    <button type="button" className="btn-quiet" onClick={() => setEditing({ id: item.id, kind: item.kind, body: item.body })}>Edit</button>
                    {confirming === item.id ? (
                      <span className="rp-confirm">
                        Delete this entry?
                        <button type="button" className="bs-danger-btn" disabled={busy} onClick={() => void run(() => annotations.removeEntry(item.id), 'Journal entry deleted.').then(() => setConfirming(null))}>Delete</button>
                        <button type="button" className="btn-quiet" onClick={() => setConfirming(null)}>Keep</button>
                      </span>
                    ) : (
                      <button type="button" className="btn-quiet" onClick={() => setConfirming(item.id)}>Delete</button>
                    )}
                  </div>
                </>
              )}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
