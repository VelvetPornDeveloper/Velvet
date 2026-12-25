// ==================== sites.js ====================
// Settings: enable / disable groups and single sites.
// Part of this page; plain script sharing the page globals. Loaded before settings.js.

// ---------- Enable / disable groups and sites ----------
let T = {}, allSites = [], disabledGroups = new Set(), disabledSites = new Set(), enabledSites = new Set();
const open = new Set(); // groups expanded by the user

function saveToggles() {
  api.setSetting('disabledGroups', [...disabledGroups]);
  api.setSetting('disabledSites', [...disabledSites]);
  api.setSetting('enabledSites', [...enabledSites]);
}
// On: not switched off by itself, and its group is on or it was switched back on inside it
const siteOn = (s) => !disabledSites.has(s.name) && (!disabledGroups.has(s.group) || enabledSites.has(s.name));
function renderTree() {
  const tree = $('siteTree');
  if (!allSites.length) return;
  const filter = $('siteFilter').value.trim().toLowerCase();
  tree.innerHTML = '';
  const groups = [...new Set(allSites.map((s) => s.group))];
  for (const g of groups) {
    const label = T['group_' + g] || g;
    const members = allSites.filter((s) => s.group === g);
    const shown = filter ? members.filter((s) => s.name.toLowerCase().includes(filter) || label.toLowerCase().includes(filter)) : members;
    if (!shown.length) continue;

    const det = document.createElement('details');
    det.className = 'site-group-row';
    det.open = !!filter || open.has(g);
    det.addEventListener('toggle', () => { if (!filter) det.open ? open.add(g) : open.delete(g); });

    const sum = document.createElement('summary');
    const gBox = document.createElement('input');
    gBox.type = 'checkbox';
    const groupOn = !disabledGroups.has(g);
    const onCount = members.filter(siteOn).length;
    gBox.checked = onCount > 0;
    gBox.indeterminate = onCount > 0 && onCount < members.length;
    gBox.addEventListener('click', (e) => e.stopPropagation());
    gBox.addEventListener('change', () => {
      // Whole group on or off: per-site choices inside it are reset
      if (gBox.checked) disabledGroups.delete(g); else disabledGroups.add(g);
      members.forEach((s) => { disabledSites.delete(s.name); enabledSites.delete(s.name); });
      saveToggles(); renderTree(); renderHealth();
    });
    const name = document.createElement('span'); name.textContent = label;
    const count = document.createElement('span'); count.className = 'lib-count';
    count.textContent = onCount + ' / ' + members.length;
    sum.append(gBox, name, count);
    det.appendChild(sum);

    const list = document.createElement('div');
    list.className = 'site-list';
    for (const s of shown) {
      const row = document.createElement('label');
      row.className = 'check site-row' + (groupOn || siteOn(s) ? '' : ' off');
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.checked = siteOn(s);
      box.addEventListener('change', () => {
        if (groupOn) { box.checked ? disabledSites.delete(s.name) : disabledSites.add(s.name); }
        else { disabledSites.delete(s.name); box.checked ? enabledSites.add(s.name) : enabledSites.delete(s.name); }
        saveToggles(); renderTree(); renderHealth();
      });
      const n = document.createElement('span'); n.textContent = s.name;
      const u = document.createElement('span'); u.className = 'desc'; u.textContent = new URL(s.url).hostname;
      row.append(box, n, healthBadge(s), u);
      list.appendChild(row);
    }
    det.appendChild(list);
    tree.appendChild(det);
  }
}
$('siteFilter').addEventListener('input', renderTree);

// ==================== profiles.js ====================
// Settings: profiles.
// Part of this page; plain script sharing the page globals. Loaded before settings.js.

// ---------- Profiles ----------
let profiles = { active: null, list: [] };
function renderProfiles() {
  const box = $('profileList');
  box.innerHTML = '';
  for (const p of profiles.list) {
    const row = document.createElement('div');
    row.className = 'profile-row' + (p.id === profiles.active ? ' active' : '');
    const name = document.createElement('span');
    name.className = 'profile-name';
    name.append(icon(p.id === profiles.active ? 'dot' : 'ring'), ' ' + p.name);
    row.appendChild(name);
    if (p.id !== profiles.active) {
      const sw = document.createElement('button');
      sw.className = 'btn-secondary'; sw.textContent = T.profileSwitch;
      sw.addEventListener('click', () => api.profileSwitch(p.id));
      row.appendChild(sw);
      if (!p.isDefault) {
        const del = document.createElement('button');
        del.className = 'btn-secondary'; del.textContent = T.delete;
        del.addEventListener('click', () => api.profileDelete(p.id));
        row.appendChild(del);
      }
    }
    box.appendChild(row);
  }
  const active = profiles.list.find((p) => p.id === profiles.active);
  if (active && document.activeElement !== $('profileName')) $('profileName').value = active.name;
}
const loadProfiles = () => api.profiles().then((p) => { profiles = p; renderProfiles(); });
api.onProfilesChanged((p) => { profiles = p; renderProfiles(); });
$('profileName').addEventListener('change', (e) => api.profileRename(profiles.active, e.target.value));
$('profileNew').addEventListener('click', () => api.profileCreate());

// ==================== lock.js ====================
// Settings: parental lock (PIN, locked groups, ask on open).
// Part of this page; plain script sharing the page globals. Loaded before settings.js.

// ---------- Parental lock ----------
let lockState = { hasPin: false, pinOnOpen: false, lockedGroups: [] };
function renderLock() {
  $('setPin').textContent = lockState.hasPin ? T.pinChange : T.pinSet;
  $('lockOptions').hidden = !lockState.hasPin;
  $('pinOnOpen').checked = lockState.pinOnOpen;
  $('idleLock').value = String(lockState.idleLockMin || 0);
  const box = $('lockGroups');
  box.innerHTML = '';
  const locked = new Set(lockState.lockedGroups);
  for (const g of [...new Set(allSites.map((s) => s.group))]) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip' + (locked.has(g) ? ' on' : '');
    b.textContent = T['group_' + g] || g;
    b.addEventListener('click', () => {
      locked.has(g) ? locked.delete(g) : locked.add(g);
      lockState.lockedGroups = [...locked];
      api.lockGroups(lockState.lockedGroups);
      renderLock();
    });
    box.appendChild(b);
  }
}
$('newPin').addEventListener('input', () => { $('newPin').value = $('newPin').value.replace(/\D/g, ''); });
$('setPin').addEventListener('click', async () => {
  const r = await api.lockSetPin($('newPin').value);
  $('pinStatus').textContent = r.ok ? T.pinSaved : T.pinInvalid;
  if (r.ok) { $('newPin').value = ''; lockState = r.info; renderLock(); }
});
$('pinOnOpen').addEventListener('change', (e) => { lockState.pinOnOpen = e.target.checked; api.lockPinOnOpen(e.target.checked); });
$('idleLock').addEventListener('change', (e) => { lockState.idleLockMin = Number(e.target.value); api.lockIdle(lockState.idleLockMin); });
$('lockNow').addEventListener('click', () => api.lockNow());
$('clearPin').addEventListener('click', async () => { lockState = await api.lockClear(); $('pinStatus').textContent = ''; renderLock(); });
const loadLock = () => api.lockInfo().then((s) => { lockState = s; renderLock(); });

// ==================== health.js ====================
// Settings: site health check.
// Part of this page; plain script sharing the page globals. Loaded before settings.js.

// ---------- Site health check ----------
function healthBadge(s) {
  const b = document.createElement('span');
  const h = s.health || {};
  b.className = 'health health-' + (h.s || 'unknown');
  if (h.s === 'down') b.append(icon('warning'), ' ' + T.healthDown);
  else if (h.s === 'moved') b.append(icon('moved'), ' ' + (T.healthMoved || '').replace('{host}', h.host));
  // How long the site took to answer in the last check (first response, redirects included)
  if (h.ms > 0 && h.s !== 'down') {
    const sp = document.createElement('span');
    sp.className = 'speed-tag ' + (h.ms < 1000 ? 'fast' : h.ms < 3000 ? 'mid' : 'slow');
    sp.append(icon('clock'), ' ' + (h.ms < 10000 ? (h.ms / 1000).toFixed(1) : Math.round(h.ms / 1000)) + ' s');
    sp.title = T.healthSpeed || '';
    b.append(h.s === 'moved' ? ' ' : '', sp);
  }
  if (h.s === 'moved') {
    // Moved to another domain: one click switches the site to its new address
    const fix = document.createElement('button');
    fix.type = 'button';
    fix.className = 'link-btn';
    fix.textContent = T.healthFix;
    fix.addEventListener('click', (e) => { e.preventDefault(); api.siteFixDomain(s.name); });
    b.append(' ', fix);
  }
  return b;
}
let healthInfo = { checkedAt: 0, running: null };
function renderHealth() {
  const r = healthInfo.running;
  $('healthCheck').disabled = !!r;
  const down = allSites.filter((s) => s.health && s.health.s !== 'ok' && s.health.s).length;
  // Check again only the sites with problems (also the ones turned off): are they back?
  const again = $('healthRecheck');
  setIconText(again, 'refresh', String(down));
  again.title = fill(T.healthRecheck || '{n}', { n: down });
  again.hidden = !!r || !down;
  $('healthCheck').disabled = !!r;
  // After a check: turn off, in one go, the sites that did not answer or moved elsewhere
  const btn = $('healthDisable');
  if (undoDisable) {
    setIconText(btn, 'undo', fill(T.healthDisableUndo || '{n}', { n: undoDisable.length }));
    btn.hidden = false;
  } else {
    const n = problemSites().length;
    btn.textContent = fill(T.healthDisable || '{n}', { n });
    btn.hidden = !!r || !n;
  }
  // One line: short date, and without "· N with problems" while the button already shows the count
  const date = new Date(healthInfo.checkedAt).toLocaleString(document.documentElement.lang, { year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const last = fill(T.healthLast || '', { date, n: down });
  const text = r ? fill(T.healthChecking || '', { done: r.done, total: r.total })
    : healthInfo.checkedAt ? (btn.hidden ? last : last.split(' · ')[0]) : '';
  const st = $('healthStatus');
  st.textContent = text;
  st.title = r ? '' : healthInfo.checkedAt ? last : '';
  // Long button labels (some languages) leave little room: the date alone still fits
  if (!r && healthInfo.checkedAt && st.scrollWidth > st.clientWidth) st.textContent = date;
}
// Problem sites (down, or moved and not fixed) that are still turned on
const problemSites = () => allSites.filter((s) => s.health && (s.health.s === 'down' || s.health.s === 'moved')
  && !disabledSites.has(s.name) && !disabledGroups.has(s.group)).map((s) => s.name);
let undoDisable = null, undoTimer = null; // names just turned off, for a short "undo"
$('healthDisable').addEventListener('click', () => {
  clearTimeout(undoTimer);
  if (undoDisable) {
    for (const name of undoDisable) disabledSites.delete(name);
    undoDisable = null;
  } else {
    undoDisable = problemSites();
    for (const name of undoDisable) disabledSites.add(name);
    undoTimer = setTimeout(() => { undoDisable = null; renderHealth(); }, 10000);
  }
  saveToggles(); renderTree(); renderHealth();
});
$('healthCheck').addEventListener('click', () => { api.healthCheck(); healthInfo.running = { done: 0, total: allSites.length }; renderHealth(); });
$('healthRecheck').addEventListener('click', () => {
  const n = allSites.filter((s) => s.health && (s.health.s === 'down' || s.health.s === 'moved')).length;
  api.healthCheck({ problems: true });
  healthInfo.running = { done: 0, total: n, partial: true };
  renderHealth();
});
api.onHealth((p) => { healthInfo = { ...healthInfo, ...p }; if (!p.running) healthInfo.running = null; renderHealth(); });
api.healthInfo().then((p) => { healthInfo = p; renderHealth(); });
// Sites dropped from the list while the app runs stay in it, marked removed: not shown here
api.onSitesChanged(() => api.sites().then((list) => { allSites = list.filter((s) => !s.removed); renderTree(); renderHealth(); }));

// ==================== settings.js ====================
// Settings window.
// Talks to the main process only through window.api (see src/preload/index.js).

function applyI18n(p) {
  translatePage(p, 'settings');
  T = p.strings;
  renderTree();
  renderHealth();
  loadProfiles();
  loadLock();
  api.syncInfo().then(renderSync);
}

// ---------- Backup ----------
$('backupExport').addEventListener('click', () => api.backupExport().then((r) => {
  $('backupStatus').textContent = r.ok ? T.backupDone : '';
  if (r.ok) $('backupStatus').title = r.file;
}));
$('backupImport').addEventListener('click', () => api.backupImport());

// ---------- Sync folder ----------
let syncState = { folder: '', lastSyncedAt: 0, error: '' };
function renderSync(st = syncState) {
  syncState = st;
  const on = !!st.folder;
  $('syncNow').hidden = !on;
  $('syncOff').hidden = !on;
  $('syncChoose').textContent = on ? T.syncChange : T.syncChoose;
  let text = on ? fill(T.syncFolder, { folder: st.folder }) : T.syncNone;
  if (on && st.lastSyncedAt) text += ' · ' + fill(T.syncLast, { time: new Date(st.lastSyncedAt).toLocaleString() });
  if (on && st.error) text += ' · ' + T.syncFailed;
  $('syncStatus').textContent = text || '';
  $('syncStatus').title = st.error || '';
}
$('syncChoose').addEventListener('click', () => api.syncChoose().then(renderSync));
$('syncNow').addEventListener('click', () => api.syncNow().then(renderSync));
$('syncOff').addEventListener('click', () => api.syncOff().then(renderSync));

Promise.all([api.getSettings(), api.i18n(), api.sites()]).then(([{ settings }, p, list]) => {
  allSites = list.filter((s) => !s.removed);
  disabledGroups = new Set(settings.disabledGroups);
  disabledSites = new Set(settings.disabledSites);
  enabledSites = new Set(settings.enabledSites || []);
  $('startup').value = settings.startup;
  $('theme').value = settings.theme || 'system';
  for (let n = 1; n <= 24; n++) $('searchConcurrency').add(new Option(String(n), String(n)));
  // An old "every site at once" (0) shows as the highest choice
  $('searchConcurrency').value = String(Math.min(24, settings.searchConcurrency || 24));
  $('adblock').checked = settings.adblock;
  $('skipFailingSites').checked = settings.skipFailingSites !== false;
  $('excludeWords').value = (settings.excludeWords || []).join(', ');
  $('dns').value = settings.dns || 'off';
  $('dnsCustomUrl').value = settings.dnsCustom || '';
  $('dnsCustomRow').hidden = $('dns').value !== 'custom';
  showProxy(settings);
  $('randomUserAgent').checked = settings.randomUserAgent !== false;
  $('saveHistory').checked = settings.saveHistory;
  $('privateMode').checked = !!settings.privateMode;
  $('neutralTitle').checked = !!settings.neutralTitle;
  $('checkUpdates').checked = settings.checkUpdates !== false;
  $('autoClosePopups').checked = settings.autoClosePopups !== false;
  $('autoSkipAds').checked = settings.autoSkipAds !== false;
  $('autoPlay').checked = settings.autoPlay !== false;
  $('keepVolume').checked = settings.keepVolume !== false;
  $('playlistAutoNext').checked = settings.playlistAutoNext !== false;
  $('bestQuality').checked = settings.bestQuality !== false;
  $('sleepAction').value = settings.sleepAction || 'pause';
  applyI18n(p);
});
api.onI18n(applyI18n);

// ---------- Side navigation: jump to a card, highlight the card in view ----------
const navLinks = [...document.querySelectorAll('.settings-link')];
const setActive = (id) => navLinks.forEach((a) => a.classList.toggle('active', a.dataset.section === id));
navLinks.forEach((a) => a.addEventListener('click', (e) => {
  e.preventDefault();
  document.getElementById(a.dataset.section).scrollIntoView({ block: 'start' });
  setActive(a.dataset.section);
}));
const scroller = document.querySelector('.settings-main');
const updateActive = () => {
  const top = scroller.getBoundingClientRect().top + 40;
  let current = navLinks[0].dataset.section;
  for (const a of navLinks) if (document.getElementById(a.dataset.section).getBoundingClientRect().top <= top) current = a.dataset.section;
  // Scrolled to the end: the last cards may never reach the top
  if (scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2) current = navLinks[navLinks.length - 1].dataset.section;
  setActive(current);
};
scroller.addEventListener('scroll', updateActive, { passive: true });
setActive(navLinks[0].dataset.section);
$('theme').addEventListener('change', (e) => api.setSetting('theme', e.target.value));
$('startup').addEventListener('change', (e) => api.setSetting('startup', e.target.value));
$('searchConcurrency').addEventListener('change', (e) => api.setSetting('searchConcurrency', Number(e.target.value)));
$('sleepAction').addEventListener('change', (e) => api.setSetting('sleepAction', e.target.value));
$('autoClosePopups').addEventListener('change', (e) => api.setSetting('autoClosePopups', e.target.checked));
$('autoSkipAds').addEventListener('change', (e) => api.setSetting('autoSkipAds', e.target.checked));
$('autoPlay').addEventListener('change', (e) => api.setSetting('autoPlay', e.target.checked));
$('keepVolume').addEventListener('change', (e) => api.setSetting('keepVolume', e.target.checked));
$('playlistAutoNext').addEventListener('change', (e) => api.setSetting('playlistAutoNext', e.target.checked));
$('bestQuality').addEventListener('change', (e) => api.setSetting('bestQuality', e.target.checked));
$('checkUpdates').addEventListener('change', (e) => api.setSetting('checkUpdates', e.target.checked));

// Manual new version check (same as About)
$('checkUpdate').addEventListener('click', async () => {
  const btn = $('checkUpdate');
  btn.disabled = true;
  $('openUpdate').hidden = true;
  $('updateNotes').hidden = true;
  $('updateStatus').textContent = T.updateChecking;
  const r = await api.checkUpdates();
  btn.disabled = false;
  if (r.status === 'available') {
    $('updateStatus').textContent = fill(T.updateFound, { version: r.latest });
    $('openUpdate').hidden = false;
    $('updateNotes').textContent = r.notes || '';
    $('updateNotes').hidden = !r.notes;
  } else {
    $('updateStatus').textContent = r.status === 'latest' ? T.updateLatest : T.updateFailed;
  }
});
$('openUpdate').addEventListener('click', () => api.openUpdate());
$('saveHistory').addEventListener('change', (e) => api.setSetting('saveHistory', e.target.checked));
// ---------- Search: skip failing sites, hidden words ----------
$('skipFailingSites').addEventListener('change', (e) => api.setSetting('skipFailingSites', e.target.checked));
$('excludeWords').addEventListener('change', (e) => {
  const words = e.target.value.split(/[,\n]/).map((w) => w.trim().toLowerCase()).filter(Boolean);
  api.setSetting('excludeWords', words);
  e.target.value = [...new Set(words)].join(', ');
});
// ---------- Network: DNS-over-HTTPS and proxy ----------
const DOH_URL = /^https:\/\/[^\s/]+\/\S*$/;
$('dns').addEventListener('change', (e) => {
  $('dnsCustomRow').hidden = e.target.value !== 'custom';
  if (e.target.value !== 'custom' || DOH_URL.test($('dnsCustomUrl').value.trim())) api.setSetting('dns', e.target.value);
});
$('dnsCustomUrl').addEventListener('change', (e) => {
  const v = e.target.value.trim();
  const ok = !v || DOH_URL.test(v);
  $('dnsCustomError').hidden = ok;
  if (!ok) return;
  api.setSetting('dnsCustom', v);
  if ($('dns').value === 'custom' && v) api.setSetting('dns', 'custom');
});
$('randomUserAgent').addEventListener('change', (e) => api.setSetting('randomUserAgent', e.target.checked));
// The proxy is stored as one address (socks5://127.0.0.1:9050); here it is a type and host:port.
// Tor is a SOCKS5 proxy on this computer: port 9050 (Tor service) or 9150 (Tor Browser)
const TOR_ADDRESS = '127.0.0.1:9050';
const HOST_PORT = /^(\[[0-9a-f:.]+\]|[\w-]+(\.[\w-]+)*)(:\d{1,5})?$/i;
const PROXY_EXAMPLES = { tor: TOR_ADDRESS, socks5: '127.0.0.1:1080', socks4: '127.0.0.1:1080', http: 'proxy.example:8080', https: 'proxy.example:443' };
function showProxyFields() {
  const type = $('proxyType').value;
  $('proxyRow').hidden = type === 'system';
  $('proxyAuthRow').hidden = type !== 'http' && type !== 'https';
  $('proxyTorHint').hidden = type !== 'tor';
  $('proxySocksHint').hidden = type !== 'socks5' && type !== 'socks4';
  $('proxyAddress').placeholder = PROXY_EXAMPLES[type] || '';
  $('proxyAddress').setAttribute('aria-label', T.proxyAddress);
}
function showProxy({ proxy, proxyUser, proxyPass }) {
  const [, scheme = '', address = ''] = /^(\w+):\/\/(.*)$/.exec(proxy || '') || [];
  const tor = scheme === 'socks5' && /^(127\.0\.0\.1|localhost):9[01]50$/.test(address);
  $('proxyType').value = !scheme ? 'system' : tor ? 'tor' : scheme === 'socks' ? 'socks5' : scheme;
  $('proxyAddress').value = address;
  $('proxyUser').value = proxyUser || '';
  $('proxyPass').value = proxyPass || '';
  showProxyFields();
}
// True when what is on screen is valid (and now in use)
function saveProxy() {
  const type = $('proxyType').value;
  // A pasted full address (http://host:port) works too: its scheme is dropped, the type counts
  const address = $('proxyAddress').value.trim().replace(/^\w+:\/\//, '').replace(/\/$/, '');
  const ok = type === 'system' || (HOST_PORT.test(address) && Number((/:(\d+)$/.exec(address) || [0, 1])[1]) <= 65535);
  $('proxyError').hidden = ok || !address;
  if (!ok) return false;
  api.setSetting('proxy', type === 'system' ? '' : `${type === 'tor' ? 'socks5' : type}://${address}`);
  return true;
}
$('proxyType').addEventListener('change', (e) => {
  if (e.target.value === 'tor') $('proxyAddress').value = TOR_ADDRESS;
  else if ($('proxyAddress').value === TOR_ADDRESS) $('proxyAddress').value = '';
  showProxyFields();
  saveProxy();
});
$('proxyAddress').addEventListener('change', saveProxy);
const saveProxyAuth = () => api.setSetting('proxyAuth', { user: $('proxyUser').value, pass: $('proxyPass').value });
$('proxyUser').addEventListener('change', saveProxyAuth);
$('proxyPass').addEventListener('change', saveProxyAuth);
$('testConnection').addEventListener('click', async () => {
  const out = $('testResult');
  if (!saveProxy()) { out.textContent = T.invalidAddress; return; }
  $('testConnection').disabled = true;
  out.textContent = T.testConnectionRunning;
  const r = await api.testConnection();
  $('testConnection').disabled = false;
  out.textContent = !r.ok ? T.testConnectionFailed : (r.tor ? T.testConnectionTor : T.testConnectionOk).replace('{ip}', r.ip);
});
$('privateMode').addEventListener('change', (e) => api.setSetting('privateMode', e.target.checked));
$('neutralTitle').addEventListener('change', (e) => api.setSetting('neutralTitle', e.target.checked));
$('adblock').addEventListener('change', (e) => api.setSetting('adblock', e.target.checked));
wireDialogClose();
$('about').addEventListener('click', () => api.openAbout());
