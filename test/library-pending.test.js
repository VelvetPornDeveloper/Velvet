const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { tempDir } = require('./helpers');
const { createLibrary } = require('../src/main/services/library-store');

test('pending playlist items become playable once their site is known', (t) => {
  const file = path.join(tempDir(t), 'library.json');
  const lib = createLibrary(file);
  const id = lib.importPlaylist('Shared', [
    { title: 'A', url: 'https://known.example/a', site: 'Known' },
    { title: 'B', url: 'https://new-mirror.example/b', site: 'Old name', pending: true },
  ]);
  const sites = ['Known'];
  const siteOf = (it) => sites.findIndex((s) => it.url.includes(s.toLowerCase().replace(' ', '-')));
  assert.equal(lib.resolvePending(siteOf, (i) => sites[i]), 0);
  assert.equal(lib.playlist(id).items[1].pending, true);
  sites.push('New mirror'); // e.g. the site moved to this domain
  assert.equal(lib.resolvePending(siteOf, (i) => sites[i]), 1);
  const b = createLibrary(file).playlist(id).items[1];
  assert.equal(b.pending, undefined);
  assert.equal(b.site, 'New mirror');
});
