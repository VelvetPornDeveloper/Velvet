// ==================== state.js ====================
// Search screen state shared by its scripts (state.js, scope.js, results.js, filters.js,
// search.js). They are plain scripts sharing the page's global scope; load order is set in
// index.html. Talks to the main process only through window.api (see src/preload/index.js).

let T = {}, sites = [], run = null; // run: { id, total, done, found, favs:Set, results: [{ site, it }] }
let viewMode = 'sites';             // 'sites' (one card per site) or 'titles' (merged by title)

function applyI18n(p) {
  T = p.strings;
  translatePage(p);
  renderProgress();
  renderScope();
  renderRecent();
  renderSaved();
  if (run) renderFilters();
}

// Progress of the search, or of "More" pages while they load: a percentage, a bar and a line of text
function renderProgress() {
  const box = $('progress'), bar = $('bar'), pct = $('progressPct');
  if (!run) { box.textContent = ''; pct.textContent = ''; bar.style.width = '0'; document.body.classList.remove('loading-more'); return; }
  const m = run.more;
  const moreRunning = !!(m && m.done < m.total);
  let done, total, text;
  if (m && (moreRunning || run.done >= run.total)) {
    done = m.done; total = m.total;
    text = (T.searchMoreProgress || '{done} / {total} · +{found}')
      .replace('{done}', m.done).replace('{total}', m.total).replace('{found}', m.found);
  } else {
    done = run.done; total = run.total;
    text = (T.searchProgress || '')
      .replace('{done}', run.done).replace('{total}', run.total).replace('{found}', run.found)
      + (run.active ? ' · ' + (T.searchActive || '{n}').replace('{n}', run.active) : '')
      + (run.sort && run.sort !== 'relevance' ? ' · ' + (T.searchSorted || '{n}').replace('{n}', run.sortedCount || 0) : '')
      + (run.skipped ? ' · ' + (T.searchSkipped || '{n}').replace('{n}', run.skipped) : '')
      + (run.hidden && run.hidden.length ? ' · ' + (T.searchHidden || '{words}').replace('{words}', run.hidden.join(', ')) : '');
  }
  const p = total ? Math.round(100 * done / total) : 0;
  pct.textContent = total ? p + '%' : '';
  box.textContent = text;
  bar.style.width = p + '%';
  document.body.classList.toggle('loading-more', moreRunning);
}

// ==================== scope.js ====================
// Search page: recent searches and the groups to search in.
// Part of the search page; shares its globals (see state.js). Loaded before search.js.

// ---------- Recent searches (kept in memory while the app runs) ----------
let recent = [];
function renderRecent() {
  const box = $('recentChips');
  box.innerHTML = '';
  for (const r of recent) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip' + (run && run.q && run.q.toLowerCase() === r.q.toLowerCase() && r.key === run.key ? ' on' : '');
    b.textContent = r.q + (r.done ? ' · ' + r.found : ' …');
    b.title = new Date(r.at).toLocaleTimeString(document.documentElement.lang) + ' · ' + (T.searchProgress || '')
      .replace('{done}', r.total).replace('{total}', r.total).replace('{found}', r.found);
    b.addEventListener('click', () => api.searchRestore(r.key));
    b.addEventListener('auxclick', (e) => { if (e.button === 1) api.searchForget(r.key); });
    b.addEventListener('contextmenu', (e) => { e.preventDefault(); api.searchForget(r.key); });
    box.appendChild(b);
  }
  $('recentRow').hidden = !recent.length;
}
// ---------- Saved searches (kept on disk; click runs the search again) ----------
let saved = [];
const isSaved = (q) => !!q && saved.some((x) => x.q.toLowerCase() === q.trim().toLowerCase());
function renderSaved() {
  const box = $('savedChips');
  box.innerHTML = '';
  for (const r of saved) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip' + (run && run.q && run.q.toLowerCase() === r.q.toLowerCase() ? ' on' : '');
    setIconText(b, 'starFilled', r.q);
    b.title = T.savedSearchHint || '';
    if (r.newCount > 0) {
      const n = document.createElement('span');
      n.className = 'chip-new';
      n.textContent = (T.watchBadge || '{n} new').replace('{n}', r.newCount > 99 ? '99+' : r.newCount);
      b.appendChild(n);
    }
    b.addEventListener('click', () => api.searchStart(r.q, { fresh: true }));
    b.addEventListener('auxclick', (e) => { if (e.button === 1) api.searchSave(r.q, false); });
    b.addEventListener('contextmenu', (e) => { e.preventDefault(); api.searchSave(r.q, false); });
    box.appendChild(b);
  }
  $('savedRow').hidden = !saved.length;
  // ☆ next to the search box: save / unsave what is typed (or the running search)
  const q = $('q').value.trim() || (run && run.q) || '';
  setIcon($('saveSearch'), isSaved(q) ? 'starFilled' : 'star');
  $('saveSearch').classList.toggle('on', isSaved(q));
  $('saveSearch').title = T.saveSearch || '';
}
api.onSearchSaved((list) => { saved = list; renderSaved(); });
$('saveSearch').addEventListener('click', () => {
  const q = $('q').value.trim() || (run && run.q) || '';
  if (q) api.searchSave(q, !isSaved(q));
});
$('q').addEventListener('input', () => renderSaved());
api.onSearchRecent((list) => { recent = list; if (run) run.key = (recent.find((r) => r.q === run.q) || {}).key; renderRecent(); });
$('clearRecent').addEventListener('click', () => api.searchForget());
$('refresh').addEventListener('click', () => { if (run) api.searchStart(run.q, { fresh: true }); });

// ---------- Which groups to search ----------
let scope = new Set(); // empty = all groups
function renderScope() {
  const box = $('groupChips');
  if (!sites.length) return;
  box.innerHTML = '';
  const groups = [...new Set(sites.filter((s) => s.enabled).map((s) => s.group))];
  for (const g of groups) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip' + (scope.has(g) ? ' on' : '');
    b.textContent = T['group_' + g] || g;
    b.setAttribute('aria-pressed', scope.has(g));
    b.addEventListener('click', () => {
      scope.has(g) ? scope.delete(g) : scope.add(g);
      if (scope.size === groups.length) scope.clear(); // all selected = all
      api.setSetting('searchGroups', [...scope]);
      renderScope();
    });
    box.appendChild(b);
  }
  $('allGroups').classList.toggle('on', scope.size === 0);
  $('allGroups').setAttribute('aria-pressed', scope.size === 0);
}
$('allGroups').addEventListener('click', () => { scope.clear(); api.setSetting('searchGroups', []); renderScope(); });

function setRunning(on) {
  $('stop').hidden = !on;
  document.body.classList.toggle('running', on);
}

// ==================== results.js ====================
// Search page: result views (by site / by title), site comparison and continue watching.
// Part of the search page; shares its globals (see state.js). Loaded before search.js.

// ---------- View: one card per site, or results merged by title ----------
function setView(mode) {
  viewMode = mode;
  $('viewSites').classList.toggle('on', mode === 'sites');
  $('viewTitles').classList.toggle('on', mode === 'titles');
  const titles = mode === 'titles';
  $('titleSection').hidden = !titles || !run || !run.found;
  $('favSection').hidden = titles || !$('favList').children.length;
  $('otherSection').hidden = titles || !$('otherList').children.length;
  if (titles) renderTitles();
}
$('viewSites').addEventListener('click', () => { setView('sites'); api.setSetting('searchView', 'sites'); });
$('viewTitles').addEventListener('click', () => { setView('titles'); api.setSetting('searchView', 'titles'); });

let titlesQueued = false;
function renderTitles() {
  if (titlesQueued) return;
  titlesQueued = true;
  requestAnimationFrame(() => {
    titlesQueued = false;
    if (!run || viewMode !== 'titles') return;
    const groups = new Map();
    run.results.forEach(({ site, it }, n) => {
      if (!itemOk(it)) return;
      const k = titleKey(it.title) || it.url;
      if (!groups.has(k)) groups.set(k, { title: it.title, img: '', entries: [], first: n });
      const g = groups.get(k);
      if (!g.img && it.img) g.img = it.img;
      if (!g.entries.some((e) => e.site === site)) g.entries.push({ site, it });
    });
    const favRank = (e) => { const r = run.favOrder.indexOf(e.site); return r < 0 ? 1e6 : r; };
    const list = [...groups.values()];
    list.forEach((g) => g.entries.sort((a, b) => favRank(a) - favRank(b)));
    // Most sites first, then favorites, then arrival order
    list.sort((a, b) => b.entries.length - a.entries.length || favRank(a.entries[0]) - favRank(b.entries[0]) || a.first - b.first);
    const grid = $('titleGrid');
    grid.innerHTML = '';
    for (const g of list) {
      const best = g.entries[0];
      const cell = document.createElement('div');
      cell.className = 'result-cell';
      const sub = g.entries.length > 1 ? (T.onSites || '{n}').replace('{n}', g.entries.length) : sites[best.site].name;
      const card = makeCard({ title: g.title, img: g.img, sub, tip: g.title + '\n' + best.it.url, onClick: () => api.openResult(best.site, best.it.url) });
      const add = document.createElement('button');
      add.className = 'result-add'; add.append(icon('plus'));
      add.title = T.saveForLater + ' / ' + T.addToPlaylist;
      add.addEventListener('click', (e) => { e.stopPropagation(); api.itemMenu({ ...best.it, site: sites[best.site].name }); });
      const chips = document.createElement('div');
      chips.className = 'title-sites';
      for (const e of g.entries) {
        const c = document.createElement('button');
        c.className = 'site-chip' + (run.favs.has(e.site) ? ' fav' : '');
        const q = qualityOf(e.it.title);
        if (run.favs.has(e.site)) c.append(icon('starFilled'), ' ');
        c.append(sites[e.site].name + (q ? ' · ' + q.label : ''));
        // How fast the site answered, next to its name (as in the site cards)
        const sp = speedTag(e.site);
        if (sp) c.append(' ', sp);
        c.title = e.it.title + '\n' + e.it.url;
        c.addEventListener('click', () => api.openResult(e.site, e.it.url));
        chips.appendChild(c);
      }
      cell.append(card, add, chips);
      grid.appendChild(cell);
    }
    $('titleSection').hidden = !list.length;
  });
}

// ---------- Site comparison: response time and video quality ----------
const fmtMs = (ms) => (ms >= 10000 ? Math.round(ms / 1000) : (ms / 1000).toFixed(1)) + ' s';
const speedClass = (ms) => (ms < 4000 ? 'fast' : ms < 10000 ? 'mid' : 'slow');
function qualityBadge(title, cls) {
  const q = qualityOf(title);
  if (!q) return null;
  const b = document.createElement('span');
  b.className = cls + ' q-' + q.label.toLowerCase();
  b.textContent = q.label;
  return b;
}
function speedTag(site) {
  const ms = run && run.ms[site];
  if (!ms) return null;
  const s = document.createElement('span');
  s.className = 'speed-tag ' + speedClass(ms);
  s.append(icon('clock'), ' ' + fmtMs(ms));
  s.title = T.responseTime || '';
  return s;
}

// ---------- Continue watching (shown while no search has been run) ----------
function renderContinue() {
  if (run) { $('continueSection').hidden = true; return; }
  api.libraryGet().then((d) => {
    const items = inProgress(d.history).slice(0, 20);
    const row = $('continueList');
    row.innerHTML = '';
    for (const it of items) {
      row.appendChild(makeCard({ title: it.title || it.url, img: it.img, sub: it.site + ' · ' + fmtTime(it.position) + ' / ' + fmtTime(it.duration),
        position: it.position, duration: it.duration, tip: it.title + '\n' + it.url, onClick: () => api.openItem(it) }));
    }
    $('continueSection').hidden = run || !items.length;
  });
}

// One card per site with results; appended as soon as that site answers
function addSiteCard(siteIdx, items) {
  run.cards = run.cards || {}; run.pages = run.pages || {}; run.loadingMore = run.loadingMore || new Set();
  const fav = run.favs.has(siteIdx);
  const list = fav ? $('favList') : $('otherList');
  (fav ? $('favSection') : $('otherSection')).hidden = viewMode === 'titles';
  $('empty').hidden = true;

  const card = document.createElement('article');
  card.className = 'site-card';
  const head = document.createElement('div');
  head.className = 'site-card-head';
  const name = document.createElement('button');
  name.className = 'site-name';
  if (fav) name.append(icon('starFilled'), ' ');
  name.append(sites[siteIdx].name);
  name.title = sites[siteIdx].url + (reliabilityText(siteIdx) ? '\n' + reliabilityText(siteIdx) : '');
  name.addEventListener('click', () => api.openSite(siteIdx));
  const group = document.createElement('span');
  group.className = 'site-group';
  group.textContent = (T['group_' + sites[siteIdx].group] || sites[siteIdx].group) + ' · ' + items.length;
  head.append(name, group);
  const sp = speedTag(siteIdx);
  if (sp) head.append(sp);
  // Next results page of this site
  const more = document.createElement('button');
  more.className = 'site-more';
  more.type = 'button';
  more.append(T.searchMore || 'More', ' ', icon('chevronRight'));
  more.addEventListener('click', () => { setMoreLoading(siteIdx, true); api.searchMore([siteIdx]); });
  head.append(more);

  const grid = document.createElement('div');
  grid.className = 'result-grid';
  run.cards[siteIdx] = { card, grid, group, more, count: 0 };
  appendResults(siteIdx, items);
  card.append(head, grid);

  // Keep favorites in favorite order; other sites by how well they work on this computer
  card.dataset.order = fav ? run.favOrder.indexOf(siteIdx) : -reliabilityOf(siteIdx);
  const after = [...list.children].find((c) => Number(c.dataset.order) > Number(card.dataset.order));
  list.insertBefore(card, after || null);
  updateMore(siteIdx);
}

// Result cells of one site (its first page, or a further page added to its card)
// The same video on several sites: shown once, where it came first, with a "+N sites" badge.
// Only titles long enough to tell videos apart are merged ("cosplay" alone is not).
const mergeKey = (title) => { const k = titleKey(title || ''); return k.length >= 14 && k.split(' ').length >= 3 ? k : ''; };
function noteDuplicate(d, siteIdx) {
  const name = sites[siteIdx].name;
  if (d.others.includes(name) || d.site === siteIdx) return;
  d.others.push(name);
  d.badge.textContent = (T.alsoOnSites || '+{n}').replace('{n}', d.others.length);
  d.badge.title = (T.alsoOn || '{sites}').replace('{sites}', d.others.join(', '));
  d.badge.hidden = false;
}
// Preview clip: plays muted while the pointer rests on the thumbnail
function addPreview(thumb, src) {
  let timer = null, video = null;
  thumb.addEventListener('mouseenter', () => {
    timer = setTimeout(() => {
      video = document.createElement('video');
      video.className = 'thumb-preview';
      video.muted = true; video.loop = true; video.playsInline = true; video.preload = 'auto';
      video.src = src;
      video.addEventListener('error', () => { if (video) video.remove(); });
      thumb.appendChild(video);
      video.play().catch(() => {});
    }, 350);
  });
  thumb.addEventListener('mouseleave', () => {
    clearTimeout(timer);
    if (video) { video.pause(); video.removeAttribute('src'); video.load(); video.remove(); video = null; }
  });
}
function appendResults(siteIdx, items) {
  const c = run.cards[siteIdx];
  const { grid } = c;
  run.seen = run.seen || new Map();
  for (const it of items) {
    const mk = mergeKey(it.title);
    const dup = mk && run.seen.get(mk);
    if (dup && dup.site !== siteIdx) { noteDuplicate(dup, siteIdx); continue; }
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
    const qb = qualityBadge(it.title, 'quality-badge');
    if (qb) thumb.appendChild(qb);
    if (it.pv) addPreview(thumb, it.pv);
    const badge = document.createElement('span');
    badge.className = 'dup-badge';
    badge.hidden = true;
    thumb.appendChild(badge);
    if (mk && !dup) run.seen.set(mk, { site: siteIdx, others: [], badge });
    const title = document.createElement('span');
    title.className = 'result-title';
    title.textContent = it.title;
    b.append(thumb, title);
    b.addEventListener('click', () => api.openResult(siteIdx, it.url));
    const add = document.createElement('button');
    add.className = 'result-add';
    add.append(icon('plus'));
    add.title = T.saveForLater + ' / ' + T.addToPlaylist;
    add.addEventListener('click', (e) => {
      e.stopPropagation();
      api.itemMenu({ title: it.title, url: it.url, img: it.img, site: sites[siteIdx].name });
    });
    const cell = document.createElement('div');
    cell.className = 'result-cell';
    cell.dataset.dur = it.dur || 0;
    cell.dataset.hd = it.hd ? '1' : '';
    cell.hidden = !itemOk(it);
    cell.append(b, add);
    grid.appendChild(cell);
  }
  c.count += items.length;
  c.group.textContent = (T['group_' + sites[siteIdx].group] || sites[siteIdx].group) + ' · ' + c.count;
  c.card.hidden = !grid.querySelector('.result-cell:not([hidden])');
}

// ---------- More pages ----------
const hasNextPage = (site) => !!(run && run.pages[site]);
function setMoreLoading(site, on) {
  if (!run) return;
  if (on) run.loadingMore.add(site); else run.loadingMore.delete(site);
  updateMore(site);
  updateMoreAll();
}
function updateMore(site) {
  const c = run && run.cards[site];
  if (!c) return;
  const loading = run.loadingMore.has(site);
  c.more.hidden = !hasNextPage(site) && !loading;
  c.more.disabled = loading;
  c.more.classList.toggle('loading', loading);
}
function updateMoreAll() {
  const btn = $('moreAll');
  if (!run) { btn.hidden = true; return; }
  const any = Object.keys(run.cards).some((s) => hasNextPage(s) && !run.loadingMore.has(Number(s)));
  btn.hidden = !any && !run.loadingMore.size;
  btn.disabled = !any;
  btn.classList.toggle('loading', !!run.loadingMore.size);
}
$('moreAll').addEventListener('click', () => {
  if (!run) return;
  for (const s of Object.keys(run.cards)) if (hasNextPage(s)) run.loadingMore.add(Number(s));
  for (const s of Object.keys(run.cards)) updateMore(Number(s));
  updateMoreAll();
  api.searchMore(null);
});
api.onSearchMoreBegin((p) => {
  if (!run || p.id !== run.id) return;
  // A new round after the last one finished starts its own count
  if (!run.more || run.more.done >= run.more.total) run.more = { done: 0, total: 0, found: 0 };
  run.more.total += p.sites.length;
  renderProgress();
  for (const s of p.sites) run.loadingMore.add(s);
  for (const s of p.sites) updateMore(s);
  updateMoreAll();
});

// 0..1 from earlier searches (unknown sites in the middle)
const reliabilityOf = (site) => { const r = run && run.reliability && run.reliability[site]; return r ? r.score : 0.6; };
// "Works 92% of the time · 3.1 s on average · 14 searches"
function reliabilityText(site) {
  const r = run && run.reliability && run.reliability[site];
  return r ? fill(T.siteReliability || '{ok}% · {ms} · {n}', { ok: r.ok, ms: fmtMs(r.ms), n: r.n }) : '';
}

// ==================== filters.js ====================
// Search page: duration and HD filters.
// Part of the search page; shares its globals (see state.js). Loaded before search.js.

// ---------- Filters: duration bucket, HD only ----------
const filters = { dur: 'any', hd: false };
const filtering = () => filters.dur !== 'any' || filters.hd;
const itemOk = (it) => durationOk(it.dur, filters.dur) && (!filters.hd || !!it.hd);

function renderFilters() {
  $('filters').hidden = !run;
  $('clearFilters').hidden = !filtering();
}
function applyFilters() {
  renderFilters();
  // Site cards: hide results outside the filters, then empty cards
  for (const cell of document.querySelectorAll('#favList .result-cell, #otherList .result-cell')) {
    cell.hidden = !itemOk({ dur: Number(cell.dataset.dur), hd: !!cell.dataset.hd });
  }
  for (const card of document.querySelectorAll('.site-card')) {
    card.hidden = !card.querySelector('.result-cell:not([hidden])');
  }
  if (viewMode === 'titles') renderTitles();
}
$('durFilter').addEventListener('change', () => { filters.dur = $('durFilter').value; applyFilters(); });
$('hdOnly').addEventListener('change', () => { filters.hd = $('hdOnly').checked; applyFilters(); });
$('clearFilters').addEventListener('click', () => {
  Object.assign(filters, { dur: 'any', hd: false });
  $('durFilter').value = 'any'; $('hdOnly').checked = false;
  applyFilters();
});

// ==================== search.js ====================
// Search page: search events and start-up. Loaded last (see index.html).

function reset() {
  $('favList').innerHTML = ''; $('otherList').innerHTML = '';
  $('favSection').hidden = true; $('otherSection').hidden = true;
  $('titleGrid').innerHTML = ''; $('titleSection').hidden = true;
  $('continueSection').hidden = true;
  $('moreAll').hidden = true;
}

$('form').addEventListener('submit', (e) => {
  e.preventDefault();
  const q = $('q').value.trim();
  if (q) api.searchStart(q);
});
$('stop').addEventListener('click', () => api.searchStop());
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  api.toggleSearch(false);
});

api.onSearchBegin((p) => {
  $('q').value = p.q;
  run = { id: p.id, q: p.q, total: p.total, done: 0, found: 0, favs: new Set(p.favorites), favOrder: p.favorites, results: [], ms: {}, reliability: p.reliability || {},
    cards: {}, pages: {}, loadingMore: new Set(), seen: new Map(), skipped: p.skipped || 0, hidden: p.hidden || [], sort: p.sort || 'relevance', sortedCount: 0 };
  $('sortOrder').value = run.sort;
  run.key = (recent.find((r) => r.q === p.q) || {}).key;
  $('cachedNote').hidden = !p.cached;
  if (p.cached) $('cachedText').textContent = (T.cachedResults || '{time}').replace('{time}', new Date(p.at).toLocaleTimeString(document.documentElement.lang, { hour: '2-digit', minute: '2-digit' }));
  reset(); setRunning(true); renderProgress();
  $('empty').hidden = false; $('hint').hidden = true;
  renderFilters();
  renderSaved();
});
api.onSearchResult((r) => {
  if (!run || r.id !== run.id) return;
  if (r.more) { // a further page of a site already on screen
    if (run.more && run.more.done < run.more.total) { run.more.done++; run.more.found += r.items.length; renderProgress(); }
    run.pages[r.site] = r.page || null;
    run.loadingMore.delete(r.site);
    if (r.items.length && run.cards[r.site]) {
      appendResults(r.site, r.items);
      for (const it of r.items) run.results.push({ site: r.site, it });
      if (viewMode === 'titles') renderTitles();
    }
    updateMore(r.site); updateMoreAll();
    return;
  }
  run.pages[r.site] = r.page || null;
  if (r.sorted) run.sortedCount++;
  run.done++;
  if (r.status === 'ok' && r.ms) run.ms[r.site] = r.ms;
  if (r.items.length) {
    run.found++;
    addSiteCard(r.site, r.items);
    for (const it of r.items) run.results.push({ site: r.site, it });
    if (viewMode === 'titles') renderTitles();
  }
  renderProgress();
  updateMoreAll();
});
api.onSearchActive((a) => {
  if (!run || a.id !== run.id) return;
  run.active = a.active;
  renderProgress();
});
api.onSearchDone((d) => {
  if (run && (d.stopped || d.id === run.id)) { run.active = 0; setRunning(false); renderProgress(); }
});
api.onFocusSearch(() => { $('q').focus(); $('q').select(); renderContinue(); });
api.onI18n(applyI18n);

Promise.all([api.sites(), api.i18n(), api.getSettings()]).then(([list, p, st]) => {
  sites = list;
  scope = new Set(st.settings.searchGroups || []);
  applyI18n(p);
  setView(st.settings.searchView || 'sites');
  $('sortOrder').value = st.settings.searchSort || 'relevance';
  api.searchRecent().then((list) => { recent = list; renderRecent(); });
  api.searchSaved().then((list) => { saved = list; renderSaved(); });
  renderContinue();
  $('q').focus();
});
api.onSitesChanged(() => api.sites().then((list) => { sites = list; renderScope(); }));

// Result order: sites that offer it sort their own results; a running or shown search is redone
$('sortOrder').addEventListener('change', (e) => {
  api.setSetting('searchSort', e.target.value);
  if (run && run.q) api.searchStart(run.q);
});
