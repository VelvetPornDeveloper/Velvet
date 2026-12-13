// Application menu. It is hidden, but its keyboard shortcuts still work.
const { Menu } = require('electron');
const { t, groupLabel } = require('./i18n');
const { settings } = require('./settings');
const { sites, groupIds, isEnabled, isDown, favorites } = require('./catalog');
const lock = require('./lock');

function buildMenu({ ui, nav, sitesFeature, library, dialogs, player, palette, sleep, updates, popups, privacy, search }) {
  const { wc, win } = ui;
  // macOS expects the app menu first (About, Hide, Quit with Cmd+Q) and an Edit menu, without
  // which Cmd+C / Cmd+V do not work in text fields
  const macMenus = process.platform === 'darwin' ? [
    { role: 'appMenu' },
    { role: 'editMenu' },
  ] : [];
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...macMenus,
    { label: t('favorites'), submenu: [
      { label: t('toggleFavorite'), accelerator: 'CmdOrCtrl+D', click: sitesFeature.toggleFavorite },
      { type: 'separator' },
      ...favorites.indexes().map((i, k) => ({
        label: sites[i].name + (isDown(sites[i]) ? '  ⚠' : ''), enabled: !isDown(sites[i]),
        accelerator: k < 9 ? `CmdOrCtrl+${k + 1}` : undefined,
        click: () => nav.openSite(i),
      })),
    ] },
    { label: t('sites'), submenu: groupIds.filter((g) => !lock.groupHidden(g) && sites.some((s) => s.group === g && isEnabled(s))).map((g) => ({
      label: groupLabel(g),
      // Sites not reachable at the last health check at the bottom
      submenu: sites.map((s, i) => [s, i]).filter(([s]) => s.group === g && isEnabled(s))
        .sort(([a], [b]) => Number(isDown(a)) - Number(isDown(b)))
        .map(([s, i]) => ({ label: s.name + (isDown(s) ? '  ⚠' : ''), enabled: !isDown(s), click: () => nav.openSite(i) })),
    })) },
    { label: t('navigation'), submenu: [
      { label: t('back'), accelerator: 'Alt+Left', click: () => nav.command('back') },
      { label: t('forward'), accelerator: 'Alt+Right', click: () => nav.command('forward') },
      { label: t('prevSite'), accelerator: 'CmdOrCtrl+PageUp', click: () => nav.step(-1) },
      { label: t('nextSite'), accelerator: 'CmdOrCtrl+PageDown', click: () => nav.step(1) },
      { label: t('reload'), accelerator: 'F5', click: () => nav.command('reload') },
      { label: t('reloadClean'), accelerator: 'CmdOrCtrl+F5', click: () => nav.command('reloadClean') },
      { label: t('fullscreen'), accelerator: 'F11', click: () => win.setFullScreen(!win.isFullScreen()) },
      // Developer tools could bypass the parental lock
      ...(lock.isUnlocked() ? [{ label: 'DevTools', accelerator: 'F12', click: () => wc.toggleDevTools() }] : []),
      { type: 'separator' },
      { label: t('search'), accelerator: 'CmdOrCtrl+K', click: ui.focusToolbarSearch },
      { label: t('palette'), accelerator: 'CmdOrCtrl+P', click: palette.toggle },
      { label: t('findSimilar'), accelerator: 'CmdOrCtrl+Shift+F', click: () => search && search.similar() },
      { label: t('library'), accelerator: 'CmdOrCtrl+L', click: () => ui.togglePanel('library') },
      { label: t('savePage'), accelerator: 'CmdOrCtrl+S', click: () => library.showPageMenu(win.webContents) },
      { label: t('playlistPrev'), accelerator: 'CmdOrCtrl+Shift+Left', click: () => library.playlistStep(-1) },
      { label: t('playlistNext'), accelerator: 'CmdOrCtrl+Shift+Right', click: () => library.playlistStep(1) },
      { label: t('pip'), accelerator: 'CmdOrCtrl+Shift+P', click: player.pip },
      { label: t('miniPlayer'), accelerator: 'CmdOrCtrl+Shift+M', click: player.toggleMini },
      { label: t('sleepTimer'), accelerator: 'CmdOrCtrl+Shift+S', click: sleep.showMenu },
      { label: t('closePopup'), accelerator: 'CmdOrCtrl+Shift+X', click: popups.closeNow },
      // Shown only: the boss key is a global shortcut, so it also works while the window is hidden
      { label: t('bossKey'), accelerator: 'CmdOrCtrl+Shift+H', registerAccelerator: false, click: () => privacy.toggleBoss() },
      { label: t('panicKey'), accelerator: 'CmdOrCtrl+Shift+Delete', click: () => privacy.panic() },
      { label: t('settings'), accelerator: 'CmdOrCtrl+,', click: dialogs.openSettings },
      { label: t('updateCheck') + '…', click: updates.checkNow },
      { label: t('about'), accelerator: 'F1', click: dialogs.openAbout },
    ] },
  ]));
}

module.exports = { buildMenu };
