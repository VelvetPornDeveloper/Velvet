// Backup and restore of the active profile (favorites, library, history, settings) as one JSON file.
const fs = require('fs');
const { app, ipcMain, dialog, BrowserWindow } = require('electron');
const { t } = require('../i18n');
const store = require('../store');
const settingsStore = require('../settings');

const FILES = ['settings.json', 'favorites.json', 'library.json', 'history.json', 'stats.json', 'series.json'];
const FORMAT = 'velvet-backup';

function registerBackup({ historyStore, statsStore }) {
  const winOf = (e) => BrowserWindow.fromWebContents(e.sender);

  ipcMain.handle('backup-export', async (e) => {
    // Write pending changes first so the backup is complete
    settingsStore.flush();
    historyStore.flush();
    statsStore.flush();
    const day = new Date().toISOString().slice(0, 10);
    const { canceled, filePath } = await dialog.showSaveDialog(winOf(e), {
      defaultPath: `velvet-backup-${day}.json`,
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (canceled || !filePath) return { ok: false };
    const files = {};
    for (const f of FILES) files[f] = store.readJson(f, null);
    if (files['settings.json']) delete files['settings.json'].proxyPass; // never in a plain file the user may share
    const data = { format: FORMAT, version: 1, app: app.getVersion(), createdAt: new Date().toISOString(), files };
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2));
    return { ok: true, file: filePath };
  });

  ipcMain.handle('backup-import', async (e) => {
    const win = winOf(e);
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (canceled || !filePaths.length) return { ok: false };
    let data = null;
    try { data = JSON.parse(fs.readFileSync(filePaths[0], 'utf8')); } catch { /* invalid */ }
    if (!data || data.format !== FORMAT || !data.files || typeof data.files !== 'object') {
      await dialog.showMessageBox(win, { type: 'error', message: t('backupInvalid') });
      return { ok: false };
    }
    const { response } = await dialog.showMessageBox(win, {
      type: 'warning', buttons: [t('backupImport'), t('cancel')], defaultId: 1, cancelId: 1,
      message: t('backupImportConfirm'),
    });
    if (response !== 0) return { ok: false };
    for (const f of FILES) if (data.files[f] != null) store.writeJson(f, data.files[f]);
    // exit (not quit): before-quit handlers would overwrite the restored files with in-memory data
    app.relaunch();
    app.exit(0);
    return { ok: true };
  });
}

module.exports = { registerBackup };
