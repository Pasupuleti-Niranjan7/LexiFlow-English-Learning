// Writing Checker UI pieces: the highlighted draft, the quality panel, and the colour legend.
// Highlights are a visual layer behind a transparent textarea, so the text stays editable and
// the learner's own characters, spacing, and line breaks are never changed by the display.
import { useEffect, useRef } from 'react';
import type { SyntheticEvent } from 'react';
import type { WritingIssue } from '../lib/writingCheck';
import type { QualityLevel, WritingQuality } from '../lib/writingQuality';
import { QUALITY_DISCLAIMER } from '../lib/writingQuality';

const CLASS_BY_CATEGORY: Record<WritingIssue['category'], string> = {
  Grammar: 'wc-grammar',
  Spelling: 'wc-spelling',
  Punctuation: 'wc-punctuation',
  Capitalisation: 'wc-capitals',
  'Word choice': 'wc-word',
  'Sentence structure': 'wc-structure',
  Style: 'wc-style',
};

export function issueMarkClass(issue: WritingIssue): string {
  return issue.kind === 'style' ? 'wc-style' : CLASS_BY_CATEGORY[issue.category];
}

type Segment = { text: string; issue: WritingIssue | null; index: number };

/** Splits the draft into plain and flagged pieces. Issues must be sorted and non-overlapping. */
export function draftSegments(text: string, issues: readonly WritingIssue[]): Segment[] {
  const out: Segment[] = [];
  let position = 0;
  issues.forEach((issue, index) => {
    if (issue.end <= issue.start || issue.start < position || issue.end > text.length) return;
    if (issue.start > position) out.push({ text: text.slice(position, issue.start), issue: null, index: -1 });
    out.push({ text: text.slice(issue.start, issue.end), issue, index });
    position = issue.end;
  });
  if (position < text.length) out.push({ text: text.slice(position), issue: null, index: -1 });
  return out;
}

/**
 * The textarea stays the editing surface. A mirror of the same text sits behind it, with the
 * flagged spans marked. The mirror scrolls with the textarea and is never edited.
 */
export function HighlightedDraft({ text, setText, issues, activeIndex, navRequest, onPickIssue, rows = 9 }: {
  text: string;
  setText: (value: string) => void;
  issues: readonly WritingIssue[];
  activeIndex: number;
  /** Changes only on navigation, so typing never moves the view. */
  navRequest: number;
  onPickIssue: (index: number) => void;
  rows?: number;
}) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const mirrorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const textarea = textareaRef.current;
    const mirror = mirrorRef.current;
    if (!textarea || !mirror || activeIndex < 0) return;
    const mark = mirror.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`);
    if (!mark) return;
    const target = Math.max(0, mark.offsetTop - textarea.clientHeight / 3);
    textarea.scrollTop = target;
    mirror.scrollTop = target;
    // Only a navigation request moves the view; editing alone does not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navRequest]);

  const syncScroll = () => {
    if (mirrorRef.current && textareaRef.current) mirrorRef.current.scrollTop = textareaRef.current.scrollTop;
  };

  // Moving the caret into a flagged span selects that issue, so the draft and the list stay in step.
  const pickFromCaret = (event: SyntheticEvent<HTMLTextAreaElement>) => {
    const position = event.currentTarget.selectionStart;
    const index = issues.findIndex(issue => position >= issue.start && position <= issue.end);
    if (index >= 0 && index !== activeIndex) onPickIssue(index);
  };

  const segments = draftSegments(text, issues);
  return (
    <div className="writing-editor">
      <div className="writing-mirror" ref={mirrorRef} aria-hidden="true">
        {segments.map((segment, key) => segment.issue
          ? <mark key={key} data-index={segment.index} className={`wc-mark ${issueMarkClass(segment.issue)}${segment.index === activeIndex ? ' wc-active' : ''}`}>{segment.text}</mark>
          : <span key={key}>{segment.text}</span>)}
        <span>{text.endsWith('\n') ? '\n ' : ' '}</span>
      </div>
      <textarea
        ref={textareaRef}
        className="writing-textarea"
        aria-label="Your writing"
        value={text}
        rows={rows}
        placeholder="Start writing here... There is no perfect first draft."
        onChange={event => setText(event.target.value)}
        onScroll={syncScroll}
        onSelect={pickFromCaret}
      />
    </div>
  );
}

/** Colour and underline key. Each style also has a text label, so it does not depend on colour alone. */
export function WritingLegend() {
  const items: [string, string][] = [
    ['wc-spelling', 'Spelling'], ['wc-grammar', 'Grammar'], ['wc-word', 'Word choice'],
    ['wc-punctuation', 'Punctuation'], ['wc-capitals', 'Capitals'], ['wc-structure', 'Sentence structure'], ['wc-style', 'Optional style'],
  ];
  return (
    <div className="writing-legend" aria-label="Highlight key">
      {items.map(([cls, label]) => (
        <span key={cls} className="writing-legend-item"><mark className={`wc-mark ${cls}`}>Aa</mark> {label}</span>
      ))}
    </div>
  );
}

const QUALITY_LABEL: Record<QualityLevel, string> = {
  strong: 'Looks strong',
  fair: 'Could improve',
  'needs-work': 'Needs work',
  'not-enough-text': 'Not enough text',
};

export function WritingQualityPanel({ quality }: { quality: WritingQuality }) {
  return (
    <section className="writing-quality" aria-labelledby="writing-quality-title">
      <div className="writing-issue-head">
        <strong id="writing-quality-title">Writing quality (approximate)</strong>
        <span className="writing-confidence">{quality.words} words · {quality.sentences} sentences · {quality.paragraphs} paragraph{quality.paragraphs === 1 ? '' : 's'}</span>
      </div>
      <p className="feedback-disclaimer">{QUALITY_DISCLAIMER}</p>
      <div className="writing-quality-grid">
        {quality.items.map(item => (
          <div key={item.area} className={`writing-quality-item level-${item.level}`}>
            <div className="writing-issue-head">
              <strong>{item.title}</strong>
              <span className="writing-confidence">{QUALITY_LABEL[item.level]}</span>
            </div>
            <p>{item.finding}</p>
            <p className="writing-concept">{item.why}</p>
            <p className="writing-example">{item.suggestion}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
