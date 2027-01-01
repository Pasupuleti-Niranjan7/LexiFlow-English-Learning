// Local, template-based question generation. Nothing here is random text: each generator
// works from a fixed table where the correct answer is known in advance, and every output
// goes through questionProblems() before it is offered. Invalid candidates are dropped.
//
// Limits, stated plainly: generated questions are variations of a finite set of templates
// and tables. They are not unique verified questions in the sense that a curated item is.

import { vocabulary } from '../data/content';
import { partitionQuestions, questionKey, type PracticeDifficulty, type PracticeQuestion } from './practiceEngine';
import { seedFamilyQuestions } from './practiceSeedGenerators';

type Candidate = Omit<PracticeQuestion, 'source' | 'format'>;

function toQuestion(candidate: Candidate, generator: string): PracticeQuestion {
  return { ...candidate, format: 'choice', source: 'generated', id: `gen-${generator}-${candidate.id}` };
}

// ---------------------------------------------------------------------------
// 1. Vocabulary: synonym and antonym questions from the word data in content.ts.
// Distractors come only from relations listed in that data: for a synonym question,
// the target word's antonyms and other entries' antonyms that are not related to the
// target. Difficulty is the word's own level in the vocabulary data.
// ---------------------------------------------------------------------------
function vocabularyRelationQuestions(): Candidate[] {
  const candidates: Candidate[] = [];
  const entries = vocabulary.filter(word => word.synonyms.length > 0 && word.antonyms.length > 0);
  const allSynonyms = new Set(entries.flatMap(word => word.synonyms.map(item => item.toLocaleLowerCase())));
  const allAntonyms = new Set(entries.flatMap(word => word.antonyms.map(item => item.toLocaleLowerCase())));

  for (const target of entries) {
    const headword = target.word.toLocaleLowerCase();
    const related = new Set([...target.synonyms, ...target.antonyms].map(item => item.toLocaleLowerCase()));
    related.add(headword);

    for (const kind of ['synonym', 'antonym'] as const) {
      const correct = kind === 'synonym' ? target.synonyms[0] : target.antonyms[0];
      const sameKind = kind === 'synonym' ? target.antonyms : target.synonyms;
      // Other words of the opposite relation kind are safe distractors for this target only if
      // they are not also related to it in the data.
      const otherKind = [...(kind === 'synonym' ? allAntonyms : allSynonyms)];
      const pool = [...sameKind, ...otherKind.filter(item => !related.has(item))]
        .filter((item, index, list) => list.findIndex(other => other.toLocaleLowerCase() === item.toLocaleLowerCase()) === index)
        .filter(item => item.toLocaleLowerCase() !== correct.toLocaleLowerCase());
      const distractors = pool.slice(0, 3);
      if (distractors.length < 3) continue;
      const options = [correct, ...distractors];
      const prompt = kind === 'synonym'
        ? `Which word is closest in meaning to “${target.word.toLocaleLowerCase()}”?`
        : `Which word is the opposite of “${target.word.toLocaleLowerCase()}”?`;
      const answer = 0;
      candidates.push({
        id: `${headword}-${kind}`,
        category: 'Vocabulary',
        difficulty: target.level as PracticeDifficulty,
        topic: kind === 'synonym' ? 'Synonyms' : 'Antonyms',
        prompt,
        options,
        answer,
        explanation: kind === 'synonym'
          ? `${target.word} means “${target.meaning}” The word “${correct}” has a similar meaning.`
          : `${target.word} means “${target.meaning}” The word “${correct}” has the opposite meaning.`,
      });
    }
  }
  return candidates;
}

// ---------------------------------------------------------------------------
// 2. Grammar: subject–verb agreement in the present simple (Beginner).
// ---------------------------------------------------------------------------
const SVA_VERBS = [
  { base: 'speak', third: 'speaks', rest: 'English every day' },
  { base: 'work', third: 'works', rest: 'at a hospital' },
  { base: 'watch', third: 'watches', rest: 'television in the evening' },
  { base: 'teach', third: 'teaches', rest: 'in a small school' },
  { base: 'wash', third: 'washes', rest: 'the car on Sundays' },
  { base: 'fix', third: 'fixes', rest: 'computers for a living' },
];
const SINGULAR_SUBJECTS = ['The teacher', 'My brother', 'The bus driver', 'Each student', 'The baby'];
const PLURAL_SUBJECTS = ['The teachers', 'My brothers', 'Both students'];

function subjectVerbQuestions(): Candidate[] {
  const out: Candidate[] = [];
  for (const verb of SVA_VERBS) {
    for (const subject of [...SINGULAR_SUBJECTS, ...PLURAL_SUBJECTS]) {
      const singular = SINGULAR_SUBJECTS.includes(subject);
      const correct = singular ? verb.third : verb.base;
      const wrong = singular ? [verb.base, `${verb.base}ing`] : [verb.third, `${verb.base}ing`];
      const id = `sva-${verb.base}-${subject.toLocaleLowerCase().replace(/\s+/g, '-')}`;
      out.push({
        id,
        category: 'Grammar',
        difficulty: 'Beginner',
        topic: 'Subject–verb agreement',
        prompt: `${subject} ____ ${verb.rest}.`,
        options: [correct, ...wrong],
        answer: 0,
        explanation: singular
          ? `${subject} is singular, so the present simple verb takes -s or -es: “${subject} ${verb.third} ${verb.rest}.”`
          : `${subject} is plural, so the present simple verb has no -s: “${subject} ${verb.base} ${verb.rest}.”`,
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// 3. Grammar: a / an before a noun, chosen by the first SOUND (Beginner).
// ---------------------------------------------------------------------------
const VOWEL_SOUND_NOUNS = ['hour', 'honest mistake', 'umbrella', 'idea', 'orange', 'engineer', 'elephant'];
const CONSONANT_SOUND_NOUNS = ['book', 'teacher', 'university', 'useful tool', 'European city', 'desk', 'hotel'];

function articleQuestions(): Candidate[] {
  const nouns = [
    ...VOWEL_SOUND_NOUNS.map(noun => ({ noun, article: 'an' })),
    ...CONSONANT_SOUND_NOUNS.map(noun => ({ noun, article: 'a' })),
  ];
  return nouns.map(({ noun, article }) => ({
    id: `article-${noun.replace(/\s+/g, '-').toLocaleLowerCase()}`,
    category: 'Grammar' as const,
    difficulty: 'Beginner' as const,
    topic: 'Articles',
    prompt: `She bought ____ ${noun} yesterday.`,
    options: article === 'an' ? ['an', 'a'] : ['a', 'an'],
    answer: 0,
    explanation: `The choice depends on the first sound, not the spelling: “${article} ${noun}”.`,
  }));
}

// ---------------------------------------------------------------------------
// 4. Grammar: prepositions of time (Beginner). Each time expression has exactly one
// correct preposition in standard English.
// ---------------------------------------------------------------------------
const TIME_PREPOSITIONS: { preposition: 'at' | 'on' | 'in'; expressions: string[] }[] = [
  { preposition: 'at', expressions: ['night', 'noon', '6 o’clock'] },
  { preposition: 'on', expressions: ['Monday', 'Friday', 'my birthday'] },
  { preposition: 'in', expressions: ['July', 'the morning', 'the year 2030'] },
];

function prepositionQuestions(): Candidate[] {
  const out: Candidate[] = [];
  for (const group of TIME_PREPOSITIONS) {
    for (const expression of group.expressions) {
      out.push({
        id: `time-prep-${expression.replace(/[^a-z0-9]+/gi, '-').toLocaleLowerCase()}`,
        category: 'Grammar',
        difficulty: 'Beginner',
        topic: 'Prepositions of time',
        prompt: `The meeting starts ____ ${expression}.`,
        options: ['at', 'on', 'in'],
        answer: ['at', 'on', 'in'].indexOf(group.preposition),
        explanation: `Use “${group.preposition}” with “${expression}”. Other prepositions do not fit this time expression.`,
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// 5. Grammar (Intermediate): past perfect after a time clause. Each event is paired with a
// clause that places it before a past moment, so only “had + past participle” fits.
// ---------------------------------------------------------------------------
const PERFECT_CLAUSES = ['By the time we arrived', 'By the time she got home', 'When I called him', 'By the time the guests came'];
const PERFECT_EVENTS = [
  { subject: 'the meeting', base: 'finish', pp: 'finished' },
  { subject: 'the shop', base: 'close', pp: 'closed' },
  { subject: 'the film', base: 'start', pp: 'started' },
  { subject: 'the concert', base: 'begin', pp: 'begun' },
  { subject: 'the game', base: 'end', pp: 'ended' },
];

function pastPerfectQuestions(): Candidate[] {
  const out: Candidate[] = [];
  for (const clause of PERFECT_CLAUSES) {
    for (const event of PERFECT_EVENTS) {
      out.push({
        id: `${clause}-${event.subject}`.toLocaleLowerCase().replace(/[^a-z0-9]+/g, '-'),
        category: 'Grammar',
        difficulty: 'Intermediate',
        topic: 'Past perfect',
        prompt: `${clause}, ${event.subject} ____.`,
        options: [`had ${event.pp}`, `has ${event.pp}`, `will ${event.base}`],
        answer: 0,
        explanation: `${event.subject[0].toLocaleUpperCase()}${event.subject.slice(1)} ${event.pp} before the past moment in the sentence, so the past perfect (had + past participle) is used.`,
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// 6. Grammar (Intermediate): second conditional. Unreal present situations take a past form
// after “if”. “have” and “would have” do not fit.
// ---------------------------------------------------------------------------
const SECOND_CONDITIONAL = [
  { pronoun: 'I', need: 'more time', result: 'I would travel more' },
  { pronoun: 'she', need: 'a car', result: 'she would drive to work' },
  { pronoun: 'we', need: 'a bigger kitchen', result: 'we would cook at home more often' },
  { pronoun: 'they', need: 'a garden', result: 'they would grow their own vegetables' },
  { pronoun: 'he', need: 'a second language', result: 'he would work abroad' },
  { pronoun: 'I', need: 'a quieter flat', result: 'I would study more' },
];

function secondConditionalQuestions(): Candidate[] {
  return SECOND_CONDITIONAL.map(item => ({
    id: `${item.pronoun}-${item.need}`.toLocaleLowerCase().replace(/[^a-z0-9]+/g, '-'),
    category: 'Grammar' as const,
    difficulty: 'Intermediate' as const,
    topic: 'Second conditional',
    prompt: `If ${item.pronoun} ____ ${item.need}, ${item.result}.`,
    options: ['had', 'have', 'would have'],
    answer: 0,
    explanation: 'An unreal situation in the present uses a past form after “if” (had), with “would” in the main clause. “have” and “would have” do not fit this pattern.',
  }));
}

// ---------------------------------------------------------------------------
// 7. Grammar (Advanced): third conditional. The if-clause needs “had + past participle”; the
// simple past and “would have” are both clearly wrong there.
// ---------------------------------------------------------------------------
const THIRD_CONDITIONAL = [
  { subject: 'she', base: 'leave', past: 'left', pp: 'left', clause: 'earlier', result: 'she would have caught the train' },
  { subject: 'we', base: 'start', past: 'started', pp: 'started', clause: 'earlier', result: 'we would have finished the job' },
  { subject: 'he', base: 'study', past: 'studied', pp: 'studied', clause: 'harder', result: 'he would have passed the exam' },
  { subject: 'they', base: 'call', past: 'called', pp: 'called', clause: 'us', result: 'they would have known about the change' },
  { subject: 'I', base: 'know', past: 'knew', pp: 'known', clause: 'about it', result: 'I would have helped you' },
  { subject: 'we', base: 'bring', past: 'brought', pp: 'brought', clause: 'an umbrella', result: 'we would not have got wet' },
];

function thirdConditionalQuestions(): Candidate[] {
  return THIRD_CONDITIONAL.map(item => ({
    id: `${item.subject}-${item.base}`.toLocaleLowerCase().replace(/[^a-z0-9]+/g, '-'),
    category: 'Grammar' as const,
    difficulty: 'Advanced' as const,
    topic: 'Third conditional',
    prompt: `If ${item.subject} ____ ${item.clause}, ${item.result}.`,
    options: [`had ${item.pp}`, item.past, `would have ${item.pp}`],
    answer: 0,
    explanation: `A past situation that did not happen needs “had + past participle” after “if”, with “would have” in the main clause. “${item.past}” and “would have ${item.pp}” do not fit.`,
  }));
}

// ---------------------------------------------------------------------------
// 8. Grammar (Advanced): passive voice with a finished past time. “has been” and “is” refer to
// the present, so they do not fit a named or past time.
// ---------------------------------------------------------------------------
const PASSIVE_ITEMS = [
  { noun: 'The bridge', pp: 'built' },
  { noun: 'The letter', pp: 'sent' },
  { noun: 'The painting', pp: 'stolen' },
  { noun: 'The report', pp: 'written' },
  { noun: 'The song', pp: 'recorded' },
];
const PASSIVE_TIMES = ['in 1990', 'last year', 'two years ago', 'yesterday'];

function passiveQuestions(): Candidate[] {
  const out: Candidate[] = [];
  for (const item of PASSIVE_ITEMS) {
    for (const time of PASSIVE_TIMES) {
      out.push({
        id: `${item.noun}-${time}`.toLocaleLowerCase().replace(/[^a-z0-9]+/g, '-'),
        category: 'Grammar',
        difficulty: 'Advanced',
        topic: 'Passive voice',
        prompt: `${item.noun} ____ ${time}.`,
        options: [`was ${item.pp}`, `has been ${item.pp}`, `is ${item.pp}`],
        answer: 0,
        explanation: `A finished event at a past time uses the past simple passive (was + past participle). “has been” and “is” describe the present, so they do not fit “${time}”.`,
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// 9. Error detection (Beginner): third-person negatives. Wrong options are the usual mistakes:
// “don't” with he/she, a double “-s”, and a missing auxiliary.
// ---------------------------------------------------------------------------
const NEGATIVE_SUBJECTS = ['He', 'She', 'My brother', 'My sister'];
const NEGATIVE_VERBS = [
  { base: 'like', third: 'likes', object: 'coffee' },
  { base: 'play', third: 'plays', object: 'football on Sundays' },
  { base: 'work', third: 'works', object: 'on Saturdays' },
  { base: 'speak', third: 'speaks', object: 'French' },
];

function negativeAgreementQuestions(): Candidate[] {
  const out: Candidate[] = [];
  for (const subject of NEGATIVE_SUBJECTS) {
    for (const verb of NEGATIVE_VERBS) {
      out.push({
        id: `${subject}-${verb.base}`.toLocaleLowerCase().replace(/[^a-z0-9]+/g, '-'),
        category: 'Error detection',
        difficulty: 'Beginner',
        topic: 'Negative present simple',
        prompt: `${subject} ____ ${verb.object}.`,
        options: [`doesn’t ${verb.base}`, `don’t ${verb.base}`, `doesn’t ${verb.third}`, `not ${verb.third}`],
        answer: 0,
        explanation: `With ${subject.toLocaleLowerCase()}, the negative uses “doesn’t” followed by the base verb: “${subject} doesn’t ${verb.base} ${verb.object}.”`,
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// 10. Error detection (Intermediate): present perfect participles. The wrong options are the
// simple past, the base form, and the wrong auxiliary for the subject.
// ---------------------------------------------------------------------------
const PERFECT_SUBJECTS = [
  { subject: 'She', aux: 'has', other: 'have' },
  { subject: 'He', aux: 'has', other: 'have' },
  { subject: 'We', aux: 'have', other: 'has' },
];
const PERFECT_VERB_ERRORS = [
  { base: 'see', pp: 'seen', past: 'saw', object: 'the film twice' },
  { base: 'write', pp: 'written', past: 'wrote', object: 'a letter to her parents' },
  { base: 'eat', pp: 'eaten', past: 'ate', object: 'breakfast already' },
  { base: 'take', pp: 'taken', past: 'took', object: 'a photo of the bridge' },
  { base: 'go', pp: 'gone', past: 'went', object: 'to Paris' },
];

function participleErrorQuestions(): Candidate[] {
  const out: Candidate[] = [];
  for (const who of PERFECT_SUBJECTS) {
    for (const verb of PERFECT_VERB_ERRORS) {
      out.push({
        id: `${who.subject}-${verb.base}`.toLocaleLowerCase().replace(/[^a-z0-9]+/g, '-'),
        category: 'Error detection',
        difficulty: 'Intermediate',
        topic: 'Present perfect form',
        prompt: `${who.subject} ____ ${verb.object}.`,
        options: [`${who.aux} ${verb.pp}`, `${who.aux} ${verb.past}`, `${who.aux} ${verb.base}`, `${who.other} ${verb.pp}`],
        answer: 0,
        explanation: `The present perfect needs “${who.aux}” followed by the past participle “${verb.pp}”: “${who.subject} ${who.aux} ${verb.pp} ${verb.object}.”`,
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// 11. Error detection (Advanced): third conditional with a mistaken auxiliary or form.
// ---------------------------------------------------------------------------
const CONDITIONAL_ERRORS = [
  { prompt: 'If they ____ us the truth, we would have believed them.', correct: 'had told', wrong: ['would have told', 'have told', 'told'], participle: 'told' },
  { prompt: 'If he ____ on time, he would have met the manager.', correct: 'had arrived', wrong: ['would have arrived', 'have arrived', 'arrived'], participle: 'arrived' },
  { prompt: 'If she ____ the medicine, she would have recovered sooner.', correct: 'had taken', wrong: ['would have taken', 'have taken', 'took'], participle: 'taken' },
  { prompt: 'If we ____ the warning sign, we would have avoided the road.', correct: 'had seen', wrong: ['would have seen', 'have seen', 'saw'], participle: 'seen' },
  { prompt: 'If I ____ the report earlier, I would have sent it today.', correct: 'had finished', wrong: ['would have finished', 'have finished', 'finished'], participle: 'finished' },
  { prompt: 'If she ____ the race, she would have received the prize.', correct: 'had won', wrong: ['would have won', 'have won', 'won'], participle: 'won' },
];

function conditionalErrorQuestions(): Candidate[] {
  return CONDITIONAL_ERRORS.map(item => ({
    id: item.prompt.toLocaleLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60),
    category: 'Error detection' as const,
    difficulty: 'Advanced' as const,
    topic: 'Third conditional form',
    prompt: item.prompt,
    options: [item.correct, ...item.wrong],
    answer: 0,
    explanation: `After “if”, a past unreal situation needs “had + past participle” (“${item.correct}”). The other options use the wrong auxiliary or the wrong form.`,
  }));
}

/**
 * Checks applied to every template candidate before it reaches the pool. A candidate that
 * fails any check is reported and never offered to a learner.
 */
export function templateProblems(candidate: Candidate): string[] {
  const problems: string[] = [];
  const text = [candidate.prompt, candidate.explanation, ...candidate.options].join(' ');
  if (/undefined|NaN|\[object|[{}]/.test(text)) problems.push('template artefact in text');
  if (candidate.prompt.includes(BLANK) && candidate.prompt.split(BLANK).length !== 2) problems.push('blank count is not one');
  if (candidate.explanation.trim().length < 20) problems.push('explanation too short');
  if (candidate.options.length < 2 || candidate.options.length > 6) problems.push('option count out of range');
  const keys = candidate.options.map(option => option.trim().replace(/\s+/g, ' ').toLocaleLowerCase());
  if (new Set(keys).size !== keys.length) problems.push('duplicate options');
  return problems;
}

const BLANK = '____';

/**
 * Every generated question that passes validation, in a fixed order. The result does not
 * depend on the day or on randomness, so question IDs stay stable for history tracking.
 * Two candidates with the same prompt are never both kept.
 */
export function generatePracticeQuestions(): { questions: PracticeQuestion[]; rejected: { id: string; problems: string[] }[] } {
  const candidates: { generator: string; list: Candidate[] }[] = [
    { generator: 'vocab', list: vocabularyRelationQuestions() },
    { generator: 'sva', list: subjectVerbQuestions() },
    { generator: 'article', list: articleQuestions() },
    { generator: 'prep', list: prepositionQuestions() },
    { generator: 'perfect', list: pastPerfectQuestions() },
    { generator: 'cond2', list: secondConditionalQuestions() },
    { generator: 'cond3', list: thirdConditionalQuestions() },
    { generator: 'passive', list: passiveQuestions() },
    { generator: 'negsv', list: negativeAgreementQuestions() },
    { generator: 'ppform', list: participleErrorQuestions() },
    { generator: 'conderr', list: conditionalErrorQuestions() },
  ];
  const questions: PracticeQuestion[] = [];
  const rejected: { id: string; problems: string[] }[] = [];
  const seenPrompts = new Set<string>();
  for (const { generator, list } of candidates) {
    const accepted: Candidate[] = [];
    for (const candidate of list) {
      const id = `gen-${generator}-${candidate.id}`;
      const problems = templateProblems(candidate);
      const key = candidate.prompt.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
      if (seenPrompts.has(key)) problems.push('duplicate prompt');
      if (problems.length > 0) {
        rejected.push({ id, problems });
        continue;
      }
      seenPrompts.add(key);
      accepted.push(candidate);
    }
    const converted = accepted.map(candidate => toQuestion(candidate, generator));
    const { valid, rejected: bad } = partitionQuestions(converted);
    questions.push(...valid);
    rejected.push(...bad);
  }

  // Seed-based families. Their ordering and passage items share an instruction, so a duplicate
  // is judged by content (questionKey), not by prompt alone.
  const known = new Set(questions.map(questionKey));
  const seeded = seedFamilyQuestions();
  for (const question of seeded.questions) {
    const key = questionKey(question);
    if (known.has(key)) {
      rejected.push({ id: question.id, problems: ['same content as an earlier generated item'] });
      continue;
    }
    known.add(key);
    questions.push(question);
  }
  rejected.push(...seeded.rejected);
  return { questions, rejected };
}
