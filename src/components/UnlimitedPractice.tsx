// Unlimited Practice panel: setup, answering one question at a time, and the results screen.
// The correct answer is not shown until the learner checks their choice. Every state change
// is saved immediately, so a reload restores the same question with the same option order.

import { useMemo, useState } from 'react';
import { ArrowRight, Check, CircleAlert, RotateCcw, X } from 'lucide-react';
import {
  PRACTICE_CATEGORIES,
  PRACTICE_DIFFICULTIES,
  PRACTICE_LENGTHS,
  type PracticeCategory,
  type PracticeDifficulty,
  type PracticeLength,
  type PracticeQuestion,
} from '../lib/practiceEngine';
import {
  advanceSession,
  archiveCompletedSession,
  availableCount,
  buildPool,
  completionRecord,
  currentOptions,
  discardSession,
  loadPracticeStore,
  recordAnswer,
  restoreSession,
  savePracticeStore,
  sessionQuestions,
  startPracticeSession,
  type PracticeCompletion,
  type PracticeSession,
  type PracticeStore,
} from '../lib/practiceSession';

const SAVE_WARNING = 'Your practice progress could not be saved in this browser, so it will be kept only for this visit.';

function initialStore(): { store: PracticeStore; problem: string | null } {
  const pool = buildPool();
  const loaded = loadPracticeStore();
  const restored = restoreSession(loaded, pool);
  if (restored.problem) {
    const cleaned = discardSession(loaded);
    savePracticeStore(cleaned);
    return { store: cleaned, problem: restored.problem };
  }
  return { store: loaded, problem: null };
}

export function UnlimitedPractice({ onComplete }: { onComplete: (completion: PracticeCompletion) => void }) {
  const pool = useMemo(() => buildPool(), []);
  const [initial] = useState(initialStore);
  const [store, setStore] = useState<PracticeStore>(initial.store);
  const [notice, setNotice] = useState<string | null>(initial.problem);
  const [browsing, setBrowsing] = useState(false);
  const [choice, setChoice] = useState<number | null>(null);
  const [category, setCategory] = useState<PracticeCategory>('Grammar');
  const [difficulty, setDifficulty] = useState<PracticeDifficulty>('Beginner');
  const [length, setLength] = useState<PracticeLength>(5);

  const session = store.session;
  const showSession = !!session && !session.completed && !browsing;
  const showResults = !!session && session.completed && !browsing;

  function persist(next: PracticeStore) {
    setStore(next);
    const saved = savePracticeStore(next);
    setNotice(saved ? null : SAVE_WARNING);
  }

  function start() {
    if (session && !session.completed && !window.confirm('Start a new session? Your unfinished session will be discarded.')) return;
    const result = startPracticeSession(store, pool, { category, difficulty, length });
    if (!result.ok) return;
    setChoice(null);
    setBrowsing(false);
    persist(result.store);
  }

  function discard() {
    if (!window.confirm('Discard this practice session? Its answers will not be counted.')) return;
    setChoice(null);
    setBrowsing(false);
    persist(discardSession(store));
  }

  function check() {
    if (!session || choice === null || session.answers[session.current] !== null) return;
    persist(recordAnswer(store, choice));
  }

  function next() {
    if (!session || session.answers[session.current] === null) return;
    const isLast = session.current + 1 >= session.items.length;
    const advanced = advanceSession(store);
    setChoice(null);
    if (isLast && advanced.session?.completed) {
      // One timestamp links the saved answer record to its quiz history entry.
      const completedAt = new Date().toISOString();
      persist(archiveCompletedSession(advanced, pool, completedAt));
      onComplete(completionRecord(advanced.session, pool, completedAt));
      return;
    }
    persist(advanced);
  }

  function practiceAgain() {
    setChoice(null);
    setBrowsing(false);
    persist(discardSession(store));
  }

  return (
    <section className="unlimited-practice glass-card" aria-labelledby="unlimited-heading">
      <div className="panel-heading">
        <div>
          <span className="section-label">UNLIMITED PRACTICE · 8 TOPICS · 3 LEVELS</span>
          <h3 id="unlimited-heading">Practise any topic, any time</h3>
        </div>
        {session && !session.completed && !showSession && <span className="soft-tag">Session paused</span>}
      </div>

      {notice && <p className="unlimited-notice" role="status"><CircleAlert size={15} /> {notice}</p>}

      {showSession && session && <SessionView session={session} pool={pool} choice={choice} setChoice={setChoice} onCheck={check} onNext={next} onPause={() => setBrowsing(true)} onDiscard={discard} />}

      {showResults && session && <ResultsView session={session} pool={pool} onPracticeAgain={practiceAgain} onChangeSettings={() => setBrowsing(true)} />}

      {!showSession && !showResults && (
        <SetupView
          category={category}
          setCategory={setCategory}
          difficulty={difficulty}
          setDifficulty={setDifficulty}
          length={length}
          setLength={setLength}
          available={availableCount(pool, category, difficulty)}
          resumable={!!session && !session.completed}
          onStart={start}
          onResume={() => setBrowsing(false)}
        />
      )}
    </section>
  );
}

function SetupView(props: {
  category: PracticeCategory;
  setCategory: (value: PracticeCategory) => void;
  difficulty: PracticeDifficulty;
  setDifficulty: (value: PracticeDifficulty) => void;
  length: PracticeLength;
  setLength: (value: PracticeLength) => void;
  available: number;
  resumable: boolean;
  onStart: () => void;
  onResume: () => void;
}) {
  const { category, setCategory, difficulty, setDifficulty, length, setLength, available, resumable, onStart, onResume } = props;
  const shortfall = available > 0 && available < length;
  return (
    <div className="unlimited-setup">
      {resumable && (
        <div className="unlimited-resume">
          <span>You have an unfinished practice session.</span>
          <button className="btn-secondary" onClick={onResume}>Resume session</button>
        </div>
      )}

      <div className="unlimited-field">
        <span className="section-label" id="practice-category-label">TOPIC</span>
        <div className="unlimited-chip-grid" role="group" aria-labelledby="practice-category-label">
          {PRACTICE_CATEGORIES.map(item => (
            <button key={item} className={`unlimited-chip ${category === item ? 'active' : ''}`} aria-pressed={category === item} onClick={() => setCategory(item)}>{item}</button>
          ))}
        </div>
      </div>

      <div className="unlimited-field">
        <span className="section-label" id="practice-level-label">LEVEL</span>
        <div className="unlimited-segment" role="group" aria-labelledby="practice-level-label">
          {PRACTICE_DIFFICULTIES.map(item => (
            <button key={item} className={difficulty === item ? 'active' : ''} aria-pressed={difficulty === item} onClick={() => setDifficulty(item)}>{item}</button>
          ))}
        </div>
      </div>

      <div className="unlimited-field">
        <span className="section-label" id="practice-length-label">QUESTIONS</span>
        <div className="unlimited-segment" role="group" aria-labelledby="practice-length-label">
          {PRACTICE_LENGTHS.map(item => (
            <button key={item} className={length === item ? 'active' : ''} aria-pressed={length === item} onClick={() => setLength(item)}>{item}</button>
          ))}
        </div>
      </div>

      <p className="muted-paragraph" aria-live="polite">
        {available === 0
          ? `No ${difficulty.toLowerCase()} questions in ${category.toLowerCase()} yet. Choose another level or topic.`
          : shortfall
            ? `Only ${available} ${difficulty.toLowerCase()} questions are available here, so this session will have ${available}.`
            : `${available} ${difficulty.toLowerCase()} questions available. Questions you have not seen recently come first.`}
      </p>

      <div className="unlimited-actions">
        <button className="btn-primary" disabled={available === 0} onClick={onStart}>Start practice <ArrowRight size={16} /></button>
      </div>
    </div>
  );
}

function SessionView(props: {
  session: PracticeSession;
  pool: PracticeQuestion[];
  choice: number | null;
  setChoice: (value: number) => void;
  onCheck: () => void;
  onNext: () => void;
  onPause: () => void;
  onDiscard: () => void;
}) {
  const { session, pool, choice, setChoice, onCheck, onNext, onPause, onDiscard } = props;
  const entries = sessionQuestions(session, pool);
  const entry = entries[session.current];
  const options = currentOptions(session, pool);
  const chosen = session.answers[session.current];
  const checked = chosen !== null;
  const answeredCount = session.answers.filter(answer => answer !== null).length;
  const isLast = session.current + 1 >= session.items.length;
  const question = entry.question;
  const selected = checked ? chosen : choice;
  const right = checked && chosen === question.answer;

  return (
    <div className="unlimited-session">
      <div className="quiz-topline">
        <button className="back-link" onClick={onPause}>Pause and change settings</button>
        <span className="soft-tag">{session.category} · {session.difficulty}</span>
        <span className="quiz-counter" aria-live="polite">Question {session.current + 1} <i>/</i> {session.items.length}</span>
      </div>
      <div
        className="quiz-progress"
        role="progressbar"
        aria-label="Session progress"
        aria-valuemin={0}
        aria-valuemax={session.items.length}
        aria-valuenow={answeredCount}
        aria-valuetext={`${answeredCount} of ${session.items.length} answered`}
      >
        <span style={{ width: `${(answeredCount / session.items.length) * 100}%` }} />
      </div>

      <div className="quiz-card glass-card">
        <div className="quiz-meta">
          <span className="section-label">{question.topic.toUpperCase()}</span>
          <span>{question.source === 'generated' ? 'Generated variation' : 'Curated question'}</span>
        </div>
        {question.passage && <div className="unlimited-passage" aria-label="Passage">{question.passage}</div>}
        <div className="quiz-question">
          <span className="question-number">{String(session.current + 1).padStart(2, '0')}</span>
          <h2 id="practice-prompt">{question.prompt}</h2>
        </div>

        <div className="quiz-options" role="group" aria-labelledby="practice-prompt">
          {options.map((option, position) => {
            const isChosen = selected === option.index;
            const isAnswer = option.index === question.answer;
            const cls = [
              'quiz-option',
              isChosen && !checked ? 'chosen' : '',
              checked && isAnswer ? 'correct' : '',
              checked && isChosen && !isAnswer ? 'incorrect' : '',
            ].join(' ').trim();
            const status = checked
              ? (isAnswer ? ' (correct answer)' : isChosen ? ' (your answer)' : '')
              : '';
            return (
              <button
                key={`${question.id}-${option.index}`}
                className={cls}
                disabled={checked}
                aria-pressed={isChosen}
                onClick={() => setChoice(option.index)}
              >
                <span className="option-letter">{String.fromCharCode(65 + position)}</span>
                <span>{option.text}<span className="visually-hidden">{status}</span></span>
                {checked && isAnswer && <Check size={17} aria-hidden="true" />}
                {checked && isChosen && !isAnswer && <X size={17} aria-hidden="true" />}
              </button>
            );
          })}
        </div>

        {checked && (
          <div className={`answer-explanation ${right ? 'right' : 'wrong'}`} aria-live="polite">
            <div>{right ? <Check size={18} /> : <CircleAlert size={18} />}<strong>{right ? 'Correct.' : 'Not quite.'}</strong></div>
            <p>{question.explanation}</p>
            {question.example && <p className="unlimited-example">Example: {question.example}</p>}
          </div>
        )}

        <div className="quiz-bottom">
          <span>{!checked ? (choice === null ? 'Select one option to continue.' : 'Ready to check your answer?') : 'Answer recorded.'}</span>
          {!checked ? (
            <button className="btn-primary" disabled={choice === null} onClick={onCheck}>Check answer <ArrowRight size={16} /></button>
          ) : (
            <button className="btn-primary" onClick={onNext}>{isLast ? 'See results' : 'Next question'} <ArrowRight size={16} /></button>
          )}
        </div>
      </div>

      <div className="unlimited-actions">
        <button className="text-link" onClick={onDiscard}>Discard session</button>
      </div>
    </div>
  );
}

function ResultsView(props: { session: PracticeSession; pool: PracticeQuestion[]; onPracticeAgain: () => void; onChangeSettings: () => void }) {
  const { session, pool, onPracticeAgain, onChangeSettings } = props;
  const entries = sessionQuestions(session, pool);
  const correct = entries.filter(entry => entry.chosen === entry.question.answer).length;
  const total = entries.length;
  const incorrect = total - correct;
  const accuracy = total === 0 ? 0 : Math.round((correct / total) * 100);
  const message = accuracy >= 80 ? 'Excellent focus.' : accuracy >= 60 ? 'Good progress.' : 'Keep going, and read each explanation.';

  return (
    <div className="unlimited-results">
      <div className="result-card glass-card">
        <div className="section-label">SESSION COMPLETE · {session.category.toUpperCase()} · {session.difficulty.toUpperCase()}</div>
        <div className="result-score"><strong>{accuracy}%</strong><span>{correct} correct out of {total}</span></div>
        <h2>{message}</h2>
        {session.shortfall > 0 && <p className="muted-paragraph">This topic and level had fewer questions than you asked for, so the session was shorter.</p>}
        <div className="result-stats">
          <div><Check size={19} aria-hidden="true" /><b>{correct}</b><small>Correct</small></div>
          <div><X size={19} aria-hidden="true" /><b>{incorrect}</b><small>Incorrect</small></div>
          <div><b>{accuracy}%</b><small>Accuracy</small></div>
        </div>
        <p className="muted-paragraph">This session has been added to your progress history, where you can review each answer.</p>
        <div className="result-actions">
          <button className="btn-primary" onClick={onPracticeAgain}>Practise again <RotateCcw size={16} /></button>
          <button className="btn-secondary" onClick={onChangeSettings}>Change settings</button>
        </div>
      </div>

      <div className="answer-review glass-card">
        <h3>Review your answers</h3>
        {entries.map((entry, index) => {
          const isRight = entry.chosen === entry.question.answer;
          return (
            <div className="answer-review-row" key={`${entry.question.id}-${index}`}>
              <span className={isRight ? 'answer-good' : 'answer-bad'}>{isRight ? <Check size={14} /> : <X size={14} />}</span>
              <div>
                <strong>{index + 1}. {entry.question.prompt}</strong>
                <p>Your answer: {entry.chosen === null ? 'Not answered' : entry.question.options[entry.chosen]}</p>
                {!isRight && <small>Correct answer: {entry.question.options[entry.question.answer]}</small>}
                <small>{entry.question.explanation}</small>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
