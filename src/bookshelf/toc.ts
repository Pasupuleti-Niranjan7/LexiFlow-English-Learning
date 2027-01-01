// Table-of-contents helpers. TOC entries point at a spine section, optionally with a fragment
// that marks the exact heading inside that section. Boundaries are therefore always the section.

import type { TocItem } from './types';

export type TocTarget = { sectionIndex: number; fragment: string };

/** Resolves a TOC href to a spine index. Returns null when the target is not in the reading order. */
export function resolveTocTarget(href: string, sectionPaths: readonly string[]): TocTarget | null {
  const hash = href.indexOf('#');
  const path = hash < 0 ? href : href.slice(0, hash);
  const fragment = hash < 0 ? '' : href.slice(hash + 1);
  const sectionIndex = sectionPaths.indexOf(path);
  return sectionIndex < 0 ? null : { sectionIndex, fragment };
}

/** Title of the last TOC entry that starts at or before the current section, for the header. */
export function currentChapterTitle(toc: readonly TocItem[], sectionPaths: readonly string[], sectionIndex: number): string | null {
  let title: string | null = null;
  for (const item of toc) {
    const target = resolveTocTarget(item.href, sectionPaths);
    if (target && target.sectionIndex <= sectionIndex) title = item.title;
  }
  return title;
}
