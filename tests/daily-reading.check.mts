// Daily Reading: six distinct passages per day, rotation across days, and question integrity.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readingLibrary } from '../src/data/learning.ts';
import { DAILY_READING_COUNT, dailyReadingIds } from '../src/lib/dailyReading.ts';
import { dayNumber } from '../src/lib/dailyPractice.ts';

const ids = readingLibrary.map(item => item.id);
const START = dayNumber('2026-12-31');

test('R1 each day offers six distinct passages from the library', () => {
  assert.equal(DAILY_READING_COUNT, 6);
  for (let day = START; day < START + 60; day += 1) {
    const today = dailyReadingIds(ids, day);
    assert.equal(today.length, 6, `day ${day}`);
    assert.equal(new Set(today).size, 6, `duplicate on day ${day}`);
    for (const id of today) assert.ok(ids.includes(id), `unknown id ${id}`);
  }
});

test('R2 the selection rotates: consecutive days differ and the whole library is reached', () => {
  const seen = new Set<string>();
  let previous: string[] = [];
  for (let day = START; day < START + 20; day += 1) {
    const today = dailyReadingIds(ids, day);
    assert.notDeepEqual(today, previous, `same selection on day ${day}`);
    today.forEach(id => seen.add(id));
    previous = today;
  }
  assert.equal(seen.size, ids.length, 'every passage should appear within a cycle');
});

test('R3 the same day always gives the same passages (refresh keeps them)', () => {
  assert.deepEqual(dailyReadingIds(ids, START + 5), dailyReadingIds(ids, START + 5));
});

test('R4 a library smaller than six gives every passage once, never repeats', () => {
  const small = ['a', 'b', 'c'];
  assert.deepEqual([...dailyReadingIds(small, START)].sort(), ['a', 'b', 'c']);
  assert.deepEqual(dailyReadingIds([], START), []);
});

test('R5 every passage has five questions, valid answers, options, and explanations', () => {
  for (const item of readingLibrary) {
    assert.equal(item.questions.length, 5, item.id);
    item.questions.forEach((q, index) => {
      const where = `${item.id} question ${index + 1}`;
      assert.ok(q.options.length >= 3, `${where} has too few options`);
      assert.equal(new Set(q.options).size, q.options.length, `${where} has duplicate options`);
      assert.ok(Number.isInteger(q.answer) && q.answer >= 0 && q.answer < q.options.length, `${where} answer index`);
      assert.ok(q.explanation.trim().length > 20, `${where} explanation`);
      assert.ok(q.prompt.trim().length > 0, `${where} prompt`);
    });
  }
});

test('R6 passage titles and bodies are distinct', () => {
  assert.equal(new Set(readingLibrary.map(item => item.title)).size, readingLibrary.length);
  assert.equal(new Set(readingLibrary.map(item => item.paragraphs.join(' '))).size, readingLibrary.length);
});
