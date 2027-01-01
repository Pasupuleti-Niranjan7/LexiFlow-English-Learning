// "Find free books": searches a built-in list of public-domain titles, shows source and licence
// labels, opens each official page for the learner, and hands a downloaded file to the normal
// import path. Nothing here fetches a book, and nothing is marked as added until the import
// itself reports success.

import { useMemo, useState } from 'react';
import { ExternalLink, Search, Upload } from 'lucide-react';
import type { BookRecord } from '../types';
import { CATALOG, SOURCES, gutenbergSearchUrl, isOfficialUrl, searchCatalog, sourceById } from './sources';
import { findLibraryMatch } from './library-match';

export function DiscoverPanel({ books, onPickFile, busy }: { books: BookRecord[]; onPickFile: (hint: string) => void; busy: boolean }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const results = useMemo(() => searchCatalog(query), [query]);
  const trimmed = query.trim();

  return (
    <section className="disc-panel glass-card" aria-labelledby="disc-heading">
      <div className="disc-head">
        <h3 id="disc-heading">Find free books</h3>
        <button type="button" className="btn-secondary" aria-expanded={open} aria-controls="disc-body" onClick={() => setOpen(value => !value)}>
          {open ? 'Hide' : 'Browse'}
        </button>
      </div>
      {!open && <p className="disc-hint">Public-domain novels from official sources. You download each file yourself, then add it here.</p>}

      {open && (
        <div id="disc-body" className="disc-body">
          <p className="disc-hint">
            LexiFlow does not download books from these sites. Open a book’s official page, download its EPUB, then use “Add downloaded file”.
            Public-domain status depends on where you live. Check the note on each page.
          </p>

          <label className="disc-search">
            <Search size={16} aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={event => setQuery(event.target.value)}
              placeholder="Search by title or author"
              aria-label="Search free books by title or author"
            />
          </label>

          {results.length === 0 && (
            <div className="disc-empty" role="status">
              <p>No title in the built-in list matches “{trimmed}”.</p>
              <p>
                Search the full catalogue on{' '}
                <a href={gutenbergSearchUrl(trimmed)} target="_blank" rel="noopener noreferrer">Project Gutenberg</a>
                {' '}or browse{' '}
                <a href={sourceById('standard-ebooks').homeUrl} target="_blank" rel="noopener noreferrer">Standard Ebooks</a>.
                You can still add any EPUB or PDF you already have with the “Add EPUB or PDF” button.
              </p>
            </div>
          )}

          {results.length > 0 && (
            <ul className="disc-list" aria-label="Free book results">
              {results.map(entry => {
                const source = sourceById(entry.sourceId);
                const match = findLibraryMatch(entry, books);
                const safe = isOfficialUrl(entry.pageUrl);
                return (
                  <li key={entry.pageUrl} className="disc-item">
                    <div className="disc-meta">
                      <span className="disc-source">{source.name} · {entry.formats.join(', ')}</span>
                      <strong className="disc-title">{entry.title}</strong>
                      <span className="disc-author">{entry.author} ({entry.authorYears}) · first published {entry.firstPublished}</span>
                      <span className="disc-licence">{entry.licenceNote}</span>
                      <span className="disc-checked">Checked on {entry.checkedOn} · you download the file yourself</span>
                      {match && <span className="disc-owned" role="note">A book with this title and author is already on your Bookshelf.</span>}
                    </div>
                    <div className="disc-actions">
                      {safe && (
                        <a className="btn-secondary" href={entry.pageUrl} target="_blank" rel="noopener noreferrer">
                          <ExternalLink size={14} aria-hidden="true" /> Open official page
                          <span className="disc-sr"> for {entry.title} (opens in a new tab)</span>
                        </a>
                      )}
                      <button
                        type="button"
                        className="btn-primary"
                        disabled={busy}
                        onClick={() => {
                          onPickFile(`Choose the EPUB you downloaded for “${entry.title}”. It is checked like any other file.`);
                        }}
                      >
                        <Upload size={14} aria-hidden="true" /> Add downloaded file
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          <ul className="disc-sources" aria-label="Official sources">
            {SOURCES.map(source => (
              <li key={source.id}>
                <strong>{source.name}</strong>: {source.accessNote} {source.licenceNote}
              </li>
            ))}
          </ul>
          <p className="disc-hint">Built-in list: {CATALOG.length} titles, each checked on its official page.</p>
        </div>
      )}
    </section>
  );
}
