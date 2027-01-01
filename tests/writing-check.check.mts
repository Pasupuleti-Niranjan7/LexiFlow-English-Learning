// Writing checker: accuracy on common learner errors, no false positives on valid
// English, style items kept optional, and correct-on-apply behaviour.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkWriting, applyWritingIssue } from '../src/lib/writingCheck.ts';

const ids = (text: string) => checkWriting(text).map(issue => issue.ruleId);

const VALID = [
  'I went to the market yesterday and bought some apples.',
  'She has been studying English for three years.',
  'I have lived here since 2015.',
  'I have been here for two years.',
  'It’s raining today.',
  'Your help is welcome.',
  'I can hardly wait.',
  'It is bigger than mine.',
  'Then we left.',
  'I went home and then slept.',
  'The number of visitors has increased this year.',
  'Each of the answers is correct.',
  'He asked whether the shop was open.',
  'Despite the rain, we enjoyed the trip.',
  'Please send me the file when you can.',
  'The movie was better than I expected.',
  'I prefer tea to coffee.',
];

test('W1 valid sentences raise no issues', () => {
  for (const sentence of VALID) assert.deepEqual(checkWriting(sentence), [], sentence);
});

test('W2 common errors are caught with a correction', () => {
  const cases: [string, string, string][] = [
    ['He gived me a gift.', 'irregular-overregular', 'gave'],
    ['I have lived here since two years.', 'since-duration', 'for'],
    ['I can’t hardly wait.', 'hardly-negative', 'can'],
    ['The dog wagged it’s tail.', 'its-possessive-noun', 'its'],
    ['I need you’re help.', 'youre-possessive-noun', 'your'],
    ['He said hello . Then he left.', 'punct-space-before-period', ''],
    ['Last year I am studying hard.', 'past-time-progressive', 'was'],
    ['The informations are useful.', 'spelling-common', 'information'],
    ['She is bigger then her sister.', 'wc-then-than', 'than'],
  ];
  for (const [text, rule, suggestion] of cases) {
    const found = checkWriting(text).find(issue => issue.ruleId === rule);
    assert.ok(found, `${rule} should fire for "${text}"`);
    assert.equal(found.suggestion, suggestion, `${rule} suggestion for "${text}"`);
    assert.equal(found.kind, 'mistake');
  }
});

test('W3 “since” with a point in time is not flagged', () => {
  assert.equal(ids('I have lived here since 2015.').includes('since-duration'), false);
  assert.equal(ids('I have lived here since Monday.').includes('since-duration'), false);
});

test('W4 “its” and “you’re” before a non-noun stay unflagged', () => {
  assert.equal(ids('It’s a good day.').includes('its-possessive-noun'), false);
  assert.equal(ids('You’re welcome to come.').includes('youre-possessive-noun'), false);
});

test('W5 style suggestions are optional and labelled as such', () => {
  const issues = checkWriting('We left in order to catch the bus.');
  assert.equal(issues.length, 1);
  assert.equal(issues[0].kind, 'style');
  assert.equal(issues[0].category, 'Style');
  assert.equal(issues[0].confidence, 'possible');
  assert.equal(issues[0].suggestion, 'to');
});

test('W6 a mistake wins over an overlapping style suggestion', () => {
  const issues = checkWriting('In order to go, I am agree.');
  assert.ok(issues.every(issue => issue.kind === 'mistake' || !issues.some(other => other.kind === 'mistake' && other.start < issue.end && issue.start < other.end)));
});

test('W7 applying a correction only changes the flagged span', () => {
  const text = 'He gived me a gift.';
  const issue = checkWriting(text).find(item => item.ruleId === 'irregular-overregular');
  assert.ok(issue);
  assert.equal(applyWritingIssue(text, issue), 'He gave me a gift.');
});

test('W8 a stale suggestion is refused rather than applied to changed text', () => {
  const issue = checkWriting('He gived me a gift.').find(item => item.ruleId === 'irregular-overregular');
  assert.ok(issue);
  assert.equal(applyWritingIssue('She gived me a gift.', issue), null);
});

test('W9 issue positions point at the flagged text', () => {
  const text = 'Yesterday we gived them a gift and it’s tail was long.';
  for (const issue of checkWriting(text)) {
    assert.equal(text.slice(issue.start, issue.end), issue.original);
  }
});
