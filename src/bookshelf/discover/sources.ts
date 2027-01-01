// Discovery catalogue for "Find free books". Everything here is static and written by hand from
// the sources' own pages. The app makes NO network requests when the list is searched, and it
// does not download books from these sites. Opening a page, and importing a file the learner
// downloaded, are the only ways a book reaches the Bookshelf.

export type SourceId = 'gutenberg' | 'standard-ebooks' | 'wikisource';

export type BookSource = {
  id: SourceId;
  name: string;
  homeUrl: string;
  /** How the app can reach this source. Every source is manual: the learner downloads the file. */
  access: 'manual';
  accessNote: string;
  licenceNote: string;
};

export const SOURCES: readonly BookSource[] = [
  {
    id: 'gutenberg',
    name: 'Project Gutenberg',
    homeUrl: 'https://www.gutenberg.org/',
    access: 'manual',
    accessNote: 'Its site says it is intended for human users, and automated access is blocked except for its documented harvesting and catalogue endpoints. LexiFlow does not download from Project Gutenberg. Open a book page and download the EPUB yourself.',
    licenceNote: 'Each book page states its copyright status. The books listed here say “Public domain in the USA”.',
  },
  {
    id: 'standard-ebooks',
    name: 'Standard Ebooks',
    homeUrl: 'https://standardebooks.org/',
    access: 'manual',
    accessNote: 'Its OPDS and full catalogue feeds are a Patrons Circle benefit; only the New Releases Atom feed is open to everyone. LexiFlow does not read those feeds or download from the site. Browse the site and download the EPUB yourself.',
    licenceNote: 'Standard Ebooks says its ebooks are believed to be in the U.S. public domain and free of U.S. copyright restrictions. That is a U.S. statement; check your local law.',
  },
  {
    id: 'wikisource',
    name: 'Wikisource',
    homeUrl: 'https://en.wikisource.org/',
    access: 'manual',
    accessNote: 'LexiFlow does not download from Wikisource. Its copyright policy page could not be checked while this list was written, so no Wikisource book is listed yet.',
    licenceNote: 'Licensing is not verified for this app. Read each work’s own page before downloading.',
  },
];

export type CatalogBook = {
  title: string;
  author: string;
  /** Birth and death years, as shown on the source page. */
  authorYears: string;
  /** Year of first publication. */
  firstPublished: number;
  /** Year the author died. Used to show how long ago, not as a legal conclusion. */
  authorDeathYear: number;
  sourceId: SourceId;
  /** The book's own page on the source site. Nothing is downloaded from it. */
  pageUrl: string;
  formats: readonly ('EPUB' | 'PDF')[];
  /** Exactly what the source page says, plus the author's death year. */
  licenceNote: string;
  checkedOn: string;
};

const GUTENBERG_CHECKED = '2026-12-31';

function gutenbergBook(id: number, title: string, author: string, authorYears: string, firstPublished: number, authorDeathYear: number): CatalogBook {
  return {
    title, author, authorYears, firstPublished, authorDeathYear,
    sourceId: 'gutenberg',
    pageUrl: `https://www.gutenberg.org/ebooks/${id}`,
    formats: ['EPUB'],
    licenceNote: `Project Gutenberg: “Public domain in the USA”. The author died in ${authorDeathYear}. Check your local law.`,
    checkedOn: GUTENBERG_CHECKED,
  };
}

/** Each entry was opened on its official page on the date in checkedOn. Add only verified entries. */
export const CATALOG: readonly CatalogBook[] = [
  gutenbergBook(1342, 'Pride and Prejudice', 'Jane Austen', '1775–1817', 1813, 1817),
  gutenbergBook(11, 'Alice’s Adventures in Wonderland', 'Lewis Carroll', '1832–1898', 1865, 1898),
  gutenbergBook(98, 'A Tale of Two Cities', 'Charles Dickens', '1812–1870', 1859, 1870),
  gutenbergBook(120, 'Treasure Island', 'Robert Louis Stevenson', '1850–1894', 1883, 1894),
  gutenbergBook(1661, 'The Adventures of Sherlock Holmes', 'Arthur Conan Doyle', '1859–1930', 1892, 1930),
];

const ALLOWED_HOSTS = new Set(['www.gutenberg.org', 'gutenberg.org', 'standardebooks.org', 'en.wikisource.org']);

/** True only for https links to the sources listed above. Used before any link is shown. */
export function isOfficialUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && ALLOWED_HOSTS.has(url.hostname) && url.username === '' && url.password === '';
  } catch {
    return false;
  }
}

/** Lower-case, accent-free text, so “Eclair” matches “Éclair” and case does not matter. */
export function normaliseSearchText(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’‘]/g, "'").toLowerCase().replace(/\s+/g, ' ').trim();
}

/**
 * Every word typed must appear in the title or author. An empty query lists everything.
 * Pure and local: nothing is sent anywhere.
 */
export function searchCatalog(query: string, books: readonly CatalogBook[] = CATALOG): CatalogBook[] {
  const tokens = normaliseSearchText(query).split(' ').filter(token => token.length > 0);
  if (tokens.length === 0) return [...books];
  return books.filter(book => {
    const haystack = normaliseSearchText(`${book.title} ${book.author}`);
    return tokens.every(token => haystack.includes(token));
  });
}

export function sourceById(id: SourceId): BookSource {
  const source = SOURCES.find(item => item.id === id);
  if (!source) throw new Error(`Unknown source: ${id}`);
  return source;
}

/**
 * Opens a human search page on Project Gutenberg, as the site's own search form does. It is a
 * link the learner follows, not a request LexiFlow makes. Only Gutenberg's search URL is used,
 * because it is the one search URL that was checked on the site.
 */
export function gutenbergSearchUrl(query: string): string {
  return `https://www.gutenberg.org/ebooks/search/?query=${encodeURIComponent(query.trim())}`;
}
