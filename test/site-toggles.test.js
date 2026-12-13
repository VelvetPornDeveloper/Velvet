// Sites switched back on inside a group that is switched off (enabledSites)
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const fs = require('fs');
const os = require('os');
const path = require('path');

// A user data folder: the catalog and the parental lock read profiles and settings there
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'velvet-test-'));
process.env.VELVET_USER_DATA = dir;
after(() => fs.rmSync(dir, { recursive: true, force: true }));

// No Electron binary in unit tests: the modules below need only these names
let lastMenu = null;
const electron = {
  app: { on() {}, getLocale: () => 'en', getLocaleCountryCode: () => '', getVersion: () => '1.0.0', getPath: () => dir },
  nativeTheme: { shouldUseDarkColors: false },
  session: {},
  ipcMain: { on() {}, handle() {} },
  Menu: {
    buildFromTemplate: (template) => template,
    setApplicationMenu: (menu) => { lastMenu = menu; },
  },
};

const origLoad = Module._load;
Module._load = function (req, ...rest) {
  if (req === 'electron') return electron;
  if (req === '@ghostery/adblocker-electron') return { ElectronBlocker: {} };
  if (req === 'cross-fetch') return () => {};
  return origLoad.call(this, req, ...rest);
};
let catalog, settings, lock, setSetting, menu, i18n;
try {
  catalog = require('../src/main/catalog');
  settings = require('../src/main/settings').settings;
  lock = require('../src/main/lock');
  ({ setSetting } = require('../src/main/features/settings'));
  menu = require('../src/main/menu');
  i18n = require('../src/main/i18n');
} finally { Module._load = origLoad; }

const KEYS = ['disabledGroups', 'disabledSites', 'enabledSites'];
// Put the site toggles back after each test
function restoreToggles(t) {
  const before = Object.fromEntries(KEYS.map((k) => [k, settings[k]]));
  t.after(() => { for (const k of KEYS) settings[k] = before[k]; });
}

test('a site switched on by itself stays on inside a switched-off group', (t) => {
  restoreToggles(t);
  const site = catalog.sites.find((s) => !s.removed);
  const sibling = catalog.sites.find((s) => !s.removed && s.group === site.group && s !== site);

  settings.disabledGroups = [site.group];
  settings.disabledSites = [];
  settings.enabledSites = [];
  assert.equal(catalog.isEnabled(site), false);

  settings.enabledSites = [site.name];
  assert.equal(catalog.isEnabled(site), true);
  if (sibling) assert.equal(catalog.isEnabled(sibling), false, 'the rest of the group stays off');
  assert.equal(catalog.publicList().find((s) => s.name === site.name).enabled, true);
});

test('a site switched off by itself stays off even when its group is switched on', (t) => {
  restoreToggles(t);
  const site = catalog.sites.find((s) => !s.removed);

  settings.disabledGroups = [];
  settings.enabledSites = [site.name];
  settings.disabledSites = [site.name];
  assert.equal(catalog.isEnabled(site), false);

  settings.disabledSites = [];
  assert.equal(catalog.isEnabled(site), true);
  assert.equal(catalog.publicList().find((s) => s.name === site.name).enabled, true);
});

test('the parental lock still hides a switched-on site', (t) => {
  restoreToggles(t);
  t.after(() => lock.clearPin());
  const site = catalog.sites.find((s) => !s.removed);

  settings.disabledGroups = [site.group];
  settings.disabledSites = [];
  settings.enabledSites = [site.name];
  lock.setPin('1234');
  lock.setLockedGroups([site.group]);
  lock.lockNow();
  assert.equal(catalog.isEnabled(site), false);

  lock.unlock();
  assert.equal(catalog.isEnabled(site), true);
});

test('search concurrency stays within 1..24', (t) => {
  const before = settings.searchConcurrency;
  t.after(() => { settings.searchConcurrency = before; });

  setSetting('searchConcurrency', 24);
  assert.equal(settings.searchConcurrency, 24);
  setSetting('searchConcurrency', 25);
  assert.equal(settings.searchConcurrency, 24, 'above the limit: unchanged');
  setSetting('searchConcurrency', 0);
  assert.equal(settings.searchConcurrency, 24, 'the old "every site at once" is refused');
  setSetting('searchConcurrency', 2.5);
  assert.equal(settings.searchConcurrency, 24, 'whole numbers only');
});

test('settings keep only known site names for enabledSites', (t) => {
  restoreToggles(t);
  const name = catalog.sites.find((s) => !s.removed).name;

  setSetting('enabledSites', [name, name, 'No Such Site', 42, null]);
  assert.deepEqual(settings.enabledSites, [name], 'duplicates and unknown names dropped');

  setSetting('enabledSites', 'not a list');
  assert.deepEqual(settings.enabledSites, [name], 'not a list: unchanged');

  setSetting('enabledSites', []);
  assert.deepEqual(settings.enabledSites, []);
});

test('the menu keeps a switched-off group that has a site switched back on', (t) => {
  restoreToggles(t);
  const group = catalog.groupIds.find((g) => catalog.sites.filter((s) => !s.removed && s.group === g).length > 1);
  const kept = catalog.sites.find((s) => !s.removed && s.group === group);
  settings.disabledGroups = [group];
  settings.disabledSites = [];
  settings.enabledSites = [kept.name];

  // The menu only needs these parts for its click handlers
  const blank = {};
  const deps = { ui: { wc: {}, win: {} }, nav: blank, sitesFeature: blank, library: blank, dialogs: blank, player: blank, palette: blank, sleep: blank, updates: blank, popups: blank, privacy: blank };
  const groupMenu = () => {
    menu.buildMenu(deps);
    const sitesMenu = lastMenu.find((m) => m.label === i18n.t('sites'));
    return sitesMenu.submenu.find((m) => m.label === i18n.groupLabel(group));
  };

  assert.deepEqual(groupMenu().submenu.map((m) => m.label), [kept.name], 'only the switched-on site is listed');

  settings.enabledSites = [];
  assert.equal(groupMenu(), undefined, 'no site left on: the group is gone');
});

// ---------- The new settings are validated ----------
function withSettings(t, keys) {
  const before = Object.fromEntries(keys.map((k) => [k, settings[k]]));
  t.after(() => { for (const k of keys) settings[k] = before[k]; });
}

test('network settings accept only addresses that can be used', (t) => {
  withSettings(t, ['dns', 'dnsCustom', 'proxy']);

  setSetting('dns', 'cloudflare');
  assert.equal(settings.dns, 'cloudflare');
  setSetting('dns', 'adguard');
  assert.equal(settings.dns, 'adguard');
  setSetting('dns', 'system');
  assert.equal(settings.dns, 'adguard', 'an unknown mode is refused');

  setSetting('dnsCustom', 'https://dns.example/dns-query');
  assert.equal(settings.dnsCustom, 'https://dns.example/dns-query');
  setSetting('dnsCustom', 'http://dns.example/dns-query');
  assert.equal(settings.dnsCustom, 'https://dns.example/dns-query', 'only https addresses');
  setSetting('dnsCustom', 'https://dns.example');
  assert.equal(settings.dnsCustom, 'https://dns.example/dns-query', 'a path is required');
  setSetting('dnsCustom', '');
  assert.equal(settings.dnsCustom, '', 'empty: use the built-in choices');
  setSetting('dnsCustom', 42);
  assert.equal(settings.dnsCustom, '');

  setSetting('proxy', '  socks5://127.0.0.1:9050  ');
  assert.equal(settings.proxy, 'socks5://127.0.0.1:9050', 'trimmed');
  setSetting('proxy', 'http://proxy.example:8080');
  assert.equal(settings.proxy, 'http://proxy.example:8080');
  setSetting('proxy', 'ftp://proxy.example:21');
  assert.equal(settings.proxy, 'http://proxy.example:8080', 'only proxy schemes');
  setSetting('proxy', 'not a proxy');
  assert.equal(settings.proxy, 'http://proxy.example:8080');
  setSetting('proxy', '');
  assert.equal(settings.proxy, '', 'empty: the system settings');
});

test('excluded words are trimmed, lower-cased and deduplicated', (t) => {
  withSettings(t, ['excludeWords']);
  setSetting('excludeWords', ['  Anime ', 'vr', 'ANIME', '', 'x'.repeat(41), 42, 'a'.repeat(40), null]);
  assert.deepEqual(settings.excludeWords, ['anime', 'vr', 'a'.repeat(40)]);

  setSetting('excludeWords', 'anime');
  assert.deepEqual(settings.excludeWords, ['anime', 'vr', 'a'.repeat(40)], 'not a list: unchanged');

  setSetting('excludeWords', Array.from({ length: 120 }, (_, i) => 'w' + i));
  assert.equal(settings.excludeWords.length, 100, 'at most 100 words');
});

test('the result order is limited to the known orders', (t) => {
  withSettings(t, ['searchSort']);
  setSetting('searchSort', 'views');
  assert.equal(settings.searchSort, 'views');
  setSetting('searchSort', 'popular');
  assert.equal(settings.searchSort, 'views', 'an unknown order is refused');
});

test('skipFailingSites is on or off', (t) => {
  withSettings(t, ['skipFailingSites']);
  setSetting('skipFailingSites', false);
  assert.equal(settings.skipFailingSites, false);
  setSetting('skipFailingSites', 0);
  assert.equal(settings.skipFailingSites, false);
  setSetting('skipFailingSites', 'yes');
  assert.equal(settings.skipFailingSites, true, 'anything else: on');
});

test('the browser identity can be switched off', (t) => {
  withSettings(t, ['randomUserAgent']);
  setSetting('randomUserAgent', false);
  assert.equal(settings.randomUserAgent, false);
  setSetting('randomUserAgent', 'yes');
  assert.equal(settings.randomUserAgent, true);
  setSetting('randomUserAgent', 0);
  assert.equal(settings.randomUserAgent, false);
});

test('the menu has a find-similar action', () => {
  const calls = [];
  const blank = {};
  const deps = { ui: { wc: {}, win: {} }, nav: blank, sitesFeature: blank, library: blank, dialogs: blank, player: blank, palette: blank, sleep: blank, updates: blank, popups: blank, privacy: blank, search: { similar: () => calls.push('similar') } };
  menu.buildMenu(deps);

  const nav = lastMenu.find((m) => m.label === i18n.t('navigation'));
  const item = nav.submenu.find((m) => m.label === i18n.t('findSimilar'));
  assert.ok(item, 'the find-similar item exists');
  assert.equal(item.accelerator, 'CmdOrCtrl+Shift+F');
  item.click();
  assert.deepEqual(calls, ['similar']);
});

test('the menu has a panic key that runs the panic action', () => {
  const calls = [];
  const blank = {};
  const deps = { ui: { wc: {}, win: {} }, nav: blank, sitesFeature: blank, library: blank, dialogs: blank, player: blank, palette: blank, sleep: blank, updates: blank, popups: blank, privacy: { panic: () => calls.push('panic'), toggleBoss() {} } };
  menu.buildMenu(deps);

  const nav = lastMenu.find((m) => m.label === i18n.t('navigation'));
  const item = nav.submenu.find((m) => m.label === i18n.t('panicKey'));
  assert.ok(item, 'the panic item exists');
  assert.equal(item.accelerator, 'CmdOrCtrl+Shift+Delete');
  item.click();
  assert.deepEqual(calls, ['panic']);
});
