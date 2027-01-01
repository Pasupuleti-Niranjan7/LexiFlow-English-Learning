// Compact dictionary popup for a word selected in the reader. It reuses the existing dictionary
// lookup, meaning list, pronunciation, and save review. Saving is always an explicit button press,
// and existing words are reported rather than saved again.

import { useEffect, useRef, useState } from 'react';
import { CircleAlert, Volume2, X } from 'lucide-react';
import {
  DictionaryEntryView,
  MeaningGroups,
  RelatedWordsDialog,
  SavedWordDetails,
  SourceCredits,
  WordReviewDialog,
  playPronunciation,
  useLookup,
} from '../../components/DictionaryUI';
import type { VocabularyWord, WordContext } from '../../data/content';
import { saveStatusFor, type VocabularyBridge } from './vocabularyBridge';
import { newWordFromEntry } from '../../lib/vocabularyEnrichment';

type Props = {
  word: string;
  /** Reading context of the selection. Null when the word came from a related-word lookup. */
  context: WordContext | null;
  bridge: VocabularyBridge;
  onClose: () => void;
  /** Looks up a related word. Reading context is not carried over to it. */
  onRetarget: (word: string) => void;
};

const MAX_MEANINGS = 3;
const MAX_RELATED = 6;
const MAX_EXAMPLES = 2;

function capitalise(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

export function WordPopup({ word, context, bridge, onClose, onRetarget }: Props) {
  const [attempt, setAttempt] = useState(0);
  const lookup = useLookup(word, attempt);
  const [reviewing, setReviewing] = useState(false);
  const [full, setFull] = useState(false);
  const [related, setRelated] = useState<{ words: string[]; relation: 'Synonym' | 'Antonym' } | null>(null);
  const [savedNow, setSavedNow] = useState(false);
  const popupRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!full) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setFull(false);
      }
    };
    window.addEventListener('keydown', closeOnEscape, true);
    return () => window.removeEventListener('keydown', closeOnEscape, true);
  }, [full]);

  useEffect(() => {
    if (full || reviewing || related) return;
    const closeOutside = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Node && !popupRef.current?.contains(target)) onClose();
    };
    document.addEventListener('pointerdown', closeOutside, true);
    return () => document.removeEventListener('pointerdown', closeOutside, true);
  }, [full, reviewing, related, onClose]);

  function saveInOneTap() {
    if (!isNew || savedNow) return;
    const saved = newWordFromEntry(word, entry, {
      category: 'Bookshelf',
      context: context ?? undefined,
      ...(context?.sentence ? { fallbackRealLifeSentences: [context.sentence] } : {}),
      takenIds: bridge.takenIds,
    });
    bridge.onSaveWords([saved]);
    setSavedNow(true);
  }

  const existing = bridge.findWord(word);
  const entry = lookup?.status === 'found' ? lookup.entry : null;
  const displayWord = capitalise(entry?.word ?? word);
  const telugu = existing?.word.telugu.trim() ?? '';
  const isNew = saveStatusFor(existing) === 'new';
  const isSaved = existing ? bridge.isSavedWord(existing.word.id) : false;
  const examples = entry ? entry.examples.slice(0, MAX_EXAMPLES) : [];

  function renderStatus() {
    if (lookup === null) return <p className="bs-word-status" role="status">Looking up dictionary details…</p>;
    if (savedNow) return <p className="bs-word-status ok" role="status">Saved to My Words.</p>;
    if (existing) return <p className="bs-word-status ok" role="status">Already in My Words. Your notes and details are kept.</p>;
    if (lookup.status === 'found') return null;
    const message =
      lookup.status === 'unavailable'
        ? 'Dictionary details are unavailable right now.'
        : lookup.status === 'invalid'
          ? 'This is not a single English word.'
          : 'No dictionary entry was found for this word.';
    return (
      <div className="bs-word-status warn" role="alert">
        <CircleAlert size={15} aria-hidden="true" />
        <div>
          <span>{message}</span>
          {lookup.status !== 'invalid' && (
            <>
              {' '}
              <span>You can still save it; it will be marked pending until its details are found.</span>{' '}
              <button type="button" className="text-link" onClick={() => setAttempt(value => value + 1)}>Try the dictionary again</button>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <section ref={popupRef} className="bs-word-popup glass-card" role="dialog" aria-label={`Dictionary: ${displayWord}`}>
      <header className="bs-word-head">
        <div className="bs-word-title">
          <h2>{displayWord}</h2>
          {entry?.phonetic && <span className="bs-word-phonetic">{entry.phonetic}</span>}
        </div>
        <div className="bs-word-head-actions">
          <button type="button" className="bs-icon-btn" aria-label="Hear pronunciation" onClick={() => playPronunciation(entry?.audioUrl, displayWord, bridge.onSpeak)}>
            <Volume2 size={17} />
          </button>
          <button type="button" className="bs-icon-btn" aria-label="Close dictionary" onClick={onClose}>
            <X size={17} />
          </button>
        </div>
      </header>

      {renderStatus()}

      {entry && entry.partsOfSpeech.length > 0 && (
        <p className="bs-word-pos">{entry.partsOfSpeech.map(part => <span key={part}>{part}</span>)}</p>
      )}
      {entry && entry.senses.length > 0 && (
        <div className="bs-word-meanings">
          <MeaningGroups senses={entry.senses.slice(0, MAX_MEANINGS)} />
        </div>
      )}
      {telugu && (
        <p className="bs-word-telugu"><strong>Telugu:</strong> {telugu}</p>
      )}
      {entry && (
        <p className="bs-word-related"><strong>Synonyms:</strong> {entry.synonyms.length ? entry.synonyms.slice(0, MAX_RELATED).join(', ') : 'No synonyms were listed in this dictionary entry.'}</p>
      )}
      {entry && (
        <p className="bs-word-related"><strong>Antonyms:</strong> {entry.antonyms.length ? entry.antonyms.slice(0, MAX_RELATED).join(', ') : 'No antonyms were listed in this dictionary entry.'}</p>
      )}
      {examples.length > 0 && (
        <div className="bs-word-examples">
          {examples.map(example => <blockquote key={example}>“{example}”</blockquote>)}
        </div>
      )}

      {context && (
        <div className="bs-word-context">
          <span className="section-label">FROM YOUR BOOKSHELF</span>
          <strong>{context.title}{context.chapterTitle ? ` · ${context.chapterTitle}` : ''}</strong>
          <small>{context.location}</small>
          {context.sentence && <p>“{context.sentence}”</p>}
        </div>
      )}

      {entry && <SourceCredits sources={entry.sources} />}

      <div className="bs-word-actions">
        {isNew ? (
          <button type="button" className="btn-primary" disabled={lookup === null} onClick={saveInOneTap}>
            Save to My Words
          </button>
        ) : existing ? (
          <button type="button" className={isSaved ? 'btn-secondary' : 'btn-primary'} onClick={() => bridge.onToggleSaveWord(existing.word)}>
            {isSaved ? 'Remove from My Words' : 'Save to My Words'}
          </button>
        ) : null}
        {(entry || existing) && (
          <button type="button" className="btn-secondary" onClick={() => setFull(true)}>Full dictionary entry</button>
        )}
      </div>

      {reviewing && (
        <WordReviewDialog
          word={word}
          context={context ?? undefined}
          existing={existing}
          takenIds={bridge.takenIds}
          onSave={(saved: VocabularyWord) => {
            bridge.onSaveWords([saved]);
            setReviewing(false);
            setSavedNow(true);
          }}
          onOpenExisting={() => {
            setReviewing(false);
            setFull(true);
          }}
          onEnrichExisting={dictionaryEntry => {
            if (existing) bridge.onEnrichWord(existing.word.id, dictionaryEntry);
            setReviewing(false);
          }}
          onSpeak={bridge.onSpeak}
          onClose={() => setReviewing(false)}
        />
      )}

      {full && (
        <div className="modal-backdrop bs-full-backdrop" onClick={event => { if (event.target === event.currentTarget) setFull(false); }}>
          <div className="word-modal glass-card" role="dialog" aria-modal="true" aria-label="Full dictionary entry">
            <div className="modal-top">
              <span className="section-label">FULL DICTIONARY ENTRY</span>
              <button type="button" className="icon-button" aria-label="Close full entry" onClick={() => setFull(false)}><X size={19} /></button>
            </div>
            {existing ? (
              <SavedWordDetails
                word={existing.word}
                custom={!existing.builtIn}
                onEnrich={dictionaryEntry => bridge.onEnrichWord(existing.word.id, dictionaryEntry)}
                onSaveNote={note => bridge.onSaveNote(existing.word.id, note)}
                onSpeak={bridge.onSpeak}
              />
            ) : entry ? (
              <DictionaryEntryView
                entry={entry}
                existing={null}
                onSave={() => {
                  setFull(false);
                  setReviewing(true);
                }}
                onOpenExisting={() => undefined}
                onLookup={next => {
                  setFull(false);
                  onRetarget(next);
                }}
                onSaveRelated={(words, relation) => setRelated({ words, relation })}
                onSpeak={bridge.onSpeak}
              />
            ) : (
              <p className="muted-paragraph">The full entry appears once the dictionary has found this word.</p>
            )}
          </div>
        </div>
      )}

      {related && (
        <RelatedWordsDialog
          words={related.words}
          from={displayWord}
          relation={related.relation}
          existing={bridge.findWord}
          takenIds={bridge.takenIds}
          onSave={(words: VocabularyWord[]) => {
            bridge.onSaveWords(words);
            setRelated(null);
          }}
          onClose={() => setRelated(null)}
        />
      )}
    </section>
  );
}
