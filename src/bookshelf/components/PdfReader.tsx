// PDF view. Slide mode shows one page fitted to the viewport. Scroll mode lists every page, and
// renders a canvas only while its page is near the viewport, so long PDFs stay light in memory.

import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { renderPdfPage, renderPdfTextLayer, type PdfDocument } from '../pdf/pdf';
import { readPdfWordSelection } from '../pdf/pdfSelection';
import { buildWordCapture, type WordCapture } from '../reading/wordSelection';
import { LookupChipButton, useLookupChip, type ChipSource } from './LookupChip';
import { MARGIN_PX } from '../preferences';
import type { ReaderPreferences } from '../types';
import type { PositionReporter, ReaderCommand, ReaderStart } from './readerTypes';

function isCancelled(error: unknown): boolean {
  return error instanceof Error && (error.name === 'RenderingCancelledException' || error.name === 'AbortException');
}

function useElementSize(ref: RefObject<HTMLElement | null>): { width: number; height: number } {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => setSize({ width: element.clientWidth, height: element.clientHeight }));
    observer.observe(element);
    setSize({ width: element.clientWidth, height: element.clientHeight });
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

function PdfPageCanvas({ doc, pageNumber, width, active, onError }: { doc: PdfDocument; pageNumber: number; width: number; active: boolean; onError: (message: string) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    if (!active || width <= 0) {
      element.width = 0;
      element.height = 0;
      return;
    }
    const handle = renderPdfPage(doc, pageNumber, element, { width });
    handle.promise.catch(error => {
      if (!isCancelled(error)) onError('This page could not be displayed.');
    });
    return () => handle.cancel();
  }, [doc, pageNumber, width, active, onError]);
  return <canvas ref={canvas} className="rdr-pdf-canvas" aria-label={`Page ${pageNumber}`} />;
}

/** Selectable text over one page. Empty for scanned pages, which have no text to select. */
function PdfTextLayer({ doc, pageNumber, width, height, active, onTextState }: { doc: PdfDocument; pageNumber: number; width: number; height?: number; active: boolean; onTextState?: (pageNumber: number, hasText: boolean) => void }) {
  const layer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = layer.current;
    if (!element) return;
    if (!active || width <= 0) {
      element.replaceChildren();
      element.style.width = '0px';
      element.style.height = '0px';
      return;
    }
    const handle = renderPdfTextLayer(doc, pageNumber, element, { width, height });
    // Text is optional: a failed text layer leaves the page usable, it just has nothing to select.
    handle.promise
      .then(() => onTextState?.(pageNumber, (element.textContent ?? '').trim().length > 0))
      .catch(() => undefined);
    return () => handle.cancel();
  }, [doc, pageNumber, width, height, active, onTextState]);
  return <div ref={layer} className="textLayer rdr-pdf-textlayer" data-pdf-page={pageNumber} />;
}

type Props = {
  book: { id: string; title: string };
  /** While true (the dictionary popup is open) no lookup chip is offered. */
  paused: boolean;
  onLookup: (capture: WordCapture) => void;
  doc: PdfDocument;
  prefs: ReaderPreferences;
  start: ReaderStart;
  command: ReaderCommand | null;
  onPosition: PositionReporter;
  onFailure: (message: string) => void;
};

export function PdfReader({ book, paused, onLookup, doc, prefs, start, command, onPosition, onFailure }: Props) {
  const pageCount = doc.numPages;
  const slide = prefs.mode === 'slide';
  const margin = MARGIN_PX[prefs.margin];
  const [page, setPage] = useState(Math.min(Math.max(0, start.sectionIndex), pageCount - 1));
  const [visible, setVisible] = useState<ReadonlySet<number>>(new Set());
  const viewport = useRef<HTMLDivElement>(null);
  const slideCanvas = useRef<HTMLCanvasElement>(null);
  const pageRefs = useRef(new Map<number, HTMLDivElement>());
  const size = useElementSize(viewport);
  const fitWidth = Math.max(1, size.width - 2 * margin);
  const fitHeight = Math.max(1, size.height - 2 * margin);
  const lastCommand = useRef(0);
  const reportFailure = useMemo(() => onFailure, [onFailure]);
  // The page number whose text layer is empty (a scanned page), so the reader can say why nothing can be looked up.
  const [textless, setTextless] = useState<number | null>(null);
  const onTextState = useCallback((pageNumber: number, hasText: boolean) => {
    setTextless(previous => (hasText ? (previous === pageNumber ? null : previous) : pageNumber));
  }, []);

  const chipSource = useCallback<ChipSource>(
    (container, selection) => {
      const snapshot = readPdfWordSelection(container, selection);
      if (!snapshot) return null;
      const capture = buildWordCapture(snapshot.word, {
        bookId: book.id,
        bookTitle: book.title,
        chapterId: '',
        chapterTitle: '',
        chapterNumber: snapshot.pageNumber,
        paragraphNumber: 0,
        paragraph: snapshot.pageText,
        offset: snapshot.offset,
        pageNumber: snapshot.pageNumber,
      });
      return capture ? { capture, rect: snapshot.rect } : null;
    },
    [book.id, book.title],
  );
  const { chip, controls: chipControls } = useLookupChip({ enabled: !paused, container: viewport, source: chipSource, onTap: onLookup });

  // Slide mode: draw the current page to fit.
  useEffect(() => {
    const element = slideCanvas.current;
    if (!slide || !element || size.width === 0) return;
    const handle = renderPdfPage(doc, page + 1, element, { width: fitWidth, height: fitHeight });
    handle.promise.catch(error => {
      if (!isCancelled(error)) reportFailure('This page could not be displayed.');
    });
    return () => handle.cancel();
  }, [doc, page, slide, size.width, size.height, fitWidth, fitHeight, reportFailure]);

  // Scroll mode: watch which pages are near the viewport.
  useEffect(() => {
    const root = viewport.current;
    if (slide || !root || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      entries => {
        setVisible(previous => {
          const next = new Set(previous);
          for (const entry of entries) {
            const index = Number((entry.target as HTMLElement).dataset.page);
            if (entry.isIntersecting) next.add(index);
            else next.delete(index);
          }
          return next;
        });
      },
      { root, rootMargin: '900px 0px' },
    );
    pageRefs.current.forEach(element => observer.observe(element));
    return () => observer.disconnect();
  }, [slide, pageCount]);

  // Scroll mode: jump to the starting page, and keep the current page in step with scrolling.
  function scrollToPage(index: number) {
    const element = pageRefs.current.get(index);
    const root = viewport.current;
    if (element && root) root.scrollTop = element.offsetTop - 8;
  }

  useEffect(() => {
    if (!slide) scrollToPage(page);
    // Only on mode change or first render: later page changes are driven by scrolling.
  }, [slide]);

  useEffect(() => {
    onPosition(page, 0);
  }, [page, onPosition]);

  useEffect(() => {
    if (!command || command.id === lastCommand.current) return;
    lastCommand.current = command.id;
    let target = page;
    if (command.action === 'next') target = Math.min(pageCount - 1, page + 1);
    else if (command.action === 'prev') target = Math.max(0, page - 1);
    else target = Math.min(pageCount - 1, Math.max(0, command.action.sectionIndex));
    setPage(target);
    if (!slide) scrollToPage(target);
    // The command id is the trigger; the rest is read from the latest render.
  }, [command]);

  function handleScroll() {
    const root = viewport.current;
    if (!root) return;
    let current = 0;
    for (let index = 0; index < pageCount; index += 1) {
      const element = pageRefs.current.get(index);
      if (!element) continue;
      current = index;
      if (element.offsetTop + element.offsetHeight > root.scrollTop + 16) break;
    }
    setPage(current);
  }

  if (slide) {
    return (
      <div className="rdr-pdf rdr-pdf-slide">
        <div ref={viewport} className="rdr-viewport rdr-pdf-viewport">
          <div className="rdr-pdf-fit" style={{ padding: margin }}>
            <div className="rdr-pdf-page-box">
              <canvas ref={slideCanvas} className="rdr-pdf-canvas" aria-label={`Page ${page + 1} of ${pageCount}`} />
              <PdfTextLayer doc={doc} pageNumber={page + 1} width={fitWidth} height={fitHeight} active={size.width > 0} onTextState={onTextState} />
            </div>
          </div>
          {textless === page + 1 && <p className="rdr-pdf-notice" role="status">This page has no selectable text, so words cannot be looked up here. Scanned pages are not read by OCR.</p>}
          {chip && !paused && <LookupChipButton chip={chip} controls={chipControls} onChoose={onLookup} />}
        </div>
        <button type="button" className="rdr-edge rdr-edge-prev" aria-label="Previous page" onClick={() => setPage(value => Math.max(0, value - 1))} disabled={page === 0} />
        <button type="button" className="rdr-edge rdr-edge-next" aria-label="Next page" onClick={() => setPage(value => Math.min(pageCount - 1, value + 1))} disabled={page >= pageCount - 1} />
      </div>
    );
  }

  return (
    <div className="rdr-pdf">
      <div ref={viewport} className="rdr-scroll rdr-pdf-scroll" onScroll={handleScroll}>
        <div className="rdr-pdf-list" style={{ padding: margin }}>
          {Array.from({ length: pageCount }, (_, index) => (
            <div
              key={index}
              className="rdr-pdf-page"
              style={{ aspectRatio: '1 / 1.414' }}
              data-page={index}
              ref={element => {
                if (element) {
                  pageRefs.current.set(index, element);
                } else {
                  pageRefs.current.delete(index);
                }
              }}
            >
              <div className="rdr-pdf-page-box">
                <PdfPageCanvas doc={doc} pageNumber={index + 1} width={fitWidth} active={visible.has(index)} onError={reportFailure} />
                <PdfTextLayer doc={doc} pageNumber={index + 1} width={fitWidth} active={visible.has(index)} />
              </div>
            </div>
          ))}
        </div>
      </div>
      {chip && !paused && <LookupChipButton chip={chip} controls={chipControls} onChoose={onLookup} />}
    </div>
  );
}
