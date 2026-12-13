// How well each site works on this computer, learned from searches (site-scores.json):
// how often it answers, how often it has results, how fast. Recent searches count most.
// Entry per site name: { ok, hit, ms, n, at }
const fs = require('fs');

const ALPHA = 0.25;          // weight of the newest search
const SAVE_DELAY = 3000;
const PRIOR = { ok: 0.8, hit: 0.3, ms: 8000, n: 0 }; // a site never searched yet
const MAX_AGE = 90 * 864e5;  // forget sites not searched for 90 days
const FAIL_MIN = 4;          // searches before a site can count as failing
const FAIL_RETRY = 7 * 864e5; // a failing site is searched again after this long

const ewma = (old, v) => old + ALPHA * (v - old);

// 0..1: answering matters most, then having results, then speed
function scoreOf(e) {
  const s = e || PRIOR;
  const speed = Math.max(0, Math.min(1, 1 - (s.ms - 2000) / 18000));
  return Math.round((0.55 * s.ok + 0.3 * s.hit + 0.15 * speed) * 1000) / 1000;
}

function createSiteScores(file, now = Date.now) {
  let data = {};
  try { const d = JSON.parse(fs.readFileSync(file, 'utf8')); if (d && typeof d === 'object' && !Array.isArray(d)) data = d; } catch { /* first run */ }
  for (const [k, e] of Object.entries(data)) if (!e || now() - (e.at || 0) > MAX_AGE) delete data[k];
  let timer = null;
  const flush = () => {
    clearTimeout(timer); timer = null;
    try { fs.writeFileSync(file, JSON.stringify(data)); } catch (e) { console.error('site-scores.json could not be saved:', e.message); }
  };
  return {
    // One site answered a search (or failed / timed out)
    record(name, { ok, found, ms }) {
      if (!name) return;
      const e = data[name] || { ...PRIOR };
      e.ok = ewma(e.ok, ok ? 1 : 0);
      if (ok) {
        e.hit = ewma(e.hit, found ? 1 : 0);
        if (ms > 0) e.ms = ewma(e.ms, Math.min(ms, 30000));
      }
      e.n = (e.n || 0) + 1;
      e.at = now();
      data[name] = e;
      clearTimeout(timer); timer = setTimeout(flush, SAVE_DELAY);
    },
    score: (name) => scoreOf(data[name]),
    // Searched at least FAIL_MIN times lately and almost never answered or had results: skipped
    // by searches until FAIL_RETRY has passed since its last search, then tried again
    failing(name) {
      const e = data[name];
      return !!e && (e.n || 0) >= FAIL_MIN && (e.ok < 0.2 || e.hit < 0.05) && now() - (e.at || 0) < FAIL_RETRY;
    },
    // For the search page: { score, ok, ms, n } or null when the site was never searched
    info: (name) => (data[name] ? { score: scoreOf(data[name]), ok: Math.round(data[name].ok * 100), ms: Math.round(data[name].ms), n: data[name].n } : null),
    clear() { data = {}; flush(); },
    flush,
  };
}

module.exports = { createSiteScores, scoreOf, PRIOR };
