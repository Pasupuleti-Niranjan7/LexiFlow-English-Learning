// Bookshelf page: import, search, filter, sort, shelves, and the book grid. Opening a book shows
// the reader in a full-screen layer above the app, with a back button to return here.

import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import { BookOpenText, CircleAlert, RotateCcw, Search, Upload } from 'lucide-react';
import { useBookshelf } from '../useBookshelf';
import type { IntegrityReport } from '../repository';
import { BookCard } from './BookCard';
import { BookDetails } from './BookDetails';
import { BookCover } from './BookCover';
import { ReaderView } from './ReaderView';
import type { PanelTab } from './ReadingPanel';
import type { VocabularyBridge } from '../reading/vocabularyBridge';
import { sortBooks, filterBooks, continueReading, recentlyOpened, SORT_LABELS, type SortKey, type StatusFilter } from '../library-list';
import { READING_STATUSES, STATUS_LABELS, type BookRecord, type ReadingStatus } from '../types';
import { MAX_IMPORT_BYTES } from '../importer';
import { useReadingActivity } from '../useReadingActivity';
import { ReadingDashboard } from './ReadingDashboard';
import { DiscoverPanel } from '../discover/DiscoverPanel';

const ACCEPTED = '.epub,.pdf,application/epub+zip,application/pdf';

type Notice = { tone: 'success' | 'warning'; lines: string[] };

export function BookshelfPage({ vocabulary }: { vocabulary: VocabularyBridge }) {
  const library = useBookshelf();
  const { books, progress, missingFiles } = library;
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [sortKey, setSortKey] = useState<SortKey>('recentlyRead');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [readingId, setReadingId] = useState<string | null>(null);
  const [readingPanel, setReadingPanel] = useState<PanelTab | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [importing, setImporting] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const activity = useReadingActivity(library.status === 'ready');

  const percentOf = (id: string): number => progress.get(id)?.percent ?? 0;

  const visible = useMemo(
    () => sortBooks(filterBooks(books, query, statusFilter), sortKey, progress),
    [books, query, statusFilter, sortKey, progress],
  );
  const continueShelf = useMemo(() => continueReading(books, progress), [books, progress]);
  const recentShelf = useMemo(() => recentlyOpened(books), [books]);
  const selected = selectedId ? library.bookById.get(selectedId) ?? null : null;
  const reading = readingId ? library.bookById.get(readingId) ?? null : null;

  async function handleFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (files.length === 0) return;
    setImporting(true);
    setNotice(null);
    try {
      const summary = await library.importFiles(files);
      const lines: string[] = [];
      if (summary.added > 0) lines.push(`Added ${summary.added} ${summary.added === 1 ? 'book' : 'books'} to your Bookshelf.`);
      if (summary.duplicates.length > 0) lines.push(`Already in your library: ${summary.duplicates.join(', ')}.`);
      lines.push(...summary.failures);
      setNotice({ tone: summary.failures.length > 0 && summary.added === 0 ? 'warning' : 'success', lines });
    } catch (error) {
      setNotice({ tone: 'warning', lines: [error instanceof Error ? error.message : 'The selected book could not be imported. Please try again.'] });
    } finally {
      setImporting(false);
    }
  }

  function pickDiscoveredFile(hint: string) {
    setNotice({ tone: 'success', lines: [hint] });
    fileInput.current?.click();
  }

  if (reading) {
    return (
      <ReaderView
        key={reading.id}
        book={reading}
        onClose={() => { setReadingId(null); setReadingPanel(null); }}
        onLibraryChanged={() => void library.refresh()}
        onActivityChanged={() => void activity.refresh()}
        vocabulary={vocabulary}
        initialPanel={readingPanel}
      />
    );
  }

  return (
    <div className="bs-page page-stack">
      <section className="bs-toolbar glass-card">
        <div className="bs-toolbar-actions">
          <button type="button" className="btn-primary" disabled={importing} onClick={() => fileInput.current?.click()}>
            <Upload size={16} /> {importing ? 'Adding…' : 'Add EPUB or PDF'}
          </button>
          <input ref={fileInput} type="file" accept={ACCEPTED} multiple className="bs-hidden-input" onChange={event => void handleFiles(event)} aria-label="Choose EPUB or PDF files" />
          <span className="bs-hint">Files stay on this device. Up to {Math.round(MAX_IMPORT_BYTES / (1024 * 1024))} MB each.</span>
        </div>
        <div className="bs-toolbar-filters">
          <label className="bs-search">
            <Search size={16} aria-hidden="true" />
            <input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search by title or author" aria-label="Search books by title or author" />
          </label>
          <div className="bs-chips" role="group" aria-label="Filter by status">
            <button type="button" className={statusFilter === 'all' ? 'active' : ''} onClick={() => setStatusFilter('all')}>All</button>
            {READING_STATUSES.map(status => (
              <button key={status} type="button" className={statusFilter === status ? 'active' : ''} onClick={() => setStatusFilter(status)}>{STATUS_LABELS[status]}</button>
            ))}
          </div>
          <label className="bs-sort">
            <span>Sort</span>
            <select value={sortKey} onChange={event => setSortKey(event.target.value as SortKey)}>
              {(Object.keys(SORT_LABELS) as SortKey[]).map(key => <option key={key} value={key}>{SORT_LABELS[key]}</option>)}
            </select>
          </label>
        </div>
      </section>

      <DiscoverPanel books={books} busy={importing} onPickFile={pickDiscoveredFile} />

      {notice && (
        <div className={`bs-notice ${notice.tone}`} role="status">
          <CircleAlert size={16} aria-hidden="true" />
          <div>{notice.lines.map(line => <p key={line}>{line}</p>)}</div>
          <button type="button" className="btn-quiet" onClick={() => setNotice(null)}>Dismiss</button>
        </div>
      )}

      {library.status === 'loading' && <p className="bs-state">Opening your Bookshelf…</p>}

      {library.status === 'error' && (
        <div className="bs-notice warning" role="alert">
          <CircleAlert size={16} aria-hidden="true" />
          <div><p>{library.loadError}</p></div>
          <button type="button" className="btn-secondary" onClick={() => void library.retry()}><RotateCcw size={14} /> Try again</button>
        </div>
      )}

      {library.status === 'ready' && library.integrity && <IntegrityNotice report={library.integrity} onRepair={library.repairIntegrity} />}

      {library.status === 'ready' && (
        <ReadingDashboard
          books={books}
          progress={progress}
          activity={activity}
          onSaveGoals={activity.saveGoals}
          onResume={id => { setReadingPanel(null); setReadingId(id); }}
        />
      )}

      {library.status === 'ready' && books.length === 0 && (
        <div className="bs-empty glass-card">
          <div className="bs-empty-icon"><BookOpenText size={26} /></div>
          <h3>Your Bookshelf is empty</h3>
          <p>Add an EPUB or PDF from your device. Books are stored only in this browser, and you can read them offline.</p>
          <button type="button" className="btn-primary" onClick={() => fileInput.current?.click()}><Upload size={16} /> Add your first book</button>
        </div>
      )}

      {library.status === 'ready' && books.length > 0 && (
        <>
          {continueShelf.length > 0 && (
            <ShelfRow title="Continue Reading" books={continueShelf} percentOf={percentOf} missingFiles={missingFiles} onSelect={setSelectedId} />
          )}
          {recentShelf.length > 0 && (
            <ShelfRow title="Recently Opened" books={recentShelf} percentOf={percentOf} missingFiles={missingFiles} onSelect={setSelectedId} />
          )}
          <section aria-label="All books">
            <div className="bs-section-head">
              <h3>All books <span>{visible.length} of {books.length}</span></h3>
            </div>
            {visible.length === 0 ? (
              <p className="bs-state">No books match this search or filter.</p>
            ) : (
              <div className="bs-grid">
                {visible.map(book => (
                  <BookCard key={book.id} book={book} percent={percentOf(book.id)} missingFile={missingFiles.has(book.id)} onSelect={setSelectedId} />
                ))}
              </div>
            )}
          </section>
        </>
      )}

      {selected && (
        <BookDetails
          key={selected.id}
          book={selected}
          percent={percentOf(selected.id)}
          missingFile={missingFiles.has(selected.id)}
          onClose={() => setSelectedId(null)}
          onRead={id => { setSelectedId(null); setReadingPanel(null); setReadingId(id); }}
          onOpenTools={id => { setSelectedId(null); setReadingPanel('bookmarks'); setReadingId(id); }}
          onSaveMetadata={async (id, input) => {
            return library.updateMetadata(id, input);
          }}
          onStatus={(id, status: ReadingStatus) => library.changeStatus(id, status)}
          onResetProgress={id => library.clearProgress(id)}
          onRemove={async id => {
            return library.deleteBook(id);
          }}
        />
      )}
    </div>
  );
}

/** Shows damaged or leftover data. Nothing is removed unless the user presses the button. */
function IntegrityNotice({ report, onRepair }: { report: IntegrityReport; onRepair: () => Promise<string> }) {
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const leftover = report.orphanFiles.length + report.orphanCovers.length + report.orphanProgress.length + report.orphanBookmarks.length + report.orphanNotes.length + report.orphanJournal.length + report.orphanSessions.length + report.orphanCompletions.length;
  const lines: string[] = [];
  if (report.booksDamaged.length > 0) {
    lines.push(`${report.booksDamaged.length} book ${report.booksDamaged.length === 1 ? 'record' : 'records'} could not be read, so ${report.booksDamaged.length === 1 ? 'that book is' : 'those books are'} hidden. Nothing was deleted.`);
  }
  if (report.invalidRows.length > 0) {
    lines.push(`${report.invalidRows.length} saved ${report.invalidRows.length === 1 ? 'item' : 'items'} could not be read and ${report.invalidRows.length === 1 ? 'was' : 'were'} kept. Export a backup before changing anything.`);
  }
  if (leftover > 0) {
    lines.push(`${leftover} leftover ${leftover === 1 ? 'item was' : 'items were'} found from books that are no longer in your library.`);
  }
  if (lines.length === 0 && message === null) return null;
  return (
    <div className="bs-notice warning" role="status">
      <CircleAlert size={16} aria-hidden="true" />
      <div>
        {lines.map(line => <p key={line}>{line}</p>)}
        {message !== null && <p>{message}</p>}
      </div>
      {leftover > 0 && (
        <button
          type="button"
          className="btn-secondary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setMessage(await onRepair());
            setBusy(false);
          }}
        >
          Remove leftover items
        </button>
      )}
    </div>
  );
}

function ShelfRow({ title, books, percentOf, missingFiles, onSelect }: { title: string; books: BookRecord[]; percentOf: (id: string) => number; missingFiles: ReadonlySet<string>; onSelect: (id: string) => void }) {
  return (
    <section className="bs-shelf" aria-label={title}>
      <div className="bs-section-head"><h3>{title}</h3></div>
      <div className="bs-shelf-row">
        {books.map(book => (
          <button key={book.id} type="button" className="bs-shelf-item" onClick={() => onSelect(book.id)} aria-label={`${title}: ${book.title}`}>
            <BookCover book={book} />
            <span className="bs-shelf-title">{book.title}</span>
            <span className="bs-shelf-meta">{Math.round(percentOf(book.id))}%{missingFiles.has(book.id) ? ' · file missing' : ''}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
