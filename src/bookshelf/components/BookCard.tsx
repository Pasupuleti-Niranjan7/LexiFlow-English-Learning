// One library tile: cover, title, author, status, and reading progress.

import { AlertTriangle } from 'lucide-react';
import { BookCover } from './BookCover';
import { STATUS_LABELS, type BookRecord, type ReadingStatus } from '../types';

export function StatusBadge({ status }: { status: ReadingStatus }) {
  return <span className={`bs-status bs-status-${status}`}>{STATUS_LABELS[status]}</span>;
}

export function ProgressBar({ percent, label }: { percent: number; label?: string }) {
  const clamped = Math.min(100, Math.max(0, percent));
  return (
    <div className="bs-progress" role="progressbar" aria-label={label ?? 'Reading progress'} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(clamped)}>
      <span style={{ width: `${clamped}%` }} />
    </div>
  );
}

export function BookCard({ book, percent, missingFile, onSelect }: { book: BookRecord; percent: number; missingFile: boolean; onSelect: (id: string) => void }) {
  return (
    <button type="button" className="bs-card glass-card" onClick={() => onSelect(book.id)} aria-label={`${book.title}${book.author ? ` by ${book.author}` : ''}, ${STATUS_LABELS[book.status]}, ${Math.round(percent)} percent read`}>
      <BookCover book={book} />
      <span className="bs-card-copy">
        <strong className="bs-card-title">{book.title}</strong>
        <span className="bs-card-author">{book.author || 'Unknown author'}</span>
        <StatusBadge status={book.status} />
        <ProgressBar percent={percent} />
        <small className="bs-card-meta">
          {Math.round(percent)}% read · {book.format.toUpperCase()}
          {missingFile && (
            <>
              {' '}
              <AlertTriangle size={12} aria-hidden="true" /> File missing
            </>
          )}
        </small>
      </span>
    </button>
  );
}
