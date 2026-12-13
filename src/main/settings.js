// User settings, persisted to settings.json. The exported object is shared and mutated in place.
const { readJson, writeJson } = require('./store');

const DEFAULTS = {
  language: null,          // null = detect from the system
  startup: 'last',         // see STARTUP_MODES
  adblock: true,
  lastSite: null,
  lastUrl: null,
  searchConcurrency: 6,
  saveHistory: true,
  privateMode: false,      // no history or statistics; site cookies and storage are cleared on quit
  neutralTitle: false,     // window title shows "Browser" instead of the app name
  searchGroups: [],        // empty = search every group
  disabledGroups: [],
  disabledSites: [],
  enabledSites: [], // sites switched back on inside a group that is switched off
  dns: 'off',              // DNS-over-HTTPS: off | cloudflare | google | quad9 | adguard | custom (features/network.js)
  dnsCustom: '',           // https://… DNS-over-HTTPS address when dns is 'custom'
  proxy: '',               // '' = system proxy settings, or socks5:// / socks4:// / http:// / https://host:port
  excludeWords: [],        // results whose title has any of these words are hidden (lower case)
  searchSort: 'relevance', // relevance | newest | views | rating | longest (search-engine.js SORTS)
  skipFailingSites: true,  // skip sites that gave nothing in recent searches (retried after 7 days)
  randomUserAgent: true,   // a random browser identity for each site (network.js)
  searchView: 'sites',     // 'sites' or 'titles' (results merged by title)
  theme: 'system',         // 'system', 'dark' or 'light'
  sleepAction: 'pause',     // sleep timer: 'pause' the video or 'quit' the app
  autoClosePopups: true,    // close the site's own pop-ups that open by themselves
  bestQuality: true,        // switch the player to its highest quality once per video
  autoSkipAds: true,
  autoPlay: true,           // start a newly opened video
  keepVolume: true,         // the volume set on one video is used on the next ones too
  videoVolume: null,        // that volume (0–1); null until the user changes one
  playlistAutoNext: true,   // a playlist goes on to the next item when a video ends        // press the player's "Skip ad" button as soon as it can be pressed
  checkUpdates: true,       // look for a new version on GitHub at startup and once a day
  skippedVersion: '',       // version the user chose to skip in the update prompt
  analytics: true,         // anonymous usage statistics; on by default, can be turned off in settings
};
const STARTUP_MODES = ['favorite', 'last', 'lastPage', 'first'];

const settings = { ...DEFAULTS };

const load = () => Object.assign(settings, DEFAULTS, readJson('settings.json', {}));
const save = () => writeJson('settings.json', settings);

// Debounced save for frequent updates (e.g. the last visited URL)
let timer = null;
const saveSoon = () => { clearTimeout(timer); timer = setTimeout(save, 1000); };
const flush = () => { clearTimeout(timer); save(); };

module.exports = { settings, STARTUP_MODES, load, save, saveSoon, flush };
