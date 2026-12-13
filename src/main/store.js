// JSON files in the user data folder (~/.config/velvet on Linux).
//
// Profiles: each profile keeps its own settings, favorites, library and history.
// The first ("default") profile lives in the root folder, others in profiles/<id>/.
// Files shared by every profile (site health, learned search templates, site fixes) use the root.
const fs = require('fs');
const path = require('path');
// electron is loaded only when needed, so unit tests can run without the Electron binary

// VELVET_USER_DATA: tests (also outside Electron, where app is not available)
const root = () => process.env.VELVET_USER_DATA || require('electron').app.getPath('userData');

function readFile(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
function writeFile(file, data) {
  try { fs.writeFileSync(file, JSON.stringify(data, null, 2)); }
  catch (e) { console.error(path.basename(file) + ' could not be saved:', e.message); }
}

// ---------- Profiles ----------
const DEFAULT_ID = 'default';
let profiles = null; // { active, list: [{ id, name }] }  name null = translated "Default"

function loadProfiles() {
  const p = readFile(path.join(root(), 'profiles.json'), null);
  const valid = p && Array.isArray(p.list) && p.list.some((x) => x.id === DEFAULT_ID);
  profiles = valid ? p : { active: DEFAULT_ID, list: [{ id: DEFAULT_ID, name: null }] };
  if (!profiles.list.some((x) => x.id === profiles.active)) profiles.active = DEFAULT_ID;
  return profiles;
}
const getProfiles = () => profiles || loadProfiles();
const saveProfiles = () => writeFile(path.join(root(), 'profiles.json'), getProfiles());

const profileDir = (id = getProfiles().active) => {
  if (id === DEFAULT_ID) return root();
  const dir = path.join(root(), 'profiles', id);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
};

// ---------- Files of the active profile ----------
const dataFile = (name) => path.join(profileDir(), name);
const readJson = (name, fallback) => readFile(dataFile(name), fallback);
const writeJson = (name, data) => writeFile(dataFile(name), data);

// ---------- Files shared by all profiles ----------
const globalFile = (name) => path.join(root(), name);
const readGlobal = (name, fallback) => readFile(globalFile(name), fallback);
const writeGlobal = (name, data) => writeFile(globalFile(name), data);

module.exports = {
  dataFile, readJson, writeJson,
  globalFile, readGlobal, writeGlobal,
  DEFAULT_ID, getProfiles, saveProfiles, profileDir,
};
