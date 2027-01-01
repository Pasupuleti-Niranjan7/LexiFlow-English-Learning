import { useEffect, useState } from 'react';
import type { VocabularyWord } from '../data/content';

export type VocabularyEdits = Pick<VocabularyWord,
  'word' | 'type' | 'phonetic' | 'meaning' | 'telugu' | 'synonyms' | 'antonyms' | 'examples' | 'realLifeSentences' | 'synonymsStatus' | 'antonymsStatus'>;

function splitLines(value: string): string[] {
  const seen = new Set<string>();
  return value.split(/[\n,;]+/).map(item => item.trim()).filter(item => {
    const key = item.toLocaleLowerCase();
    if (!item || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

const statusOptions = [
  { value: 'available', label: 'Use the synonyms listed above' },
  { value: 'not-provided', label: 'Not provided yet' },
  { value: 'not-listed', label: 'Not listed by sources checked' },
  { value: 'no-established-synonym', label: 'No direct synonym' },
] as const;
const antonymStatusOptions = [
  { value: 'available', label: 'Use the antonyms listed above' },
  { value: 'not-provided', label: 'Not provided yet' },
  { value: 'not-listed', label: 'Not listed by sources checked' },
  { value: 'no-established-antonym', label: 'No direct antonym' },
] as const;

export function VocabularyEditor({ word, onSave, onCancel }: {
  word: VocabularyWord;
  onSave: (edits: VocabularyEdits) => void;
  onCancel: () => void;
}) {
  const [form, setForm] = useState(() => ({
    word: word.word,
    type: word.type,
    phonetic: word.phonetic,
    meaning: word.meaning,
    telugu: word.telugu,
    synonyms: word.synonyms.join(', '),
    antonyms: word.antonyms.join(', '),
    examples: word.examples.join('\n'),
    realLifeSentences: (word.realLifeSentences ?? []).join('\n'),
    synonymsStatus: word.synonymsStatus ?? (word.synonyms.length ? 'available' : 'not-provided'),
    antonymsStatus: word.antonymsStatus ?? (word.antonyms.length ? 'available' : 'not-provided'),
  }));

  useEffect(() => {
    setForm({
      word: word.word, type: word.type, phonetic: word.phonetic, meaning: word.meaning, telugu: word.telugu,
      synonyms: word.synonyms.join(', '), antonyms: word.antonyms.join(', '), examples: word.examples.join('\n'),
      realLifeSentences: (word.realLifeSentences ?? []).join('\n'),
      synonymsStatus: word.synonymsStatus ?? (word.synonyms.length ? 'available' : 'not-provided'),
      antonymsStatus: word.antonymsStatus ?? (word.antonyms.length ? 'available' : 'not-provided'),
    });
  }, [word.id]);

  const change = (key: keyof typeof form, value: string) => setForm(previous => ({ ...previous, [key]: value }));

  return (
    <form className="vocabulary-editor" onSubmit={event => {
      event.preventDefault();
      if (!form.meaning.trim()) return;
      const synonyms = splitLines(form.synonyms);
      const antonyms = splitLines(form.antonyms);
      onSave({
        word: form.word.trim() || word.word,
        type: form.type.trim() || word.type,
        phonetic: form.phonetic.trim() || word.phonetic,
        meaning: form.meaning.trim(),
        telugu: form.telugu.trim() || word.telugu,
        synonyms: synonyms.length ? synonyms : (form.synonymsStatus === 'not-provided' || form.synonymsStatus === 'available' ? word.synonyms : []),
        antonyms: antonyms.length ? antonyms : (form.antonymsStatus === 'not-provided' || form.antonymsStatus === 'available' ? word.antonyms : []),
        examples: splitLines(form.examples).length ? splitLines(form.examples) : word.examples,
        realLifeSentences: splitLines(form.realLifeSentences).length ? splitLines(form.realLifeSentences) : (word.realLifeSentences ?? []),
        synonymsStatus: synonyms.length ? 'available' : (form.synonymsStatus as VocabularyEdits['synonymsStatus']),
        antonymsStatus: antonyms.length ? 'available' : (form.antonymsStatus as VocabularyEdits['antonymsStatus']),
      });
    }}>
      <label>Word<input value={form.word} onChange={event => change('word', event.target.value)} maxLength={60} /></label>
      <label>Part of speech<input value={form.type} onChange={event => change('type', event.target.value)} placeholder="e.g. noun, verb, adjective" /></label>
      <label>Pronunciation<input value={form.phonetic} onChange={event => change('phonetic', event.target.value)} placeholder="IPA pronunciation" /></label>
      <label className="wide">Meaning<textarea value={form.meaning} onChange={event => change('meaning', event.target.value)} rows={3} required /></label>
      <label className="wide">Telugu meaning<input value={form.telugu} onChange={event => change('telugu', event.target.value)} placeholder="తెలుగు అర్థం" /></label>
      <label className="wide">Synonyms (comma or newline separated)<textarea value={form.synonyms} onChange={event => change('synonyms', event.target.value)} rows={2} /></label>
      <label>When no synonyms are listed<select value={form.synonymsStatus} onChange={event => change('synonymsStatus', event.target.value)}>{statusOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
      <label className="wide">Antonyms (comma or newline separated)<textarea value={form.antonyms} onChange={event => change('antonyms', event.target.value)} rows={2} /></label>
      <label>When no antonyms are listed<select value={form.antonymsStatus} onChange={event => change('antonymsStatus', event.target.value)}>{antonymStatusOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
      <label className="wide">Examples (one per line)<textarea value={form.examples} onChange={event => change('examples', event.target.value)} rows={3} /></label>
      <label className="wide">Real-life sentences (one per line)<textarea value={form.realLifeSentences} onChange={event => change('realLifeSentences', event.target.value)} rows={3} /></label>
      <div className="vocabulary-editor-actions wide">
        <button type="submit" className="btn-primary" disabled={!form.meaning.trim()}>Save updates</button>
        <button type="button" className="btn-secondary" onClick={onCancel}>Cancel</button>
      </div>
      <p className="muted-paragraph wide">Blank changes keep the information already saved. Add only relationships and examples that are accurate.</p>
    </form>
  );
}
