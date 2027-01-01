import test from 'node:test';
import assert from 'node:assert/strict';
import { dailyActivityBank } from '../src/data/learning.ts';
import { DAILY_TOTAL, EMPTY_DAILY_HISTORY, planDailySession } from '../src/lib/dailyPractice.ts';

const categories = ['Phrasal verbs', 'Synonyms', 'Antonyms', 'Idioms', 'Sentence arrangement', 'Paragraph arrangement'];

test('all six learning sections remain available with five distinct exercises each', () => {
  assert.equal(DAILY_TOTAL, 30);
  assert.equal(dailyActivityBank.length, 30);
  for (const category of categories) {
    assert.equal(dailyActivityBank.filter(item => item.type === category).length, 5, `${category} should contain five questions`);
  }
});

test('the daily plan includes all six categories and five questions per section', () => {
  const plan = planDailySession(dailyActivityBank, categories, '2027-01-02', EMPTY_DAILY_HISTORY);
  assert.equal(plan.items.length, 30);
  for (const category of categories) {
    assert.equal(plan.items.filter(item => item.type === category).length, 5);
  }
});

test('an older same-day 15-question session is expanded rather than reused', () => {
  const oldIds = dailyActivityBank.slice(0, 15).map(item => item.id);
  const oldHistory = { lastPresented: {}, session: { day: '2027-01-02', ids: oldIds } };
  const plan = planDailySession(dailyActivityBank, categories, '2027-01-02', oldHistory);
  assert.equal(plan.reused, false);
  assert.equal(plan.items.length, 30);
});
