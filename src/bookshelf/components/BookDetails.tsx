// Book details dialog: information, metadata edit, status, progress reset, and safe removal.
// Destructive actions need a second confirmation step.

import { useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { BookCover } from './BookCover';
import { ProgressBar, StatusBadge } from './BookCard';
import { READING_STATUSES, STATUS_LABELS, type BookRecord, type ReadingStatus } from '../types';
import type { MetadataInput } from '../library-list';
import { AUTHOR_MAX, TITLE_MAX } from '../library-list';

export type DetailsProps = {
  book: BookRecord;
  percent: number;
  missingFile: boolean;
  onClose: () => void;
  onRead: (id: string) => void;
  /** Opens the reader with the bookmarks, notes, and journal panel. */
  onOpenTools: (id: string) => void;
  onSaveMetadata: (id: string, input: MetadataInput) => Promise<string | null>;
  onStatus: (id: string, status: ReadingStatus) => Promise<string | null>;
  onResetProgress: (id: string) => Promise<string | null>;
  onRemove: (id: string) => Promise<string | null>;
};

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(value: string | null): string {
  if (!value) return 'Never';
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? 'Unknown' : new Intl.DateTimeFormat('en', { dateStyle: 'medium' }).format(parsed);
}

export function BookDetails(props: DetailsProps) {
  const { book, percent, missingFile, onClose, onRead, onOpenTools, onSaveMetadata, onStatus, onResetProgress, onRemove } = props;
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(book.title);
  const [author, setAuthor] = useState(book.author);
  const [confirming, setConfirming] = useState<'reset' | 'remove' | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<string | null>, done?: () => void) {
    setBusy(true);
    setMessage(null);
    const error = await action();
    setBusy(false);
    if (error) setMessage(error);
    else done?.();
  }

  return createPortal(
    <div className="bs-scrim" role="presentation" onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="bs-dialog glass-card" role="dialog" aria-modal="true" aria-labelledby="bs-details-title">
        <header className="bs-dialog-head">
          <h2 id="bs-details-title">Book details</h2>
          <button type="button" className="bs-icon-btn" aria-label="Close details" onClick={onClose}><X size={18} /></button>
        </header>
        <div className="bs-details-body">
          <BookCover book={book} className="bs-cover-lg" />
          <div className="bs-details-copy">
            {editing ? (
              <form
                className="bs-edit-form"
                onSubmit={event => {
                  event.preventDefault();
                  void run(() => onSaveMetadata(book.id, { title, author }), () => setEditing(false));
                }}
              >
                <label>Title<input value={title} maxLength={TITLE_MAX + 20} onChange={event => setTitle(event.target.value)} required /></label>
                <label>Author<input value={author} maxLength={AUTHOR_MAX + 20} onChange={event => setAuthor(event.target.value)} /></label>
                <div className="bs-actions">
                  <button type="submit" className="btn-primary" disabled={busy}>Save details</button>
                  <button type="button" className="btn-quiet" onClick={() => { setEditing(false); setTitle(book.title); setAuthor(book.author); setMessage(null); }}>Cancel</button>
                </div>
              </form>
            ) : (
              <>
                <h3 className="bs-details-title">{book.title}</h3>
                <p className="bs-details-author">{book.author || 'Unknown author'}</p>
                <StatusBadge status={book.status} />
              </>
            )}
            <dl className="bs-facts">
              <dt>Format</dt><dd>{book.format.toUpperCase()}</dd>
              <dt>{book.format === 'epub' ? 'Chapters' : 'Pages'}</dt><dd>{book.sectionCount}</dd>
              <dt>File size</dt><dd>{formatBytes(book.fileSize)}</dd>
              <dt>Added</dt><dd>{formatDate(book.addedAt)}</dd>
              <dt>Last opened</dt><dd>{formatDate(book.lastOpenedAt)}</dd>
              {book.language && (<><dt>Language</dt><dd>{book.language}</dd></>)}
              <dt>Progress</dt><dd>{Math.round(percent)}%</dd>
            </dl>
            <ProgressBar percent={percent} />
            {book.description && <p className="bs-description">{book.description}</p>}
            {book.warnings.length > 0 && (
              <ul className="bs-warnings" aria-label="Notes about this book">
                {book.warnings.map(warning => <li key={warning}>{warning}</li>)}
              </ul>
            )}
            {missingFile && <p className="bs-error" role="alert">The stored file for this book is missing. Remove it and add the file again.</p>}
            {message && <p className="bs-error" role="alert">{message}</p>}
          </div>
        </div>

        <div className="bs-details-actions">
          <button type="button" className="btn-primary" disabled={missingFile || busy} onClick={() => onRead(book.id)}>
            {percent > 0 && percent < 100 ? 'Continue reading' : 'Read'}
          </button>
          {!editing && <button type="button" className="btn-secondary" disabled={missingFile || busy} onClick={() => onOpenTools(book.id)}>Notes, bookmarks &amp; journal</button>}
          {!editing && <button type="button" className="btn-secondary" onClick={() => setEditing(true)}>Edit details</button>}
          <label className="bs-status-select">
            <span>Status</span>
            <select
              value={book.status}
              disabled={busy}
              onChange={event => {
                const next = READING_STATUSES.find(status => status === event.target.value);
                if (next) void run(() => onStatus(book.id, next));
              }}
            >
              {READING_STATUSES.map(status => <option key={status} value={status}>{STATUS_LABELS[status]}</option>)}
            </select>
          </label>
        </div>

        <div className="bs-danger-zone">
          {confirming === 'reset' ? (
            <p>Reset reading progress to 0%? Your saved reading position is cleared. The book and its status stay.
              <span className="bs-actions">
                <button type="button" className="btn-secondary" disabled={busy} onClick={() => void run(() => onResetProgress(book.id), () => setConfirming(null))}>Yes, reset progress</button>
                <button type="button" className="btn-quiet" onClick={() => setConfirming(null)}>Keep progress</button>
              </span>
            </p>
          ) : (
            <button type="button" className="btn-quiet" disabled={busy || percent === 0} onClick={() => setConfirming('reset')}>Reset progress</button>
          )}
          {confirming === 'remove' ? (
            <p>Remove “{book.title}” from this device? Its file, cover, and reading progress will be deleted. This cannot be undone.
              <span className="bs-actions">
                <button type="button" className="bs-danger-btn" disabled={busy} onClick={() => void run(() => onRemove(book.id), onClose)}>Yes, remove permanently</button>
                <button type="button" className="btn-quiet" onClick={() => setConfirming(null)}>Cancel</button>
              </span>
            </p>
          ) : (
            <button type="button" className="bs-danger-btn" disabled={busy} onClick={() => setConfirming('remove')}>Remove from library</button>
          )}
        </div>
      </section>
    </div>,
    document.body,
  );
}
