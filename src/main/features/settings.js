// Settings IPC: read settings / translations and validate every change coming from the UI.
const { ipcMain } = require('electron');
const bus = require('../bus');
const i18n = require('../i18n');
const settingsStore = require('../settings');
const { sites } = require('../catalog');
const { setAdblock } = require('../security');
const { cleanProxy } = require('../services/proxy');

const { settings, STARTUP_MODES } = settingsStore;

// Keep only known values, without duplicates
const onlyValid = (list, valid) => [...new Set(list.filter((v) => valid.has(v)))];

function setSetting(key, value) {
  switch (key) {
    case 'language':
      if (!i18n.isLanguage(value)) return;
      settings.language = value;
      i18n.apply();
      settingsStore.save();
      bus.emit('language');
      return;
    case 'startup':
      if (!STARTUP_MODES.includes(value)) return;
      settings.startup = value;
      break;
    case 'disabledGroups':
    case 'disabledSites':
    case 'enabledSites': {
      if (!Array.isArray(value)) return;
      const valid = new Set(sites.map((s) => (key === 'disabledGroups' ? s.group : s.name)));
      settings[key] = onlyValid(value, valid);
      settingsStore.save();
      bus.emit('sites-changed');
      return;
    }
    case 'dns':
      if (!require('./network').DNS_MODES.includes(value)) return;
      settings.dns = value;
      break;
    case 'dnsCustom':
      if (typeof value !== 'string' || value.length > 200 || (value && !/^https:\/\/[^\s/]+\/\S*$/.test(value))) return;
      settings.dnsCustom = value;
      break;
    case 'proxy':
      value = cleanProxy(value);
      if (value === null) return;
      settings.proxy = value;
      break;
    case 'proxyAuth': {
      const { user, pass } = value || {};
      if (![user, pass].every((v) => typeof v === 'string' && v.length <= 200)) return;
      settings.proxyUser = user.trim();
      settings.proxyPass = settings.proxyUser ? pass : '';
      break;
    }
    case 'excludeWords':
      if (!Array.isArray(value)) return;
      settings.excludeWords = [...new Set(value.filter((w) => typeof w === 'string')
        .map((w) => w.trim().toLowerCase()).filter((w) => w && w.length <= 40))].slice(0, 100);
      break;
    case 'searchSort':
      if (!require('../services/search-engine').SORTS.includes(value)) return;
      settings.searchSort = value;
      break;
    case 'randomUserAgent':
      settings.randomUserAgent = !!value;
      break;
    case 'skipFailingSites':
      settings.skipFailingSites = !!value;
      break;
    case 'searchConcurrency':
      // 1–24 (search-engine.js MAX_CONCURRENCY): never unlimited
      if (!Number.isInteger(value) || value < 1 || value > 24) return;
      settings.searchConcurrency = value;
      bus.emit('search-concurrency', value);
      break;
    case 'searchGroups':
      if (!Array.isArray(value)) return;
      settings.searchGroups = onlyValid(value, new Set(sites.map((s) => s.group)));
      break;
    case 'searchView':
      if (value !== 'sites' && value !== 'titles') return;
      settings.searchView = value;
      break;
    case 'theme':
      if (!['system', 'dark', 'light'].includes(value)) return;
      settings.theme = value;
      i18n.applyTheme(); // nativeTheme 'updated' re-sends the pages their theme
      break;
    case 'sleepAction':
      if (!['pause', 'quit'].includes(value)) return;
      settings.sleepAction = value;
      break;
    case 'bestQuality':
      settings.bestQuality = !!value;
      break;
    case 'autoPlay':
      settings.autoPlay = !!value;
      break;
    case 'keepVolume':
      settings.keepVolume = !!value;
      break;
    case 'playlistAutoNext':
      settings.playlistAutoNext = !!value;
      break;
    case 'autoSkipAds':
      settings.autoSkipAds = !!value;
      break;
    case 'autoClosePopups':
      settings.autoClosePopups = !!value;
      break;
    case 'checkUpdates':
      settings.checkUpdates = !!value;
      break;
    case 'privateMode':
      settings.privateMode = !!value;
      break;
    case 'neutralTitle':
      settings.neutralTitle = !!value;
      break;
    case 'saveHistory':
      settings.saveHistory = !!value;
      break;
    case 'adblock':
      settings.adblock = !!value;
      setAdblock(settings.adblock);
      break;
    default:
      return;
  }
  settingsStore.save();
  bus.emit('setting', key);
}

function registerSettings() {
  ipcMain.handle('i18n', () => i18n.payload());
  ipcMain.handle('settings', () => ({ settings, languages: i18n.languages }));
  ipcMain.handle('test-connection', () => require('./network').testConnection());
  ipcMain.on('set-setting', (_e, key, value) => setSetting(key, value));
}

module.exports = { registerSettings, setSetting };
