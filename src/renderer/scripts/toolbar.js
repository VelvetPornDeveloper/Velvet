// Toolbar: navigation, site picker, search box, favorites tabs, playlist controls.
// Talks to the main process only through window.api (see src/preload/index.js).

const sel = $('sites');
let total = 0, cur = 0, T = {}, siteList = [], favs = [];

['back', 'forward', 'reload', 'reloadClean', 'home', 'results'].forEach((id) => $(id).addEventListener('click', (e) => api.nav(id === 'reload' && e.shiftKey ? 'reloadClean' : id)));
const go = (i) => api.openSite((i + total) % total);
const groupName = (id) => T['group_' + id] || id;
$('prev').addEventListener('click', () => api.siteStep(-1));
$('next').addEventListener('click', () => api.siteStep(1));
$('fav').addEventListener('click', () => api.toggleFavorite());
$('gear').addEventListener('click', () => api.openSettings());
// Always-visible search box: Enter searches every site and opens the results screen
$('searchForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const q = $('searchInput').value.trim();
  if (q) api.searchStart(q);
  else api.togglePanel('search', true);
});
$('searchInput').addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { $('searchInput').blur(); api.togglePanel('search', false); }
});
// Short notices from the app (e.g. "Continue from 12:34")
let toastTimer = null;
api.onToast((msg) => {
  const { text, ms } = typeof msg === 'string' ? { text: msg, ms: 5000 } : msg;
  $('toast').textContent = text; $('toast').hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, ms);
});

// Sleep timer: minutes left (or "end of video") next to the moon
let sleepTick = null;
function showSleep(st) {
  clearInterval(sleepTick);
  const on = st && st.mode !== 'off';
  $('sleep').classList.toggle('on', on);
  $('sleepLeft').hidden = !on;
  if (!on) return;
  if (st.mode === 'end') { setIconText($('sleepLeft'), 'stop'); return; }
  const draw = () => {
    const sec = Math.max(0, Math.round((st.endsAt - Date.now()) / 1000));
    $('sleepLeft').textContent = sec >= 60 ? Math.ceil(sec / 60) + "'" : sec + '"';
  };
  draw();
  sleepTick = setInterval(draw, 1000);
}
api.onSleepState(showSleep);
api.sleepState().then(showSleep);
$('sleep').addEventListener('click', () => api.sleepMenu());
// Recent searches, then common categories, as suggestions in the search box
const SEARCH_CATEGORIES = ['amateur', 'anal', 'asian', 'big tits', 'blonde', 'blowjob', 'brunette', 'creampie',
  'cumshot', 'ebony', 'hardcore', 'japanese', 'latina', 'lesbian', 'massage', 'mature', 'milf', 'pov',
  'public', 'redhead', 'solo', 'squirt', 'teen 18+', 'threesome', 'vintage'];
// Saved searches (★) first
let savedQ = [], recentQ = [];
function renderSuggestions() {
  const dl = $('recentSearches');
  dl.innerHTML = '';
  const seen = new Set();
  for (const q of [...savedQ, ...recentQ, ...SEARCH_CATEGORIES]) {
    if (seen.has(q.toLowerCase())) continue;
    seen.add(q.toLowerCase());
    const o = document.createElement('option'); o.value = q; if (savedQ.includes(q)) o.label = '★ ' + q; dl.appendChild(o);
  }
}
api.onSearchRecent((list) => { recentQ = list.map((r) => r.q); renderSuggestions(); });
api.onSearchSaved((list) => { savedQ = list.map((r) => r.q); renderSuggestions(); });
api.searchSaved().then((list) => { savedQ = list.map((r) => r.q); renderSuggestions(); });
api.onFocusToolbarSearch(() => { $('searchInput').focus(); $('searchInput').select(); });
api.onSearchBegin((p) => { if (document.activeElement !== $('searchInput')) $('searchInput').value = p.q; });
$('library').addEventListener('click', () => api.togglePanel('library'));
$('pip').addEventListener('click', () => api.pip());
$('mini').addEventListener('click', () => api.mini());
$('miniExit').addEventListener('click', () => api.mini());
$('savePage').addEventListener('click', () => api.pageMenu());
$('plPrev').addEventListener('click', () => api.playlistStep(-1));
$('plNext').addEventListener('click', () => api.playlistStep(1));
sel.addEventListener('change', () => go(Number(sel.value)));

// disabled: unreachable at the last health check (shown greyed out, cannot be picked)
const opt = (i, label, disabled = false) => {
  const o = document.createElement('option');
  o.value = i; o.textContent = label; o.disabled = disabled;
  if (disabled) o.title = T.healthDown;
  return o;
};
// Health check marks: ⚠ not reachable, ↪ moved to another domain
const healthMark = (s) => (s.health && s.health.s === 'down' ? '  ⚠' : s.health && s.health.s === 'moved' ? '  ↪' : '');
// Dropdown: favorites on top
function renderList() {
  sel.innerHTML = '';
  if (favs.length) {
    const g = document.createElement('optgroup'); g.label = '★ ' + T.favorites;
    favs.forEach((i) => g.appendChild(opt(i, '★ ' + siteList[i].name + healthMark(siteList[i]), siteList[i].down && i !== cur)));
    sel.appendChild(g);
  }
  // One optgroup per site group, in list order; sites not reachable at the last health check go
  // to the bottom of their group, and the group name says how many there are
  const groups = new Map();
  const shown = siteList.map((s, i) => [s, i]).filter(([s, i]) => s.enabled || i === cur); // switched off in settings
  for (const [s] of shown) {
    if (groups.has(s.group)) continue;
    const g = document.createElement('optgroup');
    const down = shown.filter(([x]) => x.group === s.group && x.down).length;
    g.label = groupName(s.group) + (down ? '  (' + down + ' ⚠)' : '');
    groups.set(s.group, g); sel.appendChild(g);
  }
  for (const [s, i] of [...shown.filter(([x]) => !x.down), ...shown.filter(([x]) => x.down)]) {
    groups.get(s.group).appendChild(opt(i, (i + 1) + '. ' + s.name + healthMark(s), s.down && i !== cur));
  }
  sel.value = String(cur);
}
// Favorite quick-access tabs (right / middle click: remove from favorites)
function renderFavs() {
  const box = $('favs');
  box.innerHTML = '';
  if (!favs.length) {
    const h = document.createElement('span'); h.className = 'hint'; h.textContent = T.favHint;
    box.appendChild(h); return;
  }
  favs.forEach((i, k) => {
    const b = document.createElement('button');
    const down = siteList[i].down;
    b.className = 'tab' + (i === cur ? ' active' : '') + (down ? ' down' : ''); b.dataset.i = i;
    b.textContent = siteList[i].name;
    if (down) b.append(' ', icon('warning', 'icon-warn'));
    b.title = (down ? '⚠ ' + T.healthDown + '\n' : '') + siteList[i].url + (k < 9 ? '  (Ctrl+' + (k + 1) + ')' : '') + '\n' + T.removeFavHint;
    b.addEventListener('click', () => { if (!down) api.openSite(i); });
    b.addEventListener('contextmenu', (e) => { e.preventDefault(); api.removeFavorite(i); });
    b.addEventListener('auxclick', (e) => { if (e.button === 1) api.removeFavorite(i); });
    box.appendChild(b);
  });
}
function applyI18n(p) {
  T = p.strings;
  setDocumentLanguage(p);
  document.querySelectorAll('[data-t]').forEach((el) => {
    el.title = T[el.dataset.t] + (el.dataset.k ? ' (' + el.dataset.k + ')' : '');
  });
  document.querySelectorAll('[data-t-placeholder]').forEach((el) => { el.placeholder = T[el.dataset.tPlaceholder]; });
  renderList(); renderFavs();
}

const ready = Promise.all([api.sites(), api.i18n()]).then(([list, p]) => {
  siteList = list; total = list.length; applyI18n(p);
});
api.onI18n((p) => ready.then(() => applyI18n(p)));
// Settings changed which sites are enabled
api.onSitesChanged(() => api.sites().then((list) => { siteList = list; renderList(); renderFavs(); }));
let favKey = null;
api.onState((st) => ready.then(() => {
  document.body.classList.toggle('mini-mode', !!st.mini);
  cur = st.current;
  const key = st.favorites.join(',');
  if (key !== favKey) { favKey = key; favs = st.favorites; renderList(); renderFavs(); }
  [...$('favs').children].forEach((b) => b.classList.toggle('active', Number(b.dataset.i) === cur));
  const isFav = favs.includes(cur);
  setIcon($('fav'), isFav ? 'starFilled' : 'star'); $('fav').classList.toggle('on', isFav);
  sel.value = String(cur);
  const downCount = siteList.filter((s) => s.enabled && s.down).length;
  $('count').textContent = groupName(siteList[cur].group) + ' · ' + (cur + 1) + ' / ' + total + (downCount ? ' · ' : '');
  if (downCount) $('count').append(icon('warning', 'icon-warn'), ' ' + (T.sitesDown || '{n}').replace('{n}', downCount));
  $('back').disabled = !st.canBack;
  $('results').hidden = !(st.fromSearch || st.hasResults) || !!st.panel;
  setIconText($('results'), 'results', T.results || '');
  $('forward').disabled = !st.canForward;
  $('spin').classList.toggle('on', st.loading);
  $('searchForm').classList.toggle('on', st.panel === 'search');
  $('library').classList.toggle('on', st.panel === 'library');
  $('savePage').disabled = !!st.panel;
  $('plist').hidden = !st.playlist;
  if (st.playlist) $('plName').textContent = st.playlist.name + ' · ' + (st.playlist.index + 1) + '/' + st.playlist.length;
}));
