// Shared types for the reader shell and its EPUB and PDF views.

/** Jump to a section. `fraction` (0–1) restores a saved position inside it; omitted means the start. */
export type ReaderGoto = { kind: 'goto'; sectionIndex: number; fragment: string; fraction?: number };

/** A navigation request from the shell. `id` changes on every request so repeats still apply. */
export type ReaderCommand = { id: number; action: 'next' | 'prev' | ReaderGoto };

/** Where reading starts: a section index plus the fraction read inside it (0–1). */
export type ReaderStart = { sectionIndex: number; fraction: number };

import type { PositionEdges } from '../chapterVisits';

/** Reports the reader's place. `edges` says whether the view is at the start or end of the section (EPUB). */
export type PositionReporter = (sectionIndex: number, fraction: number, edges?: PositionEdges) => void;
