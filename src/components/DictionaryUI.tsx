// Dictionary and My Words interface pieces: search with suggestions, entry details,
// the review step before saving, related-word selection, and the saved-word panel.
// All lookups go through the shared dictionary service.

import { useEffect, useMemo, useState } from 'react';
import type { FormEvent, KeyboardEvent, ReactNode } from 'react';
import { Check, ChevronRight, CircleAlert, Search, Volume2, X } from 'lucide-react';
import { vocabulary, type VocabularyWord, type WordContext, type WordSense } from '../data/content';
import { fetchRemoteSuggestions, lookupWord, suggestWords, type DictionaryEntry, type LookupResult, type RelatedWordEntry, type WordSuggestion } from '../lib/dictionaryService';
import { enrichWordFromEntry, hasChanged, newWordFromEntry, PLACEHOLDER_PHONETIC, visiblePhonetic, wordDetailLists } from '../lib/vocabularyEnrichment';
import type { DailyWordRecord } from '../lib/dailyWord';
import { readingContextView } from '../lib/readingContext';

export const WORD_CATEGORIES = ['From dictionary', 'My words', 'Reading', 'Everyday & formal', 'Daily-use', 'Professional', 'Academic', 'Reading & fiction', 'Technology'];
const MAX_VISIBLE_SENSES = 3;

export type ExistingWord = { word: VocabularyWord; builtIn: boolean };

/** Speaks through the device's audio file when the source provides one, otherwise uses text-to-speech. */
export function playPronunciation(audioUrl: string | undefined, text: string, speak: (value: string) => void) {
  if (!audioUrl) {
    speak(text);
    return;
  }
  const audio = new Audio(audioUrl);
  audio.play().catch(() => speak(text));
}

/** Groups senses by part of speech, keeping the order in which the source listed them. */
export function groupSenses(senses: readonly WordSense[]): Array<{ partOfSpeech: string; senses: WordSense[] }> {
  const groups = new Map<string, WordSense[]>();
  for (const sense of senses) {
    groups.set(sense.partOfSpeech, [...(groups.get(sense.partOfSpeech) ?? []), sense]);
  }
  return [...groups.entries()].map(([partOfSpeech, items]) => ({ partOfSpeech, senses: items }));
}

function SenseList({ senses, limit = MAX_VISIBLE_SENSES }: { senses: WordSense[]; limit?: number }) {
  const visible = senses.slice(0, limit);
  const hidden = senses.slice(limit);
  const renderSense = (sense: WordSense, index: number) => (
    <li key={`${sense.definition}-${index}`}>
      <span>{sense.definition}</span>
      {sense.example && <em className="sense-example">“{sense.example}”</em>}
    </li>
  );
  return (
    <>
      <ol className="sense-list">{visible.map(renderSense)}</ol>
      {hidden.length > 0 && (
        <details className="expandable-section">
          <summary>Show {hidden.length} more {hidden.length === 1 ? 'meaning' : 'meanings'}</summary>
          <ol className="sense-list" start={limit + 1}>{hidden.map((sense, index) => renderSense(sense, index + limit))}</ol>
        </details>
      )}
    </>
  );
}


async function lookupWithLocalFallback(word: string): Promise<LookupResult> {
  try {
    const result = await lookupWord(word);
    if (result.status === 'found') return result;
  } catch {
    // Use the bundled vocabulary below when both online sources are unavailable.
  }
  const local = vocabulary.find(item => item.word.trim().toLowerCase() === word.trim().toLowerCase());
  if (!local) return { status: 'unavailable', word: word.trim(), message: 'Dictionary details are unavailable. Please try again when you are online.' };
  const partOfSpeech = local.type || 'word';
  const senses = local.senses?.length ? local.senses : [{ partOfSpeech, definition: local.meaning, ...(local.examples[0] ? { example: local.examples[0] } : {}) }];
  return { status: 'found', entry: {
    word: local.word.toLowerCase(), phonetic: local.phonetic, audioUrl: local.audioUrl || '',
    partsOfSpeech: [partOfSpeech], senses, synonyms: local.synonyms, antonyms: local.antonyms,
    examples: local.examples, sources: [],
  }, fromCache: true };
}

export function MeaningGroups({ senses }: { senses: WordSense[] }) {
  return (
    <div className="meaning-groups">
      {groupSenses(senses).map(group => (
        <section key={group.partOfSpeech} className="meaning-group">
          <span className="meaning-pos">{group.partOfSpeech}</span>
          <SenseList senses={group.senses} />
        </section>
      ))}
    </div>
  );
}

export function SourceCredits({ sources }: { sources: { name: string; url: string; license: string }[] }) {
  if (sources.length === 0) return null;
  return (
    <div className="source-credits">
      <span className="section-label">SOURCES AND LICENCE</span>
      <ul>
        {sources.map(source => (
          <li key={source.name}>
            {source.url ? <a href={source.url} target="_blank" rel="noreferrer">{source.name}</a> : <span>{source.name}</span>}
            {source.license && <small> · {source.license}</small>}
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Search with suggestions
// ---------------------------------------------------------------------------

export function WordSearchBox({ value, onChange, onSubmit, localWords, knownWords = [], relatedWords = [], busy }: {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (word: string) => void;
  localWords: readonly string[];
  knownWords?: readonly string[];
  relatedWords?: readonly RelatedWordEntry[];
  busy: boolean;
}) {
  const [remote, setRemote] = useState<string[]>([]);
  const [remoteReady, setRemoteReady] = useState(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const trimmed = value.trim();
  // Local suggestions are instant and never save anything. Remote ones only add words that are not already listed.
  const known = useMemo(() => new Set(knownWords.map(word => word.trim().toLocaleLowerCase())), [knownWords]);
  const local = useMemo(() => suggestWords(trimmed, localWords, relatedWords, 8).filter(item => !known.has(item.word.toLocaleLowerCase())), [trimmed, localWords, relatedWords, known]);
  const options = useMemo<WordSuggestion[]>(() => {
    const seen = new Set(local.map(item => item.word.toLowerCase()));
    const extra = remote.filter(word => !seen.has(word.toLowerCase()) && !known.has(word.toLocaleLowerCase())).map(word => ({ word, kind: 'prefix' as const }));
    return [...local, ...extra].slice(0, 8);
  }, [local, remote, known]);
  const remoteEligible = trimmed.length >= 2 && /^[A-Za-z'\u2019-]+$/.test(trimmed);
  const loadingMore = remoteEligible && !remoteReady;

  // Remote suggestions are debounced and cancelled when the text changes, so typing does not send one request per keystroke.
  useEffect(() => {
    setRemote([]);
    setRemoteReady(false);
    setActive(-1);
    if (trimmed.length < 2 || !/^[A-Za-z'\u2019-]+$/.test(trimmed)) {
      setRemoteReady(true);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void fetchRemoteSuggestions(trimmed, controller.signal).then(words => {
        if (controller.signal.aborted) return;
        setRemote(words);
        setRemoteReady(true);
      });
    }, 300);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [trimmed]);

  const listId = 'dictionary-suggestions';
  const showList = open && trimmed.length > 0;
  const showEmpty = showList && remoteReady && options.length === 0 && trimmed.length >= 2;

  function hintFor(item: WordSuggestion): string | null {
    if (item.kind === 'related' && item.relation && item.via) return `${item.relation} of “${item.via}”`;
    return null;
  }

  function choose(word: string) {
    onChange(word);
    onSubmit(word);
    setOpen(false);
    setActive(-1);
  }

  function handleKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setOpen(true);
      setActive(current => (options.length ? (current + 1) % options.length : -1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setOpen(true);
      setActive(current => (options.length ? (current <= 0 ? options.length - 1 : current - 1) : -1));
    } else if (event.key === 'Enter' && open && active >= 0 && options[active]) {
      event.preventDefault();
      choose(options[active].word);
    } else if (event.key === 'Escape') {
      setOpen(false);
      setActive(-1);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    setOpen(false);
    onSubmit(trimmed);
  }

  return (
    <form className="dictionary-search" onSubmit={submit} role="search">
      <div className="word-search-field">
        <input
          value={value}
          onChange={event => {
            onChange(event.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={handleKey}
          maxLength={60}
          placeholder="Type an English word..."
          aria-label="Word to look up"
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showList && active >= 0 ? `${listId}-${active}` : undefined}
          autoComplete="off"
        />
        {showList && (options.length > 0 || showEmpty || loadingMore) && (
          <ul id={listId} role="listbox" className="word-suggestions" aria-label="Suggested words" aria-busy={loadingMore}>
            {options.map((item, index) => (
              <li
                key={item.word.toLowerCase()}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={index === active}
                className={index === active ? 'active' : ''}
                // Keep focus in the input while a suggestion is pressed, for mouse, touch and pen.
                onPointerDown={event => event.preventDefault()}
                onMouseDown={event => event.preventDefault()}
                onClick={() => choose(item.word)}
              >
                <span>{item.word}</span>
                {hintFor(item) && <small className="suggestion-hint">{hintFor(item)}</small>}
                <ChevronRight size={15} />
              </li>
            ))}
            {loadingMore && <li className="suggestion-loading" role="presentation">Looking for more suggestions…</li>}
            {showEmpty && <li className="suggestion-empty" role="presentation">No suggestions for “{trimmed}”. Press Search to look it up anyway.</li>}
          </ul>
        )}
      </div>
      <button className="btn-primary" type="submit" disabled={busy || !trimmed}>
        {busy ? 'Searching...' : <><Search size={16} /> Search</>}
      </button>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Entry details (Dictionary page)
// ---------------------------------------------------------------------------

export function DictionaryEntryView({ entry, existing, onSave, onOpenExisting, onLookup, onSaveRelated, onSpeak }: {
  entry: DictionaryEntry;
  existing: ExistingWord | null;
  onSave: () => void;
  onOpenExisting: () => void;
  onLookup: (word: string) => void;
  onSaveRelated: (words: string[], relation: 'Synonym' | 'Antonym') => void;
  onSpeak: (text: string) => void;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  useEffect(() => setSelected([]), [entry.word]);
  const exampleSet = new Set(entry.senses.map(sense => sense.example).filter(Boolean));
  const extraExamples = entry.examples.filter(example => !exampleSet.has(example));
  const toggle = (word: string) => setSelected(current => (current.includes(word) ? current.filter(item => item !== word) : [...current, word]));
  const selectedSynonyms = entry.synonyms.filter(word => selected.includes(word));
  const selectedAntonyms = entry.antonyms.filter(word => selected.includes(word));

  return (
    <section className="dictionary-result glass-card" aria-live="polite">
      <div className="dictionary-result-head">
        <div>
          <div className="pos-row">{entry.partsOfSpeech.map(part => <span key={part} className="level-label">{part}</span>)}</div>
          <h2>{entry.word.charAt(0).toUpperCase() + entry.word.slice(1)}</h2>
          <div className="pronunciation-row">
            <small>{entry.phonetic || 'Pronunciation not provided by the sources'}</small>
            <button className="sound-round small" onClick={() => playPronunciation(entry.audioUrl, entry.word, onSpeak)} aria-label={`Hear “${entry.word}”`}>
              <Volume2 size={16} />
            </button>
          </div>
        </div>
        {existing ? (
          <button className="btn-secondary" onClick={onOpenExisting}><Check size={15} /> In My Words · Open</button>
        ) : (
          <button className="btn-secondary" onClick={onSave}>Review and save</button>
        )}
      </div>

      <div className="dictionary-section">
        <span className="section-label">MEANINGS</span>
        <MeaningGroups senses={entry.senses} />
      </div>

      <div className="dictionary-section related-block synonym-block">
        <span className="section-label">SYNONYMS · similar meanings, check the context</span>
        {entry.synonyms.length > 0 ? <div className="related-chips">
          {entry.synonyms.map(word => (
            <div key={word} className={`related-chip ${selected.includes(word) ? 'picked' : ''}`}>
              <input type="checkbox" checked={selected.includes(word)} onChange={() => toggle(word)} aria-label={`Select synonym ${word}`} />
              <button type="button" onClick={() => onLookup(word)} title={`Open details for ${word}`}>{word}</button>
            </div>
          ))}
        </div> : <p className="muted-paragraph">No direct synonym was listed by the dictionary sources checked.</p>}
      </div>

      <div className="dictionary-section related-block antonym-block">
        <span className="section-label">ANTONYMS · opposite meanings</span>
        {entry.antonyms.length > 0 ? <div className="related-chips">
          {entry.antonyms.map(word => (
            <div key={word} className={`related-chip ${selected.includes(word) ? 'picked' : ''}`}>
              <input type="checkbox" checked={selected.includes(word)} onChange={() => toggle(word)} aria-label={`Select antonym ${word}`} />
              <button type="button" onClick={() => onLookup(word)} title={`Open details for ${word}`}>{word}</button>
            </div>
          ))}
        </div> : <p className="muted-paragraph">No direct antonym was listed by the dictionary sources checked.</p>}
      </div>

      {selected.length > 0 && (
        <div className="related-selection" role="region" aria-label="Selected related words">
          <span>{selected.length} selected</span>
          {selectedSynonyms.length > 0 && <button className="btn-secondary" onClick={() => onSaveRelated(selectedSynonyms, 'Synonym')}>Save {selectedSynonyms.length} synonym{selectedSynonyms.length === 1 ? '' : 's'}</button>}
          {selectedAntonyms.length > 0 && <button className="btn-secondary" onClick={() => onSaveRelated(selectedAntonyms, 'Antonym')}>Save {selectedAntonyms.length} antonym{selectedAntonyms.length === 1 ? '' : 's'}</button>}
          <button className="text-link" onClick={() => setSelected([])}>Clear</button>
        </div>
      )}

      {extraExamples.length > 0 && (
        <div className="dictionary-section dictionary-examples">
          <span className="section-label">EXAMPLES FROM SOURCES</span>
          {extraExamples.map((example, index) => <p key={`${example}-${index}`}>“{example}”</p>)}
        </div>
      )}

      <SourceCredits sources={entry.sources} />
    </section>
  );
}

// ---------------------------------------------------------------------------
// Review before saving
// ---------------------------------------------------------------------------

export function useLookup(word: string, attempt: number): LookupResult | null {
  const [result, setResult] = useState<LookupResult | null>(null);
  useEffect(() => {
    let live = true;
    setResult(null);
    void lookupWithLocalFallback(word).then(next => { if (live) setResult(next); });
    return () => { live = false; };
  }, [word, attempt]);
  return result;
}

function Modal({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const handler = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="word-modal review-modal glass-card" role="dialog" aria-modal="true" aria-label={label}>
        {children}
      </div>
    </div>
  );
}

export function WordReviewDialog({ word, context, related, existing, takenIds, onSave, onOpenExisting, onEnrichExisting, onSpeak, onClose }: {
  word: string;
  context?: WordContext;
  related?: string;
  existing: ExistingWord | null;
  takenIds: ReadonlySet<string>;
  onSave: (word: VocabularyWord) => void;
  onOpenExisting: () => void;
  onEnrichExisting: (entry: DictionaryEntry) => void;
  onSpeak: (text: string) => void;
  onClose: () => void;
}) {
  const [attempt, setAttempt] = useState(0);
  const lookup = useLookup(word, attempt);
  const [note, setNote] = useState('');
  const [category, setCategory] = useState(context ? 'Reading' : 'From dictionary');
  const entry = lookup?.status === 'found' ? lookup.entry : null;
  const loading = lookup === null;
  const displayWord = entry?.word ?? word;

  if (existing) {
    const enriched = entry ? enrichWordFromEntry(existing.word, entry) : null;
    const canAddDetails = !existing.builtIn && enriched !== null && hasChanged(existing.word, enriched);
    return (
      <Modal label={`${existing.word.word} is already in My Words`} onClose={onClose}>
        <div className="modal-top"><span className="section-label">ALREADY IN MY WORDS</span><button className="icon-button" aria-label="Close" onClick={onClose}><X size={19} /></button></div>
        <h2>{existing.word.word}</h2>
        <p className="muted-paragraph">This word is already in your library, so it was not added again. Your notes and existing details are kept.</p>
        {loading && <p className="muted-paragraph" role="status">Checking the dictionary for missing details…</p>}
        {canAddDetails && <p className="muted-paragraph">The dictionary has details this entry does not have yet. Adding them will not change your notes or meaning.</p>}
        <div className="review-actions">
          <button className="btn-primary" onClick={onOpenExisting}>Open entry</button>
          {canAddDetails && entry && <button className="btn-secondary" onClick={() => onEnrichExisting(entry)}>Add missing details</button>}
          <button className="text-link" onClick={onClose}>Close</button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal label={`Add ${word} to My Words`} onClose={onClose}>
      <div className="modal-top"><span className="section-label">REVIEW BEFORE SAVING</span><button className="icon-button" aria-label="Close" onClick={onClose}><X size={19} /></button></div>
      <div className="word-modal-title">
        <div>
          <span className="level-label">{context ? 'From your reading' : 'New word'}</span>
          <h2>{displayWord.charAt(0).toUpperCase() + displayWord.slice(1)}</h2>
          {entry && <p className="phonetic">{entry.phonetic || 'Pronunciation not provided'} {entry.partsOfSpeech.length > 0 && <span>· {entry.partsOfSpeech.join(', ')}</span>}</p>}
        </div>
        <button className="sound-round" aria-label="Hear word" onClick={() => playPronunciation(entry?.audioUrl, displayWord, onSpeak)}><Volume2 size={20} /></button>
      </div>

      {related && <p className="related-origin">{related}</p>}
      {context && (
        <div className="context-block">
          <span className="section-label">FROM YOUR READING</span>
          <strong>{context.title}{context.location && ` · ${context.location}`}</strong>
          {context.sentence && <p>“{context.sentence}”</p>}
        </div>
      )}

      {loading && <p className="muted-paragraph" role="status">Looking up dictionary details…</p>}
      {entry && (
        <div className="review-details">
          <MeaningGroups senses={entry.senses.slice(0, 6)} />
          <p><strong>Synonyms:</strong> {entry.synonyms.length ? entry.synonyms.slice(0, 6).join(', ') : 'No synonym was listed by the dictionary sources checked.'}</p>
          <p><strong>Antonyms:</strong> {entry.antonyms.length ? entry.antonyms.slice(0, 6).join(', ') : 'No antonym was listed by the dictionary sources checked.'}</p>
          {entry.examples.length > 0 && <div><strong>Examples:</strong>{entry.examples.slice(0, 5).map((example, index) => <p key={`${index}-${example}`}>“{example}”</p>)}</div>}
          <SourceCredits sources={entry.sources} />
        </div>
      )}
      {lookup && !entry && (
        <div className="dictionary-unavailable" role="status">
          <CircleAlert size={16} />
          <div>
            <strong>{lookup.status === 'unavailable' ? 'Dictionary details are unavailable right now.' : lookup.status === 'invalid' ? 'This is not a single English word.' : 'No dictionary details were found.'}</strong>
            <p>{lookup.status === 'found' ? '' : lookup.message} You can still save the word. It will be marked as pending, and you can look it up again later from its card.</p>
            <button className="text-link" onClick={() => setAttempt(value => value + 1)}>Try the dictionary again</button>
          </div>
        </div>
      )}

      <div className="review-form">
        <label>
          <span>Your note (optional)</span>
          <textarea value={note} maxLength={400} onChange={event => setNote(event.target.value)} placeholder="For example: how you would use this word." />
        </label>
        <label>
          <span>Category</span>
          <select value={category} onChange={event => setCategory(event.target.value)}>
            {WORD_CATEGORIES.map(item => <option key={item} value={item}>{item}</option>)}
          </select>
        </label>
      </div>
      <div className="review-actions">
        <button
          className="btn-primary"
          disabled={loading}
          onClick={() => onSave(newWordFromEntry(entry?.word ?? word, entry, { category, note: note.trim(), related, context, takenIds }))}
        >
          Save to My Words
        </button>
        <button className="btn-secondary" onClick={onClose}>Cancel</button>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Several related words at once
// ---------------------------------------------------------------------------

export function RelatedWordsDialog({ words: requested, from, relation, existing, takenIds, onSave, onClose }: {
  words: string[];
  from: string;
  relation: 'Synonym' | 'Antonym';
  existing: (word: string) => ExistingWord | null;
  takenIds: ReadonlySet<string>;
  onSave: (words: VocabularyWord[]) => void;
  onClose: () => void;
}) {
  // The selection is fixed when the dialog opens, so later re-renders do not restart the lookups.
  const [words] = useState(() => requested);
  const [results, setResults] = useState<Record<string, LookupResult>>({});
  const [category, setCategory] = useState('From dictionary');
  useEffect(() => {
    let live = true;
    void Promise.all(words.map(async word => [word, await lookupWord(word)] as const)).then(pairs => {
      if (live) setResults(Object.fromEntries(pairs));
    });
    return () => {
      live = false;
    };
  }, [words]);

  const pending = words.some(word => !results[word]);
  const related = `${relation} of “${from}”`;
  const toSave = () => {
    const ids = new Set(takenIds);
    const created: VocabularyWord[] = [];
    for (const word of words) {
      if (existing(word)) continue;
      const result = results[word];
      const entry = result?.status === 'found' ? result.entry : null;
      const next = newWordFromEntry(word, entry, { category, related, takenIds: ids });
      ids.add(next.id);
      created.push(next);
    }
    onSave(created);
  };
  const newCount = words.filter(word => !existing(word)).length;

  return (
    <Modal label={`Save ${relation.toLowerCase()}s to My Words`} onClose={onClose}>
      <div className="modal-top"><span className="section-label">SAVE RELATED WORDS</span><button className="icon-button" aria-label="Close" onClick={onClose}><X size={19} /></button></div>
      <h2>{relation}s of {from}</h2>
      <p className="muted-paragraph">Only the words you selected are shown here. Each is checked in the dictionary first. Words without details are saved as pending.</p>
      <ul className="related-review-list">
        {words.map(word => {
          const already = existing(word);
          const result = results[word];
          const entry = result?.status === 'found' ? result.entry : null;
          return (
            <li key={word} className={already ? 'skipped' : ''}>
              <strong>{word}</strong>
              {already ? <small>Already in My Words, so it will be skipped.</small>
                : !result ? <small role="status">Looking up…</small>
                  : entry ? <small>{entry.senses[0]?.definition}</small>
                    : <small>No dictionary details yet. It will be saved as pending.</small>}
            </li>
          );
        })}
      </ul>
      <div className="review-form">
        <label>
          <span>Category</span>
          <select value={category} onChange={event => setCategory(event.target.value)}>
            {WORD_CATEGORIES.map(item => <option key={item} value={item}>{item}</option>)}
          </select>
        </label>
      </div>
      <div className="review-actions">
        <button className="btn-primary" disabled={pending || newCount === 0} onClick={toSave}>
          {pending ? 'Checking…' : `Save ${newCount} word${newCount === 1 ? '' : 's'}`}
        </button>
        <button className="btn-secondary" onClick={onClose}>Cancel</button>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Details and retry for a saved word (used inside the word card)
// ---------------------------------------------------------------------------

/** Reading context of a word saved from a Bookshelf EPUB. Display only; nothing is changed. */
export function BookshelfReadingContext({ context }: { context: WordContext }) {
  const view = readingContextView(context);
  if (!view) return null;
  return (
    <section className="context-block reading-context" aria-label="Reading context">
      <span className="section-label">READING CONTEXT</span>
      <span className="context-source">From your Bookshelf</span>
      <strong>{view.bookTitle ?? 'Book title not saved'}</strong>
      {view.chapterTitle ? <span>Chapter: {view.chapterTitle}</span> : <small>Chapter title not saved</small>}
      {view.location && <small>{view.location}</small>}
      {view.sentence ? <p>“{view.sentence}”</p> : <small>The original sentence was not saved for this word.</small>}
    </section>
  );
}

export function SavedWordDetails({ word, custom, onEnrich, onSaveNote, onSpeak }: {
  word: VocabularyWord;
  custom: boolean;
  onEnrich: (entry: DictionaryEntry) => void;
  onSaveNote: (note: string) => void;
  onSpeak: (text: string) => void;
}) {
  const [note, setNote] = useState(word.note);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => {
    setNote(word.note);
    setMessage('');
  }, [word.id, word.note]);
  const hasDetails = (word.senses?.length ?? 0) > 0;
  const phonetic = visiblePhonetic(word.phonetic ?? '');
  const showPhonetic = !!phonetic && !PLACEHOLDER_PHONETIC.has(phonetic);
  const lists = wordDetailLists(word);
  const hasLists = custom || !!lists.type || lists.synonyms.length > 0 || lists.antonyms.length > 0 || lists.examples.length > 0;
  const needsLookup = custom && (word.enrichmentStatus === 'pending' || !hasDetails);
  const hasAny = hasDetails || hasLists || (word.sources?.length ?? 0) > 0 || !!word.context || !!word.audioUrl;
  if (!custom && !hasAny) return null;

  async function enrich() {
    setBusy(true);
    setMessage('');
    const result = await lookupWord(word.word);
    setBusy(false);
    if (result.status === 'found') {
      onEnrich(result.entry);
      setMessage('Dictionary details added. Your notes and meaning were kept.');
    } else {
      setMessage(result.status === 'unavailable' ? result.message : 'The dictionary still has no details for this word.');
    }
  }

  return (
    <div className="saved-word-details">
      {(word.audioUrl || showPhonetic) && (
        <div className="pronunciation-row">
          {showPhonetic && <small>{phonetic}</small>}
          <button className="sound-round small" onClick={() => playPronunciation(word.audioUrl, word.word, onSpeak)} aria-label={`Hear ${word.word}`}><Volume2 size={16} /></button>
        </div>
      )}
      {hasDetails && word.senses && (
        <div className="dictionary-section">
          <span className="section-label">DICTIONARY MEANINGS</span>
          <MeaningGroups senses={word.senses} />
        </div>
      )}
      {hasLists && (
        <div className="dictionary-section word-extra-details">
          {lists.type && <p className="word-type-line"><span className="section-label">WORD TYPE</span> <strong>{lists.type}</strong></p>}
          <div>
            <span className="section-label">SYNONYMS</span>
            {lists.synonyms.length > 0
              ? <div className="word-tag-row">{lists.synonyms.map(item => <span key={item} className="soft-tag">{item}</span>)}</div>
              : <p className="muted-paragraph">{word.synonymsStatus === 'no-established-synonym' ? 'No direct synonym.' : word.synonymsStatus === 'not-listed' ? 'No synonym was listed by the dictionary sources checked.' : 'Synonyms have not been provided yet.'}</p>}
          </div>
          <div>
            <span className="section-label">ANTONYMS</span>
            {lists.antonyms.length > 0
              ? <div className="word-tag-row">{lists.antonyms.map(item => <span key={item} className="soft-tag">{item}</span>)}</div>
              : <p className="muted-paragraph">{word.antonymsStatus === 'no-established-antonym' ? 'No direct antonym.' : word.antonymsStatus === 'not-listed' ? 'No antonym was listed by the dictionary sources checked.' : 'Antonyms have not been provided yet.'}</p>}
          </div>
          {lists.examples.length > 0 && (
            <div>
              <span className="section-label">EXAMPLES</span>
              <ul className="word-example-list">{lists.examples.map(item => <li key={item}>“{item}”</li>)}</ul>
            </div>
          )}
        </div>
      )}
      {(word.realLifeSentences?.length ?? 0) > 0 && (
        <div className="dictionary-section">
          <span className="section-label">REAL-LIFE SENTENCES</span>
          <ul className="word-example-list">{word.realLifeSentences!.map((item, index) => <li key={`${index}-${item}`}>“{item}”</li>)}</ul>
        </div>
      )}
      {word.context && word.context.source === 'bookshelf' && <BookshelfReadingContext context={word.context} />}
      {word.context && word.context.source !== 'bookshelf' && (
        <div className="context-block">
          <span className="section-label">FROM YOUR READING</span>
          <strong>{word.context.title}{word.context.location && ` · ${word.context.location}`}</strong>
          {word.context.sentence && <p>“{word.context.sentence}”</p>}
        </div>
      )}
      {word.sources && <SourceCredits sources={word.sources} />}
      {needsLookup && (
        <div className="enrich-box">
          <p className="muted-paragraph">{word.enrichmentStatus === 'pending' ? 'Dictionary details are pending for this word.' : 'No dictionary details are saved for this word yet.'}</p>
          <button className="btn-secondary" onClick={() => void enrich()} disabled={busy}>{busy ? 'Looking up…' : 'Look up dictionary details'}</button>
        </div>
      )}
      {message && <p className="muted-paragraph" role="status">{message}</p>}
      {custom && (
        <div className="note-editor">
          <label>
            <span className="section-label">YOUR NOTE</span>
            <textarea value={note} maxLength={400} onChange={event => setNote(event.target.value)} />
          </label>
          <button className="btn-secondary" disabled={note.trim() === word.note.trim()} onClick={() => onSaveNote(note.trim())}>Save note</button>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Daily suggestion: one word per day, shown for review. Never saved automatically.
// ---------------------------------------------------------------------------

export function DailySuggestionCard({ record, alreadySaved, onSave, onDismiss, onRetry, onSpeak }: {
  record: DailyWordRecord | null;
  alreadySaved: boolean;
  onSave: (entry: DictionaryEntry) => void;
  onDismiss: () => void;
  onRetry: () => void;
  onSpeak: (text: string) => void;
}) {
  const word = record?.word ?? null;
  const status = record?.status ?? null;
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<LookupResult | null>(null);
  const needsDetails = word !== null && status !== 'dismissed';

  useEffect(() => {
    if (!needsDetails || word === null) return;
    let live = true;
    setResult(null);
    void lookupWithLocalFallback(word).then(next => {
      if (live) setResult(next);
    });
    return () => {
      live = false;
    };
  }, [word, attempt, needsDetails]);

  if (!record) {
    return (
      <section className="daily-suggestion glass-card" aria-busy="true" aria-label="Word of the day">
        <div className="section-label">WORD OF THE DAY</div>
        <p className="daily-note">Finding today’s word…</p>
      </section>
    );
  }
  if (status === 'dismissed') return null;

  if (status === 'unavailable' || word === null) {
    return (
      <section className="daily-suggestion daily-suggestion-unavailable glass-card" aria-label="Word of the day">
        <div className="section-label">WORD OF THE DAY</div>
        <p className="daily-note"><CircleAlert size={15} /> Today’s word is unavailable right now. Nothing was added to My Words.</p>
        <button className="btn-secondary" onClick={onRetry}>Try again</button>
      </section>
    );
  }

  const entry = result?.status === 'found' ? result.entry : null;
  const saved = status === 'saved';

  return (
    <section className="daily-suggestion glass-card" aria-label="Word of the day">
      <div className="daily-head">
        <div className="section-label">WORD OF THE DAY · SUGGESTION</div>
        {saved && <span className="daily-badge"><Check size={14} /> Saved to My Words</span>}
      </div>

      {!entry && result === null && <p className="daily-note">Loading details for “{word}”…</p>}
      {result && result.status !== 'found' && (
        <>
          <h2 className="daily-word">{word}</h2>
          <p className="daily-note"><CircleAlert size={15} /> Details for this word are unavailable right now. Nothing was added to My Words.</p>
          <div className="daily-actions">
            <button className="btn-secondary" onClick={() => setAttempt(value => value + 1)}>Try again</button>
            {!saved && <button className="text-link" onClick={onDismiss}>Dismiss</button>}
          </div>
        </>
      )}

      {entry && (
        <>
          <div className="dictionary-result-head">
            <div>
              <div className="pos-row">{entry.partsOfSpeech.map(part => <span key={part} className="level-label">{part}</span>)}</div>
              <h2 className="daily-word">{entry.word.charAt(0).toUpperCase() + entry.word.slice(1)}</h2>
              <div className="pronunciation-row">
                <small>{entry.phonetic || 'Pronunciation not provided by the sources'}</small>
                <button className="sound-round small" onClick={() => playPronunciation(entry.audioUrl, entry.word, onSpeak)} aria-label={`Hear “${entry.word}”`}>
                  <Volume2 size={16} />
                </button>
              </div>
            </div>
          </div>

          <div className="dictionary-section">
            <span className="section-label">MEANINGS</span>
            <MeaningGroups senses={entry.senses} />
          </div>

          {entry.synonyms.length > 0 && (
            <div className="dictionary-section related-block synonym-block">
              <span className="section-label">SYNONYMS · similar meanings, check the context</span>
              <div className="related-chips">{entry.synonyms.map(item => <span key={item} className="related-chip static">{item}</span>)}</div>
            </div>
          )}
          {entry.antonyms.length > 0 && (
            <div className="dictionary-section related-block antonym-block">
              <span className="section-label">ANTONYMS · opposite meanings</span>
              <div className="related-chips">{entry.antonyms.map(item => <span key={item} className="related-chip static">{item}</span>)}</div>
            </div>
          )}
          {entry.examples.length > 0 && (
            <div className="dictionary-section dictionary-examples">
              <span className="section-label">EXAMPLES FROM SOURCES</span>
              {entry.examples.map((example, index) => <p key={`${example}-${index}`}>“{example}”</p>)}
            </div>
          )}
          <SourceCredits sources={entry.sources} />

          {!saved && alreadySaved && <p className="daily-note"><Check size={15} /> “{entry.word}” is already in My Words. Saving will not create a duplicate.</p>}
          {!saved && (
            <div className="daily-actions">
              <button className="btn-primary" onClick={() => onSave(entry)}>Save to My Words</button>
              <button className="btn-secondary" onClick={onDismiss}>Dismiss</button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
