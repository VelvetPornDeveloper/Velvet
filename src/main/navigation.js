// Which site is open, opening sites / pages, previous-next site, startup site.
const { ipcMain } = require('electron');
const bus = require('./bus');
const analytics = require('./analytics');
const settingsStore = require('./settings');
const { sites, siteAllows, isUsable, byName, favorites } = require('./catalog');
const { t } = require('./i18n');

const { settings } = settingsStore;

function createNavigation(ui) {
  const { wc } = ui;
  let current = sites[0];

  const isAllowedUrl = (url) => siteAllows(current, url);

  // Opened from the search results: { index } = history entry of the result page. Going back from
  // that page (Back, Alt+←) shows the search results again instead of the site's previous page.
  let fromSearch = null;
  const backToResults = () => !!fromSearch && !ui.activePanel
    && (fromSearch.index === null || wc.navigationHistory.getActiveIndex() <= fromSearch.index);

  // Open site i; optionally at a specific page (e.g. a video). keepPlaylist: opened from a playlist.
  // opts.fromSearch: opened from the search results (see fromSearch)
  function openSite(i, url, keepPlaylist = false, opts = {}) {
    if (!sites[i]) return;
    if (url && !siteAllows(sites[i], url)) url = null; // never load foreign URLs
    bus.emit('site-opening', { keepPlaylist });
    ui.showPanel(null);
    current = sites[i];
    settings.lastSite = current.name;
    settings.lastUrl = url || current.url;
    settingsStore.save();
    const mark = opts.fromSearch ? { index: null } : null;
    fromSearch = mark;
    if (mark) wc.once('did-navigate', () => { mark.index = wc.navigationHistory.getActiveIndex(); bus.emit('state'); });
    wc.loadURL(settings.lastUrl);
    analytics.track('site_open', { site: current.name, group: current.group, deep_link: url ? 1 : 0 });
    bus.emit('state');
  }

  // Move to the previous / next enabled site
  function step(d) {
    const n = sites.length;
    let i = sites.indexOf(current);
    for (let k = 0; k < n; k++) {
      i = (i + d + n) % n;
      if (isUsable(sites[i])) return openSite(i);
    }
  }

  // Forget the current site's cookies and storage (on all its domains and their subdomains),
  // then load the page again without the cache: a fresh visit (age check, cookie banner…)
  async function reloadClean() {
    const ses = wc.session;
    const site = current;
    const ofSite = (host) => site.domains.some((d) => host === d || host.endsWith('.' + d));
    try {
      const cookies = await ses.cookies.get({});
      await Promise.all(cookies.filter((c) => ofSite(String(c.domain || '').replace(/^\./, ''))).map((c) => {
        const host = String(c.domain).replace(/^\./, '');
        return ses.cookies.remove(`${c.secure ? 'https' : 'http'}://${host}${c.path || '/'}`, c.name).catch(() => {});
      }));
      // Storage is kept per origin: the site's domains, www., and the host of the page open now
      const hosts = new Set(site.domains.flatMap((d) => [d, 'www.' + d]));
      try { const h = new URL(wc.getURL()).hostname; if (ofSite(h)) hosts.add(h); } catch { /* no page yet */ }
      const storages = ['localstorage', 'indexdb', 'websql', 'serviceworkers', 'cachestorage', 'filesystem', 'shadercache'];
      await Promise.all([...hosts].flatMap((h) => ['https', 'http'].map((p) =>
        ses.clearStorageData({ origin: `${p}://${h}`, storages }).catch(() => {}))));
    } catch { /* cleared what could be cleared */ }
    ui.toToolbar('toast', '🧹 ' + t('siteDataCleared'));
    analytics.track('reload_clean', { site: site.name });
    wc.reloadIgnoringCache();
  }

  function command(cmd) {
    if (cmd === 'back' && backToResults()) ui.showPanel('search');
    else if (cmd === 'back') wc.navigationHistory.goBack();
    else if (cmd === 'results') ui.showPanel('search');
    else if (cmd === 'forward') wc.navigationHistory.goForward();
    else if (cmd === 'reload') wc.reload();
    else if (cmd === 'reloadClean') reloadClean();
    else if (cmd === 'home') wc.loadURL(current.url);
  }

  // Remember the exact page being watched (only pages on the current site's domains)
  const rememberPage = (url) => {
    if (!isAllowedUrl(url) || url === settings.lastUrl) return;
    settings.lastUrl = url;
    settingsStore.saveSoon();
  };
  wc.on('did-navigate', (_e, url) => rememberPage(url));
  wc.on('did-navigate-in-page', (_e, url, isMainFrame) => { if (isMainFrame) rememberPage(url); });

  function openStartupSite() {
    const lastIdx = byName(settings.lastSite);
    const firstFav = favorites.names().map(byName).find((i) => i >= 0 && isUsable(sites[i])) ?? -1;
    if (settings.startup === 'lastPage' && lastIdx >= 0) {
      current = sites[lastIdx]; // so isAllowedUrl checks against the right domains
      openSite(lastIdx, settings.lastUrl && isAllowedUrl(settings.lastUrl) ? settings.lastUrl : null);
    } else if (settings.startup === 'last' && lastIdx >= 0) openSite(lastIdx);
    else if (settings.startup === 'favorite' && firstFav >= 0) openSite(firstFav);
    else openSite(Math.max(0, sites.findIndex(isUsable)));
  }

  ipcMain.on('open-site', (_e, i) => openSite(i));
  ipcMain.on('site-step', (_e, d) => step(d === -1 ? -1 : 1));
  ipcMain.on('nav', (_e, cmd) => command(cmd));

  return {
    get current() { return current; },
    get backToResults() { return backToResults(); },
    get fromSearch() { return !!fromSearch; },
    isAllowedUrl,
    openSite,
    step,
    command,
    openStartupSite,
  };
}

module.exports = { createNavigation };
