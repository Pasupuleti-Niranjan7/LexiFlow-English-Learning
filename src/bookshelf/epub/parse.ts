// Reads an EPUB package: container, OPF metadata, manifest, spine (reading order), table of
// contents (EPUB 3 nav or EPUB 2 NCX), and cover. Works on raw bytes, so it runs in the browser
// and in Node tests alike. Encrypted content (DRM) is rejected rather than decrypted.

import { BookshelfError } from '../errors';
import type { TocItem } from '../types';
import { readZipEntry, readZipIndex, type ZipArchive } from './zip';
import { directoryOf, findElements, readAttributes, resolveArchivePath, stripComments, textContent } from './xml';

export type EpubSection = { id: string; path: string };

export type EpubPackage = {
  archive: ZipArchive;
  metadata: { title: string; creators: string[]; language: string; description: string; publisher: string };
  sections: EpubSection[];
  toc: TocItem[];
  cover: { path: string; mediaType: string } | null;
  warnings: string[];
};

/** Font obfuscation is a publishing convention, not DRM, so those entries are allowed. */
const FONT_OBFUSCATION_ALGORITHMS = new Set(['http://www.idpf.org/2008/embedding', 'http://ns.adobe.com/pdf/enc#RC']);

function resolveHref(baseDirectory: string, href: string): string {
  const hash = href.indexOf('#');
  const file = hash < 0 ? href : href.slice(0, hash);
  const fragment = hash < 0 ? '' : href.slice(hash);
  return resolveArchivePath(baseDirectory, file) + fragment;
}

export function parseNavDocument(xml: string, baseDirectory: string): TocItem[] {
  const navs = findElements(xml, 'nav');
  const toc = navs.find(nav => /\btoc\b/.test(nav.attributes['epub:type'] ?? nav.attributes.type ?? '')) ?? navs[0];
  if (!toc) return [];
  const items: TocItem[] = [];
  const tokens = /<\/?ol\b[^>]*>|<a\b([^>]*)>([\s\S]*?)<\/a>/g;
  let depth = 0;
  let match: RegExpExecArray | null;
  while ((match = tokens.exec(toc.inner)) !== null) {
    const token = match[0];
    if (token.startsWith('</ol')) depth -= 1;
    else if (token.startsWith('<ol')) depth += 1;
    else {
      const href = readAttributes(match[1] ?? '').href;
      const title = textContent(match[2] ?? '');
      if (href && title) items.push({ title, href: resolveHref(baseDirectory, href), depth: Math.max(0, depth - 1) });
    }
  }
  return items;
}

export function parseNcx(xml: string, baseDirectory: string): TocItem[] {
  const items: TocItem[] = [];
  const tokens = /<(\/?)navPoint\b[^>]*>|<navLabel>\s*<text>([\s\S]*?)<\/text>\s*<\/navLabel>\s*<content\b([^>]*?)\/?>/g;
  let depth = 0;
  let match: RegExpExecArray | null;
  const cleaned = stripComments(xml);
  while ((match = tokens.exec(cleaned)) !== null) {
    if (match[1] !== undefined && match[0].startsWith('<')) {
      if (match[0].startsWith('</')) depth -= 1;
      else if (/^<navPoint\b/.test(match[0])) depth += 1;
      continue;
    }
    const title = textContent(match[2] ?? '');
    const src = readAttributes(match[3] ?? '').src;
    if (title && src) items.push({ title, href: resolveHref(baseDirectory, src), depth: Math.max(0, depth - 1) });
  }
  return items;
}

function firstText(xml: string, name: string): string {
  const element = findElements(xml, name).find(item => textContent(item.inner) !== '');
  return element ? textContent(element.inner) : '';
}

/** True when the archive has an EPUB container. Used to recognise files before full parsing. */
export async function isEpubArchive(archive: ZipArchive): Promise<boolean> {
  return archive.entries.has('META-INF/container.xml');
}

export async function parseEpub(bytes: Uint8Array): Promise<EpubPackage> {
  const archive = readZipIndex(bytes);
  const warnings: string[] = [];

  if (!(await isEpubArchive(archive))) {
    throw new BookshelfError('invalid-file', 'This ZIP file is not an EPUB book.');
  }

  if (archive.entries.has('META-INF/encryption.xml')) {
    const encryption = new TextDecoder().decode(await readZipEntry(archive, 'META-INF/encryption.xml'));
    const algorithms = findElements(encryption, 'EncryptionMethod').map(item => item.attributes.Algorithm ?? '');
    if (algorithms.some(algorithm => !FONT_OBFUSCATION_ALGORITHMS.has(algorithm))) {
      throw new BookshelfError('encrypted', 'This EPUB is protected by encryption or DRM. Only unprotected EPUB files can be added.');
    }
  }

  const containerXml = stripComments(new TextDecoder().decode(await readZipEntry(archive, 'META-INF/container.xml')));
  const rootfile = findElements(containerXml, 'rootfile').find(item => item.attributes['full-path']);
  const opfPath = rootfile?.attributes['full-path'];
  if (!opfPath) throw new BookshelfError('invalid-file', 'The EPUB does not say where its book content is.');
  const opfDirectory = directoryOf(opfPath);
  const opf = stripComments(new TextDecoder().decode(await readZipEntry(archive, opfPath)));

  const titleText = firstText(opf, 'dc:title');
  if (!titleText) warnings.push('The EPUB has no title. The file name is used instead.');
  const creators = findElements(opf, 'dc:creator').map(item => textContent(item.inner)).filter(Boolean);
  if (creators.length === 0) warnings.push('The EPUB has no author listed.');

  const manifest = new Map<string, { path: string; mediaType: string; properties: string[] }>();
  for (const item of findElements(opf, 'item')) {
    const { id, href } = item.attributes;
    if (!id || !href) continue;
    manifest.set(id, {
      path: resolveArchivePath(opfDirectory, href),
      mediaType: item.attributes['media-type'] ?? '',
      properties: (item.attributes.properties ?? '').split(/\s+/).filter(Boolean),
    });
  }

  const sections: EpubSection[] = [];
  for (const itemref of findElements(opf, 'itemref')) {
    const entry = manifest.get(itemref.attributes.idref ?? '');
    if (!entry) continue;
    if (!archive.entries.has(entry.path)) {
      warnings.push(`A chapter file (${entry.path}) is missing and was skipped.`);
      continue;
    }
    sections.push({ id: itemref.attributes.idref ?? entry.path, path: entry.path });
  }
  if (sections.length === 0) throw new BookshelfError('invalid-file', 'This EPUB has no readable chapters.');

  let toc: TocItem[] = [];
  const navEntry = [...manifest.values()].find(entry => entry.properties.includes('nav'));
  if (navEntry && archive.entries.has(navEntry.path)) {
    const navXml = new TextDecoder().decode(await readZipEntry(archive, navEntry.path));
    toc = parseNavDocument(navXml, directoryOf(navEntry.path));
  }
  if (toc.length === 0) {
    const spineToc = findElements(opf, 'spine')[0]?.attributes.toc;
    const ncxEntry = spineToc ? manifest.get(spineToc) : undefined;
    if (ncxEntry && archive.entries.has(ncxEntry.path)) {
      const ncxXml = new TextDecoder().decode(await readZipEntry(archive, ncxEntry.path));
      toc = parseNcx(ncxXml, directoryOf(ncxEntry.path));
    }
  }

  const coverMetaId = findElements(opf, 'meta').find(item => item.attributes.name === 'cover')?.attributes.content;
  const coverItem =
    [...manifest.values()].find(entry => entry.properties.includes('cover-image')) ??
    (coverMetaId ? manifest.get(coverMetaId) : undefined);
  const cover =
    coverItem && coverItem.mediaType.startsWith('image/') && archive.entries.has(coverItem.path)
      ? { path: coverItem.path, mediaType: coverItem.mediaType }
      : null;

  return {
    archive,
    metadata: {
      title: titleText,
      creators,
      language: firstText(opf, 'dc:language'),
      description: firstText(opf, 'dc:description'),
      publisher: firstText(opf, 'dc:publisher'),
    },
    sections,
    toc,
    cover,
    warnings,
  };
}
