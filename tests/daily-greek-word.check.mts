import test from 'node:test';
import assert from 'node:assert/strict';
import { dailyGreekWordAt, DAILY_GREEK_KEY, GREEK_REFRESH_MS, GREEK_WORDS } from '../src/lib/dailyGreekWord.ts';

class MemoryStorage {
  private values = new Map<string, string>();
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
  removeItem(key: string) { this.values.delete(key); }
}

test('Greek word remains stable before 24 hours and stores the refresh timestamp', () => {
  const storage = new MemoryStorage() as unknown as Storage;
  const start = 1_800_000_000_000;
  const first = dailyGreekWordAt(start, storage);
  assert.ok(first);
  assert.equal(first.refreshed, true);
  const persisted = JSON.parse(storage.getItem(DAILY_GREEK_KEY) || 'null');
  assert.equal(persisted.refreshedAt, start);
  const same = dailyGreekWordAt(start + GREEK_REFRESH_MS - 1, storage);
  assert.ok(same);
  assert.equal(same.refreshed, false);
  assert.equal(same.word.id, first.word.id);
  assert.equal(same.record.refreshedAt, start);
});

test('Greek word rotates at 24 hours and does not immediately repeat', () => {
  const storage = new MemoryStorage() as unknown as Storage;
  const start = 1_800_000_000_000;
  const first = dailyGreekWordAt(start, storage);
  const second = dailyGreekWordAt(start + GREEK_REFRESH_MS, storage);
  assert.ok(first && second);
  assert.equal(second.refreshed, true);
  assert.notEqual(second.word.id, first.word.id);
  assert.equal(second.record.previousWordId, first.word.id);
  assert.equal(GREEK_WORDS.length > 1, true);
});


test('a backwards system-clock adjustment does not replace the current word early', () => {
  const storage = new MemoryStorage() as unknown as Storage;
  const start = 1_800_000_000_000;
  const first = dailyGreekWordAt(start, storage);
  const earlier = dailyGreekWordAt(start - 60_000, storage);
  assert.ok(first && earlier);
  assert.equal(earlier.refreshed, false);
  assert.equal(earlier.word.id, first.word.id);
  assert.equal(earlier.record.refreshedAt, start);
});
