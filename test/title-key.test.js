const test = require('node:test');
const assert = require('node:assert/strict');
const { titleKey } = require('../src/renderer/scripts/shared');

test('same film with different decorations matches', () => {
  const k = titleKey('The Matrix');
  for (const t of ['The Matrix (1999)', 'the matrix', 'Watch The Matrix 1999 Online Free HD', 'The.Matrix.1080p']) {
    assert.equal(titleKey(t), k, t);
  }
});

test('different films stay apart', () => {
  assert.notEqual(titleKey('The Matrix'), titleKey('The Matrix Reloaded'));
});

test('accents and non-latin scripts', () => {
  assert.equal(titleKey('Amélie (2001)'), titleKey('Amelie'));
  assert.equal(titleKey('進撃の巨人'), '進撃の巨人');
});

test('film match: exact, other year, sequel, unrelated', () => {
  const { filmMatch, yearOf } = require('../src/renderer/scripts/shared');
  const dune = { title: 'Dune', year: '2021' };
  assert.equal(yearOf('Dune (2021)'), 2021);
  assert.equal(filmMatch('Watch Dune 2021 HD', dune), 3);
  assert.equal(filmMatch('Dune 2020', dune), 3); // release years differ by country
  assert.equal(filmMatch('Dune (1984)', dune), 2);
  assert.equal(filmMatch('Dune: Part Two (2024)', dune), 1);
  assert.equal(filmMatch('Dunes of Fire', dune), 0);
  assert.equal(filmMatch('It Ends With Us', { title: 'It', year: '2017' }), 0); // short titles: no prefix match
  assert.equal(filmMatch('Le Fabuleux Destin', { title: 'Amélie', original: 'Le Fabuleux Destin', year: '' }), 3);
});

test('durationOk buckets', () => {
  const { durationOk } = require('../src/renderer/scripts/shared.js');
  assert.ok(durationOk(0, 'short'));
  assert.ok(durationOk(300, 'short') && !durationOk(900, 'short'));
  assert.ok(durationOk(600, 'mid') && durationOk(1800, 'mid') && !durationOk(1801, 'mid'));
  assert.ok(durationOk(2400, 'long') && !durationOk(1200, 'long'));
  assert.ok(durationOk(5, 'any'));
});
