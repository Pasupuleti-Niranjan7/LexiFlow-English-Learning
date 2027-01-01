// Turns one EPUB spine section into sanitised HTML for the reader. Scripts, styles, forms, and
// event-handler attributes are removed. Images are inlined as data URLs from the archive, and
// internal links are turned into reader targets instead of browser navigation.

import { BookshelfError } from '../errors';
import { directoryOf, resolveArchivePath } from './xml';
import { readZipEntry, type ZipArchive } from './zip';
import type { EpubPackage, EpubSection } from './parse';

export const MAX_INLINE_IMAGE_BYTES = 4 * 1024 * 1024;

const REMOVED_TAGS = new Set([
  'script', 'style', 'link', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'textarea', 'select',
  'meta', 'base', 'frame', 'frameset', 'noscript', 'template', 'video', 'audio',
  'animate', 'animatemotion', 'animatetransform', 'set',
]);

const MEDIA_BY_EXTENSION: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  webp: 'image/webp',
};

export function mediaTypeForPath(path: string): string | null {
  const extension = path.split('.').pop()?.toLowerCase() ?? '';
  return MEDIA_BY_EXTENSION[extension] ?? null;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/** Collects the archive paths of images referenced by a chapter. Pure and testable. */
export function collectImageReferences(markup: string, chapterPath: string): string[] {
  const directory = directoryOf(chapterPath);
  const references = new Set<string>();
  const pattern = /<(?:img|image)\b[^>]*?\b(?:src|href)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(markup)) !== null) {
    const value = match[1] ?? match[2] ?? '';
    if (!value || /^(data|https?):/i.test(value)) continue;
    references.add(resolveArchivePath(directory, value.split('#')[0]));
  }
  return [...references];
}

async function loadImageDataUrls(archive: ZipArchive, paths: readonly string[]): Promise<Map<string, string>> {
  const urls = new Map<string, string>();
  for (const path of paths) {
    const mediaType = mediaTypeForPath(path);
    if (!mediaType || !archive.entries.has(path)) continue;
    const entry = archive.entries.get(path);
    if (!entry || entry.size > MAX_INLINE_IMAGE_BYTES) continue;
    try {
      const bytes = await readZipEntry(archive, path);
      urls.set(path, `data:${mediaType};base64,${bytesToBase64(bytes)}`);
    } catch (error) {
      if (!(error instanceof BookshelfError)) throw error;
    }
  }
  return urls;
}

/** Removes anything unsafe from a parsed chapter body and rewrites links and images. */
export function sanitizeBody(body: HTMLElement, chapterPath: string, images: ReadonlyMap<string, string>): void {
  const directory = directoryOf(chapterPath);
  // Names are compared case-insensitively, because SVG element names keep their camel case.
  body.querySelectorAll('*').forEach(element => {
    if (REMOVED_TAGS.has(element.localName.toLowerCase())) {
      element.remove();
      return;
    }
    for (const attribute of Array.from(element.attributes)) {
      const name = attribute.name.toLowerCase();
      const value = attribute.value.replace(/[\u0000-\u0020]/g, '').toLowerCase();
      if (name.startsWith('on') || name === 'style' || name === 'srcdoc' || value.startsWith('javascript:')) {
        element.removeAttribute(attribute.name);
      }
    }
  });
  body.querySelectorAll('img, image').forEach(element => {
    const attr = element.hasAttribute('src') ? 'src' : element.hasAttribute('href') ? 'href' : element.hasAttribute('xlink:href') ? 'xlink:href' : null;
    if (!attr) return;
    const value = element.getAttribute(attr) ?? '';
    if (/^javascript:/i.test(value.trim())) {
      element.remove();
      return;
    }
    if (/^data:image\//i.test(value)) return;
    const resolved = resolveArchivePath(directory, value.split('#')[0]);
    const url = images.get(resolved);
    if (url) element.setAttribute(attr, url);
    else element.remove();
  });
  body.querySelectorAll('a').forEach(anchor => {
    const href = (anchor.getAttribute('href') ?? '').trim();
    anchor.removeAttribute('href');
    if (href === '') return;
    if (/^javascript:/i.test(href)) return;
    if (/^(https?|mailto):/i.test(href)) {
      anchor.setAttribute('href', href);
      anchor.setAttribute('target', '_blank');
      anchor.setAttribute('rel', 'noopener noreferrer');
      return;
    }
    const hash = href.indexOf('#');
    const file = hash < 0 ? href : href.slice(0, hash);
    const fragment = hash < 0 ? '' : href.slice(hash + 1);
    const target = file === '' ? chapterPath : resolveArchivePath(directory, file);
    anchor.setAttribute('data-bookshelf-target', `${target}#${fragment}`);
  });
}

export async function renderEpubSection(pkg: EpubPackage, section: EpubSection): Promise<string> {
  const raw = await readZipEntry(pkg.archive, section.path);
  const markup = new TextDecoder('utf-8').decode(raw);
  const images = await loadImageDataUrls(pkg.archive, collectImageReferences(markup, section.path));
  const doc = new DOMParser().parseFromString(markup, 'text/html');
  const body = doc.body;
  if (!body) throw new BookshelfError('invalid-file', 'A chapter in this book could not be read.');
  sanitizeBody(body, section.path, images);
  return body.innerHTML;
}
