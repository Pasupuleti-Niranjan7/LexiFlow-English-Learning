// Practice History panel on the Progress page. Lists completed practice sessions with their
// score and details, and opens a session's saved answers for review. Sessions finished before
// answer detail was saved show their summary only, and the screen says so.

import { useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Minus, X } from 'lucide-react';
import type { AppState } from '../lib/storage';
import { loadPracticeStore, type PracticeReview, type PracticeReviewItem } from '../lib/practiceSession';
import { answerNoun, chosenText, historyRow, itemStatus, reviewCounts, formatDateParts, type HistoryRow, type ReviewStatus } from '../lib/practiceHistory';

const STATUS_LABEL: Record<ReviewStatus, string> = { correct: 'Correct', incorrect: 'Incorrect', unanswered: 'Not answered' };

export function PracticeHistory({ history, onPractice }: { history: AppState['quizHistory']; onPractice: () => void }) {
  // Saved reviews are read once per visit to this page; they change only when a session finishes.
  const [reviews] = useState<PracticeReview[]>(() => loadPracticeStore().reviews);
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const rows = useMemo(() => history.map((entry, index) => historyRow(entry, index, reviews)), [history, reviews]);
  const open = openIndex === null ? null : rows[openIndex] ?? null;

  if (open?.review) {
    return (
      <section className="panel glass-card ph-panel ph-reviewing" aria-labelledby="ph-review-heading">
        <ReviewScreen row={open} review={open.review} onBack={() => setOpenIndex(null)} />
      </section>
    );
  }

  return (
    <section className="panel glass-card ph-panel" aria-labelledby="ph-heading">
      <div className="panel-heading">
        <div>
          <div className="section-label">PRACTICE HISTORY</div>
          <h3 id="ph-heading">Completed sessions</h3>
        </div>
        {rows.length > 0 && <span className="soft-tag">{rows.length} {rows.length === 1 ? 'session' : 'sessions'}</span>}
      </div>

      {rows.length === 0 ? (
        <div className="ph-empty">
          <strong>No completed practice sessions yet</strong>
          <p>Finish a practice session and its results, with every answer, will appear here.</p>
          <button className="btn-secondary" onClick={onPractice}>Start a practice session <ArrowRight size={14} /></button>
        </div>
      ) : (
        <>
          <ul className="ph-list" aria-label="Completed practice sessions">
            {rows.map(row => (
              <li key={row.index} className="ph-row">
                <HistoryRowContent row={row} onOpen={row.review ? () => setOpenIndex(row.index) : null} />
              </li>
            ))}
          </ul>
          <p className="ph-footnote">
            Unfinished sessions are not listed. Sessions finished before answer review was added show their score only.
          </p>
        </>
      )}
    </section>
  );
}

function HistoryRowContent({ row, onOpen }: { row: HistoryRow; onOpen: (() => void) | null }) {
  const body = (
    <>
      <span className="ph-row-main">
        <strong>{row.title}</strong>
        <small>{row.dateLabel}{row.timeLabel ? ` · ${row.timeLabel}` : ''} · Completed</small>
      </span>
      <span className="ph-row-stats" aria-label={`${row.correct} correct, ${row.incorrect} incorrect${row.unanswered ? `, ${row.unanswered} not answered` : ''}, ${row.total} questions`}>
        <span className="ph-stat ph-correct"><Check size={12} aria-hidden="true" />{row.correct}</span>
        <span className="ph-stat ph-incorrect"><X size={12} aria-hidden="true" />{row.incorrect}</span>
        {row.unanswered > 0 && <span className="ph-stat ph-unanswered"><Minus size={12} aria-hidden="true" />{row.unanswered}</span>}
        <span className="ph-total">of {row.total}</span>
      </span>
      <b className="ph-accuracy">{row.accuracy}%</b>
    </>
  );
  if (!onOpen) {
    return (
      <div className="ph-row-body ph-row-static">
        {body}
        <small className="ph-no-detail">Score only</small>
      </div>
    );
  }
  return (
    <button className="ph-row-body" onClick={onOpen} aria-label={`Review ${row.title}, ${row.dateLabel}, ${row.accuracy}% accuracy`}>
      {body}
      <span className="ph-review-link">Review <ArrowRight size={13} aria-hidden="true" /></span>
    </button>
  );
}

export function ReviewScreen({ row, review, onBack }: { row: HistoryRow; review: PracticeReview; onBack: () => void }) {
  const counts = reviewCounts(review);
  const { date, time } = formatDateParts(review.completedAt);
  const statuses = review.items.map(itemStatus);

  function jumpTo(index: number) {
    document.getElementById(`ph-q-${index}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  return (
    <div className="ph-review">
      <button className="back-link ph-back" onClick={onBack}><ArrowLeft size={14} aria-hidden="true" /> Back to practice history</button>

      <div className="ph-review-head">
        <div>
          <div className="section-label">REVIEW · COMPLETED</div>
          <h3 id="ph-review-heading">{row.title}</h3>
          <small>{date}{time ? ` · ${time}` : ''}{review.shortfall > 0 ? ` · ${review.shortfall} fewer questions than requested` : ''}</small>
        </div>
        <div className="ph-review-score"><strong>{counts.accuracy}%</strong><span>accuracy</span></div>
      </div>

      <div className="ph-summary" role="list" aria-label="Session summary">
        <span role="listitem" className="ph-stat ph-correct"><Check size={12} aria-hidden="true" />{counts.correct} correct</span>
        <span role="listitem" className="ph-stat ph-incorrect"><X size={12} aria-hidden="true" />{counts.incorrect} incorrect</span>
        {counts.unanswered > 0 && <span role="listitem" className="ph-stat ph-unanswered"><Minus size={12} aria-hidden="true" />{counts.unanswered} not answered</span>}
        <span role="listitem" className="ph-total">{counts.total} questions</span>
      </div>

      <nav className="ph-index" aria-label="Jump to question">
        {statuses.map((status, index) => (
          <button key={index} className={`ph-dot ph-dot-${status}`} onClick={() => jumpTo(index)} aria-label={`Question ${index + 1}: ${STATUS_LABEL[status]}`} title={`Question ${index + 1}: ${STATUS_LABEL[status]}`}>
            {index + 1}
          </button>
        ))}
      </nav>

      <ol className="ph-items">
        {review.items.map((item, index) => (
          <li key={`${item.questionId}-${index}`} id={`ph-q-${index}`} className={`ph-item ph-item-${statuses[index]}`}>
            <ReviewItem item={item} number={index + 1} />
          </li>
        ))}
      </ol>
    </div>
  );
}

function ReviewItem({ item, number }: { item: PracticeReviewItem; number: number }) {
  const status = itemStatus(item);
  const noun = answerNoun(item);
  const chosen = chosenText(item);
  const correctText = item.options[item.answer];
  const passageLabel = item.format === 'ordering' ? 'Sentences' : 'Passage';
  return (
    <>
      <div className="ph-item-head">
        <span className={`ph-badge ph-badge-${status}`}>
          {status === 'correct' ? <Check size={12} aria-hidden="true" /> : status === 'incorrect' ? <X size={12} aria-hidden="true" /> : <Minus size={12} aria-hidden="true" />}
          {STATUS_LABEL[status]}
        </span>
        <span className="ph-item-topic">{number}. {item.topic}</span>
      </div>
      {item.passage && (
        <div className="ph-passage">
          <span className="section-label">{passageLabel.toUpperCase()}</span>
          <p>{item.passage}</p>
        </div>
      )}
      <h4 className="ph-prompt">{item.prompt}</h4>
      <dl className="ph-answers">
        <div>
          <dt>Your {noun}</dt>
          <dd className={status === 'incorrect' ? 'ph-text-incorrect' : status === 'correct' ? 'ph-text-correct' : 'ph-text-muted'}>{chosen ?? 'Not answered'}</dd>
        </div>
        <div>
          <dt>Correct {noun}</dt>
          <dd className="ph-text-correct">{correctText}</dd>
        </div>
      </dl>
      <p className="ph-explain"><strong>Why:</strong> {item.explanation}</p>
      {item.example && <p className="ph-explain"><strong>Example:</strong> {item.example}</p>}
    </>
  );
}
