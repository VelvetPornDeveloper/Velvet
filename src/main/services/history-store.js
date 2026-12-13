// Watch history with resume positions.
// Entry: { url, title, site, img, position, duration, watchedAt }
// position/duration are seconds of the main video on that page (0 when unknown or finished).

const fs = require('fs');

const MAX_ENTRIES = 500;
const SAVE_DELAY = 2000;   // batch frequent progress updates into one write
const FINISHED_MARGIN = 60; // within the last minute counts as finished

function createHistory(file) {
  let entries = [];
  try {
    const d = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (Array.isArray(d)) entries = d;
  } catch { /* first run */ }

  let timer = null;
  const flush = () => {
    clearTimeout(timer); timer = null;
    try { fs.writeFileSync(file, JSON.stringify(entries, null, 2)); }
    catch (e) { console.error('history.json could not be saved:', e.message); }
  };
  const save = () => { clearTimeout(timer); timer = setTimeout(flush, SAVE_DELAY); };

  const find = (url) => entries.find((e) => e.url === url);

  return {
    list: () => entries,
    get: find,

    // Record a visit (moves the entry to the top)
    touch({ url, title, site, img }) {
      let e = find(url);
      if (e) entries = entries.filter((x) => x !== e);
      else e = { url, title: '', site: '', img: '', position: 0, duration: 0 };
      e.site = site || e.site;
      if (title) e.title = String(title).replace(/\s+/g, ' ').trim().slice(0, 200);
      if (/^https?:\/\//.test(img || '')) e.img = img;
      e.watchedAt = Date.now();
      entries.unshift(e);
      if (entries.length > MAX_ENTRIES) entries.length = MAX_ENTRIES;
      save();
    },

    update(url, fields) {
      const e = find(url);
      if (!e) return;
      if (fields.title) e.title = String(fields.title).replace(/\s+/g, ' ').trim().slice(0, 200);
      if (/^https?:\/\//.test(fields.img || '') && !e.img) e.img = fields.img;
      save();
    },

    // Store the playback position; a finished video resets to 0
    setProgress(url, position, duration) {
      const e = find(url);
      if (!e || !(duration > 0)) return;
      e.duration = Math.round(duration);
      e.position = position >= duration - FINISHED_MARGIN ? 0 : Math.round(position);
      e.watchedAt = Date.now();
      save();
    },

    remove(url) { entries = entries.filter((e) => e.url !== url); save(); },
    // Panic key: drop everything watched since the app started (ms timestamp)
    forgetSince(t) { entries = entries.filter((e) => !(e.watchedAt >= t)); save(); },
    clear() { entries = []; save(); },
    flush,
  };
}

module.exports = { createHistory };
