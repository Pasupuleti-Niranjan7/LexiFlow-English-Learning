import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { BookOpen, Check, ChevronRight, Clock3, Plus, Search, Trash2, Volume2 } from 'lucide-react';
import { lookupWord, lookupPhrase, type DictionaryEntry, type LookupResult } from '../lib/dictionaryService';
import { dailyActivityBank } from '../data/learning';
import type { PhraseLearningItem, PhraseSection, RelationLearningItem, RelationSection } from '../lib/learningContent';
import { dailyGreekWordAt, GREEK_REFRESH_MS, type GreekWord } from '../lib/dailyGreekWord';

export type SectionPage = RelationSection | PhraseSection | 'sentence-arrangement' | 'paragraph-arrangement';

export function LearningSectionsPage({ section, relations, phrases, onAddRelation, onAddPhrase, onRemoveRelation, onRemovePhrase, onActivity }: {
  section: SectionPage;
  relations: RelationLearningItem[];
  phrases: PhraseLearningItem[];
  onAddRelation: (section: RelationSection, item: Omit<RelationLearningItem, 'id' | 'createdAt'>) => void;
  onAddPhrase: (section: PhraseSection, item: Omit<PhraseLearningItem, 'id' | 'createdAt'>) => void;
  onRemoveRelation: (section: RelationSection, id: string) => void;
  onRemovePhrase: (section: PhraseSection, id: string) => void;
  onActivity: (points?: number) => void;
}) {
  if (section === 'synonyms' || section === 'antonyms') {
    return <RelationSectionPage section={section} items={relations} onAdd={item => onAddRelation(section, item)} onRemove={id => onRemoveRelation(section, id)} />;
  }
  if (section === 'idioms' || section === 'phrasalVerbs') {
    return <PhraseSectionPage section={section} items={phrases} onAdd={item => onAddPhrase(section, item)} onRemove={id => onRemovePhrase(section, id)} />;
  }
  return <ArrangementSectionPage section={section} onActivity={onActivity} />;
}

function RelationSectionPage({ section, items, onAdd, onRemove }: {
  section: RelationSection;
  items: RelationLearningItem[];
  onAdd: (item: Omit<RelationLearningItem, 'id' | 'createdAt'>) => void;
  onRemove: (id: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [entry, setEntry] = useState<DictionaryEntry | null>(null);
  const [lookup, setLookup] = useState<LookupResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [message, setMessage] = useState('');
  const label = section === 'synonyms' ? 'Synonyms' : 'Antonyms';
  const values = section === 'synonyms' ? entry?.synonyms ?? [] : entry?.antonyms ?? [];

  async function search() {
    if (!query.trim()) return;
    setBusy(true); setEntry(null); setLookup(null); setSelected([]); setMessage('');
    const result = await lookupWord(query.trim());
    setLookup(result);
    if (result.status === 'found') setEntry(result.entry);
    setBusy(false);
  }

  function saveSelected() {
    if (!entry || selected.length === 0) return;
    const meaning = entry.senses[0]?.definition ?? '';
    let added = 0;
    selected.forEach(relatedWord => {
      onAdd({ headword: entry.word, relatedWord, meaning });
      // Duplicate feedback is determined from the incoming pair rather than state timing.
      if (!items.some(item => item.headword.toLocaleLowerCase() === entry.word.toLocaleLowerCase() && item.relatedWord.toLocaleLowerCase() === relatedWord.toLocaleLowerCase())) added += 1;
    });
    setMessage(added ? `${added} ${label.toLowerCase()} item${added === 1 ? '' : 's'} saved.` : 'Those relationships are already saved.');
    setSelected([]);
  }

  return (
    <div className="page-stack learning-section-page">
      <section className="learning-hero glass-card">
        <div><span className="section-label">WORD RELATIONSHIPS</span><h2>Build your {label.toLowerCase()} collection.</h2><p>Search a headword, review the dictionary results, then select only the relationships that fit the meaning.</p></div>
        <BookOpen size={42} />
      </section>
      <section className="panel glass-card learning-lookup">
        <div className="panel-heading"><div><span className="section-label">DICTIONARY ASSISTED</span><h3>Find {label.toLowerCase()}</h3></div><span className="soft-tag">No unrelated fillers</span></div>
        <form className="learning-search-row" onSubmit={event => { event.preventDefault(); void search(); }}>
          <label className="inline-search"><Search size={16}/><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Enter an English word" /></label>
          <button className="btn-primary" type="submit" disabled={busy || !query.trim()}>{busy ? 'Searching…' : 'Search'}</button>
        </form>
        {lookup && lookup.status !== 'found' && <p className="muted-paragraph" role="status">{lookup.message || 'No dictionary information was found.'}</p>}
        {entry && <div className="learning-lookup-result">
          <div className="learning-entry-title"><div><h3>{entry.word}</h3><p>{entry.partsOfSpeech.join(' · ')} {entry.phonetic ? `· ${entry.phonetic}` : ''}</p></div><button className="icon-button" aria-label={`Speak ${entry.word}`} onClick={() => { if ('speechSynthesis' in window) { const utterance = new SpeechSynthesisUtterance(entry.word); utterance.lang = 'en-US'; window.speechSynthesis.speak(utterance); } }}><Volume2 size={17}/></button></div>
          <p>{entry.senses[0]?.definition ?? 'The available sources did not include a definition.'}</p>
          <span className="section-label">AVAILABLE {label.toUpperCase()}</span>
          {values.length ? <div className="learning-select-grid">{values.map(value => <label key={value}><input type="checkbox" checked={selected.includes(value)} onChange={() => setSelected(current => current.includes(value) ? current.filter(item => item !== value) : [...current, value])}/><span>{value}</span></label>)}</div> : <p className="muted-paragraph">No {label.toLowerCase()} were listed in this dictionary entry. No unrelated words have been substituted.</p>}
          {values.length > 0 && <button className="btn-primary" disabled={!selected.length} onClick={saveSelected}>Save {selected.length || ''} selected {label.toLowerCase()}</button>}
        </div>}
        {message && <p className="learning-status" role="status">{message}</p>}
      </section>
      <section className="panel glass-card">
        <div className="panel-heading"><div><span className="section-label">YOUR PERSONAL COLLECTION</span><h3>Saved {label.toLowerCase()}</h3></div><span className="soft-tag">{items.length} saved</span></div>
        {items.length ? <div className="learning-saved-list">{items.map(item => <article key={item.id}><div><strong>{item.headword}</strong><span>{item.relatedWord}</span><small>{item.meaning || `Saved ${label.toLowerCase()} relationship`}</small></div><button className="icon-button" aria-label={`Remove ${item.relatedWord}`} onClick={() => onRemove(item.id)}><Trash2 size={15}/></button></article>)}</div> : <p className="muted-paragraph">Your saved {label.toLowerCase()} will appear here and remain available after refreshing.</p>}
      </section>
    </div>
  );
}

function PhraseSectionPage({ section, items, onAdd, onRemove }: {
  section: PhraseSection;
  items: PhraseLearningItem[];
  onAdd: (item: Omit<PhraseLearningItem, 'id' | 'createdAt'>) => void;
  onRemove: (id: string) => void;
}) {
  const isIdiom = section === 'idioms';
  const label = isIdiom ? 'Idiom' : 'Phrasal verb';
  const [phrase, setPhrase] = useState('');
  const [meaning, setMeaning] = useState('');
  const [telugu, setTelugu] = useState('');
  const [examples, setExamples] = useState('');
  const [assist, setAssist] = useState(false);
  const [message, setMessage] = useState('');

  async function dictionaryAssist() {
    if (!phrase.trim()) return;
    setAssist(true); setMessage('');
    const result = await lookupPhrase(phrase.trim());
    if (result.status === 'found') {
      const entry = result.entry;
      setMeaning(current => current || entry.senses[0]?.definition || '');
      setExamples(current => current || entry.examples.slice(0, 3).join('\n'));
      setMessage('Available dictionary meaning and examples were added. Review them before saving.');
    } else setMessage(result.message || 'No dictionary entry was found. You can complete the form manually.');
    setAssist(false);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!phrase.trim() || !meaning.trim()) return;
    const before = items.length;
    onAdd({ phrase: phrase.trim(), meaning: meaning.trim(), telugu: telugu.trim(), examples: examples.split('\n').map(value => value.trim()).filter(Boolean) });
    if (items.length === before && items.some(item => item.phrase.toLowerCase() === phrase.trim().toLowerCase())) setMessage(`“${phrase.trim()}” is already in this section.`);
    else { setMessage(`${label} saved.`); setPhrase(''); setMeaning(''); setTelugu(''); setExamples(''); }
  }

  return <div className="page-stack learning-section-page">
    <section className="learning-hero glass-card"><div><span className="section-label">PHRASE LEARNING</span><h2>Keep useful {label.toLowerCase()} close.</h2><p>Build a personal list with a clear meaning, Telugu translation, and examples you can reuse.</p></div><BookOpen size={42}/></section>
    <section className="panel glass-card"><div className="panel-heading"><div><span className="section-label">ADD TO YOUR COLLECTION</span><h3>New {label.toLowerCase()}</h3></div></div>
      <form className="learning-form-grid" onSubmit={submit}>
        <label className="wide">{label}<input value={phrase} onChange={event => setPhrase(event.target.value)} placeholder={isIdiom ? 'e.g. break the ice' : 'e.g. look into'} required /></label>
        <div className="wide learning-form-assist"><button type="button" className="btn-secondary" onClick={() => void dictionaryAssist()} disabled={!phrase.trim() || assist}><Search size={15}/>{assist ? 'Looking up…' : 'Suggest meaning and examples from dictionary'}</button><span>Review all suggestions before saving.</span></div>
        <label className="wide">Meaning<textarea value={meaning} onChange={event => setMeaning(event.target.value)} rows={3} required placeholder="Explain the phrase clearly"/></label>
        <label className="wide">Telugu meaning<input value={telugu} onChange={event => setTelugu(event.target.value)} placeholder="తెలుగు అర్థం"/></label>
        <label className="wide">Real-life examples (one per line)<textarea value={examples} onChange={event => setExamples(event.target.value)} rows={3} placeholder="Add sentences that demonstrate natural usage"/></label>
        <div className="wide learning-form-actions"><button type="submit" className="btn-primary" disabled={!phrase.trim() || !meaning.trim()}><Plus size={15}/> Save {label.toLowerCase()}</button></div>
      </form>
      {message && <p className="learning-status" role="status">{message}</p>}
    </section>
    <section className="panel glass-card"><div className="panel-heading"><div><span className="section-label">YOUR COLLECTION</span><h3>Saved {label.toLowerCase()}s</h3></div><span className="soft-tag">{items.length} saved</span></div>
      {items.length ? <div className="phrase-learning-list">{items.map(item => <article key={item.id}><div><h4>{item.phrase}</h4><p>{item.meaning}</p><p className="phrase-telugu">{item.telugu || 'Telugu meaning not provided yet'}</p>{item.examples.map((example, index) => <blockquote key={`${item.id}-${index}`}>“{example}”</blockquote>)}</div><button className="icon-button" aria-label={`Remove ${item.phrase}`} onClick={() => onRemove(item.id)}><Trash2 size={15}/></button></article>)}</div> : <p className="muted-paragraph">No {label.toLowerCase()} have been added yet.</p>}
    </section>
  </div>;
}

function ArrangementSectionPage({ section, onActivity }: { section: 'sentence-arrangement' | 'paragraph-arrangement'; onActivity: (points?: number) => void }) {
  const category = section === 'sentence-arrangement' ? 'Sentence arrangement' : 'Paragraph arrangement';
  const questions = useMemo(() => dailyActivityBank.filter(item => item.type === category), [category]);
  const key = `lexiflow-learning-arrangement-${section}-v1`;
  const [answers, setAnswers] = useState<Record<string, number>>(() => readPracticeState(key).answers);
  const [checked, setChecked] = useState<string[]>(() => readPracticeState(key).checked);
  useEffect(() => { try { localStorage.setItem(key, JSON.stringify({ answers, checked })); } catch { /* the UI remains usable for this visit */ } }, [answers, checked, key]);
  const completed = checked.length;

  return <div className="page-stack learning-section-page">
    <section className="learning-hero glass-card"><div><span className="section-label">DEDICATED PRACTICE</span><h2>{category}.</h2><p>{section === 'sentence-arrangement' ? 'Choose the word order that forms a natural, grammatical sentence.' : 'Choose the sequence that presents the ideas in a clear and logical order.'}</p></div><div className="arrangement-progress"><strong>{completed}/{questions.length}</strong><span>checked</span></div></section>
    {questions.map((question, index) => <article className="panel glass-card arrangement-question" key={question.id}>
      <div className="panel-heading"><div><span className="section-label">QUESTION {index + 1} OF {questions.length}</span><h3>{question.title}</h3></div>{checked.includes(question.id) && <span className="soft-tag"><Check size={13}/> Checked</span>}</div>
      <p>{question.prompt}</p>
      <div className="arrangement-options">{question.options.map((option, optionIndex) => <button key={`${question.id}-${optionIndex}`} type="button" disabled={checked.includes(question.id)} className={`${answers[question.id] === optionIndex ? 'chosen' : ''} ${checked.includes(question.id) && question.answer === optionIndex ? 'correct' : ''} ${checked.includes(question.id) && answers[question.id] === optionIndex && optionIndex !== question.answer ? 'incorrect' : ''}`} onClick={() => setAnswers(previous => ({ ...previous, [question.id]: optionIndex }))}><span>{String.fromCharCode(65 + optionIndex)}</span>{option}</button>)}</div>
      {checked.includes(question.id) && <p className="daily-explanation">{answers[question.id] === question.answer ? 'Correct. ' : `Correct answer: ${question.options[question.answer]}. `}{question.explanation}</p>}
      <button className="btn-secondary" type="button" disabled={answers[question.id] === undefined || checked.includes(question.id)} onClick={() => { setChecked(previous => [...previous, question.id]); if (answers[question.id] === question.answer) onActivity(2); }}>Check answer</button>
    </article>)}
    <div className="learning-form-actions"><button className="btn-quiet" type="button" onClick={() => { setAnswers({}); setChecked([]); }}>Reset this section's practice</button></div>
  </div>;
}

function readPracticeState(key: string): { answers: Record<string, number>; checked: string[] } {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) || 'null');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { answers: {}, checked: [] };
    const record = parsed as Record<string, unknown>;
    const rawAnswers = record.answers && typeof record.answers === 'object' && !Array.isArray(record.answers) ? record.answers as Record<string, unknown> : {};
    return {
      answers: Object.fromEntries(Object.entries(rawAnswers).filter(([, value]) => typeof value === 'number' && Number.isInteger(value))) as Record<string, number>,
      checked: Array.isArray(record.checked) ? record.checked.filter((value): value is string => typeof value === 'string') : [],
    };
  } catch { return { answers: {}, checked: [] }; }
}

export function DailyGreekWordsPage() {
  const [daily, setDaily] = useState<ReturnType<typeof dailyGreekWordAt>>(null);
  const [clock, setClock] = useState(Date.now());
  useEffect(() => {
    const refresh = () => { setClock(Date.now()); setDaily(dailyGreekWordAt(Date.now())); };
    refresh();
    const interval = window.setInterval(refresh, 60_000);
    document.addEventListener('visibilitychange', refresh);
    return () => { window.clearInterval(interval); document.removeEventListener('visibilitychange', refresh); };
  }, []);
  const remaining = daily ? Math.max(0, GREEK_REFRESH_MS - (clock - daily.record.refreshedAt)) : 0;
  const remainingHours = Math.floor(remaining / 3_600_000);
  const remainingMinutes = Math.floor((remaining % 3_600_000) / 60_000);
  const word = daily?.word as GreekWord | undefined;

  return <div className="page-stack learning-section-page">
    <section className="learning-hero greek-daily-hero glass-card"><div><span className="section-label">ONE WORD EVERY 24 HOURS</span><h2>Daily Greek Words.</h2><p>Explore English vocabulary built from Greek roots. The same word stays in place across refreshes until its 24-hour interval ends.</p></div><Clock3 size={42}/></section>
    {word ? <section className="greek-word-card glass-card"><div className="greek-word-meta"><span className="soft-tag">CURRENT WORD</span><span>Refreshes in {remainingHours}h {remainingMinutes}m</span></div><h2>{word.word}</h2><p className="greek-roots">{word.roots}</p><p>{word.meaning}</p><div className="greek-word-example"><span className="section-label">EXAMPLE</span><blockquote>“{word.example}”</blockquote></div><small>Last selected: {new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(daily!.record.refreshedAt))}</small></section> : <section className="panel glass-card"><p className="muted-paragraph">Daily Greek Words could not be saved because browser storage is unavailable.</p></section>}
  </div>;
}
