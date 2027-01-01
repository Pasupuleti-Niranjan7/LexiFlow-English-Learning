// Advanced Writing Checker: detection gaps, highlight segmentation, quality heuristics,
// and the Grammar lesson mapping. Pure functions only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// .tsx modules cannot be imported by plain Node, so the component module is loaded through
// Vite's SSR loader (the same approach as the Bookshelf suites).
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const viteServer = await createServer({ root, server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'silent' });
after(async () => { await viteServer.close(); });
const { draftSegments } = await viteServer.ssrLoadModule('/src/components/WritingTools.tsx');
const { checkWriting } = await viteServer.ssrLoadModule('/src/lib/writingCheck.ts');
const { assessWritingQuality, MIN_WORDS_FOR_STATS, QUALITY_DISCLAIMER } = await viteServer.ssrLoadModule('/src/lib/writingQuality.ts');
const { grammarLinkForRule, mappedLessonIds } = await viteServer.ssrLoadModule('/src/lib/writingLessons.ts');
const { grammarLessons } = await viteServer.ssrLoadModule('/src/data/content.ts');

const ids = (text: string) => checkWriting(text).map(issue => issue.ruleId);

test('A1 “more happy” is reported with the comparative and not for valid “more” phrases', () => {
  const issue = checkWriting('It is more happy than before.').find(item => item.ruleId === 'double-form-short-adjective');
  assert.ok(issue);
  assert.equal(issue.suggestion, 'happier');
  assert.equal(issue.original, 'more happy');
  assert.equal(checkWriting('It was most easy to do.').find(item => item.ruleId === 'double-form-short-adjective')?.suggestion, 'easiest');
  for (const valid of ['The more important thing is your health.', 'It is more interesting than the film.', 'It is more difficult than I thought.']) {
    assert.equal(ids(valid).includes('double-form-short-adjective'), false, valid);
  }
});

test('A2 “not except” is reported only before a determiner, and “except” meaning “but not” is kept', () => {
  const issue = checkWriting('I will not except the conditions.').find(item => item.ruleId === 'not-except-accept');
  assert.ok(issue);
  assert.equal(issue.suggestion, 'accept');
  assert.equal(issue.original, 'except');
  assert.equal(ids('Everyone except Sam came.').includes('not-except-accept'), false);
  assert.equal(ids('I did not accept the rules.').includes('not-except-accept'), false);
});

test('A3 issues never overlap, so highlight positions stay exact', () => {
  const samples = [
    'Yesterday i gived them a gift and it’s tail was long. I can’t hardly wait, and more happy then ever.',
    'He have two sisters. I will not except the offer, but I will accept the rest. In order to win, we practise.',
    'hello . Then he left. I am agree with you. Everyone accept Sam came. It is bigger then mine.',
  ];
  for (const text of samples) {
    const issues = checkWriting(text);
    for (let i = 1; i < issues.length; i += 1) {
      assert.ok(issues[i].start >= issues[i - 1].end, `overlap in "${text}": ${issues[i - 1].ruleId} / ${issues[i].ruleId}`);
    }
    for (const issue of issues) assert.equal(text.slice(issue.start, issue.end), issue.original);
  }
});

test('A4 highlight segments rebuild the draft exactly, including line breaks and spacing', () => {
  const text = 'First line  with  spaces.\nI gived her a gift.\n\nIt is more happy than before.\n';
  const issues = checkWriting(text);
  const segments = draftSegments(text, issues);
  assert.equal(segments.map(segment => segment.text).join(''), text);
  assert.equal(segments.filter(segment => segment.issue).length, issues.length);
});

test('A5 highlight segmentation ignores invalid or overlapping issue ranges safely', () => {
  const text = 'abcdef';
  const fake = (start: number, end: number) => ({ start, end, original: text.slice(start, end) }) as never;
  const segments = draftSegments(text, [fake(1, 3), fake(2, 4), fake(5, 5), fake(4, 99)]);
  assert.equal(segments.map(segment => segment.text).join(''), text);
});

test('Q1 short samples get “not enough text” for statistics, and the disclaimer is always present', () => {
  const quality = assessWritingQuality('I like tea. I like it a lot.', []);
  const area = (name: string) => quality.items.find(item => item.area === name);
  assert.equal(area('readability')?.level, 'not-enough-text');
  assert.equal(area('vocabulary')?.level, 'not-enough-text');
  assert.ok(QUALITY_DISCLAIMER.includes('approximate'));
  assert.equal(quality.readingEase, null, 'no reading-ease number for a short sample');
  assert.ok(!area('readability')?.finding.includes('reading ease about'));
});

test('Q2 a valid long complex sentence among shorter ones does not make clarity “needs work”', () => {
  const sentences = [
    'The market was busy on Saturday morning, and the stalls were full of fruit, vegetables, and fresh bread.',
    'My mother had asked me to buy rice, spices, and some fish for the dinner that she had planned for the whole week, which meant that I had to visit three different shops before I could go home, even though the weather was hot and the streets were very crowded with people.',
    'I carried the bags home slowly.',
    'My brother helped me in the kitchen.',
    'We cooked together that evening.',
    'The food tasted good.',
    'Everyone sat down and talked about the day.',
    'It was a pleasant end to a long week.',
  ];
  const text = sentences.join(' ');
  assert.ok(text.split(/\s+/).length >= MIN_WORDS_FOR_STATS, 'sample must be long enough to measure');
  const clarity = assessWritingQuality(text, []).items.find(item => item.area === 'clarity');
  assert.ok(clarity);
  assert.notEqual(clarity.level, 'needs-work');
});

test('Q3 repeated content words are named, and a single paragraph of 120+ words is flagged', () => {
  const filler = 'The plan works because the team keeps the plan simple and the plan stays clear for everyone who reads the plan every day. ';
  const text = (filler.repeat(6)).trim();
  const quality = assessWritingQuality(text, []);
  const repetition = quality.items.find(item => item.area === 'repetition');
  assert.ok(repetition && repetition.level !== 'strong');
  assert.ok(repetition.finding.includes('“plan”'));
  assert.equal(quality.items.find(item => item.area === 'paragraphs')?.level, 'needs-work');
});

test('Q4 the checker’s style and grammar items feed the conciseness and construction areas', () => {
  const text = 'We left in order to catch the bus. He have two sisters.';
  const quality = assessWritingQuality(text, checkWriting(text));
  assert.equal(quality.items.find(item => item.area === 'conciseness')?.level, 'fair');
  assert.notEqual(quality.items.find(item => item.area === 'sentence-construction')?.level, 'strong');
});

test('L1 every mapped lesson id exists in the Grammar lessons', () => {
  const real = new Set(grammarLessons.map(lesson => lesson.id));
  for (const id of mappedLessonIds()) assert.ok(real.has(id), `unknown lesson id “${id}”`);
});

test('L2 rules map to the expected lesson, and unrelated rules have no link', () => {
  assert.deepEqual(grammarLinkForRule('sva-3sg'), { id: 'subject-verb', title: grammarLessons.find(l => l.id === 'subject-verb')!.title });
  assert.equal(grammarLinkForRule('prep-discuss')?.id, 'prepositions');
  assert.equal(grammarLinkForRule('punct-space-before')?.id, 'punctuation');
  assert.equal(grammarLinkForRule('spelling-common'), null);
  assert.equal(grammarLinkForRule('style-wordy'), null);
  assert.equal(grammarLinkForRule('made-up-rule'), null);
});

test('L3 every rule that is found in the engine has either a lesson or no lesson on purpose', () => {
  // Every real detection is checked for a valid link target; none may point at a missing lesson.
  const samples = ['She gived me a gift.', 'I have lived here since two years.', 'He have two sisters.', 'It is more happy than before.', 'We discussed about it.'];
  for (const text of samples) {
    for (const issue of checkWriting(text)) {
      const link = grammarLinkForRule(issue.ruleId);
      if (link) assert.ok(grammarLessons.some(lesson => lesson.id === link.id));
    }
  }
});
