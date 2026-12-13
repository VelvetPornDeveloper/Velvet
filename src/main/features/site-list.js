// Keeps the site list current between app versions: shortly after startup and every few hours,
// downloads src/data/sites.js from GitHub (see services/site-list.js). A changed list is used
// at once (catalog.updateSites: no site moves, so nothing open breaks) and saved for the next
// start; the user is told how many sites are new.
const { readGlobal, writeGlobal } = require('../store');
const { t } = require('../i18n');
const { sites, bundledGroups, updateSites } = require('../catalog');
const bus = require('../bus');
const siteList = require('../services/site-list');

const FIRST_CHECK_MS = 20 * 1000;
const RECHECK_MS = 6 * 60 * 60 * 1000;

function registerSiteList({ ui }) {
  const check = async () => {
    const next = await siteList.fetchSites((...a) => require('electron').net.fetch(...a), bundledGroups);
    if (!next) return;
    const saved = readGlobal(siteList.CACHE_FILE, null);
    const savedSites = saved && Array.isArray(saved.sites) ? saved.sites : null;
    // Already running this list
    const live = sites.filter((s) => !s.removed);
    if (siteList.sameSites(next, live)) {
      if (!savedSites || !siteList.sameSites(next, savedSites)) writeGlobal(siteList.CACHE_FILE, { fetchedAt: Date.now(), sites: next });
      return;
    }
    writeGlobal(siteList.CACHE_FILE, { fetchedAt: Date.now(), sites: next });
    // Use it now: menus, the site list, search and settings follow the sites-changed event
    const { added } = updateSites(next);
    bus.emit('sites-changed');
    if (ui.win.isDestroyed()) return;
    const text = added ? t('siteListAdded').replace('{n}', added) : t('siteListChanged');
    ui.toToolbar('toast', { text: '🆕 ' + text, ms: 10000 });
  };

  setTimeout(check, FIRST_CHECK_MS).unref();
  setInterval(check, RECHECK_MS).unref();
}

module.exports = { registerSiteList };
