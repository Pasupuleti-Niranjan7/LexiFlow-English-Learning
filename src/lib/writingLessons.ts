// Maps writing-check rules to existing Grammar lessons. Only lesson IDs that exist in
// grammarLessons are used; tests check every target, so no link can point to a missing lesson.
import { grammarLessons } from '../data/content';

const LESSON_BY_RULE: Record<string, string> = {
  'sva-3sg': 'subject-verb',
  'sva-plural-3sg': 'subject-verb',
  'be-agreement': 'subject-verb',
  'uncountable-are': 'subject-verb',
  'number-of-are': 'subject-verb',
  'each-of-verb': 'subject-verb',
  'has-agreement': 'present-perfect',
  'have-pp': 'present-perfect',
  'since-duration': 'present-perfect',
  'since-tense': 'present-perfect-continuous',
  'do-aux-form': 'question-forms',
  'aux-subject': 'question-forms',
  'modal-form': 'modals',
  'modal-to': 'modals',
  'to-base': 'gerunds-infinitives',
  'forward-to-ing': 'gerunds-infinitives',
  'be-ing': 'present-continuous',
  'tense-time-past': 'past-simple',
  'tense-switch': 'past-simple',
  'irregular-past': 'past-simple',
  'irregular-overregular': 'past-simple',
  'pron-you-was': 'past-simple',
  'tense-time-future': 'future-simple',
  'past-time-progressive': 'past-continuous',
  'article-verb': 'articles',
  'article-choice': 'articles',
  'what-relative': 'relative-clauses',
  'conj-although-but': 'conjunctions',
  'comma-intro': 'punctuation',
  'punct-space-before-period': 'punctuation',
};

/** Rule-id prefixes that share one lesson. */
const LESSON_BY_PREFIX: [string, string][] = [
  ['prep-', 'prepositions'],
  ['punct-', 'punctuation'],
];

export type GrammarLink = { id: string; title: string };

/** The Grammar lesson that explains a rule, or null when no existing lesson covers it. */
export function grammarLinkForRule(ruleId: string): GrammarLink | null {
  const id = LESSON_BY_RULE[ruleId] ?? LESSON_BY_PREFIX.find(([prefix]) => ruleId.startsWith(prefix))?.[1];
  if (!id) return null;
  const lesson = grammarLessons.find(item => item.id === id);
  return lesson ? { id: lesson.id, title: lesson.title } : null;
}

/** Exposed for the mapping test: every lesson id a rule can point to. */
export function mappedLessonIds(): string[] {
  return [...new Set([...Object.values(LESSON_BY_RULE), ...LESSON_BY_PREFIX.map(([, id]) => id)])];
}
