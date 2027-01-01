// Approximate writing-quality heuristics. They describe the text, they do not grade it.
// Short samples get "not enough text" for statistics that need a reasonable length.
import type { WritingIssue } from './writingCheck';

export type QualityArea =
  | 'clarity' | 'readability' | 'sentence-variety' | 'vocabulary' | 'repetition'
  | 'conciseness' | 'sentence-construction' | 'paragraphs';
export type QualityLevel = 'strong' | 'fair' | 'needs-work' | 'not-enough-text';
export type QualityItem = {
  area: QualityArea;
  title: string;
  level: QualityLevel;
  finding: string;
  why: string;
  suggestion: string;
};
export type WritingQuality = {
  words: number;
  sentences: number;
  paragraphs: number;
  readingEase: number | null;
  items: QualityItem[];
};

export const QUALITY_DISCLAIMER =
  'These are approximate local heuristics, not a score or a grade. They measure patterns such as length and repetition; they cannot judge meaning, tone, or your intent. Treat them as prompts to reread, and ignore any point that does not fit your purpose.';

/** Below this many words the statistics are not reliable, so they are not reported. */
export const MIN_WORDS_FOR_STATS = 60;
const LONG_SENTENCE_WORDS = 35;

const STOP_WORDS = new Set(('the and for are but not you all any can had her was one our out has his how its let may new now old see two way who did get him she use man too yes with that this from they have were will your what when make like time just know take into year your them some than then there their would about which could other these those being been also more most only very such much many make made here where while because before after again over under each both such').split(' '));

const TRANSITIONS = /\b(however|therefore|moreover|furthermore|finally|first|firstly|second|secondly|next|then|also|in addition|as a result|for example|for instance|in conclusion|because|so|but|although|meanwhile|after that|later)\b/i;

function words(text: string): string[] {
  return text.match(/[A-Za-z][A-Za-z’']*/g) ?? [];
}

function sentencesOf(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+|\n+/)
    .map(part => part.trim())
    .filter(part => words(part).length > 0);
}

function paragraphsOf(text: string): string[] {
  return text.split(/\n\s*\n/).map(part => part.trim()).filter(part => part.length > 0);
}

function syllables(word: string): number {
  const w = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return 0;
  let count = (w.match(/[aeiouy]+/g) ?? []).length;
  if (w.endsWith('e') && !w.endsWith('le') && count > 1) count -= 1;
  return Math.max(1, count);
}

/** Flesch reading ease. Approximate: syllables are estimated from vowel groups. */
export function readingEase(text: string): number | null {
  const ws = words(text);
  const ss = sentencesOf(text);
  if (ws.length === 0 || ss.length === 0) return null;
  const syl = ws.reduce((sum, w) => sum + syllables(w), 0);
  return 206.835 - 1.015 * (ws.length / ss.length) - 84.6 * (syl / ws.length);
}

function contentWords(ws: string[]): string[] {
  return ws.map(w => w.toLowerCase().replace(/’/g, "'")).filter(w => w.length >= 4 && !STOP_WORDS.has(w));
}

function roundTo5(value: number): number {
  return Math.round(value / 5) * 5;
}

export function assessWritingQuality(text: string, issues: readonly WritingIssue[]): WritingQuality {
  const ws = words(text);
  const ss = sentencesOf(text);
  const ps = paragraphsOf(text);
  const enough = ws.length >= MIN_WORDS_FOR_STATS;
  const lengths = ss.map(s => words(s).length);
  const avg = lengths.length ? lengths.reduce((a, b) => a + b, 0) / lengths.length : 0;
  const tooShort = (title: string, area: QualityArea): QualityItem => ({
    area, title, level: 'not-enough-text',
    finding: `This needs about ${MIN_WORDS_FOR_STATS} words or more before it can be measured reliably. Your text has ${ws.length}.`,
    why: 'Short samples give unreliable results, so no measurement is shown.',
    suggestion: 'Keep writing. Longer drafts give a more useful picture.',
  });
  const items: QualityItem[] = [];

  // Clarity: average sentence length. Long sentences alone do not lower the level.
  if (!enough) items.push(tooShort('Clarity and sentence length', 'clarity'));
  else {
    const longCount = lengths.filter(n => n >= LONG_SENTENCE_WORDS).length;
    const level: QualityLevel = avg <= 20 ? 'strong' : avg <= 28 ? 'fair' : 'needs-work';
    items.push({
      area: 'clarity', title: 'Clarity and sentence length', level,
      finding: `The average sentence has about ${Math.round(avg)} words${longCount ? `, and ${longCount} sentence${longCount === 1 ? ' is' : 's are'} very long` : ''}.`,
      why: level === 'strong'
        ? 'Sentences of this length are usually easy to follow.'
        : 'When many ideas are packed into one sentence, readers can lose the main point.',
      suggestion: level === 'strong'
        ? 'Keep it up. Long sentences are fine when they are complete and easy to follow.'
        : 'Look for a place where a full stop or a linking word (and, but, so, because) would separate two ideas. A long sentence that reads clearly does not need changing.',
    });
  }

  // Readability: approximate Flesch reading ease, reported as bands.
  const ease = readingEase(text);
  if (!enough || ease === null || ss.length < 4) items.push(tooShort('Readability', 'readability'));
  else {
    const level: QualityLevel = ease >= 60 ? 'strong' : ease >= 40 ? 'fair' : 'needs-work';
    const band = ease >= 60 ? 'plain and easy to follow' : ease >= 40 ? 'moderately complex' : 'dense';
    items.push({
      area: 'readability', title: 'Readability', level,
      finding: `The text reads as ${band} (approximate reading ease about ${roundTo5(ease)}).`,
      why: 'Reading ease depends on sentence length and word length. Academic and technical writing is naturally denser.',
      suggestion: level === 'strong'
        ? 'The reading level suits a general audience.'
        : 'Where it suits your purpose, use shorter sentences or more common words for key points.',
    });
  }

  // Sentence variety: how much sentence lengths differ, and repeated sentence openings.
  if (!enough || ss.length < 4) items.push(tooShort('Sentence variety', 'sentence-variety'));
  else {
    const mean = avg;
    const sd = Math.sqrt(lengths.reduce((sum, n) => sum + (n - mean) ** 2, 0) / lengths.length);
    const variation = mean ? sd / mean : 0;
    const starts = new Map<string, number>();
    for (const sentence of ss) {
      const first = (words(sentence)[0] ?? '').toLowerCase();
      if (first) starts.set(first, (starts.get(first) ?? 0) + 1);
    }
    const [topStart, topCount] = [...starts.entries()].sort((a, b) => b[1] - a[1])[0] ?? ['', 0];
    const repeatedOpening = topCount >= 3 && topCount / ss.length >= 0.5;
    const level: QualityLevel = variation < 0.25 || repeatedOpening ? 'needs-work' : variation < 0.4 ? 'fair' : 'strong';
    items.push({
      area: 'sentence-variety', title: 'Sentence variety', level,
      finding: repeatedOpening
        ? `${topCount} of ${ss.length} sentences begin with “${topStart}”.`
        : variation < 0.25 ? 'Most sentences are about the same length.' : 'Sentence lengths vary well.',
      why: 'A mix of short and longer sentences keeps a text from sounding monotonous.',
      suggestion: level === 'strong'
        ? 'Keep mixing sentence lengths.'
        : 'Vary the openings (for example, start with a time, a reason, or a result) and add a short sentence for emphasis.',
    });
  }

  // Vocabulary: share of different content words. This measure falls as texts get longer.
  const content = contentWords(ws);
  if (!enough || content.length < 30) items.push(tooShort('Vocabulary range', 'vocabulary'));
  else {
    const ratio = new Set(content).size / content.length;
    const level: QualityLevel = ratio >= 0.6 ? 'strong' : ratio >= 0.45 ? 'fair' : 'needs-work';
    items.push({
      area: 'vocabulary', title: 'Vocabulary range', level,
      finding: level === 'strong' ? 'Your text uses a good range of content words.'
        : level === 'fair' ? 'Several content words are used more than once.'
          : 'Many content words are repeated across the text.',
      why: 'A wider range of words makes writing more precise. This measure drops naturally in longer texts, so it is only a rough guide.',
      suggestion: level === 'strong'
        ? 'Keep choosing precise words.'
        : 'Where a general word appears often, try a more specific one that fits the meaning.',
    });
  }

  // Repetition: content words that appear many times.
  if (!enough) items.push(tooShort('Repeated words', 'repetition'));
  else {
    const counts = new Map<string, number>();
    for (const w of content) counts.set(w, (counts.get(w) ?? 0) + 1);
    const repeated = [...counts.entries()].filter(([, n]) => n >= 4).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([w]) => `“${w}”`);
    const level: QualityLevel = repeated.length === 0 ? 'strong' : repeated.length < 3 ? 'fair' : 'needs-work';
    items.push({
      area: 'repetition', title: 'Repeated words', level,
      finding: repeated.length ? `Repeated often: ${repeated.join(', ')}.` : 'No content word is repeated many times.',
      why: 'Repeating a key word is sometimes useful. Too many repeats can make the text feel flat.',
      suggestion: repeated.length ? 'Where the meaning stays clear, replace some repeats with a synonym, a pronoun, or a shorter phrase.' : 'Nothing to change here.',
    });
  }

  // Conciseness: optional style suggestions from the checker.
  const wordy = issues.filter(issue => issue.kind === 'style').length;
  const conciseLevel: QualityLevel = wordy === 0 ? 'strong' : wordy < 3 ? 'fair' : 'needs-work';
  items.push({
    area: 'conciseness', title: 'Conciseness', level: conciseLevel,
    finding: wordy === 0 ? 'No wordy phrases were found.' : `${wordy} phrase${wordy === 1 ? ' could' : 's could'} be shorter (optional).`,
    why: 'Short phrases such as “in order to” can often be replaced without changing the meaning.',
    suggestion: wordy === 0 ? 'Nothing to change here.' : 'Apply the optional style suggestions that you agree with.',
  });

  // Sentence construction: count of grammar and sentence-structure items from the checker.
  const structural = issues.filter(issue => issue.kind === 'mistake' && (issue.category === 'Grammar' || issue.category === 'Sentence structure')).length;
  const constructLevel: QualityLevel = structural === 0 ? 'strong' : structural < 3 ? 'fair' : 'needs-work';
  items.push({
    area: 'sentence-construction', title: 'Sentence construction', level: constructLevel,
    finding: structural === 0 ? 'The checks found no grammar or sentence-structure items.'
      : `The checks found ${structural} grammar or sentence-structure item${structural === 1 ? '' : 's'} to review.`,
    why: 'These come from pattern checks, which catch common errors but not every problem.',
    suggestion: structural === 0 ? 'Nothing to change here.' : 'Work through the highlighted items in order. Lesson links are shown where a Grammar lesson covers the point.',
  });

  // Paragraph organisation.
  const linked = TRANSITIONS.test(text);
  let paraLevel: QualityLevel;
  let paraFinding: string;
  let paraSuggestion: string;
  if (ps.length <= 1) {
    if (ws.length >= 120) {
      paraLevel = 'needs-work';
      paraFinding = 'All of the text is in one paragraph.';
      paraSuggestion = 'Start a new paragraph each time the idea changes. A blank line between paragraphs makes the structure clear.';
    } else {
      paraLevel = 'strong';
      paraFinding = 'One paragraph is fine for a text this short.';
      paraSuggestion = 'Split it into paragraphs once you write longer pieces.';
    }
  } else {
    const thin = ps.filter(p => sentencesOf(p).length < 2).length;
    paraLevel = !linked ? 'fair' : thin > 0 ? 'fair' : 'strong';
    paraFinding = `${ps.length} paragraphs.${!linked ? ' No linking words connect the ideas.' : ''}${thin ? ` ${thin} paragraph${thin === 1 ? ' has' : 's have'} only one sentence.` : ''}`;
    paraSuggestion = !linked
      ? 'Begin a paragraph with a linking phrase such as “However”, “As a result”, or “Finally” to show how the ideas connect.'
      : thin ? 'Add a supporting sentence to single-sentence paragraphs, or join them with the paragraph before.' : 'The structure is clear.';
  }
  items.push({
    area: 'paragraphs', title: 'Paragraph organisation', level: paraLevel,
    finding: paraFinding,
    why: 'Paragraphs group related ideas, and linking words show how they relate.',
    suggestion: paraSuggestion,
  });

  // The number is reported only for samples long enough to measure, so short texts never show one.
  return { words: ws.length, sentences: ss.length, paragraphs: ps.length, readingEase: enough && ease !== null ? roundTo5(ease) : null, items };
}
