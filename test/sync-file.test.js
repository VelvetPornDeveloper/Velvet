const test = require('node:test');
const assert = require('node:assert/strict');
const s = require('../src/main/services/sync-file');

const files = { 'settings.json': { theme: 'dark', lastUrl: 'https://a.to/x', lastSite: 'A' }, 'favorites.json': ['A'] };

test('file names per profile', () => {
  assert.equal(s.fileName({ id: 'default', name: null }), 'Velvet-sync.json');
  assert.equal(s.fileName({ id: 'p1', name: 'Çocuklar Odası' }), 'Velvet-sync-Cocuklar-Odasi.json');
  assert.equal(s.fileName({ id: 'p2', name: '★★' }), 'Velvet-sync-p2.json');
});

test('device settings are not synced and do not change the hash', () => {
  const b = s.build(files, { device: 'd1', app: '1.0.0', now: 5 });
  assert.deepEqual(b.files['settings.json'], { theme: 'dark' });
  assert.equal(b.files['library.json'], null);
  const other = { ...files, 'settings.json': { ...files['settings.json'], lastUrl: 'https://b.to/' } };
  assert.equal(s.hash(files), s.hash(other));
  assert.notEqual(s.hash(files), s.hash({ ...files, 'favorites.json': ['B'] }));
});

test('parse accepts only sync files', () => {
  const b = s.build(files, { device: 'd1', app: '1', now: 5 });
  assert.deepEqual(s.parse(JSON.stringify(b)), b);
  assert.equal(s.parse('nope'), null);
  assert.equal(s.parse(JSON.stringify({ ...b, format: 'velvet-backup' })), null);
  assert.equal(s.parse(JSON.stringify({ ...b, files: [] })), null);
  assert.equal(s.parse(JSON.stringify({ ...b, savedAt: 'x' })), null);
});

test('merge keeps this device settings', () => {
  const remote = s.build({ 'settings.json': { theme: 'light' }, 'favorites.json': ['B'] }, { device: 'd2', app: '1', now: 9 });
  const out = s.merge(files, remote);
  assert.deepEqual(out['settings.json'], { theme: 'light', lastUrl: 'https://a.to/x', lastSite: 'A' });
  assert.deepEqual(out['favorites.json'], ['B']);
  assert.ok(!('library.json' in out));
});

test('decide', () => {
  const h = s.hash(files);
  const st = { device: 'd1', lastSyncedAt: 10, lastHash: h };
  assert.equal(s.decide(st, null, h), 'export');
  assert.equal(s.decide(st, { device: 'd1', savedAt: 10 }, h), 'none');
  assert.equal(s.decide(st, { device: 'd1', savedAt: 10 }, 'changed'), 'export');
  assert.equal(s.decide(st, { device: 'd2', savedAt: 11 }, h), 'import');
  assert.equal(s.decide(st, { device: 'd2', savedAt: 11 }, 'changed'), 'import');
  assert.equal(s.decide(st, { device: 'd2', savedAt: 9 }, h), 'none');
  assert.equal(s.decide(st, { device: 'd2', savedAt: 9 }, 'changed'), 'export');
});
