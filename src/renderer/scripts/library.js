// ==================== stats.js ====================
// Library → Statistics: watch time, finished videos, streak, last 7 days, top sites.
// Part of this page; plain script sharing the page globals. Loaded before library.js.

// ---------- Statistics view ----------
const hm = (sec) => {
  const h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60);
  return h ? (T.hoursMinutes || '{h} h {m} min').replace('{h}', h).replace('{m}', m) : (T.minutes || '{m} min').replace('{m}', m);
};
function renderStats() {
  api.statsGet().then((s) => {
    const box = $('stats');
    box.innerHTML = '';
    const tile = (value, label) => {
      const d = document.createElement('div'); d.className = 'stat-tile';
      const v = document.createElement('div'); v.className = 'stat-value'; v.textContent = value;
      const l = document.createElement('div'); l.className = 'stat-label'; l.textContent = label;
      d.append(v, l); return d;
    };
    const tiles = document.createElement('div'); tiles.className = 'stat-tiles';
    tiles.append(tile(hm(s.weekTotal), T.statsWeek), tile(hm(s.total), T.statsTotal),
      tile(String(s.finished), T.statsFinished), tile(String(s.streak), T.statsStreak));
    box.appendChild(tiles);

    // Last 7 days as bars
    const h2 = (key) => { const h = document.createElement('h2'); h.className = 'section-title'; h.textContent = T[key]; return h; };
    box.appendChild(h2('statsLast7'));
    const chart = document.createElement('div'); chart.className = 'stat-chart';
    const max = Math.max(60, ...s.week.map((d) => d.sec));
    for (const d of s.week) {
      const col = document.createElement('div'); col.className = 'stat-col';
      col.title = d.date + ' · ' + hm(d.sec);
      const bar = document.createElement('div'); bar.className = 'stat-bar'; bar.style.height = (100 * d.sec / max) + '%';
      const lab = document.createElement('div'); lab.className = 'stat-day';
      lab.textContent = new Date(d.date + 'T12:00').toLocaleDateString(document.documentElement.lang, { weekday: 'short' });
      const val = document.createElement('div'); val.className = 'stat-day-value'; val.textContent = d.sec ? hm(d.sec) : '';
      col.append(val, bar, lab); chart.appendChild(col);
    }
    box.appendChild(chart);

    box.appendChild(h2('statsTopSites'));
    if (!s.topSites.length) {
      const p = document.createElement('p'); p.className = 'empty'; p.textContent = T.statsEmpty; box.appendChild(p);
    }
    const top = s.topSites[0] ? s.topSites[0].sec : 1;
    for (const site of s.topSites) {
      const row = document.createElement('div'); row.className = 'stat-site';
      const n = document.createElement('span'); n.textContent = site.name;
      const meter = document.createElement('div'); meter.className = 'stat-meter';
      const fill = document.createElement('div'); fill.style.width = (100 * site.sec / top) + '%'; meter.appendChild(fill);
      const v = document.createElement('span'); v.className = 'stat-site-value'; v.textContent = hm(site.sec);
      row.append(n, meter, v); box.appendChild(row);
    }
    const note = document.createElement('p'); note.className = 'desc'; note.textContent = T.statsNote; box.appendChild(note);
  });
}
$('clearStats').addEventListener('click', () => api.statsClear());

// ==================== library.js ====================
// Library screen: watch later, history (with resume info) and playlists.
// Talks to the main process only through window.api (see src/preload/index.js).

let T = {}, data = { saved: [], playlists: [], history: [] }, view = 'continue', shownView = null; // 'continue', 'saved', 'history' or a playlist id
const FIXED = ['continue', 'saved', 'history', 'stats'];
const PAGES = { stats: 'stats' }; // views with their own container

const currentList = () => view === 'stats' ? { name: T.stats, items: [] }
  : view === 'continue' ? { name: T.continueWatching, items: inProgress(data.history) }
  : view === 'saved' ? { name: T.savedFilms, items: data.saved }
  : view === 'history' ? { name: T.history, items: data.history || [] }
  : data.playlists.find((p) => p.id === view);

function render() {
  if (!FIXED.includes(view) && !data.playlists.some((p) => p.id === view)) view = 'continue';
  $('continueCount').textContent = inProgress(data.history).length || '';
  $('savedCount').textContent = data.saved.length || '';
  $('historyCount').textContent = (data.history || []).length || '';
  // Sidebar
  const nav = $('playlistNav');
  nav.innerHTML = '';
  for (const p of data.playlists) {
    const b = document.createElement('button');
    b.className = 'lib-nav';
    b.dataset.list = p.id;
    b.append(icon('play'), ' ' + p.name + ' ');
    const c = document.createElement('span'); c.className = 'lib-count'; c.textContent = p.items.length || '';
    b.appendChild(c);
    nav.appendChild(b);
  }
  document.querySelectorAll('.lib-nav').forEach((b) => b.classList.toggle('active', b.dataset.list === view));

  // Header
  const list = currentList();
  const isPl = !FIXED.includes(view);
  const isHistory = view === 'history' || view === 'continue';
  $('clearHistory').hidden = view !== 'history' || !list.items.length;
  $('title').textContent = list.name;
  $('title').hidden = false; $('renameInput').hidden = true;
  $('rename').hidden = $('delete').hidden = !isPl;
  $('exportPlaylist').hidden = !isPl || !list.items.length;
  const pendingCount = isPl ? list.items.filter((x) => x.pending).length : 0;
  $('retryPending').hidden = !pendingCount;
  setIconText($('retryPending'), 'refresh', (T.playlistRetryAll || '{n}').replace('{n}', pendingCount));
  $('playAll').hidden = !isPl || !list.items.length;
  $('clearStats').hidden = view !== 'stats';
  for (const id of Object.values(PAGES)) $(id).hidden = view !== id;
  $('grid').hidden = !!PAGES[view];
  $('empty').textContent = T.libraryEmpty;
  $('empty').hidden = list.items.length > 0 || !!PAGES[view];
  if (view === 'stats') renderStats();
  shownView = view;

  // Items
  const grid = $('grid');
  grid.innerHTML = '';
  list.items.forEach((it, i) => {
    const cell = document.createElement('div');
    cell.className = 'result-cell' + (it.pending ? ' pending' : '');
    const b = document.createElement('button');
    b.className = 'result';
    b.title = it.title + '\n' + it.url;
    const thumb = document.createElement('div');
    thumb.className = 'thumb';
    if (it.img) {
      const img = document.createElement('img');
      img.src = it.img; img.loading = 'lazy'; img.referrerPolicy = 'no-referrer'; img.alt = '';
      img.addEventListener('error', () => img.remove());
      thumb.appendChild(img);
    }
    const title = document.createElement('span'); title.className = 'result-title'; title.textContent = it.title;
    const site = document.createElement('span'); site.className = 'result-site';
    // Shared playlist item whose site this app does not know (yet)
    if (it.pending) site.append(icon('hourglass'), ' ' + T.playlistPending + (it.site ? ' · ' + it.site : ''));
    else site.textContent = it.site;
    b.append(thumb, title, site);
    // Resume info: progress bar on the cover + "Continue from 12:34"
    if (it.position > 0 && it.duration > 0) {
      const bar = document.createElement('div'); bar.className = 'progress-bar';
      const fill = document.createElement('div'); fill.style.width = Math.min(100, 100 * it.position / it.duration) + '%';
      bar.appendChild(fill); thumb.appendChild(bar);
      const res = document.createElement('span'); res.className = 'result-resume';
      res.textContent = (T.resumeAt || '{t}').replace('{t}', fmtTime(it.position)) + ' / ' + fmtTime(it.duration);
      b.appendChild(res);
    }
    b.addEventListener('click', () => api.openItem(it, isPl ? view : undefined));

    const tools = document.createElement('div');
    tools.className = 'item-tools';
    const tool = (name, tip, fn) => {
      const t = document.createElement('button'); t.append(icon(name)); t.title = tip; t.setAttribute('aria-label', tip);
      t.addEventListener('click', (e) => { e.stopPropagation(); fn(); }); tools.appendChild(t);
    };
    tool('plus', T.addToPlaylist, () => api.itemMenu(it));
    if (isPl) {
      if (it.pending) tool('refresh', T.playlistRetry, () => api.libraryAction('retryPending', { id: view }));
      if (i > 0) tool('up', T.moveUp, () => api.libraryAction('moveItem', { id: view, from: i, to: i - 1 }));
      if (i < list.items.length - 1) tool('down', T.moveDown, () => api.libraryAction('moveItem', { id: view, from: i, to: i + 1 }));
      tool('close', T.remove, () => api.libraryAction('removeFromPlaylist', { id: view, url: it.url }));
    } else if (isHistory) {
      tool('close', T.remove, () => api.libraryAction('removeHistory', { url: it.url }));
    } else {
      tool('close', T.remove, () => api.libraryAction('removeSaved', { url: it.url }));
    }
    cell.append(b, tools);
    grid.appendChild(cell);
  });
}

function applyI18n(p) {
  T = p.strings;
  translatePage(p);
  render();
}

document.addEventListener('click', (e) => {
  const nav = e.target.closest('.lib-nav');
  if (nav) { view = nav.dataset.list; render(); }
});
$('newPlaylist').addEventListener('click', () => api.libraryAction('createPlaylist', {}));
// Share a playlist with friends as a small file
$('exportPlaylist').addEventListener('click', () => api.playlistExport(view));
$('retryPending').addEventListener('click', () => api.libraryAction('retryPending', { id: view }));
// Short notices (retry results) in the import status line
api.onToast((msg) => {
  const st = $('importStatus');
  st.textContent = typeof msg === 'string' ? msg : msg.text;
  st.hidden = false;
  setTimeout(() => { st.hidden = true; }, 6000);
});
$('importPlaylist').addEventListener('click', async () => {
  const r = await api.playlistImport();
  if (!r.ok) return;
  view = r.id;
  render();
  const st = $('importStatus');
  st.textContent = (T.playlistImported || '{n}').replace('{name}', r.name).replace('{n}', r.count)
    + (r.pending ? ' · ' + (T.playlistImportedPending || '{n}').replace('{n}', r.pending) : '')
    + (r.skipped ? ' · ' + (T.playlistSkipped || '{n}').replace('{n}', r.skipped) : '');
  st.hidden = false;
  setTimeout(() => { st.hidden = true; }, 8000);
});
$('playAll').addEventListener('click', () => {
  const list = currentList();
  if (list.items.length) api.openItem(list.items[0], view);
});
$('clearHistory').addEventListener('click', () => api.libraryAction('clearHistory'));
$('delete').addEventListener('click', () => api.libraryAction('deletePlaylist', { id: view }));
// Inline rename (window.prompt is not available in Electron)
$('rename').addEventListener('click', () => {
  const inp = $('renameInput');
  inp.value = currentList().name;
  $('title').hidden = true; inp.hidden = false; inp.focus(); inp.select();
});
const commitRename = () => {
  const inp = $('renameInput');
  if (inp.hidden) return;
  const name = inp.value.trim();
  if (name) api.libraryAction('renamePlaylist', { id: view, name });
  else render();
};
$('renameInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') commitRename();
  if (e.key === 'Escape') { e.stopPropagation(); render(); }
});
$('renameInput').addEventListener('blur', commitRename);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && $('renameInput').hidden) api.togglePanel('library', false);
});

api.onLibrary((d) => { data = d; render(); });
api.onLibraryView((v) => { view = v; render(); });
// Progress changes in the background; refresh whenever the library is shown
api.onPanelShown(() => api.libraryGet().then((d) => { data = d; render(); }));
api.onI18n(applyI18n);
Promise.all([api.libraryGet(), api.i18n()]).then(([d, p]) => { data = d; applyI18n(p); });
