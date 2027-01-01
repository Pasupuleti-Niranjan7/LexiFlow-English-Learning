// Reader shell: the full-screen layer for reading one book. It owns loading, the header (back
// button, glassy title with full-title reveal, progress, menu), the contents-and-settings drawer,
// full-screen mode, keyboard shortcuts, and debounced position saving.

import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Bookmark, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, List, Maximize, Menu, Minimize, NotebookPen, X } from 'lucide-react';
import { getBookshelfRepository } from '../useBookshelf';
import { parseEpub, type EpubPackage } from '../epub/parse';
import type { PdfDocument } from '../pdf/pdf';
import { buildProgress, clampFraction } from '../progress';
import { bookmarkIsHere, returnTargetFor } from '../annotations';
import { useAnnotations } from '../useAnnotations';
import { ReadingPanel, type PanelTab } from './ReadingPanel';
import { markOpened } from '../importer';
import { currentChapterTitle } from '../toc';
import { BookshelfError, isBookshelfError, toBookshelfError } from '../errors';
import { DEFAULT_PREFERENCES, MARGIN_PX } from '../preferences';
import type { BookRecord, ProgressRecord, ReaderPreferences, SavedLocation } from '../types';
import { EpubReader } from './EpubReader';
import { ReaderSettings } from './ReaderSettings';
import type { ReaderCommand, ReaderGoto, ReaderStart } from './readerTypes';
import type { VocabularyBridge } from '../reading/vocabularyBridge';
import { WordPopup } from '../reading/WordPopup';
import { useReadingSession, recordChapterFinished } from '../useReadingSession';
import { ChapterVisitTracker, type PositionEdges } from '../chapterVisits';
import { useWriteStatus } from '../useWriteStatus';
import type { WordCapture } from '../reading/wordSelection';
import type { WordContext } from '../../data/content';

// The PDF engine and its reader are loaded on demand, so EPUB-only sessions do not pay for them.
const PdfReader = lazy(() => import('./PdfReader').then(module => ({ default: module.PdfReader })));

type Loaded = { kind: 'epub'; pkg: EpubPackage } | { kind: 'pdf'; doc: PdfDocument };

type Props = {
  book: BookRecord;
  onClose: () => void;
  onLibraryChanged: () => void;
  vocabulary: VocabularyBridge;
  /** Opens the bookmarks, notes, and journal panel straight away (used from book details). */
  initialPanel?: PanelTab | null;
  /** Runs after the reading session has been saved (used to refresh the reading dashboard). */
  onActivityChanged?: () => void;
};

/** Keys that move the reader (chapter, page or scroll). */
const NAVIGATION_KEYS = ['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown', 'PageDown', 'PageUp'];

/** An open dictionary popup. `id` changes on every lookup so the popup starts fresh each time. */
type LookupState = { id: number; word: string; context: WordContext | null };

const SAVE_DELAY_MS = 700;

function isTypingTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName));
}

export function ReaderView({ book, onClose, onLibraryChanged, vocabulary, initialPanel = null, onActivityChanged }: Props) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [panel, setPanel] = useState<PanelTab | null>(initialPanel);
  const annotations = useAnnotations(book);
  const [error, setError] = useState<string | null>(null);
  const [prefs, setPrefs] = useState<ReaderPreferences>(DEFAULT_PREFERENCES);
  const [start, setStart] = useState<ReaderStart | null>(null);
  const [current, setCurrent] = useState<ReaderStart>({ sectionIndex: 0, fraction: 0 });
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [lookup, setLookup] = useState<LookupState | null>(null);
  const lookupSeq = useRef(0);
  const [titleOpen, setTitleOpen] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [command, setCommand] = useState<ReaderCommand | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  // Records waiting to be saved (reading time or a finished chapter). Reading continues meanwhile.
  const writes = useWriteStatus();
  const rootRef = useRef<HTMLDivElement>(null);
  // Active reading time is counted only while the book is shown (see useReadingSession).
  useReadingSession(book.id, loaded !== null && error === null, onActivityChanged);
  // Chapter completion for EPUB books (see chapterVisits.ts). Created when the book loads.
  const visits = useRef<ChapterVisitTracker | null>(null);
  const dwellTimer = useRef<number | null>(null);
  const commandId = useRef(0);
  const pendingSave = useRef<ReaderStart | null>(null);
  const saveTimer = useRef<number | null>(null);
  const bookRef = useRef(book);
  bookRef.current = book;
  const currentRef = useRef(current);
  currentRef.current = current;

  const flush = useCallback(async (): Promise<void> => {
    const pending = pendingSave.current;
    pendingSave.current = null;
    if (!pending) return;
    try {
      const repo = await getBookshelfRepository();
      const record: ProgressRecord = buildProgress(bookRef.current, pending.sectionIndex, pending.fraction);
      await repo.putProgress(record);
      setSaveNotice(null);
    } catch (caught: unknown) {
      setSaveNotice(toBookshelfError(caught).message);
    }
  }, []);

  // Load the file, preferences, and saved position, then record that the book was opened.
  useEffect(() => {
    let active = true;
    let opened: Loaded | null = null;
    (async () => {
      const repo = await getBookshelfRepository();
      const [file, saved, preferences] = await Promise.all([repo.getFile(book.id), repo.getProgress(book.id), repo.getPreferences()]);
      if (!active) return;
      setPrefs(preferences);
      if (!file) throw new BookshelfError('not-found', 'This book’s file is missing. Remove it from the library and add it again.');
      const bytes = new Uint8Array(file.data);
      const pdf = book.format === 'pdf' ? await import('../pdf/pdf') : null;
      const result: Loaded = pdf ? { kind: 'pdf', doc: await pdf.openPdf(bytes) } : { kind: 'epub', pkg: await parseEpub(bytes) };
      opened = result;
      if (!active) {
        if (result.kind === 'pdf' && pdf) await pdf.closePdf(result.doc);
        return;
      }
      const maxIndex = Math.max(0, book.sectionCount - 1);
      const startAt: ReaderStart = saved
        ? { sectionIndex: Math.min(maxIndex, saved.sectionIndex), fraction: saved.fraction }
        : { sectionIndex: 0, fraction: 0 };
      setStart(startAt);
      setCurrent(startAt);
      // Chapters already completed for this book are not recorded again.
      // If this read fails, reading still works: the database refuses duplicate completion records anyway.
      const finishedSections = book.format === 'epub'
        ? await repo.listChapterCompletions().then(
            rows => rows.filter(record => record.bookId === book.id).map(record => record.sectionIndex),
            () => [] as number[],
          )
        : [];
      visits.current = book.format === 'epub' ? new ChapterVisitTracker(startAt.sectionIndex, finishedSections) : null;
      setLoaded(result);
      await markOpened(repo, book.id);
      if (active) onLibraryChanged();
    })().catch((caught: unknown) => {
      if (!active) return;
      setError(isBookshelfError(caught) ? caught.message : 'This book could not be opened. The file may be damaged.');
    });
    return () => {
      active = false;
      if (opened?.kind === 'pdf') {
        const doc = opened.doc;
        void import('../pdf/pdf').then(module => module.closePdf(doc));
      }
    };
    // The book identity is the only input; the parent re-keys the shell when the book changes.
  }, [book.id]);

  // Save the last position on unmount, after any pending debounce.
  useEffect(() => {
    return () => {
      if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
      if (dwellTimer.current !== null) window.clearTimeout(dwellTimer.current);
      void flush();
    };
  }, [flush]);

  /** Waits for the dwell time of the current chapter visit, then completes it if it still qualifies. */
  const scheduleDwell = useCallback((tracker: ChapterVisitTracker) => {
    if (dwellTimer.current !== null) window.clearTimeout(dwellTimer.current);
    dwellTimer.current = null;
    const wait = tracker.waitMs(Date.now());
    if (wait === null) return;
    dwellTimer.current = window.setTimeout(() => {
      dwellTimer.current = null;
      const finished = tracker.check(Date.now());
      if (finished !== null) recordChapterFinished(bookRef.current.id, finished);
    }, wait);
  }, []);

  const handlePosition = useCallback(
    (sectionIndex: number, fraction: number, edges?: PositionEdges) => {
      const tracker = visits.current;
      if (tracker && edges) {
        const finished = tracker.report(sectionIndex, edges, Date.now());
        if (finished !== null) recordChapterFinished(bookRef.current.id, finished);
        scheduleDwell(tracker);
      }
      setCurrent(previous => (previous.sectionIndex === sectionIndex && previous.fraction === fraction ? previous : { sectionIndex, fraction }));
      pendingSave.current = { sectionIndex, fraction };
      if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
      saveTimer.current = window.setTimeout(() => {
        saveTimer.current = null;
        void flush();
      }, SAVE_DELAY_MS);
    },
    [flush],
  );

  const handleFailure = useCallback((message: string) => setSaveNotice(message), []);

  const send = useCallback((action: ReaderCommand['action']) => {
    commandId.current += 1;
    setCommand({ id: commandId.current, action });
  }, []);

  const updatePrefs = useCallback(
    (patch: Partial<ReaderPreferences>) => {
      // Switching mode remounts the view, so it must restart from where the reader is now.
      if (patch.mode !== undefined) setStart({ ...currentRef.current });
      setPrefs(previous => {
        const next = { ...previous, ...patch };
        void getBookshelfRepository()
          .then(repo => repo.putPreferences(next))
          .catch((caught: unknown) => setSaveNotice(toBookshelfError(caught).message));
        return next;
      });
    },
    [],
  );

  // Full-screen tracking and keyboard shortcuts.
  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === rootRef.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (isTypingTarget(event.target)) return;
      // A dialog (dictionary, review, or full entry) handles its own keys, so the reader stays still.
      if (document.querySelector('[aria-modal="true"]')) return;
      // The word popup is not modal, but keys pressed inside it belong to it. The reader must not turn
      // pages or scroll underneath it. Popup content that overflows can still scroll with the keys.
      const inPopup = event.target instanceof Element ? event.target.closest('.bs-word-popup') : null;
      if (inPopup && event.key !== 'Escape') {
        const popupScrolls = inPopup.scrollHeight > inPopup.clientHeight;
        if (!popupScrolls && NAVIGATION_KEYS.includes(event.key)) event.preventDefault();
        return;
      }
      if (event.key === 'Escape') {
        if (lookup) setLookup(null);
        else if (drawerOpen) setDrawerOpen(false);
        else if (document.fullscreenElement) void document.exitFullscreen();
        return;
      }
      if (event.key === 'ArrowRight' || event.key === 'PageDown') {
        event.preventDefault();
        send('next');
      } else if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
        event.preventDefault();
        send('prev');
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawerOpen, lookup, send]);

  async function toggleFullscreen() {
    const element = rootRef.current;
    if (!element || typeof element.requestFullscreen !== 'function') return;
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await element.requestFullscreen();
    } catch {
      setSaveNotice('Full-screen mode is not available in this browser.');
    }
  }

  const paths = useMemo(() => (loaded?.kind === 'epub' ? loaded.pkg.sections.map(item => item.path) : []), [loaded]);
  // Chapter title for a given section, used when a word is saved with its reading context.
  const chapterTitleFor = useCallback(
    (sectionIndex: number): string => (loaded?.kind === 'epub' ? currentChapterTitle(loaded.pkg.toc, paths, sectionIndex) ?? `Section ${sectionIndex + 1}` : ''),
    [loaded, paths],
  );

  const openLookup = useCallback((capture: WordCapture) => {
    lookupSeq.current += 1;
    setLookup({ id: lookupSeq.current, word: capture.word, context: capture.context });
  }, []);

  const retarget = useCallback((word: string) => {
    lookupSeq.current += 1;
    setLookup({ id: lookupSeq.current, word, context: null });
  }, []);

  const chapterTitle = useMemo(() => {
    if (loaded?.kind === 'epub') {
      return currentChapterTitle(loaded.pkg.toc, paths, current.sectionIndex) ?? `Section ${current.sectionIndex + 1}`;
    }
    if (loaded?.kind === 'pdf') return `Page ${current.sectionIndex + 1} of ${loaded.doc.numPages}`;
    return null;
  }, [loaded, paths, current.sectionIndex]);

  // The place being read, saved with bookmarks, notes, and journal entries.
  const currentLocation = useMemo<SavedLocation | null>(() => {
    if (!loaded) return null;
    const index = current.sectionIndex;
    if (loaded.kind === 'epub') {
      const path = paths[index];
      if (path === undefined) return null;
      return {
        chapterId: path,
        chapterTitle: currentChapterTitle(loaded.pkg.toc, paths, index) ?? `Section ${index + 1}`,
        sectionIndex: index,
        fraction: clampFraction(current.fraction),
      };
    }
    return { chapterId: `page-${index + 1}`, chapterTitle: `Page ${index + 1}`, sectionIndex: index, fraction: 0 };
  }, [loaded, paths, current]);
  const bookmarkedHere = currentLocation !== null && annotations.bookmarks.some(item => bookmarkIsHere(item, currentLocation));

  const totalUnits = loaded?.kind === 'epub' ? loaded.pkg.sections.length : loaded?.kind === 'pdf' ? loaded.doc.numPages : book.sectionCount;
  const percent = totalUnits > 0 ? Math.round(((current.sectionIndex + current.fraction) / totalUnits) * 1000) / 10 : 0;
  const shownPercent = Math.min(100, Math.max(0, Math.round(percent)));
  const sectionNumber = current.sectionIndex + 1;
  const style = {
    '--rdr-size': `${prefs.fontSize}px`,
    '--rdr-line': String(prefs.lineHeight),
    '--rdr-para': `${prefs.paragraphSpacing}em`,
    '--rdr-margin': `${MARGIN_PX[prefs.margin]}px`,
  } as CSSProperties;

  const reader = loaded && start ? (
    loaded.kind === 'epub' ? (
      <EpubReader
        key={`${book.id}-${prefs.mode}`}
        pkg={loaded.pkg}
        prefs={prefs}
        start={start}
        command={command}
        onPosition={handlePosition}
        onFailure={handleFailure}
        book={{ id: book.id, title: book.title }}
        chapterTitleFor={chapterTitleFor}
        paused={lookup !== null}
        onLookup={openLookup}
      />
    ) : (
      <Suspense fallback={<p className="rdr-state">Loading PDF engine…</p>}>
        <PdfReader key={`${book.id}-${prefs.mode}`} book={{ id: book.id, title: book.title }} paused={lookup !== null} onLookup={openLookup} doc={loaded.doc} prefs={prefs} start={start} command={command} onPosition={handlePosition} onFailure={handleFailure} />
      </Suspense>
    )
  ) : null;

  // Portal: the reader is a full-screen layer, so it must not inherit a transformed ancestor.
  return createPortal(
    <div ref={rootRef} className={`rdr rdr-theme-${prefs.theme} rdr-font-${prefs.font}`} style={style} data-mode={prefs.mode}>
      <header className="rdr-bar">
        <button type="button" className="rdr-back" onClick={onClose} aria-label="Back to Bookshelf">
          <ArrowLeft size={18} /> <span>Bookshelf</span>
        </button>
        <button
          type="button"
          className={`rdr-title ${titleOpen ? 'open' : ''}`}
          aria-expanded={titleOpen}
          onClick={() => setTitleOpen(value => !value)}
          title={titleOpen ? 'Collapse title' : 'Show full title'}
        >
          <strong>{book.title}</strong>
          {chapterTitle && <span>{chapterTitle}</span>}
          {titleOpen ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
        </button>
        <span className="rdr-percent" aria-label={`${shownPercent} percent read`}>{shownPercent}%</span>
        <button type="button" className="rdr-icon" onClick={() => void toggleFullscreen()} aria-label={fullscreen ? 'Exit full screen' : 'Enter full screen'}>
          {fullscreen ? <Minimize size={18} /> : <Maximize size={18} />}
        </button>
        <button
          type="button"
          className={`rdr-icon ${bookmarkedHere ? 'rdr-on' : ''}`}
          onClick={() => setPanel('bookmarks')}
          aria-label={bookmarkedHere ? 'Bookmarked here. Open bookmarks, notes and journal' : 'Bookmarks, notes and journal'}
          title="Bookmarks, notes and journal"
        >
          <Bookmark size={18} fill={bookmarkedHere ? 'currentColor' : 'none'} />
        </button>
        <button type="button" className="rdr-icon" onClick={() => setDrawerOpen(true)} aria-label="Contents and settings" aria-expanded={drawerOpen}>
          <Menu size={20} />
        </button>
      </header>

      <div className="rdr-body">
        {error && (
          <div className="rdr-state" role="alert">
            <p>{error}</p>
            <button type="button" className="btn-secondary" onClick={onClose}>Back to Bookshelf</button>
          </div>
        )}
        {!error && !reader && <p className="rdr-state">Opening {book.title}…</p>}
        {reader}
      </div>

      <footer className="rdr-footer">
        <button type="button" className="rdr-icon rdr-step" aria-label="Previous page" onClick={() => send('prev')} disabled={!loaded}><ChevronLeft size={16} /></button>
        <div className="rdr-footer-track" aria-hidden="true"><span style={{ width: `${shownPercent}%` }} /></div>
        <button type="button" className="rdr-icon rdr-step" aria-label="Next page" onClick={() => send('next')} disabled={!loaded}><ChevronRight size={16} /></button>
        <span className="rdr-footer-text">
          {book.format === 'epub' ? `Chapter ${sectionNumber} of ${totalUnits}` : `Page ${sectionNumber} of ${totalUnits}`}
        </span>
      </footer>

      {lookup && (
        <WordPopup
          key={lookup.id}
          word={lookup.word}
          context={lookup.context}
          bridge={vocabulary}
          onClose={() => setLookup(null)}
          onRetarget={retarget}
        />
      )}

      {writes.pending > 0 && (
        <div className="rdr-notice" role="status">
          <span>Reading progress is not saved yet. It is kept on this page and saved automatically when storage is available.</span>
        </div>
      )}

      {saveNotice && (
        <div className="rdr-notice" role="status">
          <span>{saveNotice}</span>
          <button type="button" className="rdr-icon" aria-label="Dismiss message" onClick={() => setSaveNotice(null)}><X size={14} /></button>
        </div>
      )}

      {panel && (
        <ReadingPanel
          book={book}
          annotations={annotations}
          location={currentLocation}
          initialTab={panel}
          onGoTo={target => {
            send({ kind: 'goto', sectionIndex: target.sectionIndex, fragment: '', fraction: target.fraction });
            setPanel(null);
          }}
          onClose={() => setPanel(null)}
        />
      )}

      {drawerOpen && (
        <div className="rdr-drawer-layer">
          <button type="button" className="rdr-scrim" aria-label="Close contents and settings" onClick={() => setDrawerOpen(false)} />
          <aside className="rdr-drawer" role="dialog" aria-modal="true" aria-label="Contents and settings">
            <div className="rdr-drawer-head">
              <h2>Contents</h2>
              <button type="button" className="rdr-icon" aria-label="Close" onClick={() => setDrawerOpen(false)}><X size={18} /></button>
            </div>
            <Contents loaded={loaded} onGoto={(action) => { send(action); setDrawerOpen(false); }} />
            <button type="button" className="btn-secondary rdr-panel-open" onClick={() => { setDrawerOpen(false); setPanel('bookmarks'); }}>
              <NotebookPen size={15} aria-hidden="true" /> Bookmarks, notes &amp; journal
            </button>
            <h2 className="rdr-drawer-subhead">Reading settings</h2>
            <ReaderSettings prefs={prefs} onChange={updatePrefs} showMode />
          </aside>
        </div>
      )}
    </div>,
    document.body,
  );
}

type ContentItem = { title: string; depth: number; target: { sectionIndex: number; fragment: string } | null };

function Contents({ loaded, onGoto }: { loaded: Loaded | null; onGoto: (action: ReaderGoto | 'next' | 'prev') => void }) {
  const [page, setPage] = useState('');
  if (!loaded) return <p className="rdr-muted">Contents appear once the book has opened.</p>;

  if (loaded.kind === 'pdf') {
    return (
      <form
        className="rdr-jump"
        onSubmit={event => {
          event.preventDefault();
          const number = Number.parseInt(page, 10);
          if (Number.isFinite(number) && number >= 1 && number <= loaded.doc.numPages) onGoto({ kind: 'goto', sectionIndex: number - 1, fragment: '' });
        }}
      >
        <label>
          Go to page (1–{loaded.doc.numPages})
          <input inputMode="numeric" value={page} onChange={event => setPage(event.target.value.replace(/[^0-9]/g, ''))} aria-describedby="rdr-jump-help" />
        </label>
        <button type="submit" className="btn-secondary">Go</button>
        <p id="rdr-jump-help" className="rdr-muted">PDF outlines are not shown yet. Use page numbers to jump.</p>
      </form>
    );
  }

  const paths = loaded.pkg.sections.map(section => section.path);
  const toc = loaded.pkg.toc;
  const items: ContentItem[] =
    toc.length > 0
      ? toc.map(item => ({ title: item.title, depth: item.depth, target: targetFor(item.href, paths) }))
      : paths.map((_, index) => ({ title: `Section ${index + 1}`, depth: 0, target: { sectionIndex: index, fragment: '' } }));
  return (
    <nav aria-label="Book contents" className="rdr-toc">
      <ol>
        {items.map((item, index) => {
          const target = item.target;
          if (!target) return null;
          return (
            <li key={`${item.title}-${index}`} style={{ paddingLeft: `${Math.min(item.depth, 4) * 14}px` }}>
              <button type="button" onClick={() => onGoto({ kind: 'goto', sectionIndex: target.sectionIndex, fragment: target.fragment })}>
                <List size={13} aria-hidden="true" /> {item.title}
              </button>
            </li>
          );
        })}
      </ol>
      {toc.length === 0 && <p className="rdr-muted">This book has no table of contents, so each chapter is listed.</p>}
    </nav>
  );
}

function targetFor(href: string, paths: readonly string[]): { sectionIndex: number; fragment: string } | null {
  const hash = href.indexOf('#');
  const path = hash < 0 ? href : href.slice(0, hash);
  const index = paths.indexOf(path);
  if (index < 0) return null;
  return { sectionIndex: index, fragment: hash < 0 ? '' : href.slice(hash + 1) };
}
