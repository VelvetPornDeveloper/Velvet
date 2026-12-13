const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { tempDir } = require('./helpers');
const { createHistory } = require('../src/main/services/history-store');

const open = (t) => {
  const file = path.join(tempDir(t), 'history.json');
  const h = createHistory(file);
  t.after(() => h.flush()); // clear the pending save timer
  return { h, file };
};

test('touch moves an entry to the top', (t) => {
  const { h } = open(t);
  h.touch({ url: 'u1', title: 'One', site: 'A' });
  h.touch({ url: 'u2', title: 'Two', site: 'A' });
  h.touch({ url: 'u1', site: 'A' });
  assert.deepEqual(h.list().map((e) => e.url), ['u1', 'u2']);
  assert.equal(h.get('u1').title, 'One');
});

test('progress is saved, and a finished video resets to 0', (t) => {
  const { h } = open(t);
  h.touch({ url: 'u', title: 'Film', site: 'A' });
  h.setProgress('u', 600, 3600);
  assert.equal(h.get('u').position, 600);
  assert.equal(h.get('u').duration, 3600);
  h.setProgress('u', 3570, 3600); // inside the last minute
  assert.equal(h.get('u').position, 0);
});

test('unknown duration is ignored', (t) => {
  const { h } = open(t);
  h.touch({ url: 'u', site: 'A' });
  h.setProgress('u', 100, NaN);
  assert.equal(h.get('u').position, 0);
});

test('history is capped at 500 entries', (t) => {
  const { h } = open(t);
  for (let i = 0; i < 510; i++) h.touch({ url: 'u' + i, site: 'A' });
  assert.equal(h.list().length, 500);
  assert.equal(h.list()[0].url, 'u509');
});

test('forgetSince drops only what was watched since then', (t) => {
  const { h, file } = open(t);
  h.touch({ url: 'old', site: 'A' });
  h.touch({ url: 'new', site: 'A' });
  // Pin the times, so the test does not depend on the clock's resolution
  h.list().find((e) => e.url === 'old').watchedAt = 1000;
  h.list().find((e) => e.url === 'new').watchedAt = 2000;
  h.forgetSince(1500);
  assert.deepEqual(h.list().map((e) => e.url), ['old']);
  h.flush();
  assert.deepEqual(createHistory(file).list().map((e) => e.url), ['old'], 'the removal is saved');
});

test('flush writes to disk and a new store reads it back', (t) => {
  const { h, file } = open(t);
  h.touch({ url: 'u', title: 'Film', site: 'A' });
  h.setProgress('u', 120, 3600);
  h.flush();
  const again = createHistory(file);
  assert.equal(again.get('u').position, 120);
});
