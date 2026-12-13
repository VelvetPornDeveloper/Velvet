const test = require('node:test');
const assert = require('node:assert/strict');
const { toFile, fileName, parseFile, uniqueName } = require('../src/main/services/playlist-file');

const known = (it) => (/^https:\/\/(catflix|vumeto)\./.test(it.url) ? 0 : -1);

test('export writes only public fields and round-trips', () => {
  const pl = { id: 'x', name: 'Friday night', items: [{ title: 'Dune', url: 'https://catflix.su/m/dune', site: 'Catflix', img: '', addedAt: 1, position: 99 }] };
  const f = toFile(pl);
  assert.equal(f.type, 'velvet-playlist');
  assert.deepEqual(Object.keys(f.items[0]).sort(), ['img', 'site', 'title', 'url']);
  const back = parseFile(JSON.stringify(f), known);
  assert.equal(back.name, 'Friday night');
  assert.equal(back.items.length, 1);
  assert.equal(back.skipped, 0);
});

test('import skips unsafe and duplicate items, keeps unknown-site items as pending', () => {
  const text = JSON.stringify({ type: 'velvet-playlist', version: 1, name: '  Mix  ', items: [
    { title: 'A', url: 'https://catflix.su/a', img: 'javascript:alert(1)' },
    { title: 'A again', url: 'https://catflix.su/a' },
    { title: 'Bad', url: 'javascript:alert(1)' },
    { title: 'Unknown', url: 'https://unknown.example/x' },
    { title: 'B', url: 'https://vumeto.live/b' },
  ] });
  const r = parseFile(text, known);
  assert.equal(r.name, 'Mix');
  assert.deepEqual(r.items.map((i) => i.title), ['A', 'Unknown', 'B']);
  assert.equal(r.items[0].img, '');
  assert.equal(r.items[1].pending, true);
  assert.equal(r.items[0].pending, undefined);
  assert.equal(r.pending, 1);
  assert.equal(r.skipped, 2);
});

test('wrong files are rejected', () => {
  for (const t of ['not json', '{}', JSON.stringify({ type: 'other', items: [] }), JSON.stringify({ type: 'velvet-playlist' })])
    assert.throws(() => parseFile(t, known), /invalid/);
});

test('names: safe file names and unique playlist names', () => {
  assert.equal(fileName('Fri/day: "night"'), 'Fri day night.velvet-playlist.json');
  assert.equal(uniqueName('Mix', ['mix', 'Mix (2)']), 'Mix (3)');
  assert.equal(uniqueName('New', ['Mix']), 'New');
});
