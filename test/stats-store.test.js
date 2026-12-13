const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { tempDir } = require('./helpers');
const { createStats, dayKey } = require('../src/main/services/stats-store');

const at = (iso) => new Date(iso + 'T20:00:00');

test('time adds up per day and per site', (t) => {
  const s = createStats(path.join(tempDir(t), 'stats.json'));
  s.addTime('A', 600, at('2026-12-10'));
  s.addTime('B', 300, at('2026-12-10'));
  s.addTime('A', 1200, at('2026-12-11'));
  s.addFinished(at('2026-12-11'));
  const sum = s.summary(at('2026-12-11'));
  assert.equal(sum.weekTotal, 2100);
  assert.equal(sum.total, 2100);
  assert.equal(sum.finished, 1);
  assert.deepEqual(sum.topSites.map((x) => x.name), ['A', 'B']);
  assert.equal(sum.week.length, 7);
  assert.equal(sum.week[6].date, '2026-12-11');
  assert.equal(sum.week[6].sec, 1200);
  s.flush();
});

test('streak counts consecutive days with at least a minute', (t) => {
  const s = createStats(path.join(tempDir(t), 'stats.json'));
  for (const d of ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10']) s.addTime('A', 120, at(d));
  s.addTime('A', 30, at('2026-12-06')); // too short, breaks nothing after it
  assert.equal(s.summary(at('2026-12-10')).streak, 4);
  assert.equal(s.summary(at('2026-12-11')).streak, 4); // nothing yet today: counts up to yesterday
  assert.equal(s.summary(at('2026-12-12')).streak, 0);
  s.flush();
});

test('data survives a reload; clear empties it', (t) => {
  const file = path.join(tempDir(t), 'stats.json');
  const a = createStats(file);
  a.addTime('A', 90, new Date());
  a.flush();
  const b = createStats(file);
  assert.equal(b.summary().total, 90);
  b.clear();
  assert.equal(createStats(file).summary().total, 0);
});

test('dayKey uses the local calendar date', () => {
  assert.equal(dayKey(new Date(2026, 0, 5, 23, 30)), '2026-01-05');
});
