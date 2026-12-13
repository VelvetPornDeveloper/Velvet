const test = require('node:test');
const assert = require('node:assert/strict');
const { fuzzyMatch, fuzzyFilter } = require('../src/renderer/scripts/shared');

test('characters must appear in order', () => {
  assert.ok(fuzzyMatch('vmt', 'Vumeto').score >= 0);
  assert.equal(fuzzyMatch('tmv', 'Vumeto').score, -1);
  assert.deepEqual(fuzzyMatch('vum', 'Vumeto').hits, [0, 1, 2]);
});

test('word starts and prefixes rank higher', () => {
  const names = fuzzyFilter('mo', [{ label: 'Hydrahd Movies' }, { label: 'Movie Box' }, { label: 'Gomovies' }]).map((x) => x.item.label);
  assert.equal(names[0], 'Movie Box');
  assert.ok(names.indexOf('Hydrahd Movies') < names.indexOf('Gomovies'));
});

test('accents are ignored and rank boosts favorites', () => {
  assert.ok(fuzzyMatch('ayarlar', 'Ayarlar').score >= 0);
  assert.ok(fuzzyMatch('amelie', 'Amélie').score >= 0);
  const r = fuzzyFilter('cat', [{ label: 'Catflix' }, { label: 'Catflix Mirror', rank: 0 }, { label: 'Cat TV', rank: 30 }]);
  assert.equal(r[0].item.label, 'Cat TV');
});

test('empty query returns items unchanged, limited', () => {
  const items = Array.from({ length: 80 }, (_, i) => ({ label: 'Site ' + i }));
  assert.equal(fuzzyFilter('', items, 50).length, 50);
});
