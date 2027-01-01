// EPUB view. Slide mode paginates one chapter into CSS columns and moves by whole pages, so text
// is never cut in half. Scroll mode shows one chapter as a continuous page. Chapter boundaries
// are the spine sections, and a section is only rendered after its bytes are read and sanitised.

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { renderEpubSection } from '../epub/render';
import type { EpubPackage } from '../epub/parse';
import { MARGIN_PX } from '../preferences';
import { resolveTocTarget } from '../toc';
import type { ReaderPreferences } from '../types';
import type { PositionReporter, ReaderCommand, ReaderStart } from './readerTypes';
import { readWordSelection } from '../reading/selectionDom';
import { buildWordCapture, type SelectionDetails, type WordCapture } from '../reading/wordSelection';
import { LookupChipButton, useLookupChip, type ChipSource } from './LookupChip';

type Pending = { kind: 'start'; fraction: number } | { kind: 'end' } | { kind: 'fragment'; fragment: string } | null;

const CACHE_LIMIT = 6;

export function pageOfElement(container: HTMLElement, fragment: string, pageWidth: number): number | null {
  if (!fragment || pageWidth <= 0) return null;
  const target = Array.from(container.querySelectorAll<HTMLElement>('[id]')).find(element => element.id === fragment);
  if (!target) return null;
  const offset = target.getBoundingClientRect().left - container.getBoundingClientRect().left;
  return Math.max(0, Math.floor(offset / pageWidth));
}

type Props = {
  pkg: EpubPackage;
  prefs: ReaderPreferences;
  start: ReaderStart;
  command: ReaderCommand | null;
  onPosition: PositionReporter;
  onFailure: (message: string) => void;
  book: { id: string; title: string };
  chapterTitleFor: (sectionIndex: number) => string;
  /** While true (for example, when the dictionary popup is open) no lookup chip is offered. */
  paused: boolean;
  onLookup: (capture: WordCapture) => void;
};

/** Keeps a reading fraction between 0 and 1. */
function clampUnit(value: number): number {
  return Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));
}

export { chipPosition } from './LookupChip';

export function EpubReader({ pkg, prefs, start, command, onPosition, onFailure, book, chapterTitleFor, paused, onLookup }: Props) {
  const sectionCount = pkg.sections.length;
  const slide = prefs.mode === 'slide';
  const [section, setSection] = useState(Math.min(Math.max(0, start.sectionIndex), sectionCount - 1));
  const [html, setHtml] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [page, setPage] = useState(0);
  const [pages, setPages] = useState(1);
  const [width, setWidth] = useState(0);
  const [fraction, setFraction] = useState(0);
  const [nonce, setNonce] = useState(0);
  const [ready, setReady] = useState(false);
  const pageRef = useRef(0);
  const reportedFraction = useRef(start.fraction);
  const pending = useRef<Pending>({ kind: 'start', fraction: start.fraction });
  const viewport = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const cache = useRef(new Map<number, string>());
  const measureRef = useRef<() => void>(() => undefined);

  const goPage = useCallback((next: number) => {
    pageRef.current = next;
    setPage(next);
  }, []);

  // Load the current section, from cache when possible.
  useEffect(() => {
    let active = true;
    const cached = cache.current.get(section);
    setReady(false);
    setFailed(false);
    if (cached !== undefined) {
      setHtml(cached);
      return;
    }
    setHtml(null);
    const target = pkg.sections[section];
    renderEpubSection(pkg, target)
      .then(markup => {
        if (!active) return;
        cache.current.set(section, markup);
        if (cache.current.size > CACHE_LIMIT) {
          const oldest = cache.current.keys().next();
          if (!oldest.done) cache.current.delete(oldest.value);
        }
        setHtml(markup);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [pkg, section]);

  // Track the viewport width so column layout follows window resizes.
  useEffect(() => {
    const element = viewport.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    observer.observe(element);
    setWidth(element.clientWidth);
    return () => observer.disconnect();
  }, [slide]);

  // On wide screens the text column keeps a readable measure (about 44 em, as in scroll mode)
  // instead of running edge to edge. The margin is the larger of the chosen margin and that gap.
  const readableWidth = Math.round(44 * prefs.fontSize);
  const margin = Math.max(MARGIN_PX[prefs.margin], Math.floor((width - readableWidth) / 2));
  const columnWidth = Math.max(1, width - 2 * margin);

  const measure = useCallback(() => {
    const vp = viewport.current;
    const body = inner.current;
    if (!vp || !body || html === null) return;
    // In slide mode, wait for a real width so a pending target is not consumed on a bad layout.
    if (slide && (vp.clientWidth === 0 || width === 0)) return;
    const request = pending.current;
    pending.current = null;
    if (slide) {
      const total = Math.max(1, Math.round(body.scrollWidth / vp.clientWidth));
      let target = Math.min(pageRef.current, total - 1);
      if (request?.kind === 'end') target = total - 1;
      else if (request?.kind === 'start') target = Math.round(request.fraction * (total - 1));
      else if (request?.kind === 'fragment') target = Math.min(total - 1, pageOfElement(body, request.fragment, vp.clientWidth) ?? 0);
      setPages(total);
      goPage(Math.max(0, target));
    } else {
      const max = Math.max(0, vp.scrollHeight - vp.clientHeight);
      let top = vp.scrollTop;
      if (request?.kind === 'end') top = max;
      else if (request?.kind === 'start') top = request.fraction * max;
      else if (request?.kind === 'fragment') {
        const target = Array.from(body.querySelectorAll<HTMLElement>('[id]')).find(element => element.id === request.fragment);
        top = target ? target.offsetTop : 0;
      }
      vp.scrollTop = top;
      setFraction(max > 0 ? vp.scrollTop / max : 0);
    }
    setReady(true);
  }, [goPage, html, slide, width]);

  // A change of text size, spacing, or margins re-flows the chapter. Keep the reader at the same
  // proportional place in the chapter instead of the same page number.
  useLayoutEffect(() => {
    if (html !== null) pending.current = { kind: 'start', fraction: reportedFraction.current };
    // Only layout-affecting values re-anchor; `html` is read but is not a trigger here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [columnWidth, prefs.fontSize, prefs.lineHeight, prefs.paragraphSpacing, prefs.font, prefs.margin]);

  useLayoutEffect(() => {
    measureRef.current = measure;
    measure();
  }, [measure, html, nonce, width, columnWidth, prefs.fontSize, prefs.lineHeight, prefs.paragraphSpacing, prefs.font, prefs.margin, slide]);

  // Re-measure when an image inside the chapter finishes loading, since that changes the layout.
  useEffect(() => {
    const body = inner.current;
    if (!body || html === null) return;
    const recheck = () => measureRef.current();
    body.addEventListener('load', recheck, true);
    return () => body.removeEventListener('load', recheck, true);
  }, [html, slide]);

  // Report the position once the chapter is laid out.
  useEffect(() => {
    if (!ready) return;
    const value = slide ? (pages > 1 ? page / (pages - 1) : 0) : fraction;
    reportedFraction.current = value;
    // Edges are read from the view itself, because a one-screen chapter has no fraction to report.
    const vp = viewport.current;
    const edges = slide
      ? { atStart: page === 0, atEnd: pages <= 1 || page >= pages - 1 }
      : vp
        ? { atStart: vp.scrollTop <= 2, atEnd: vp.scrollHeight - vp.clientHeight <= 2 || vp.scrollTop >= vp.scrollHeight - vp.clientHeight - 2 }
        : { atStart: true, atEnd: false };
    onPosition(section, value, edges);
  }, [ready, section, page, pages, fraction, slide, onPosition]);

  const goto = useCallback(
    (sectionIndex: number, fragment: string, fraction = 0) => {
      const target = Math.min(Math.max(0, sectionIndex), sectionCount - 1);
      pending.current = fragment ? { kind: 'fragment', fragment } : { kind: 'start', fraction: clampUnit(fraction) };
      if (target === section) setNonce(value => value + 1);
      else setSection(target);
    },
    [section, sectionCount],
  );

  const next = useCallback(() => {
    if (slide && page < pages - 1) {
      goPage(page + 1);
    } else if (section < sectionCount - 1) {
      pending.current = { kind: 'start', fraction: 0 };
      setSection(section + 1);
    }
  }, [goPage, page, pages, section, sectionCount, slide]);

  const prev = useCallback(() => {
    if (slide && page > 0) {
      goPage(page - 1);
    } else if (section > 0) {
      pending.current = { kind: 'end' };
      setSection(section - 1);
    }
  }, [goPage, page, section, slide]);

  // Apply navigation requests from the shell (keyboard, arrows, contents list).
  const lastCommand = useRef<number>(0);
  useEffect(() => {
    if (!command || command.id === lastCommand.current) return;
    lastCommand.current = command.id;
    if (command.action === 'next') next();
    else if (command.action === 'prev') prev();
    else goto(command.action.sectionIndex, command.action.fragment, command.action.fraction);
  }, [command, goto, next, prev]);

  useEffect(() => {
    if (failed) onFailure('A chapter in this book could not be displayed. You can continue to the next chapter.');
  }, [failed, onFailure]);

  function handleClick(event: MouseEvent<HTMLDivElement>) {
    const anchor = (event.target as HTMLElement).closest('a[data-bookshelf-target]');
    if (!anchor) return;
    event.preventDefault();
    const resolved = resolveTocTarget(anchor.getAttribute('data-bookshelf-target') ?? '', pkg.sections.map(item => item.path));
    if (resolved) goto(resolved.sectionIndex, resolved.fragment);
  }

  // Word lookup: the chip is offered for a single word selected in the chapter text.
  const chipSource = useCallback<ChipSource>(
    (container, selection) => {
      const snapshot = readWordSelection(container, selection);
      if (!snapshot) return null;
      const details: SelectionDetails = {
        bookId: book.id,
        bookTitle: book.title,
        chapterId: pkg.sections[section]?.path ?? '',
        chapterTitle: chapterTitleFor(section),
        chapterNumber: section + 1,
        paragraphNumber: snapshot.paragraphNumber,
        paragraph: snapshot.paragraph,
        offset: snapshot.offset,
      };
      const capture = buildWordCapture(snapshot.word, details);
      return capture ? { capture, rect: snapshot.rect } : null;
    },
    [book.id, book.title, chapterTitleFor, pkg, section],
  );
  const { chip, controls: chipControls } = useLookupChip({ enabled: !paused && html !== null, container: inner, source: chipSource, onTap: onLookup });

  const sectionLabel = `${section + 1} / ${sectionCount}`;
  const body = (
    <div ref={inner} className={slide ? 'rdr-pages' : 'rdr-flow'} style={slide ? { width: '100%', columnWidth: `${columnWidth}px`, columnGap: `${2 * margin}px`, padding: `0 ${margin}px`, transform: `translateX(${-page * width}px)` } : undefined} onClick={handleClick} dangerouslySetInnerHTML={html !== null ? { __html: html } : undefined} />
  );

  return (
    <div className="rdr-epub" data-section={sectionLabel}>
      {slide ? (
        <div ref={viewport} className="rdr-viewport" aria-busy={html === null}>
          {html !== null && body}
        </div>
      ) : (
        <div ref={viewport} className="rdr-scroll" onScroll={() => {
          const vp = viewport.current;
          if (!vp) return;
          const max = vp.scrollHeight - vp.clientHeight;
          setFraction(max > 0 ? vp.scrollTop / max : 0);
        }} aria-busy={html === null}>
          {html !== null && body}
          {html !== null && (
            <div className="rdr-chapter-end">
              <button type="button" className="btn-secondary" onClick={prev} disabled={section === 0}>Previous chapter</button>
              <button type="button" className="btn-primary" onClick={next} disabled={section >= sectionCount - 1}>Next chapter</button>
            </div>
          )}
        </div>
      )}
      {html === null && !failed && <p className="rdr-state">Loading chapter…</p>}
      {failed && (
        <div className="rdr-state" role="alert">
          <p>This chapter could not be displayed.</p>
          <button type="button" className="btn-secondary" onClick={next} disabled={section >= sectionCount - 1}>Go to next chapter</button>
        </div>
      )}
      {chip && !paused && <LookupChipButton chip={chip} controls={chipControls} onChoose={onLookup} />}
      {slide && html !== null && (
        <>
          <button type="button" className="rdr-edge rdr-edge-prev" aria-label="Previous page" onClick={prev} disabled={section === 0 && page === 0} />
          <button type="button" className="rdr-edge rdr-edge-next" aria-label="Next page" onClick={next} disabled={section >= sectionCount - 1 && page >= pages - 1} />
        </>
      )}
    </div>
  );
}
