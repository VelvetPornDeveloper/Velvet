// Dialog windows (settings, about).
const { app, BrowserWindow, ipcMain } = require('electron');
const bus = require('../bus');
const paths = require('../paths');
const i18n = require('../i18n');
const { t } = i18n;
const { sites } = require('../catalog');
const { ownWindows } = require('../security');
const lock = require('../lock');
const { requestPin } = require('../pin-prompt');

function registerDialogs({ ui }) {
  const dialogs = {}; // page name -> open BrowserWindow

  const openDialog = (page, titleKey, width, height, { modal = true } = {}) => {
    const open = dialogs[page];
    if (open && !open.isDestroyed()) { open.focus(); return; }
    // Stack on top of another open dialog (e.g. About opened from Settings)
    const parent = Object.values(dialogs).find((w) => w && !w.isDestroyed()) || ui.win;
    const d = new BrowserWindow({
      parent, modal, width, height, resizable: !modal,
      title: t(titleKey), autoHideMenuBar: true, backgroundColor: i18n.resolvedTheme() === 'light' ? '#f5f6f8' : '#15161a', show: false,
      webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, preload: paths.preload },
    });
    d.titleKey = titleKey;
    dialogs[page] = d;
    ownWindows.add(d);
    d.setMenu(null);
    d.on('closed', () => { ownWindows.delete(d); dialogs[page] = null; });
    d.once('ready-to-show', () => d.show());
    d.loadFile(paths.page(page));
  };
  // With a parental lock, settings need the PIN (once per session)
  const openSettings = async () => {
    if (!lock.isUnlocked()) {
      if (!(await requestPin({ parent: ui.win, reason: 'pinSettings' }))) return;
      lock.unlock();
      bus.emit('sites-changed');
      bus.emit('menu');
    }
    openDialog('settings', 'settings', 820, 760);
  };
  const openAbout = () => openDialog('about', 'about', 460, 640);

  // Re-title open dialogs when the language changes
  bus.on('language', () => {
    for (const d of Object.values(dialogs)) if (d && !d.isDestroyed()) d.setTitle(t(d.titleKey));
  });

  ipcMain.on('open-settings', openSettings);
  ipcMain.on('open-about', openAbout);
  // About → Buy me a coffee: only a wallet address shown there can be copied
  ipcMain.handle('copy-wallet', (_e, text) => {
    if (!/^0x[0-9a-fA-F]{40}$|^(bc1|[13])[a-zA-HJ-NP-Z0-9]{25,62}$/.test(String(text))) return false;
    require('electron').clipboard.writeText(String(text));
    return true;
  });
  ipcMain.on('close-window', (e) => {
    const w = BrowserWindow.fromWebContents(e.sender);
    if (w && w !== ui.win) w.close();
  });
  ipcMain.handle('about-info', () => ({
    name: 'Velvet',
    version: app.getVersion(),
    sites: sites.length,
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
  }));

  return { openSettings, openAbout };
}

module.exports = { registerDialogs };
