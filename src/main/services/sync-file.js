// Sync through a folder the user picks (Dropbox, iCloud Drive, OneDrive, Syncthing...): each
// device writes the active profile's data to one file there, and loads a newer file written by
// another device. Pure helpers: what goes in the file, its name, and what to do next.
const crypto = require('crypto');

const FORMAT = 'velvet-sync';
const FILES = ['settings.json', 'favorites.json', 'library.json', 'history.json', 'stats.json', 'series.json'];
// Settings that belong to one device and are neither sent nor replaced
const LOCAL_SETTINGS = ['lastSite', 'lastUrl', 'proxyUser', 'proxyPass'];

// Sync file name for a profile: the default profile, or the profile's name made file-safe
function fileName(profile) {
  if (!profile || profile.id === 'default') return 'Velvet-sync.json';
  const slug = String(profile.name || profile.id)
    .replace(/[ıłøßæœđ]/gi, (c) => ({ ı: 'i', ł: 'l', ø: 'o', ß: 'ss', æ: 'ae', œ: 'oe', đ: 'd' })[c.toLowerCase()] || c)
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || profile.id;
  return `Velvet-sync-${slug}.json`;
}

// Profile files -> the part that is synced (device settings left out)
function syncedFiles(files) {
  const out = {};
  for (const f of FILES) {
    let v = files[f] == null ? null : files[f];
    if (f === 'settings.json' && v && typeof v === 'object') {
      v = { ...v };
      for (const k of LOCAL_SETTINGS) delete v[k];
    }
    out[f] = v;
  }
  return out;
}

const hash = (files) => crypto.createHash('sha1').update(JSON.stringify(syncedFiles(files))).digest('hex');

const build = (files, { device, app, now = Date.now() }) =>
  ({ format: FORMAT, version: 1, device, app, savedAt: now, files: syncedFiles(files) });

// A sync file read from disk, or null when it is not one
function parse(text) {
  let d = null;
  try { d = JSON.parse(text); } catch { return null; }
  if (!d || d.format !== FORMAT || !d.files || typeof d.files !== 'object' || Array.isArray(d.files)) return null;
  if (typeof d.device !== 'string' || !Number.isFinite(d.savedAt)) return null;
  return d;
}

// Files to write when loading a sync file: its data, with this device's own settings kept
function merge(local, remote) {
  const out = {};
  for (const f of FILES) {
    if (remote.files[f] == null) continue;
    out[f] = remote.files[f];
  }
  if (out['settings.json'] && typeof out['settings.json'] === 'object') {
    const keep = local['settings.json'] || {};
    out['settings.json'] = { ...out['settings.json'] };
    for (const k of LOCAL_SETTINGS) if (k in keep) out['settings.json'][k] = keep[k];
  }
  return out;
}

// What to do now: 'import' (another device saved newer data we have not seen),
// 'export' (our data changed since the last sync, or there is no file yet) or 'none'.
//   state:  { device, lastSyncedAt, lastHash }   remote: parsed file or null   localHash: hash()
function decide(state, remote, localHash) {
  if (remote && remote.device !== state.device && remote.savedAt > (state.lastSyncedAt || 0)) return 'import';
  if (!remote || localHash !== state.lastHash) return 'export';
  return 'none';
}

module.exports = { FORMAT, FILES, fileName, syncedFiles, hash, build, parse, merge, decide };
