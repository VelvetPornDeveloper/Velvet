// Small modal window that asks for a profile's PIN. Resolves true when the right PIN is entered.
const { BrowserWindow, ipcMain } = require('electron');
const paths = require('./paths');
const i18n = require('./i18n');
const lock = require('./lock');
const store = require('./store');
const { ownWindows } = require('./security');

const MAX_TRIES = 5;
const COOLDOWN_MS = 30000;
let failures = 0, blockedUntil = 0;
let current = null; // only one prompt at a time

// opts: { profileId, reason: locale key, parent }
function requestPin({ profileId, reason = 'pinRequired', parent } = {}) {
  if (!lock.hasPin(profileId)) return Promise.resolve(true);
  if (current) { current.win.focus(); return current.promise; }

  const p = store.getProfiles().list.find((x) => x.id === (profileId || store.getProfiles().active)) || {};
  const win = new BrowserWindow({
    parent, modal: !!parent, width: 360, height: 300, resizable: false, minimizable: false, maximizable: false,
    title: i18n.t('pinTitle'), autoHideMenuBar: true, show: false,
    backgroundColor: i18n.resolvedTheme() === 'light' ? '#f5f6f8' : '#15161a',
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, preload: paths.preload },
  });
  ownWindows.add(win);
  win.setMenu(null);

  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  current = { win, promise };
  const done = (ok) => {
    if (!current || current.win !== win) return;
    current = null;
    resolve(ok);
    if (!win.isDestroyed()) win.close();
  };
  win.on('closed', () => { ownWindows.delete(win); done(false); });
  win.once('ready-to-show', () => win.show());
  win.webContents.once('did-finish-load', () => win.webContents.send('pin-info', {
    reason: i18n.t(reason), profile: p.name || i18n.t('profileDefault'),
  }));
  win.loadFile(paths.page('pin'));
  current.check = (pin) => {
    if (Date.now() < blockedUntil) return { ok: false, wait: Math.ceil((blockedUntil - Date.now()) / 1000) };
    if (lock.verify(pin, profileId)) { failures = 0; done(true); return { ok: true }; }
    if (++failures >= MAX_TRIES) { failures = 0; blockedUntil = Date.now() + COOLDOWN_MS; return { ok: false, wait: COOLDOWN_MS / 1000 }; }
    return { ok: false };
  };
  return promise;
}

ipcMain.handle('pin-submit', (e, pin) => (current && current.win.webContents === e.sender ? current.check(pin) : { ok: false }));
ipcMain.on('pin-cancel', (e) => { if (current && current.win.webContents === e.sender) current.win.close(); });

module.exports = { requestPin };
