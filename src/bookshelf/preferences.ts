// Reader preference defaults and the small pure helpers that use them.

import type { ReaderPreferences } from './types';

export const DEFAULT_PREFERENCES: ReaderPreferences = {
  mode: 'slide',
  theme: 'light',
  font: 'serif',
  fontSize: 19,
  lineHeight: 1.6,
  paragraphSpacing: 0.6,
  margin: 'medium',
};

export const MARGIN_PX: Record<ReaderPreferences['margin'], number> = { narrow: 16, medium: 40, wide: 72 };

export function adjustFontSize(current: number, delta: number): number {
  return Math.min(32, Math.max(12, current + delta));
}
