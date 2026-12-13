const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { tempDir } = require('./helpers');
const { createLibrary } = require('../src/main/services/library-store');

const item = (n) => ({ title: `  Film   ${n} `, url: `https://a.example/f${n}`, site: 'A', img: 'https://a.example/i.jpg' });

test('watch later: toggle adds then removes, titles are cleaned', (t) => {
  const lib = createLibrary(path.join(tempDir(t), 'library.json'));
  lib.toggleSaved(item(1));
  assert.equal(lib.get().saved.length, 1);
  assert.equal(lib.get().saved[0].title, 'Film 1');
  assert.ok(lib.isSaved(item(1).url));
  lib.toggleSaved(item(1));
  assert.equal(lib.get().saved.length, 0);
});

test('non-http images are dropped', (t) => {
  const lib = createLibrary(path.join(tempDir(t), 'library.json'));
  lib.toggleSaved({ ...item(1), img: 'javascript:alert(1)' });
  assert.equal(lib.get().saved[0].img, '');
});

test('playlists: create, add, move, rename, delete', (t) => {
  const lib = createLibrary(path.join(tempDir(t), 'library.json'));
  const id = lib.createPlaylist('Weekend');
  [1, 2, 3].forEach((n) => lib.togglePlaylistItem(id, item(n)));
  lib.moveItem(id, 0, 2);
  assert.deepEqual(lib.playlist(id).items.map((i) => i.url.slice(-2)), ['f2', 'f3', 'f1']);
  lib.moveItem(id, 0, 99); // out of range: ignored
  assert.equal(lib.playlist(id).items.length, 3);
  lib.renamePlaylist(id, '   ');
  assert.equal(lib.playlist(id).name, 'Weekend');
  lib.renamePlaylist(id, 'Sunday');
  assert.equal(lib.playlist(id).name, 'Sunday');
  lib.removePlaylistItem(id, item(2).url);
  assert.equal(lib.playlist(id).items.length, 2);
  lib.deletePlaylist(id);
  assert.equal(lib.get().playlists.length, 0);
});

test('data survives a reload', (t) => {
  const file = path.join(tempDir(t), 'library.json');
  const a = createLibrary(file);
  a.toggleSaved(item(1));
  a.createPlaylist('P');
  const b = createLibrary(file);
  assert.equal(b.get().saved.length, 1);
  assert.equal(b.get().playlists[0].name, 'P');
});

test('a broken file starts empty instead of crashing', (t) => {
  const file = path.join(tempDir(t), 'library.json');
  fs.writeFileSync(file, '{not json');
  assert.deepEqual(createLibrary(file).get(), { saved: [], playlists: [] });
});

