// Sync through a folder (Dropbox, iCloud Drive, OneDrive, Syncthing...): the active profile's
// data is written to one file there when it changes, and a newer file written by another device
// is offered for loading (the app restarts, like restoring a backup). See services/sync-file.js.
//
// sync.json (all profiles, this device only): { folder, device, profiles: { <id>: { lastSyncedAt, lastHash } } }
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { app, ipcMain, dialog, BrowserWindow } = require('electron');
const { t } = require('../i18n');
const store = require('../store');
const settingsStore = require('../settings');
const analytics = require('../analytics');
const sync = require('../services/sync-file');

const CHECK_MS = 5 * 60 * 1000;
const FIRST_CHECK_MS = 15 * 1000;
const FOCUS_CHECK_MS = 60 * 1000; // at most one check per minute on window focus

const fill = (s, vars) => s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));

function registerSync({ ui, historyStore, statsStore }) {
  const state = store.readGlobal('sync.json', {});
  if (!state.device) state.device = crypto.randomUUID();
  if (!state.profiles || typeof state.profiles !== 'object') state.profiles = {};
  const saveState = () => store.writeGlobal('sync.json', state);
  saveState();

  const profile = () => {
    const p = store.getProfiles();
    return p.list.find((x) => x.id === p.active) || { id: p.active };
  };
  const pState = () => (state.profiles[profile().id] ||= { lastSyncedAt: 0, lastHash: '' });
  const target = () => (state.folder ? path.join(state.folder, sync.fileName(profile())) : null);

  const localFiles = () => {
    settingsStore.flush();
    historyStore.flush();
    statsStore.flush();
    const files = {};
    for (const f of sync.FILES) files[f] = store.readJson(f, null);
    return files;
  };

  const readRemote = () => {
    try { return sync.parse(fs.readFileSync(target(), 'utf8')); } catch { return null; }
  };

  // Write to a temporary file first, so the sync service never uploads half a file
  const writeRemote = (files) => {
    const data = sync.build(files, { device: state.device, app: app.getVersion() });
    const tmp = target() + '.' + state.device.slice(0, 8) + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data));
    fs.renameSync(tmp, target());
    Object.assign(pState(), { lastSyncedAt: data.savedAt, lastHash: sync.hash(files) });
    saveState();
  };

  let lastError = '';
  let prompting = false;

  // Load another device's data: write it as this profile's files and restart
  const load = (remote, local) => {
    const files = sync.merge(local, remote);
    for (const [f, v] of Object.entries(files)) store.writeJson(f, v);
    Object.assign(pState(), { lastSyncedAt: remote.savedAt, lastHash: sync.hash({ ...local, ...files }) });
    saveState();
    analytics.track('sync_load');
    // exit (not quit): before-quit handlers would overwrite the loaded files with in-memory data
    app.relaunch();
    app.exit(0);
  };

  const offer = async (remote, local) => {
    if (prompting || ui.win.isDestroyed()) return;
    prompting = true;
    try {
      const { response } = await dialog.showMessageBox(ui.win, {
        type: 'question',
        title: 'Velvet',
        message: t('syncFound'),
        detail: fill(t('syncFoundDetail'), { time: new Date(remote.savedAt).toLocaleString() }),
        buttons: [t('syncLoad'), t('syncKeep')],
        defaultId: 0,
        cancelId: 1,
      });
      if (response === 0) return load(remote, local);
      // Keep this device's data: it replaces the file at the next check
      pState().lastSyncedAt = remote.savedAt;
      saveState();
      run();
    } finally {
      prompting = false;
    }
  };

  // One sync step; quiet: no prompt (used when quitting)
  function run({ quiet = false } = {}) {
    if (!state.folder || prompting) return 'none';
    try {
      if (!fs.existsSync(state.folder)) throw new Error('folder missing');
      const local = localFiles();
      const remote = readRemote();
      const action = sync.decide({ device: state.device, ...pState() }, remote, sync.hash(local));
      if (action === 'export') writeRemote(local);
      if (action === 'import' && !quiet) offer(remote, local);
      lastError = '';
      return action;
    } catch (e) {
      lastError = e && e.message ? e.message : String(e);
      console.error('Sync failed:', lastError);
      return 'failed';
    }
  }

  setTimeout(() => run(), FIRST_CHECK_MS).unref();
  setInterval(() => run(), CHECK_MS).unref();
  let lastFocus = 0;
  ui.win.on('focus', () => {
    if (Date.now() - lastFocus < FOCUS_CHECK_MS) return;
    lastFocus = Date.now();
    run();
  });
  app.on('will-quit', () => run({ quiet: true }));

  const info = () => ({ folder: state.folder || '', lastSyncedAt: state.folder ? pState().lastSyncedAt : 0, error: lastError });

  ipcMain.handle('sync-info', info);
  ipcMain.handle('sync-choose', async (e) => {
    const { canceled, filePaths } = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), {
      properties: ['openDirectory', 'createDirectory'],
    });
    if (canceled || !filePaths.length) return info();
    state.folder = filePaths[0];
    // A new folder: whatever is there is unseen, so another device's file is offered
    for (const p of Object.values(state.profiles)) Object.assign(p, { lastSyncedAt: 0, lastHash: '' });
    saveState();
    analytics.track('sync_on');
    run();
    return info();
  });
  ipcMain.handle('sync-off', () => {
    state.folder = '';
    saveState();
    return info();
  });
  ipcMain.handle('sync-now', () => { run(); return info(); });
}

module.exports = { registerSync };
