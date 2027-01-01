// The "Look up" chip shown above a selected word. It is shared by the EPUB and PDF readers, so the
// selection behaviour, placement, and pointer handling are the same in both. The chip never changes
// the selection, and it never saves anything: it only opens the dictionary popup.

import { useEffect, useRef, useState, type RefObject } from 'react';
import { BookOpen } from 'lucide-react';
import type { WordCapture } from '../reading/wordSelection';

const CHIP_HEIGHT = 40;

/** Places the chip above the selection, or below it when there is no room above. */
export function chipPosition(rect: { top: number; bottom: number; left: number }, viewportWidth: number): { top: number; left: number } {
  const above = rect.top - CHIP_HEIGHT - 6;
  const top = above >= 64 ? above : rect.bottom + 8;
  const left = Math.min(Math.max(8, rect.left), Math.max(8, viewportWidth - 150));
  return { top, left };
}

export type LookupChip = { capture: WordCapture; top: number; left: number };

/** Reads a single-word selection inside the container. Returns null when the selection is not a lookup target. */
export type ChipSource = (container: HTMLElement, selection: Selection) => { capture: WordCapture; rect: { top: number; bottom: number; left: number } } | null;

export type ChipControls = {
  press: () => void;
  release: () => void;
  /** Clears the chip and returns its capture, or null when there is none. */
  take: () => WordCapture | null;
};

/**
 * Watches the selection inside `container` after it settles (180 ms) and offers the chip while
 * `enabled` is true. Pressing the chip keeps it visible, because pressing can clear the selection.
 */
export function useLookupChip({ enabled, container, source, onTap }: { enabled: boolean; container: RefObject<HTMLElement | null>; source: ChipSource; onTap?: (capture: WordCapture) => void }): { chip: LookupChip | null; controls: ChipControls } {
  const [chip, setChip] = useState<LookupChip | null>(null);
  const chipRef = useRef<LookupChip | null>(null);
  const pressed = useRef(false);
  const sourceRef = useRef(source);
  useEffect(() => {
    sourceRef.current = source;
  });

  useEffect(() => {
    if (!enabled) {
      chipRef.current = null;
      setChip(null);
      return;
    }
    const element = container.current;
    if (!element) return;
    let timer: number | undefined;
    const check = () => {
      const selection = window.getSelection();
      const found = element && selection ? sourceRef.current(element, selection) : null;
      if (!found) {
        if (!pressed.current) {
          chipRef.current = null;
          setChip(null);
        }
        return;
      }
      const next: LookupChip = { capture: found.capture, ...chipPosition(found.rect, window.innerWidth) };
      chipRef.current = next;
      setChip(next);
    };
    const onChange = () => {
      if (timer !== undefined) window.clearTimeout(timer);
      timer = window.setTimeout(check, 180);
    };
    // Mobile browsers often do not expose a word selection until a long press. A short tap
    // inside a text node now selects the word under the finger and opens its lookup directly.
    let touchStart: { x: number; y: number; time: number } | null = null;
    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType === 'touch') touchStart = { x: event.clientX, y: event.clientY, time: Date.now() };
    };
    const onPointerUp = (event: PointerEvent) => {
      if (event.pointerType !== 'touch' || !touchStart) return;
      const start = touchStart;
      touchStart = null;
      if (Date.now() - start.time > 450 || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 12) return;
      if (!element.contains(event.target as Node)) return;
      const targetElement = event.target instanceof Element ? event.target : (event.target as Node | null)?.parentElement;
      if (targetElement?.closest('a,button,input,select,textarea,[contenteditable="true"]')) return;
      const doc = element.ownerDocument as Document & {
        caretRangeFromPoint?: (x: number, y: number) => Range | null;
        caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
      };
      let range = doc.caretRangeFromPoint?.(event.clientX, event.clientY) ?? null;
      if (!range && doc.caretPositionFromPoint) {
        const position = doc.caretPositionFromPoint(event.clientX, event.clientY);
        if (position) {
          range = doc.createRange();
          range.setStart(position.offsetNode, position.offset);
          range.collapse(true);
        }
      }
      const node = range?.startContainer;
      if (!node || node.nodeType !== Node.TEXT_NODE || !element.contains(node)) return;
      const text = node.textContent ?? '';
      const offset = range!.startOffset;
      const token = /[A-Za-z][A-Za-z'\u2019-]*/g;
      let match: RegExpExecArray | null;
      while ((match = token.exec(text))) {
        if (offset < match.index || offset > match.index + match[0].length) continue;
        const word = match[0];
        if (!sourceRef.current) return;
        const selection = doc.getSelection();
        if (!selection) return;
        const selected = doc.createRange();
        selected.setStart(node, match.index);
        selected.setEnd(node, match.index + word.length);
        selection.removeAllRanges();
        selection.addRange(selected);
        const found = sourceRef.current(element, selection);
        if (found && onTap) {
          if (timer !== undefined) window.clearTimeout(timer);
          chipRef.current = null;
          setChip(null);
          onTap(found.capture);
          return;
        }
        onChange();
        break;
      }
    };
    const onPointerCancel = () => { touchStart = null; };
    document.addEventListener('selectionchange', onChange);
    element.addEventListener('pointerdown', onPointerDown);
    element.addEventListener('pointerup', onPointerUp);
    element.addEventListener('pointercancel', onPointerCancel);
    return () => {
      document.removeEventListener('selectionchange', onChange);
      element.removeEventListener('pointerdown', onPointerDown);
      element.removeEventListener('pointerup', onPointerUp);
      element.removeEventListener('pointercancel', onPointerCancel);
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [enabled, container, onTap]);

  const controls: ChipControls = {
    press: () => {
      pressed.current = true;
    },
    release: () => {
      pressed.current = false;
    },
    take: () => {
      const current = chipRef.current;
      chipRef.current = null;
      setChip(null);
      return current ? current.capture : null;
    },
  };
  return { chip, controls };
}

/** The chip button itself. `onChoose` receives the word to look up. */
export function LookupChipButton({ chip, controls, onChoose }: { chip: LookupChip; controls: ChipControls; onChoose: (capture: WordCapture) => void }) {
  return (
    <button
      type="button"
      className="bs-lookup-chip"
      style={{ top: chip.top, left: chip.left }}
      onMouseDown={event => event.preventDefault()}
      onPointerDown={controls.press}
      onPointerCancel={controls.release}
      onClick={() => {
        // Keep the selection capture alive until click: on touch devices pointerup can
        // fire before click and selectionchange may otherwise clear the chip too early.
        const capture = controls.take();
        controls.release();
        if (capture) onChoose(capture);
      }}
      aria-label={`Look up “${chip.capture.word}” in the dictionary`}
    >
      <BookOpen size={15} aria-hidden="true" /> Look up “{chip.capture.word}”
    </button>
  );
}
