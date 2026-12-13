// Multi-site search: starts the search engine and streams results to the search panel.
// Searches are remembered in memory while the app runs; the ones the user saves (☆) are kept on
// disk per profile and can be run again later.
// Recent searches are remembered in memory only: repeating a query
// with the same scope shows the earlier results at once; the search screen lists recent searches.
const { ipcMain, app, Notification } = require('electron');
const { t } = require('../i18n');
const { settings } = require('../settings');
const { globalFile, readJson, writeJson } = require('../store');
const { sites, siteAllows, isUsable, favorites } = require('../catalog');
const { ownWindows, antiPopupScript } = require('../security');
const { createSearchEngine } = require('../services/search-engine');
const { createSiteScores } = require('../services/site-scores');

const analytics = require('../analytics');
const bus = require('../bus');

const MAX_RECENT = 30;
const MAX_SAVED = 100;
const SAVED_FILE = 'saved-searches.json';

// Saved searches of the active profile, kept on disk: [{ q, at }] newest first
const readSaved = () => {
  const list = readJson(SAVED_FILE, []);
  return Array.isArray(list) ? list.filter((x) => x && typeof x.q === 'string' && x.q.trim()) : [];
};
function toggleSaved(q, on) {
  q = String(q || '').trim().slice(0, 100);
  if (!q) return readSaved();
  const old = readSaved().find((x) => x.q.toLowerCase() === q.toLowerCase());
  const list = readSaved().filter((x) => x !== old && x.q.toLowerCase() !== q.toLowerCase());
  if (on) list.unshift(old || { q, at: Date.now() });
  list.length = Math.min(list.length, MAX_SAVED);
  writeJson(SAVED_FILE, list);
  return list;
}

// Saved searches are checked again in the background; new videos are counted and announced.
// Only favorites and the sites that work best are checked, a few at a time, in their own hidden
// windows (never in the way of a search the user runs).
const WATCH_FIRST = 2 * 60 * 1000;      // first check after start-up
const WATCH_EVERY = 3 * 60 * 60 * 1000; // then each saved search at most this often
const WATCH_SITES = 25;
const WATCH_SEEN = 600;                 // remembered links per saved search
function updateSaved(q, fn) {
  const list = readSaved();
  const e = list.find((x) => x.q.toLowerCase() === String(q).toLowerCase());
  if (!e) return list;
  fn(e);
  writeJson(SAVED_FILE, list);
  return list;
}

// "Some Title - Site Name | Free Porn" -> search words for videos like it
const STOP = new Set(('the a an and or of in on at to for with from by is are was be this that my your her his '
  + 'their our me you she he it its free porn porno video videos movie sex xxx hd full watch online tube new '
  + 'best hot amateur 1080p 720p 4k').split(' '));
function similarQuery(title) {
  const main = String(title || '').split(/\s[-|–—•:]\s/)[0];
  const words = main.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}\s']/gu, ' ').split(/\s+/)
    .filter((w) => w.length > 2 && !STOP.has(w) && !/^\d+$/.test(w));
  return [...new Set(words)].slice(0, 3).join(' ');
}

function registerSearch({ ui, nav }) {
  const engine = createSearchEngine({
    sites, ownWindows, siteAllows, antiPopupScript,
    cacheFile: globalFile('search-templates.json'),
  });
  const toSearch = (ch, payload) => ui.toPanel('search', ch, payload);
  // What each site did in earlier searches on this computer: reliable sites are searched and
  // listed first
  const scores = createSiteScores(globalFile('site-scores.json'));
  // Destroy the hidden search windows when the app quits
  app.on('before-quit', () => { engine.stop(); scores.flush(); });

  // ---------- Session memory ----------
  // { key, begin, results[], done, stopped, at } newest first
  const recent = [];
  let live = null; // entry of the search that is running now
  // Same query in the same groups = the same search. Not the site order: it changes while a search
  // runs (site scores), and a running search must not restart when the query is sent again
  const keyOf = (q) => q.toLowerCase() + '|' + [...settings.searchGroups].sort().join(',') + '|' + (settings.searchSort || 'relevance');
  const summary = () => recent.map((e) => ({
    key: e.key, q: e.begin.q, at: e.at, done: e.done, stopped: e.stopped,
    total: e.begin.total, found: e.results.filter((r) => r.items.length).length,
  }));
  const broadcastRecent = () => {
    const list = summary();
    toSearch('search-recent', list);
    ui.toToolbar('search-recent', list);
    bus.emit('state'); // the toolbar's Results button
  };
  const remember = (entry) => {
    const i = recent.findIndex((e) => e.key === entry.key);
    if (i >= 0) recent.splice(i, 1);
    recent.unshift(entry);
    recent.length = Math.min(recent.length, MAX_RECENT);
  };

  // Show a remembered search without running it again
  function replay(entry) {
    if (live && live !== entry) { engine.stop(); live.done = true; live.stopped = true; live = null; }
    const begin = { ...entry.begin, cached: entry.done, at: entry.at };
    toSearch('search-begin', begin);
    for (const r of entry.results) toSearch('search-result', r);
    if (entry.done) toSearch('search-done', { id: entry.begin.id, stopped: entry.stopped });
    ui.toToolbar('search-begin', entry.begin);
    ui.showPanel('search');
    remember(entry);
    broadcastRecent();
  }

  // "cosplay -anime": the sites are searched for "cosplay"; results with "anime" in the title are
  // hidden, as are results with any word from the "Hide results with these words" setting
  function parseQuery(q) {
    const pos = [], neg = [];
    for (const w of q.split(/\s+/)) {
      if (/^-\S/.test(w)) neg.push(w.slice(1).toLowerCase());
      else if (w) pos.push(w);
    }
    return { text: pos.join(' '), hide: [...new Set([...neg, ...(settings.excludeWords || [])])] };
  }
  const keepOnly = (hide) => (items) => (hide.length
    ? items.filter((it) => { const t = String(it.title || '').toLowerCase(); return !hide.some((w) => t.includes(w)); })
    : items);

  function runSearch(q, fresh) {
    q = String(q || '').trim().slice(0, 100);
    const { text, hide } = parseQuery(q);
    if (!text) return;
    const keep = keepOnly(hide);
    // Only the groups chosen on the search screen (empty = every group)
    const inScope = (i) => !settings.searchGroups.length || settings.searchGroups.includes(sites[i].group);
    // Favorites first (in favorite order), then every other enabled site, the ones that work
    // best on this computer first
    const favIdx = favorites.indexes().filter((i) => inScope(i) && isUsable(sites[i]));
    const candidates = sites.map((_s, i) => i).filter((i) => !favIdx.includes(i) && isUsable(sites[i]) && inScope(i));
    // Sites that gave nothing in recent searches are skipped for a while (never favorites)
    const rest = settings.skipFailingSites === false ? candidates : candidates.filter((i) => !scores.failing(sites[i].name));
    const skipped = candidates.length - rest.length;
    const order = [...favIdx, ...rest.sort((a, b) => scores.score(sites[b].name) - scores.score(sites[a].name))];
    if (!order.length) return;

    const key = keyOf(q);
    const known = recent.find((e) => e.key === key);
    if (known && !fresh && (known.done || known === live)) { analytics.track('search', { sites: order.length, cached: 1 }); return replay(known); }
    analytics.track('search', { sites: order.length, cached: 0 });

    if (live) { live.done = true; live.stopped = true; }
    const entry = { key, text, hide, begin: null, results: [], done: false, stopped: false, at: Date.now() };
    live = entry;
    const id = engine.start(text, order,
      (r) => {
        // Scores count what the site gave; the hidden words only change what is shown
        if (r.status !== 'stopped') scores.record(sites[r.site].name, { ok: r.status === 'ok', found: r.items.length > 0, ms: r.ms });
        r = { ...r, items: keep(r.items) };
        entry.results.push(r); toSearch('search-result', r);
      },
      (d) => {
        entry.done = true; if (live === entry) live = null; toSearch('search-done', d); broadcastRecent();
        bus.emit('search-ran', q, entry.results.flatMap((r) => r.items.map((it) => it.url)));
      },
      settings.searchConcurrency,
      (a) => toSearch('search-active', a),
      settings.searchSort || 'relevance');
    const reliability = {};
    for (const i of order) { const x = scores.info(sites[i].name); if (x) reliability[i] = x; }
    entry.begin = { id, q, total: order.length, favorites: favIdx, reliability, skipped, hidden: hide, sort: settings.searchSort || 'relevance' };
    remember(entry);
    toSearch('search-begin', entry.begin);
    ui.toToolbar('search-begin', entry.begin); // keeps the toolbar box in sync
    ui.showPanel('search');
    broadcastRecent();
  }

  ipcMain.on('search-start', (_e, q, opts) => runSearch(q, !!(opts && opts.fresh)));
  ipcMain.on('search-stop', () => {
    engine.stop();
    if (live) { live.done = true; live.stopped = true; live = null; }
    toSearch('search-done', { stopped: true });
    broadcastRecent();
  });
  ipcMain.handle('search-recent', () => summary());
  bus.on('search-concurrency', (n) => engine.setConcurrency(n));
  ipcMain.on('search-restore', (_e, key) => { const e = recent.find((x) => x.key === key); if (e) replay(e); });
  ipcMain.on('search-forget', (_e, key) => {
    if (key) { const i = recent.findIndex((x) => x.key === key && x !== live); if (i >= 0) recent.splice(i, 1); }
    else recent.splice(0, recent.length, ...(live ? [live] : []));
    broadcastRecent();
  });
  // ---------- Saved searches (on disk, per profile) ----------
  const broadcastSaved = (list) => { toSearch('search-saved', list); ui.toToolbar('search-saved', list); };
  ipcMain.handle('search-saved', () => readSaved());
  ipcMain.on('search-save', (_e, q, on) => {
    broadcastSaved(toggleSaved(q, on !== false));
    analytics.track(on === false ? 'search_unsave' : 'search_save', {});
  });
  // ---------- More pages ----------
  // sites: site indexes, or null for every site that has results and another page
  ipcMain.on('search-more', (_e, list) => {
    const entry = recent[0];
    if (!entry || !entry.begin) return;
    entry.pages = entry.pages || {};
    entry.loadingMore = entry.loadingMore || new Set();
    const pageOf = (site) => {
      if (site in entry.pages) return entry.pages[site];
      const r = entry.results.find((x) => x.site === site && x.page);
      return r ? r.page : null;
    };
    const wanted = Array.isArray(list)
      ? list.map(Number)
      : [...new Set(entry.results.filter((r) => r.items.length).map((r) => r.site))];
    const requests = [];
    for (const site of wanted) {
      const page = pageOf(site);
      if (!page || entry.loadingMore.has(site)) continue;
      const seen = new Set();
      for (const r of entry.results) if (r.site === site) for (const it of r.items) seen.add(it.url);
      entry.loadingMore.add(site);
      requests.push({ site, page, seen });
    }
    if (!requests.length) return;
    toSearch('search-more-begin', { id: entry.begin.id, sites: requests.map((r) => r.site) });
    engine.more(entry.text || entry.begin.q, requests, (r) => {
      entry.loadingMore.delete(r.site);
      entry.pages[r.site] = r.items.length ? r.page : null; // null: no further page
      const items = keepOnly(entry.hide || [])(r.items);
      const res = { id: entry.begin.id, site: r.site, items, page: entry.pages[r.site], status: r.status, more: true };
      if (r.items.length) entry.results.push(res);
      if (recent[0] === entry) toSearch('search-result', res);
    }, () => { entry.loadingMore.clear(); });
    analytics.track('search_more', { sites: requests.length });
  });

  // ---------- Watching saved searches ----------
  const watchEngine = createSearchEngine({
    sites, ownWindows, siteAllows, antiPopupScript,
    cacheFile: globalFile('watch-templates.json'),
  });
  app.on('before-quit', () => watchEngine.stop());
  let watching = false;
  const notify = (q, n) => {
    if (!Notification.isSupported()) return;
    const discreet = settings.privateMode || settings.neutralTitle;
    const note = new Notification({
      title: discreet ? 'Browser' : 'Velvet',
      body: discreet ? (t('watchNewDiscreet') || '{n} new').replace('{n}', n)
        : (t('watchNew') || '{n} new: {q}').replace('{n}', n).replace('{q}', q),
      silent: true,
    });
    note.on('click', () => { ui.win.show(); ui.win.focus(); runSearch(q, true); });
    note.show();
  };
  function checkOne(item) {
    return new Promise((resolve) => {
      const { text, hide } = parseQuery(item.q);
      const keep = keepOnly(hide);
      const favIdx = favorites.indexes().filter((i) => isUsable(sites[i]));
      const rest = sites.map((_s, i) => i)
        .filter((i) => !favIdx.includes(i) && isUsable(sites[i]) && !scores.failing(sites[i].name))
        .sort((a, b) => scores.score(sites[b].name) - scores.score(sites[a].name));
      const order = [...favIdx, ...rest].slice(0, Math.max(WATCH_SITES, favIdx.length));
      const found = [];
      if (!text || !order.length) return resolve(null);
      watchEngine.start(text, order, (r) => { for (const it of keep(r.items)) found.push(it.url); },
        () => resolve(found), 3, () => {}, 'newest');
    });
  }
  async function watchTick() {
    if (watching) return;
    watching = true;
    try {
      const due = readSaved().filter((x) => !(Date.now() - (x.checkedAt || 0) < WATCH_EVERY))
        .sort((a, b) => (a.checkedAt || 0) - (b.checkedAt || 0));
      for (const item of due) {
        const urls = await checkOne(item);
        if (!urls) continue;
        let fresh = 0;
        const list = updateSaved(item.q, (e) => {
          const seen = new Set(e.seen || []);
          const first = !e.seen; // the first check only learns what exists
          fresh = first ? 0 : urls.filter((u) => !seen.has(u)).length;
          e.seen = [...new Set([...urls, ...(e.seen || [])])].slice(0, WATCH_SEEN);
          e.newCount = (e.newCount || 0) + fresh;
          e.checkedAt = Date.now();
        });
        broadcastSaved(list);
        if (fresh) notify(item.q, fresh);
      }
    } catch (e) { console.error('saved search check failed:', e.message); }
    finally { watching = false; }
  }
  setTimeout(() => { watchTick(); setInterval(watchTick, 15 * 60 * 1000).unref(); }, WATCH_FIRST).unref();
  // Running a saved search marks its new videos as seen
  bus.on('search-ran', (q, urls) => {
    if (!readSaved().some((x) => x.q.toLowerCase() === q.toLowerCase())) return;
    broadcastSaved(updateSaved(q, (e) => {
      e.newCount = 0;
      e.seen = [...new Set([...urls, ...(e.seen || [])])].slice(0, WATCH_SEEN);
    }));
  });

  // ---------- Similar videos ----------
  // Searches for the main words of the video that is open now
  function similar() {
    const q = similarQuery(ui.wc.getTitle());
    if (q) runSearch(q, false);
    return q;
  }
  ipcMain.on('search-similar', () => similar());

  ipcMain.on('open-result', (_e, i, url) => {
    engine.setBackground(true); // watching a result: the search goes on with 10% of its workers
    nav.openSite(i, url, false, { fromSearch: true });
  });
  bus.on('panel-shown', (name) => { if (name === 'search') engine.setBackground(false); });

  return { similar, run: (q) => runSearch(q, false), runFresh: (q) => runSearch(q, true), get hasResults() { return recent.length > 0; } };
}

module.exports = { registerSearch, similarQuery };
