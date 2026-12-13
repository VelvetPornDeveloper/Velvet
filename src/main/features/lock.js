// Parental lock management from the settings window (which itself needs the PIN when one is set).
// Also the app lock: after N idle minutes the window hides its content until the PIN is entered.
const { ipcMain, BrowserWindow, powerMonitor } = require('electron');
const bus = require('../bus');
const lock = require('../lock');
const { groupIds } = require('../catalog');
const analytics = require('../analytics');
const { t } = require('../i18n');

const IDLE_POLL_MS = 15000;

function registerLock({ ui } = {}) {
  const changed = () => { bus.emit('sites-changed'); bus.emit('menu'); };
  const info = () => ({ hasPin: lock.hasPin(), pinOnOpen: lock.pinOnOpen(), lockedGroups: lock.lockedGroups(), idleLockMin: lock.idleLockMin() });
  // Only the (already unlocked) settings window may change the lock
  const allowed = () => lock.isUnlocked();

  ipcMain.handle('lock-info', () => info());
  ipcMain.handle('lock-set-pin', (_e, pin) => {
    if (!allowed()) return { ok: false };
    const ok = lock.setPin(pin);
    if (ok) analytics.track('parental_lock', { action: 'set' });
    return { ok, info: info() };
  });
  ipcMain.handle('lock-clear', () => {
    if (!allowed()) return info();
    lock.clearPin();
    changed();
    return info();
  });
  ipcMain.on('lock-groups', (_e, groups) => {
    if (!allowed() || !Array.isArray(groups)) return;
    lock.setLockedGroups([...new Set(groups.filter((g) => groupIds.includes(g)))]);
    changed();
  });
  ipcMain.on('lock-pin-on-open', (_e, on) => { if (allowed()) lock.setPinOnOpen(on); });
  ipcMain.on('lock-idle', (_e, min) => { if (allowed()) lock.setIdleLockMin(min); });
  // Lock again right away and close the settings window
  ipcMain.on('lock-now', (e) => {
    lock.lockNow();
    changed();
    const w = BrowserWindow.fromWebContents(e.sender);
    if (w) w.close();
  });
}

// ---------- App lock after idle time ----------
function registerIdleLock({ ui }) {
  const { requestPin } = require('../pin-prompt');
  const { win, view, wc, panels } = ui;
  let locked = false;
  const setContentVisible = (on) => {
    if (on) {
      view.setVisible(!ui.activePanel);
      for (const [n, p] of Object.entries(panels)) p.setVisible(n === ui.activePanel);
    } else {
      view.setVisible(false);
      for (const p of Object.values(panels)) p.setVisible(false);
    }
  };
  const askPin = async () => {
    if (!locked || win.isDestroyed()) return;
    if (await requestPin({ reason: 'appLocked', parent: win })) {
      locked = false;
      lock.unlock();
      wc.setAudioMuted(false);
      setContentVisible(true);
      bus.emit('sites-changed'); bus.emit('menu');
    }
  };
  const lockApp = () => {
    if (locked || win.isDestroyed()) return;
    locked = true;
    lock.lockNow();
    require('../services/video').controlVideo(wc, 'pause').catch(() => {});
    wc.setAudioMuted(true);
    if (win.isFullScreen()) win.setFullScreen(false);
    setContentVisible(false);
    ui.toToolbar('toast', t('appLocked'));
    bus.emit('sites-changed'); bus.emit('menu');
    if (win.isFocused()) askPin();
  };
  // Cancelled prompt: ask again the next time the window gets focus
  win.on('focus', () => { if (locked) askPin(); });
  // Panels opened while locked must stay hidden
  bus.on('state', () => { if (locked) setContentVisible(false); });
  setInterval(() => {
    if (!locked && lock.shouldIdleLock(powerMonitor.getSystemIdleTime(), lock.idleLockMin())) lockApp();
  }, IDLE_POLL_MS).unref();
  powerMonitor.on('lock-screen', () => { if (lock.idleLockMin()) lockApp(); });
  return { isLocked: () => locked, lockApp };
}

module.exports = { registerLock, registerIdleLock };
