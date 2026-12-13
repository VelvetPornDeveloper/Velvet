// User library: a "watch later" list and named playlists.
// Items can come from any site: { title, url, site, img, addedAt }.
// An old "watchlist" in the file is dropped.
// Everything is persisted to a single JSON file.

const fs = require('fs');
const crypto = require('crypto');

const MAX_TITLE = 200;

function createLibrary(file) {
  let data = { saved: [], playlists: [] };
  try {
    const d = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (Array.isArray(d.saved)) data.saved = d.saved;
    if (Array.isArray(d.playlists)) data.playlists = d.playlists;
  } catch { /* first run */ }

  const save = () => {
    try { fs.writeFileSync(file, JSON.stringify(data, null, 2)); }
    catch (e) { console.error('library.json could not be saved:', e.message); }
  };

  // Keep only the fields we know, with sane types
  const normalize = (it) => ({
    title: String(it.title || it.url || '').replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE),
    url: String(it.url || ''),
    site: String(it.site || ''),
    img: /^https?:\/\//.test(it.img || '') ? String(it.img) : '',
    addedAt: Date.now(),
    ...(it.pending ? { pending: true } : {}), // site not recognised yet (shared playlist)
  });
  const playlist = (id) => data.playlists.find((p) => p.id === id);

  return {
    get: () => data,
    isSaved: (url) => data.saved.some((i) => i.url === url),

    toggleSaved(item) {
      const i = data.saved.findIndex((x) => x.url === item.url);
      if (i >= 0) data.saved.splice(i, 1); else data.saved.unshift(normalize(item));
      save();
    },
    removeSaved(url) {
      data.saved = data.saved.filter((i) => i.url !== url);
      save();
    },

    createPlaylist(name) {
      const p = { id: crypto.randomUUID(), name: String(name).slice(0, 80), items: [] };
      data.playlists.push(p);
      save();
      return p.id;
    },
    // A playlist from a shared file (items already validated)
    importPlaylist(name, items) {
      const p = { id: crypto.randomUUID(), name: String(name).slice(0, 80), items: items.map(normalize) };
      data.playlists.push(p);
      save();
      return p.id;
    },
    // Retry items whose site was not recognised: siteOf(item) -> index, siteName(index) -> name.
    // Returns how many became playable.
    resolvePending(siteOf, siteName, id) {
      let n = 0;
      for (const p of data.playlists) {
        if (id && p.id !== id) continue;
        for (const it of p.items) {
          if (!it.pending) continue;
          const i = siteOf(it);
          if (i < 0) continue;
          delete it.pending;
          it.site = siteName(i);
          n++;
        }
      }
      if (n) save();
      return n;
    },
    renamePlaylist(id, name) {
      const p = playlist(id);
      name = String(name || '').trim().slice(0, 80);
      if (p && name) { p.name = name; save(); }
    },
    deletePlaylist(id) {
      data.playlists = data.playlists.filter((p) => p.id !== id);
      save();
    },
    // Add if missing, remove if present
    togglePlaylistItem(id, item) {
      const p = playlist(id);
      if (!p) return;
      const i = p.items.findIndex((x) => x.url === item.url);
      if (i >= 0) p.items.splice(i, 1); else p.items.push(normalize(item));
      save();
    },
    removePlaylistItem(id, url) {
      const p = playlist(id);
      if (p) { p.items = p.items.filter((i) => i.url !== url); save(); }
    },
    moveItem(id, from, to) {
      const p = playlist(id);
      if (!p || from < 0 || to < 0 || from >= p.items.length || to >= p.items.length) return;
      const [it] = p.items.splice(from, 1);
      p.items.splice(to, 0, it);
      save();
    },
    playlist,
  };
}

module.exports = { createLibrary };
