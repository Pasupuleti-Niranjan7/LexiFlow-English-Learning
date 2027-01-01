// Small helpers for reading the XML structures of EPUB packages (container, OPF, nav, NCX).
// These are deliberately simple pattern readers for well-formed metadata. Chapter content is
// parsed with the browser's DOMParser and sanitised separately (see epubRender.ts).

const ENTITY_MAP: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (match, body: string) => {
    if (body.startsWith('#x') || body.startsWith('#X')) {
      const code = Number.parseInt(body.slice(2), 16);
      return Number.isFinite(code) && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }
    if (body.startsWith('#')) {
      const code = Number.parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }
    return ENTITY_MAP[body] ?? match;
  });
}

export function stripComments(xml: string): string {
  return xml.replace(/<!--[\s\S]*?-->/g, '');
}

/** Reads the attributes of a single start tag, such as `<item id="a" href="b"/>`. */
export function readAttributes(tag: string): Record<string, string> {
  const attributes: Record<string, string> = {};
  const pattern = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(tag)) !== null) {
    attributes[match[1]] = decodeEntities(match[2] ?? match[3] ?? '');
  }
  return attributes;
}

export type XmlElement = { attributes: Record<string, string>; inner: string };

function escapeName(name: string): string {
  return name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Finds every element with the given name (including any prefix, such as `dc:title`). */
export function findElements(xml: string, name: string): XmlElement[] {
  const n = escapeName(name);
  const pattern = new RegExp(`<${n}(\\s[^>]*?)?\\s*(\\/>|>([\\s\\S]*?)<\\/${n}\\s*>)`, 'g');
  const elements: XmlElement[] = [];
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(xml)) !== null) {
    elements.push({ attributes: readAttributes(match[1] ?? ''), inner: match[3] ?? '' });
  }
  return elements;
}

/** Text content of an element, with inner tags removed and entities decoded. */
export function textContent(inner: string): string {
  return decodeEntities(inner.replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();
}

/** Joins a directory and a relative href, resolving `.` and `..` and removing any fragment. */
export function resolveArchivePath(baseDirectory: string, href: string): string {
  const withoutFragment = href.split('#')[0].split('?')[0];
  let decoded = withoutFragment;
  try {
    decoded = decodeURIComponent(withoutFragment);
  } catch {
    decoded = withoutFragment;
  }
  const combined = decoded.startsWith('/') ? decoded.slice(1) : [baseDirectory, decoded].filter(Boolean).join('/');
  const parts: string[] = [];
  for (const part of combined.replace(/\\/g, '/').split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') parts.pop();
    else parts.push(part);
  }
  return parts.join('/');
}

export function directoryOf(path: string): string {
  const index = path.lastIndexOf('/');
  return index < 0 ? '' : path.slice(0, index);
}
