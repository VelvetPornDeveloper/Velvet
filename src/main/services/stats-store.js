// Local watch statistics (never sent anywhere): seconds watched and finished videos per day.
// File: { days: { "YYYY-MM-DD": { sec, finished, sites: { <site name>: sec } } } }
const fs = require('fs');

const KEEP_DAYS = 400;
const SAVE_DELAY = 5000;
const STREAK_MIN_SEC = 60; // a day counts for the streak after one minute of watching

// Local calendar date, e.g. "2026-12-11"
const dayKey = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };

function createStats(file) {
  let data = { days: {} };
  try {
    const d = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (d && typeof d.days === 'object') data = d;
  } catch { /* first run */ }

  let timer = null;
  const flush = () => {
    clearTimeout(timer); timer = null;
    // Drop days older than KEEP_DAYS
    const oldest = dayKey(addDays(new Date(), -KEEP_DAYS));
    for (const k of Object.keys(data.days)) if (k < oldest) delete data.days[k];
    try { fs.writeFileSync(file, JSON.stringify(data)); }
    catch (e) { console.error('stats.json could not be saved:', e.message); }
  };
  const save = () => { if (!timer) timer = setTimeout(flush, SAVE_DELAY); };
  const day = (now) => {
    const k = dayKey(now);
    return data.days[k] || (data.days[k] = { sec: 0, finished: 0, sites: {} });
  };

  return {
    addTime(site, sec, now = new Date()) {
      if (!(sec > 0)) return;
      const d = day(now);
      d.sec += sec;
      d.sites[site] = (d.sites[site] || 0) + sec;
      save();
    },
    addFinished(now = new Date()) { day(now).finished++; save(); },

    // Everything the statistics view shows
    summary(now = new Date()) {
      const week = [];
      for (let i = 6; i >= 0; i--) {
        const k = dayKey(addDays(now, -i));
        week.push({ date: k, sec: Math.round((data.days[k] || {}).sec || 0) });
      }
      let total = 0, finished = 0;
      const sites = {};
      for (const d of Object.values(data.days)) {
        total += d.sec; finished += d.finished || 0;
        for (const [s, sec] of Object.entries(d.sites || {})) sites[s] = (sites[s] || 0) + sec;
      }
      // Consecutive days with some watching, ending today (or yesterday if nothing yet today)
      let streak = 0;
      let cursor = ((data.days[dayKey(now)] || {}).sec || 0) >= STREAK_MIN_SEC ? now : addDays(now, -1);
      while (((data.days[dayKey(cursor)] || {}).sec || 0) >= STREAK_MIN_SEC) { streak++; cursor = addDays(cursor, -1); }
      const topSites = Object.entries(sites).sort((a, b) => b[1] - a[1]).slice(0, 8)
        .map(([name, sec]) => ({ name, sec: Math.round(sec) }));
      return {
        week, weekTotal: week.reduce((a, d) => a + d.sec, 0),
        total: Math.round(total), finished, streak, topSites, days: Object.keys(data.days).length,
      };
    },
    clear() { data = { days: {} }; flush(); },
    flush,
  };
}

module.exports = { createStats, dayKey };
