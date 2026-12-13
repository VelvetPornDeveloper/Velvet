// The site catalog: site list, enabled/disabled state, favorites and domain checks.
const bundledSites = require('../data/sites');
const { settings } = require('./settings');
const { readJson, writeJson, readGlobal, writeGlobal } = require('./store');
const health = require('./services/site-health');
const lock = require('./lock');
const siteList = require('./services/site-list');

// Group ids this version has names for, in list order
const bundledGroups = [...new Set(bundledSites.map((s) => s.group || 'other'))];

// The newer site list downloaded from GitHub (features/site-list.js), if one was saved and is
// still valid; otherwise the list that came with the app. Open pages refer to sites by their
// place in the list, so while the app runs a newer list is applied without moving any site
// (updateSites): changed sites are updated in place, new ones added at the end, removed ones
// only marked.
function startupSites() {
  try {
    const cached = readGlobal(siteList.CACHE_FILE, null);
    const list = cached && siteList.checkSites(cached.sites, bundledGroups);
    if (list) return { list, source: 'downloaded' };
  } catch { /* no user data folder (unit tests) */ }
  return { list: bundledSites, source: 'bundled' };
}
const startup = startupSites();
const sites = startup.list;

// Group ids in list order (kept as the same array, updated in place)
const groupIds = [...new Set(sites.map((s) => s.group || 'other'))];

// Does the URL belong to one of the site's own domains?
function siteAllows(site, url) {
  try {
    const host = new URL(url).hostname;
    return site.domains.some((d) => host === d || host.endsWith('.' + d));
  } catch { return false; }
}

const byName = (name) => sites.findIndex((s) => s.name === name);

// Not switched off in settings (by group or individually) and not hidden by the parental lock
// A site switched on by itself (enabledSites) stays on when its group is switched off
const isEnabled = (site) => !site.removed && !settings.disabledSites.includes(site.name)
  && (!settings.disabledGroups.includes(site.group) || (settings.enabledSites || []).includes(site.name))
  && !lock.groupHidden(site.group);

// Not reachable at the last health check: shown as inactive and skipped by search / next site
const isDown = (site) => health.status(site.name).s === 'down';
// Enabled by the user and reachable
const isUsable = (site) => isEnabled(site) && !isDown(site);

// The site an item (film page) belongs to: by name first, then by domain
function siteOfItem(it) {
  let i = byName(it.site);
  if (i < 0 || !siteAllows(sites[i], it.url)) i = sites.findIndex((s) => siteAllows(s, it.url));
  return i;
}

// ---------- Favorite sites (stored by name) ----------
let favorites = [];
const favoritesApi = {
  load() {
    const f = readJson('favorites.json', []);
    favorites = Array.isArray(f) ? f.filter((n) => byName(n) >= 0) : [];
  },
  save: () => writeJson('favorites.json', favorites),
  names: () => favorites,
  // Indexes of enabled favorite sites, in favorite order
  indexes: () => favorites.map(byName).filter((i) => i >= 0 && isEnabled(sites[i])),
  toggle(name) {
    const i = favorites.indexOf(name);
    if (i >= 0) favorites.splice(i, 1); else favorites.push(name);
    favoritesApi.save();
  },
  remove(name) {
    favorites = favorites.filter((f) => f !== name);
    favoritesApi.save();
  },
};

// ---------- Site fixes made by the user (shared by all profiles) ----------
// site-overrides.json: { <name>: { url, domains: [] } } e.g. after a site moved to a new domain
function applyOverrides() {
  let o = {};
  try { o = readGlobal('site-overrides.json', {}); } catch { /* no user data folder (unit tests) */ }
  for (const s of sites) {
    const v = o[s.name];
    if (!v) continue;
    if (typeof v.url === 'string') s.url = v.url;
    for (const d of Array.isArray(v.domains) ? v.domains : []) if (!s.domains.includes(d)) s.domains.push(d);
  }
}
// Point a site at a new host (keeps the old domains allowed too)
function moveSite(name, host) {
  const s = sites[byName(name)];
  if (!s || !/^[a-z0-9.-]+$/i.test(host)) return false;
  const domain = host.replace(/^www\./i, '').toLowerCase();
  const o = readGlobal('site-overrides.json', {});
  const prev = o[name] || { domains: [] };
  o[name] = { url: 'https://' + host + '/', domains: [...new Set([...(prev.domains || []), domain])] };
  writeGlobal('site-overrides.json', o);
  applyOverrides();
  return true;
}

// A newer list while the app runs (already checked by services/site-list.js). No site changes
// its place: open pages, search results and menus keep pointing at the right site.
// Returns { added, changed, removed } counts.
function updateSites(next) {
  const incoming = new Map(next.map((s) => [s.name, s]));
  let added = 0, changed = 0, removed = 0;
  for (const s of sites) {
    const n = incoming.get(s.name);
    incoming.delete(s.name);
    if (!n) { if (!s.removed) { s.removed = true; removed++; } continue; }
    const was = s.removed;
    delete s.removed;
    if (was || s.url !== n.url || (s.group || 'other') !== (n.group || 'other') || s.domains.join() !== n.domains.join()) {
      Object.assign(s, { url: n.url, group: n.group || 'other', domains: [...n.domains] });
      changed++;
    }
  }
  for (const n of incoming.values()) { sites.push({ group: n.group || 'other', name: n.name, url: n.url, domains: [...n.domains] }); added++; }
  applyOverrides(); // the user's own fixes (a moved site) still win
  groupIds.splice(0, groupIds.length, ...new Set(sites.filter((s) => !s.removed).map((s) => s.group || 'other')));
  return { added, changed, removed };
}

// What renderer pages receive (removed sites stay in place, marked, so the indexes hold)
const publicList = () => sites.map((s) => ({ name: s.name, url: s.url, group: s.group || 'other', enabled: isEnabled(s), down: isDown(s), health: health.status(s.name), ...(s.removed ? { removed: true } : {}) }));

module.exports = { applyOverrides, moveSite, updateSites, sites, bundledGroups, siteListSource: startup.source, groupIds, siteAllows, byName, isEnabled, isDown, isUsable, siteOfItem, favorites: favoritesApi, publicList };
