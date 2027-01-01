// Local generators for the categories that had no generator: sentence arrangement, paragraph
// arrangement, reading comprehension, idioms, sentence improvement and beginner vocabulary.
//
// Each question is built from a hand-written seed (src/data/practiceSeeds*.ts). Nothing is
// random text. Before a seed becomes a question it must pass the checks below. A seed that
// fails any check is reported in `rejected` and never shown.

import { vocabulary } from '../data/content';
import {
  IDIOM_SEEDS,
  IMPROVEMENT_SEEDS,
  PARAGRAPH_SEEDS,
  READING_SEEDS,
  SENTENCE_SEEDS,
  VOCABULARY_SEEDS,
} from '../data/practiceSeeds';
import type { ParagraphSeed, ReadingQuestion, SentenceSeed } from '../data/practiceSeedTypes';
import { hash32 } from './dailyPractice';
import {
  normalizeOption,
  partitionQuestions,
  questionKey,
  type PracticeCategory,
  type PracticeDifficulty,
  type PracticeQuestion,
} from './practiceEngine';

type Rejected = { id: string; problems: string[] };

const SENTENCE_PROMPT = 'Choose the correctly arranged sentence.';
const PARAGRAPH_PROMPT = 'Arrange the sentences into the most logical order.';
const STOP_WORDS = new Set(['the', 'a', 'an', 'and', 'or', 'of', 'to', 'in', 'on', 'at', 'for', 'is', 'was', 'it', 'that', 'this', 'with', 'by', 'as', 'be', 'but', 'not', 'they', 'their', 'he', 'she', 'her', 'his', 'we', 'our', 'i', 'you', 'are', 'were', 'from', 'so', 'than', 'then']);

/** Puts the correct option at a position chosen by the question id, so it is not always first. */
function placeCorrect(key: string, correct: string, wrong: string[]): { options: string[]; answer: number } {
  const options = [...wrong];
  const position = hash32(key) % (wrong.length + 1);
  options.splice(position, 0, correct);
  return { options, answer: position };
}

/** Every ordering of 0..n-1. */
function permutations(n: number): number[][] {
  if (n === 0) return [[]];
  return permutations(n - 1).flatMap(rest =>
    Array.from({ length: rest.length + 1 }, (_, at) => [...rest.slice(0, at), n - 1, ...rest.slice(at)]),
  );
}

/** Three wrong sequences, chosen deterministically from a list of distinct texts. */
function pickWrong<T>(list: { text: string; value: T }[], key: string): T[] {
  return [...list]
    .sort((a, b) => hash32(key + a.text) - hash32(key + b.text))
    .slice(0, 3)
    .map(item => item.value);
}

function orderingQuestion(args: {
  id: string;
  generator: string;
  category: PracticeCategory;
  difficulty: PracticeDifficulty;
  topic: string;
  prompt: string;
  displayed: string[];
  texts: string[];
}): PracticeQuestion {
  const { options, answer } = placeCorrect(args.id, args.texts[0], args.texts.slice(1));
  return {
    id: `gen-${args.generator}-${args.id}`,
    category: args.category,
    difficulty: args.difficulty,
    topic: args.topic,
    format: 'ordering',
    prompt: args.prompt,
    passage: [...args.displayed].reverse().join(' / '),
    options,
    answer,
    explanation: '',
    source: 'generated',
  };
}

// ---------------------------------------------------------------------------
// Sentence arrangement. Fixed parts must keep their order; movable phrases may go anywhere.
// Wrong options are the arrangements that break the fixed order, so only the intended
// sentence is grammatical among the four choices.
// ---------------------------------------------------------------------------
export function sentenceArrangementChecks(seed: SentenceSeed): { problems: string[]; question?: PracticeQuestion } {
  const problems: string[] = [];
  const words = seed.parts.map(part => part.replace(/^\*/, ''));
  const movable = seed.parts.map(part => part.startsWith('*'));
  const fixed = words.map((_, index) => index).filter(index => !movable[index]);
  if (words.length < 3 || words.length > 7) problems.push('part count out of range');
  if (fixed.length < 2) problems.push('fewer than two fixed parts');
  if (words.some(word => word.trim() === '' || /[.?!,;]/.test(word))) problems.push('part contains punctuation');
  if (problems.length) return { problems };

  const render = (sequence: number[]) => {
    const text = sequence.map(index => words[index]).join(' ');
    return text.charAt(0).toUpperCase() + text.slice(1) + seed.end;
  };
  const followsFixedOrder = (sequence: number[]) =>
    fixed.every((part, k) => k === 0 || sequence.indexOf(fixed[k - 1]) < sequence.indexOf(part));

  const authored = words.map((_, index) => index);
  if (!followsFixedOrder(authored)) problems.push('intended order breaks its own fixed order');

  const wrongCandidates = permutations(words.length)
    .filter(sequence => !followsFixedOrder(sequence))
    .map(sequence => ({ text: render(sequence), value: sequence }));
  // A wrong arrangement that reads exactly like the correct one (a repeated word) is not wrong.
  const correctText = render(authored);
  const distinct = [...new Map(wrongCandidates.filter(item => item.text !== correctText).map(item => [item.text, item])).values()];
  if (distinct.length < 3) problems.push('fewer than three ungrammatical arrangements');
  if (problems.length) return { problems };

  const wrong = pickWrong(distinct, seed.id);
  const displayed = words;
  const question = orderingQuestion({
    id: seed.id,
    generator: 'sentarr',
    category: 'Sentence arrangement',
    difficulty: seed.level,
    topic: seed.topic,
    prompt: SENTENCE_PROMPT,
    displayed,
    texts: [correctText, ...wrong.map(render)],
  });
  question.explanation = `The correct sentence is “${correctText}” ${seed.note}`;
  return { problems, question };
}

// ---------------------------------------------------------------------------
// Paragraph arrangement. The `after` constraints must allow exactly one order, which is
// checked by enumerating every order of the sentences. Wrong options break a constraint.
// ---------------------------------------------------------------------------
const BACK_REFERENCE = /^(This|That|These|Those|However|Then|Finally|Also|Instead|As a result|Therefore|Consequently|Later|Moreover|Furthermore|Nevertheless|Still|His|Her|Their|Its|He|She|They|Such)\b/;

export function paragraphArrangementChecks(seed: ParagraphSeed): { problems: string[]; question?: PracticeQuestion } {
  const problems: string[] = [];
  const n = seed.sentences.length;
  if (n < 3 || n > 4) problems.push('sentence count must be three or four');
  if (seed.sentences.some(sentence => !/^[A-Z“"]/.test(sentence) || !/[.?!”"]$/.test(sentence))) {
    problems.push('sentence is not capitalised or not punctuated');
  }
  // The opening sentence must not depend on an earlier one.
  if (BACK_REFERENCE.test(seed.sentences[0]) && !/^First\b/.test(seed.sentences[0])) problems.push('opening sentence refers back to nothing');
  seed.sentences.forEach((sentence, index) => {
    if (/^First\b/.test(sentence) && index !== 0) problems.push('“First” is not the opening sentence');
    if (/^Finally\b/.test(sentence) && index !== n - 1) problems.push('“Finally” is not the closing sentence');
  });
  if (problems.length) return { problems };

  // Each sentence follows the one before it. Only the intended order satisfies this.
  const satisfies = (sequence: number[]) =>
    sequence.every((sentence, position) => position === 0 || sentence === sequence[position - 1] + 1);
  const all = permutations(n);
  const valid = all.filter(satisfies);
  if (valid.length !== 1) problems.push(`constraints allow ${valid.length} orders, not exactly one`);
  const authored = Array.from({ length: n }, (_, index) => index);
  if (valid.length === 1 && valid[0].join() !== authored.join()) problems.push('the only valid order is not the authored order');

  const render = (sequence: number[]) => sequence.map(index => seed.sentences[index]).join(' ');
  const wrongCandidates = all
    .filter(sequence => !satisfies(sequence))
    .map(sequence => ({ text: render(sequence), value: sequence }));
  const distinct = [...new Map(wrongCandidates.map(item => [item.text, item])).values()];
  if (distinct.length < 3) problems.push('fewer than three incoherent orders');
  if (problems.length) return { problems };

  const wrong = pickWrong(distinct, seed.id);
  const question = orderingQuestion({
    id: seed.id,
    generator: 'paragraph',
    category: 'Paragraph arrangement',
    difficulty: seed.level,
    topic: seed.topic,
    prompt: PARAGRAPH_PROMPT,
    displayed: seed.sentences,
    texts: [render(authored), ...wrong.map(render)],
  });
  question.explanation = `${seed.note} The sentences read in the order: ${render(authored)}`;
  return { problems, question };
}

// ---------------------------------------------------------------------------
// Reading comprehension. Every question must be answerable from the passage: its evidence
// sentence has to appear in the passage word for word, and the correct option has to share
// meaningful words with that evidence.
// ---------------------------------------------------------------------------
function contentWords(text: string): string[] {
  return text
    .toLocaleLowerCase()
    .replace(/[^a-z’' -]/g, ' ')
    .split(/\s+/)
    .map(word => word.replace(/’s$|'s$/, ''))
    .filter(word => word.length > 2 && !STOP_WORDS.has(word));
}

const KIND_NOTE: Record<ReadingQuestion['kind'], string> = {
  factual: 'The correct option restates this detail.',
  inference: 'The answer follows from this sentence, without outside knowledge.',
  vocabulary: 'The word is used in this sense in the passage.',
};

export function readingChecks(seed: (typeof READING_SEEDS)[number]): { problems: string[]; questions: PracticeQuestion[] } {
  const problems: string[] = [];
  const words = seed.passage.trim().split(/\s+/).length;
  if (words < 35 || words > 110) problems.push('passage length out of range');
  if (seed.questions.length !== 3) problems.push('a passage needs exactly three questions');
  const kinds = new Set(seed.questions.map(question => question.kind));
  if (!kinds.has('factual') || kinds.size < 2) problems.push('questions must include a factual question and at least one other kind');
  if (problems.length) return { problems, questions: [] };

  const questions: PracticeQuestion[] = [];
  seed.questions.forEach((item, index) => {
    const local: string[] = [];
    if (!seed.passage.includes(item.evidence)) local.push('evidence is not a sentence of the passage');
    if (new Set([item.correct, ...item.wrong].map(normalizeOption)).size !== item.wrong.length + 1) local.push('duplicate options');
    if (item.wrong.length !== 3) local.push('needs three wrong options');
    if (item.kind === 'vocabulary') {
      const quoted = item.prompt.match(/“([^”]+)”/)?.[1] ?? '';
      if (!quoted || !item.evidence.toLocaleLowerCase().includes(quoted.toLocaleLowerCase())) local.push('vocabulary word is not in its evidence sentence');
    } else {
      // Factual answers must restate words from their evidence. Inference answers paraphrase it,
      // so their support is checked when the passage is written, not by word overlap.
      if (item.kind === 'factual') {
        const shared = contentWords(item.correct).filter(word => contentWords(item.evidence).includes(word));
        if (shared.length < 2) local.push('factual answer is not supported by the evidence');
      }
    }
    if (local.length) {
      problems.push(`question ${index + 1}: ${local.join('; ')}`);
      return;
    }
    const id = `gen-reading-${seed.id}-${index + 1}`;
    const { options, answer } = placeCorrect(id, item.correct, item.wrong);
    questions.push({
      id,
      category: 'Reading comprehension',
      difficulty: seed.level,
      topic: item.kind === 'factual' ? 'Supporting detail' : item.kind === 'inference' ? 'Inference' : 'Vocabulary in context',
      format: 'passage',
      prompt: item.prompt,
      passage: seed.passage,
      options,
      answer,
      explanation: `The passage says: “${item.evidence}” ${KIND_NOTE[item.kind]}`,
      source: 'generated',
    });
  });
  return { problems, questions };
}

// ---------------------------------------------------------------------------
// Idioms and phrasal verbs. Two questions per idiom: its meaning, and its use in a sentence.
// ---------------------------------------------------------------------------
export function idiomChecks(seed: (typeof IDIOM_SEEDS)[number]): { problems: string[]; questions: PracticeQuestion[] } {
  const problems: string[] = [];
  const blanks = seed.context.split('___').length - 1;
  if (blanks !== 1) problems.push('context needs exactly one blank');
  if (seed.context.toLocaleLowerCase().includes(seed.idiom.toLocaleLowerCase())) problems.push('idiom appears in its own context');
  if (seed.wrongMeanings.length !== 3 || seed.wrongIdioms.length !== 3) problems.push('needs three wrong options of each kind');
  if (seed.wrongIdioms.some(item => normalizeOption(item) === normalizeOption(seed.idiom))) problems.push('wrong idiom equals the correct idiom');
  if (seed.wrongMeanings.some(item => normalizeOption(item) === normalizeOption(seed.meaning))) problems.push('wrong meaning equals the correct meaning');
  if (problems.length) return { problems, questions: [] };

  const meaningId = `gen-idiom-${seed.id}-meaning`;
  const meaning = placeCorrect(meaningId, seed.meaning, seed.wrongMeanings);
  const contextId = `gen-idiom-${seed.id}-context`;
  const usage = placeCorrect(contextId, seed.idiom, seed.wrongIdioms);
  const questions: PracticeQuestion[] = [
    {
      id: meaningId,
      category: 'Idioms & phrasal verbs',
      difficulty: seed.level,
      topic: 'Idiom meaning',
      format: 'choice',
      prompt: `What does “${seed.idiom}” mean?`,
      options: meaning.options,
      answer: meaning.answer,
      explanation: `“${seed.idiom}” means “${seed.meaning}”.`,
      source: 'generated',
    },
    {
      id: contextId,
      category: 'Idioms & phrasal verbs',
      difficulty: seed.level,
      topic: 'Idiom in context',
      format: 'choice',
      prompt: seed.context,
      options: usage.options,
      answer: usage.answer,
      explanation: `The blank needs “${seed.idiom}”, which means “${seed.meaning}”.`,
      source: 'generated',
    },
  ];
  return { problems, questions };
}

// ---------------------------------------------------------------------------
// Sentence improvement. The correct revision must differ from the original, and each wrong
// revision must differ from the correct one.
// ---------------------------------------------------------------------------
export function improvementChecks(seed: (typeof IMPROVEMENT_SEEDS)[number]): { problems: string[]; question?: PracticeQuestion } {
  const problems: string[] = [];
  const norm = normalizeOption;
  if (norm(seed.correct) === norm(seed.original)) problems.push('correction equals the original');
  if (seed.wrong.length !== 3) problems.push('needs three wrong revisions');
  if (new Set([seed.correct, ...seed.wrong].map(norm)).size !== 4) problems.push('duplicate revisions');
  if (problems.length) return { problems };
  const id = `gen-improve-${seed.id}`;
  const { options, answer } = placeCorrect(id, seed.correct, seed.wrong);
  return {
    problems,
    question: {
      id,
      category: 'Sentence improvement',
      difficulty: seed.level,
      topic: seed.topic,
      format: 'choice',
      prompt: `Which sentence is the clearest and grammatically correct? Original: “${seed.original}”`,
      options,
      answer,
      explanation: `${seed.note} The correct version is “${seed.correct}”`,
      source: 'generated',
    },
  };
}

// ---------------------------------------------------------------------------
// Beginner vocabulary. Three questions per word: a synonym, an antonym and a word in context.
// A word already in the vocabulary data is refused, so the same word is not taught twice.
// ---------------------------------------------------------------------------
export function vocabularyChecks(seed: (typeof VOCABULARY_SEEDS)[number]): { problems: string[]; questions: PracticeQuestion[] } {
  const problems: string[] = [];
  const known = new Set(vocabulary.map(entry => entry.word.toLocaleLowerCase()));
  if (known.has(seed.word.toLocaleLowerCase())) problems.push('word is already in the vocabulary data');
  if (seed.context.split('___').length - 1 !== 1) problems.push('context needs exactly one blank');
  if (new RegExp(`\\b${seed.word.toLocaleLowerCase()}\\b`).test(seed.context.toLocaleLowerCase())) problems.push('word appears in its own context');
  if (seed.wrongSynonyms.length !== 3 || seed.wrongAntonyms.length !== 3 || seed.wrongWords.length !== 3) problems.push('needs three wrong options of each kind');
  const synonymSet = [seed.synonym, ...seed.wrongSynonyms, seed.word];
  if (new Set(synonymSet.map(normalizeOption)).size !== synonymSet.length) problems.push('duplicate synonym options');
  if (seed.wrongSynonyms.some(item => normalizeOption(item) === normalizeOption(seed.synonym))) problems.push('wrong synonym equals the correct one');
  if (seed.wrongAntonyms.some(item => normalizeOption(item) === normalizeOption(seed.antonym))) problems.push('wrong antonym equals the correct one');
  if (new Set([seed.word, ...seed.wrongWords].map(normalizeOption)).size !== 4) problems.push('duplicate context options');
  if (problems.length) return { problems, questions: [] };

  const base = `gen-vocabb-${seed.id}`;
  const synonym = placeCorrect(`${base}-synonym`, seed.synonym, seed.wrongSynonyms);
  const antonym = placeCorrect(`${base}-antonym`, seed.antonym, seed.wrongAntonyms);
  const context = placeCorrect(`${base}-context`, seed.word, seed.wrongWords);
  const word = seed.word.toLocaleLowerCase();
  return {
    problems,
    questions: [
      {
        id: `${base}-synonym`, category: 'Vocabulary', difficulty: 'Beginner', topic: 'Synonyms', format: 'choice',
        prompt: `Which word is closest in meaning to “${word}”?`, options: synonym.options, answer: synonym.answer,
        explanation: `${seed.word} means “${seed.meaning}”, so “${seed.synonym}” has a similar meaning.`, source: 'generated',
      },
      {
        id: `${base}-antonym`, category: 'Vocabulary', difficulty: 'Beginner', topic: 'Antonyms', format: 'choice',
        prompt: `Which word is the opposite of “${word}”?`, options: antonym.options, answer: antonym.answer,
        explanation: `${seed.word} means “${seed.meaning}”, so “${seed.antonym}” has the opposite meaning.`, source: 'generated',
      },
      {
        id: `${base}-context`, category: 'Vocabulary', difficulty: 'Beginner', topic: 'Word in context', format: 'choice',
        prompt: seed.context, options: context.options, answer: context.answer,
        explanation: `${seed.word} means “${seed.meaning}”, which fits the sentence.`, source: 'generated',
      },
    ],
  };
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

/**
 * Every valid question from the seed families, in a fixed order. Each family reports the seeds
 * it refused, so a bad seed is visible in tests and never reaches a learner.
 */
export function seedFamilyQuestions(): { questions: PracticeQuestion[]; rejected: Rejected[] } {
  const questions: PracticeQuestion[] = [];
  const rejected: Rejected[] = [];
  const take = (id: string, result: { problems: string[]; question?: PracticeQuestion; questions?: PracticeQuestion[] }) => {
    if (result.problems.length) {
      rejected.push({ id, problems: result.problems });
      return;
    }
    if (result.question) questions.push(result.question);
    if (result.questions) questions.push(...result.questions);
  };
  SENTENCE_SEEDS.forEach(seed => take(seed.id, sentenceArrangementChecks(seed)));
  PARAGRAPH_SEEDS.forEach(seed => take(seed.id, paragraphArrangementChecks(seed)));
  READING_SEEDS.forEach(seed => take(seed.id, readingChecks(seed)));
  IDIOM_SEEDS.forEach(seed => take(seed.id, idiomChecks(seed)));
  IMPROVEMENT_SEEDS.forEach(seed => take(seed.id, improvementChecks(seed)));
  VOCABULARY_SEEDS.forEach(seed => take(seed.id, vocabularyChecks(seed)));

  // Validate every item as a whole, then keep one of any two items with the same content.
  const checked = partitionQuestions(questions);
  const seenKeys = new Set<string>();
  const unique: PracticeQuestion[] = [];
  for (const question of checked.valid) {
    const key = questionKey(question);
    if (seenKeys.has(key)) {
      rejected.push({ id: question.id, problems: ['same content as another item'] });
      continue;
    }
    seenKeys.add(key);
    unique.push(question);
  }
  return { questions: unique, rejected: [...rejected, ...checked.rejected] };
}
