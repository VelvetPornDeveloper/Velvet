// Playlist files for sharing: { type, version, name, exportedAt, items: [{ title, url, site, img }] }.
// Only public, harmless fields are written; reading validates everything (the file may come
// from anyone).
const TYPE = 'velvet-playlist';
const MAX_ITEMS = 1000;
const MAX_BYTES = 2 * 1024 * 1024;

function toFile(playlist) {
  return {
    type: TYPE,
    version: 1,
    name: playlist.name,
    exportedAt: new Date().toISOString(),
    items: playlist.items.map(({ title, url, site, img }) => ({ title, url, site, img: img || '' })),
  };
}

// Safe file name from the playlist name
function fileName(name) {
  const base = String(name || 'playlist').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'playlist';
  return base + '.velvet-playlist.json';
}

// text: file contents. siteOf(item) -> site index or -1. Items of sites this app does not know
// (yet) are kept with pending: true, to be retried later; only unsafe / duplicate addresses are
// skipped. Returns { name, items, pending, skipped } or throws Error('invalid').
function parseFile(text, siteOf) {
  if (typeof text !== 'string' || text.length > MAX_BYTES) throw new Error('invalid');
  let d;
  try { d = JSON.parse(text); } catch { throw new Error('invalid'); }
  if (!d || d.type !== TYPE || !Array.isArray(d.items)) throw new Error('invalid');
  const name = String(d.name || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  const items = [], seen = new Set();
  let skipped = 0, pending = 0;
  for (const raw of d.items.slice(0, MAX_ITEMS)) {
    const url = raw && typeof raw.url === 'string' ? raw.url.trim() : '';
    if (!/^https?:\/\/[^\s]+$/i.test(url) || url.length > 2000 || seen.has(url)) { skipped++; continue; }
    const it = {
      title: String(raw.title || url).replace(/\s+/g, ' ').trim().slice(0, 200),
      url,
      site: String(raw.site || '').slice(0, 80),
      img: typeof raw.img === 'string' && /^https?:\/\//i.test(raw.img) && raw.img.length < 2000 ? raw.img : '',
    };
    if (siteOf(it) < 0) { it.pending = true; pending++; }
    seen.add(url);
    items.push(it);
  }
  skipped += Math.max(0, d.items.length - MAX_ITEMS);
  return { name, items, pending, skipped };
}

// "Name", "Name (2)", "Name (3)"… not used by another playlist yet
function uniqueName(name, taken) {
  const set = new Set(taken.map((x) => x.toLowerCase()));
  if (!set.has(name.toLowerCase())) return name;
  for (let n = 2; ; n++) { const c = `${name} (${n})`; if (!set.has(c.toLowerCase())) return c; }
}

module.exports = { toFile, fileName, parseFile, uniqueName, TYPE };
