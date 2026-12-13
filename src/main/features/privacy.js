// Privacy: private mode (no history or statistics, site data cleared on quit),
// the boss key (Ctrl+Shift+H hides the window and pauses the video; again restores it)
// a neutral window title and the panic key (Ctrl+Shift+Delete: this session's traces are erased
// and the app quits at once).
const { app, globalShortcut, BrowserWindow, session } = require('electron');
const bus = require('../bus');
const { settings } = require('../settings');
const { controlVideo } = require('../services/video');

const BOSS_KEY = 'CommandOrControl+Shift+H';
const NEUTRAL_TITLE = 'Browser';
const PANIC_KEY = 'CmdOrCtrl+Shift+Delete'; // menu accelerator: only while Velvet has focus
const startedAt = Date.now();

function registerPrivacy({ ui, setTitle, historyStore }) {
  const { win, wc } = ui;

  // ---------- Panic key ----------
  // Hide and mute everything at once, erase what this session left behind (history since the app
  // started, every site's cookies, storage and cache), then quit
  let panicking = false;
  const panic = () => {
    if (panicking) return;
    panicking = true;
    for (const w of BrowserWindow.getAllWindows()) {
      try { w.webContents.setAudioMuted(true); w.hide(); } catch { /* closing */ }
    }
    try { if (historyStore) { historyStore.forgetSince(startedAt); historyStore.flush(); } } catch { /* quit anyway */ }
    const sessions = new Set([wc.session, session.defaultSession]);
    const jobs = [];
    for (const s of sessions) jobs.push(s.clearStorageData(), s.clearCache());
    setTimeout(() => app.exit(0), 4000).unref(); // never wait long
    Promise.allSettled(jobs).finally(() => app.exit(0));
  };

  // ---------- Boss key ----------
  let hidden = null; // { muted } while hidden
  const toggleBoss = () => {
    if (win.isDestroyed()) return;
    if (!hidden) {
      hidden = { muted: wc.isAudioMuted() };
      controlVideo(wc, 'pause').catch(() => {});
      wc.setAudioMuted(true);
      if (win.isFullScreen()) win.setFullScreen(false);
      win.hide();
    } else {
      wc.setAudioMuted(hidden.muted);
      hidden = null;
      win.show();
      win.focus();
    }
  };
  app.whenReady().then(() => { try { globalShortcut.register(BOSS_KEY, toggleBoss); } catch { /* taken by another app */ } });
  app.on('will-quit', () => globalShortcut.unregister(BOSS_KEY));

  // ---------- Neutral window title ----------
  bus.on('setting', (key) => { if (key === 'neutralTitle') setTitle(); });

  // ---------- Private mode: clear site data on quit ----------
  let cleared = false;
  app.on('before-quit', (e) => {
    if (!settings.privateMode || cleared || wc.isDestroyed()) return;
    e.preventDefault();
    cleared = true;
    wc.session.clearStorageData().catch(() => {})
      .then(() => wc.session.clearCache().catch(() => {}))
      .finally(() => app.quit());
  });

  return { toggleBoss, panic };
}

module.exports = { registerPrivacy, BOSS_KEY, NEUTRAL_TITLE, PANIC_KEY };
