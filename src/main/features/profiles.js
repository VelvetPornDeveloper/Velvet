// Profiles: separate favorites, library, history, settings and site cookies per person.
// Switching restarts the app so every module loads the new profile's data.
const fs = require('fs');
const { app, ipcMain, dialog, BrowserWindow } = require('electron');
const { t } = require('../i18n');
const store = require('../store');
const analytics = require('../analytics');
const lock = require('../lock');
const { requestPin } = require('../pin-prompt');

const MAX_NAME = 40;
const cleanName = (n) => String(n || '').trim().slice(0, MAX_NAME);

// Display name ("Default" profile is translated until renamed)
const nameOf = (p) => p.name || t('profileDefault');

function registerProfiles() {
  const payload = () => {
    const p = store.getProfiles();
    return { active: p.active, list: p.list.map((x) => ({ id: x.id, name: nameOf(x), isDefault: x.id === store.DEFAULT_ID })) };
  };

  const switchTo = async (id) => {
    const p = store.getProfiles();
    if (id === p.active || !p.list.some((x) => x.id === id)) return;
    // A profile protected with "PIN when opening" asks before switching
    if (lock.pinOnOpen(id) && !(await requestPin({ profileId: id, reason: 'pinProfile', parent: BrowserWindow.getFocusedWindow() || undefined }))) return;
    p.active = id;
    analytics.track('profile_switch', { profiles: p.list.length });
    analytics.flush();
    store.saveProfiles();
    // The PIN was just entered: the new instance must not ask again
    app.relaunch({ args: process.argv.slice(1).filter((a) => !a.startsWith('--profile-unlocked=')).concat('--profile-unlocked=' + id) });
    app.quit(); // runs before-quit so the current profile is saved first
  };

  ipcMain.handle('profiles', () => payload());
  ipcMain.on('profile-switch', (_e, id) => switchTo(id));
  ipcMain.on('profile-create', () => {
    const p = store.getProfiles();
    const id = 'p' + Date.now().toString(36);
    p.list.push({ id, name: t('profileNewName').replace('{n}', p.list.length + 1) });
    store.saveProfiles();
    switchTo(id);
  });
  ipcMain.on('profile-rename', (e, id, name) => {
    const p = store.getProfiles();
    const x = p.list.find((y) => y.id === id);
    name = cleanName(name);
    if (!x || !name) return;
    x.name = name;
    store.saveProfiles();
    e.sender.send('profiles-changed', payload());
  });
  ipcMain.on('profile-delete', async (e, id) => {
    const p = store.getProfiles();
    const x = p.list.find((y) => y.id === id);
    if (!x || id === store.DEFAULT_ID || id === p.active) return;
    const win = BrowserWindow.fromWebContents(e.sender);
    const { response } = await dialog.showMessageBox(win, {
      type: 'warning', buttons: [t('delete'), t('cancel')], defaultId: 1, cancelId: 1,
      message: t('profileDeleteConfirm').replace('{name}', nameOf(x)),
    });
    if (response !== 0) return;
    fs.rmSync(store.profileDir(id), { recursive: true, force: true });
    p.list = p.list.filter((y) => y.id !== id);
    store.saveProfiles();
    e.sender.send('profiles-changed', payload());
  });

  return { switchTo, list: () => payload(), activeName: () => nameOf(store.getProfiles().list.find((x) => x.id === store.getProfiles().active)) };
}

module.exports = { registerProfiles };
