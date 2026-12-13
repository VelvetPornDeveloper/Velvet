// Command palette (Ctrl+P): one list of everything the user can jump to or do.
const { ipcMain } = require('electron');
const { t, groupLabel } = require('../i18n');
const { sites, isUsable, favorites } = require('../catalog');
const analytics = require('../analytics');

const MAX_HISTORY = 80;

function registerPalette({ ui, nav, historyStore, library, profiles, dialogs, sitesFeature, player, search, sleep, popups }) {
  // id -> function, rebuilt with every item list
  let actions = new Map();

  function buildItems() {
    actions = new Map();
    const items = [];
    const add = (item, fn) => { items.push(item); actions.set(item.id, fn); };

    // Commands
    const cmd = (key, icon, fn, hint) => add({ id: 'act:' + key, kind: 'action', icon, label: t(key), hint, rank: 4 }, fn);
    cmd('library', '📚', () => ui.togglePanel('library'), 'Ctrl+L');
    cmd('search', '🔍', () => ui.focusToolbarSearch(), 'Ctrl+K');
    cmd('toggleFavorite', '☆', () => sitesFeature.toggleFavorite(), 'Ctrl+D');
    cmd('savePage', '🔖', () => library.showPageMenu(ui.win.webContents), 'Ctrl+S');
    cmd('pip', '⧉', () => player.pip(), 'Ctrl+Shift+P');
    cmd('miniPlayer', '▣', () => player.toggleMini(), 'Ctrl+Shift+M');
    cmd('closePopup', '✕', () => popups.closeNow(), 'Ctrl+Shift+X');
    cmd('reload', '⟳', () => nav.command('reload'), 'F5');
    cmd('reloadClean', '🧹', () => nav.command('reloadClean'), 'Ctrl+F5');
    cmd('settings', '⚙', () => dialogs.openSettings(), 'Ctrl+,');
    cmd('about', 'ℹ', () => dialogs.openAbout(), 'F1');
    cmd('stats', '📊', () => { ui.showPanel('library'); ui.toPanel('library', 'library-view', 'stats'); });
    // Sleep timer
    const sleepCmd = (key, label, fn) => add({ id: 'act:sleep-' + key, kind: 'action', icon: '🌙', label: t('sleepTimer') + ': ' + label, rank: 3 }, fn);
    for (const m of [15, 30, 60, 90]) sleepCmd(m, t('minutes').replace('{m}', m), () => sleep.start(m));
    sleepCmd('end', t('sleepEndOfVideo'), () => sleep.endOfVideo());
    if (sleep.status().mode !== 'off') sleepCmd('off', t('sleepCancel'), () => sleep.cancel());

    // Sites: favorites first
    const favSet = new Set(favorites.indexes());
    sites.forEach((s, i) => {
      if (!isUsable(s)) return;
      const fav = favSet.has(i);
      add({ id: 'site:' + i, kind: fav ? 'fav' : 'site', label: s.name, sub: groupLabel(s.group), rank: fav ? 6 : 0 }, () => nav.openSite(i));
    });

    // Library
    const lib = library.store.get();
    for (const p of lib.playlists) {
      add({ id: 'pl:' + p.id, kind: 'playlist', label: p.name, sub: t('playlists') + ' · ' + p.items.length, rank: 3 }, () => {
        if (p.items.length) library.openItem(p.items[0], p.id);
      });
    }
    lib.saved.forEach((it, k) => add({ id: 'saved:' + k, kind: 'saved', label: it.title || it.url, sub: it.site, rank: 2 }, () => library.openItem(it)));
    historyStore.list().slice(0, MAX_HISTORY).forEach((it, k) =>
      add({ id: 'hist:' + k, kind: 'history', label: it.title || it.url, sub: it.site, rank: 1 }, () => library.openItem(it)));

    // Other profiles
    const prof = profiles.list();
    for (const p of prof.list) {
      if (p.id === prof.active) continue;
      add({ id: 'prof:' + p.id, kind: 'profile', label: p.name, sub: t('profiles'), rank: 1 }, () => profiles.switchTo(p.id));
    }
    return items;
  }

  ipcMain.handle('palette-items', () => buildItems());
  ipcMain.on('palette-run', (_e, id, query) => {
    ui.closePalette();
    analytics.track('palette', { kind: String(id).split(':')[0] });
    if (id === 'search') return search.run(String(query || ''));
    const fn = actions.get(id);
    if (fn) fn();
  });
  ipcMain.on('palette-close', () => ui.closePalette());

  return { toggle: ui.togglePalette };
}

module.exports = { registerPalette };
