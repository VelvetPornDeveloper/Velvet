// Velvet main process entry: wires the modules together.
//
//   settings / store / i18n / catalog   data and configuration
//   security                            popup, redirect, ad and window blocking
//   window                              main window, site view, panels
//   navigation                          current site, opening sites, startup site
//   features/*                          IPC for sites, search, library, history, dialogs, settings
//   menu                                hidden menu with keyboard shortcuts
const { app, session, nativeTheme } = require('electron');
const path = require('path');

// Same data folder in development and in packaged builds (productName would otherwise change it)
// VELVET_USER_DATA lets tests run against a temporary folder
app.setPath('userData', process.env.VELVET_USER_DATA || path.join(app.getPath('appData'), 'velvet'));
// One running copy per data folder: opening the app again brings the existing window forward
if (!app.requestSingleInstanceLock()) app.exit(0);
// The media keys are handled by Velvet (features/media-keys.js), not by the page's own
// media session: otherwise one key press would toggle the video twice
app.commandLine.appendSwitch('disable-features', 'HardwareMediaKeyHandling');
// Videos may start without a click on the page (autoplay setting; a video is never started otherwise)
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
// Windows shows notifications (sleep timer) only for an app with this id
if (process.platform === 'win32') app.setAppUserModelId('app.velvet.browser');
// Anonymous error reports (only with the user's consent to usage statistics)
require('./error-report').installErrorReporting();
const bus = require('./bus');
const settingsStore = require('./settings');
const i18n = require('./i18n');
const { sites, favorites } = require('./catalog');
const security = require('./security');
const { createMainWindow } = require('./window');
const { createNavigation } = require('./navigation');
const { buildMenu } = require('./menu');
const { dataFile } = require('./store');
const { createHistory } = require('./services/history-store');
const { createStats } = require('./services/stats-store');
const { registerSites } = require('./features/sites');
const { registerSearch } = require('./features/search');
const { registerLibrary } = require('./features/library');
const { registerHistory } = require('./features/history');
const { registerDialogs } = require('./features/dialogs');
const { registerSettings } = require('./features/settings');
const { registerHealth } = require('./features/health');
const { registerPlayer } = require('./features/player');
const { registerProfiles } = require('./features/profiles');
const { registerBackup } = require('./features/backup');
const { registerSync } = require('./features/sync');
const { registerPalette } = require('./features/palette');
const { registerSleepTimer } = require('./features/sleep-timer');
const { registerPopupClose } = require('./features/popup-close');
const { registerCookieConsent } = require('./features/cookie-consent');
const { registerAgeGate } = require('./features/age-gate');
const { registerAdSkip } = require('./features/ad-skip');
const { registerBestQuality } = require('./features/best-quality');
const { registerPlayback } = require('./features/playback');
const { registerPrivacy, NEUTRAL_TITLE } = require('./features/privacy');
const { registerMediaKeys } = require('./features/media-keys');
const { registerLock, registerIdleLock } = require('./features/lock');
const { registerUpdates } = require('./features/updates');
const { registerSiteList } = require('./features/site-list');
const lock = require('./lock');
const { requestPin } = require('./pin-prompt');
const store = require('./store');
const catalog = require('./catalog');

let starting = true; // the PIN prompt may be the only window during startup

// Profile that needs a PIN to open: ask before showing anything
async function unlockStartProfile() {
  const p = store.getProfiles();
  if (!lock.pinOnOpen(p.active)) return true;
  if (process.argv.includes('--profile-unlocked=' + p.active)) { lock.unlock(); return true; }
  if (await requestPin({ reason: 'pinProfile' })) { lock.unlock(); return true; }
  // Cancelled: fall back to a profile that opens without a PIN, or quit
  const open = p.list.find((x) => !lock.pinOnOpen(x.id));
  if (open) {
    p.active = open.id;
    store.saveProfiles();
    app.relaunch({ args: process.argv.slice(1).filter((a) => !a.startsWith('--profile-unlocked=')) });
  }
  app.exit(0);
  return false;
}

async function start() {
  catalog.applyOverrides();
  settingsStore.load();
  i18n.apply();
  i18n.applyTheme();
  if (!(await unlockStartProfile())) return;
  starting = false;
  const { settings } = settingsStore;
  favorites.load();
  settingsStore.save();

  // Each profile browses in its own session (cookies, logins, site storage)
  const profileId = store.getProfiles().active;
  const partition = profileId === store.DEFAULT_ID ? null : 'persist:profile-' + profileId;
  require('./features/network').registerNetwork(); // DNS-over-HTTPS and proxy, before the sessions are used
  await security.setupSession(partition ? session.fromPartition(partition) : session.defaultSession);
  security.guardWindows();

  const ui = createMainWindow({ partition });
  app.on('second-instance', () => {
    if (ui.win.isDestroyed()) return;
    if (ui.win.isMinimized()) ui.win.restore();
    ui.win.show();
    ui.win.focus();
  });
  const nav = createNavigation(ui);
  security.hardenSiteContents(ui.wc, nav.isAllowedUrl);

  const historyStore = createHistory(dataFile('history.json'));
  const statsStore = createStats(dataFile('stats.json'));
  const ctx = { ui, nav, historyStore, statsStore };
  const sitesFeature = registerSites(ctx);
  const search = registerSearch(ctx);
  const library = registerLibrary(ctx);
  registerHistory(ctx);
  const dialogs = registerDialogs(ctx);
  registerSettings();
  registerLock();
  registerIdleLock({ ui });
  registerHealth(ctx);
  const player = registerPlayer(ctx);
  const profiles = registerProfiles();
  registerBackup(ctx);
  registerSync(ctx);
  const sleep = registerSleepTimer(ctx);
  // A playlist does not go on while the sleep timer waits for the end of the video, or just fired
  library.setAutoNextBlocker(() => sleep.blocksAutoNext());
  const popups = registerPopupClose(ctx);
  registerCookieConsent(ctx);
  registerAgeGate(ctx);
  registerAdSkip(ctx);
  registerBestQuality(ctx);
  registerPlayback(ctx);
  const updates = registerUpdates(ctx);
  registerSiteList(ctx);
  registerMediaKeys({ ...ctx, library });
  const palette = registerPalette({ ...ctx, library, profiles, dialogs, sitesFeature, player, search, sleep, popups });
  const setTitle = () => ui.win.setTitle(settings.neutralTitle ? NEUTRAL_TITLE
    : store.getProfiles().list.length > 1 ? 'Velvet · ' + profiles.activeName() : 'Velvet');
  ui.win.on('page-title-updated', (e) => e.preventDefault());
  setTitle();
  const privacy = registerPrivacy({ ...ctx, setTitle });

  // ---------- Keep the UI in sync ----------
  const { wc, win } = ui;
  const sendState = () => ui.toToolbar('state', {
    current: sites.indexOf(nav.current),
    canBack: wc.navigationHistory.canGoBack() || nav.backToResults,
    fromSearch: nav.fromSearch,
    hasResults: search.hasResults,
    canForward: wc.navigationHistory.canGoForward(),
    loading: wc.isLoading(),
    favorites: favorites.indexes(),
    panel: ui.activePanel,
    playlist: library.activePlaylistState(),
    mini: ui.mini,
  });
  ['did-navigate', 'did-navigate-in-page', 'did-start-loading', 'did-stop-loading'].forEach((ev) => wc.on(ev, sendState));
  win.webContents.on('did-finish-load', sendState);

  const rebuildMenu = () => buildMenu({ ui, nav, sitesFeature, library, dialogs, player, palette, sleep, updates, popups, privacy, search });
  bus.on('state', sendState);
  bus.on('menu', rebuildMenu);
  // Language and theme travel together in the i18n payload
  const broadcastI18n = () => {
    const bg = i18n.resolvedTheme() === 'light' ? '#f5f6f8' : '#15161a';
    for (const w of security.ownWindows) {
      if (w.isDestroyed()) continue;
      w.setBackgroundColor(bg);
      w.webContents.send('i18n', i18n.payload());
    }
    ui.toPanels('i18n', i18n.payload());
  };
  bus.on('language', () => { rebuildMenu(); setTitle(); broadcastI18n(); });
  nativeTheme.on('updated', broadcastI18n);
  bus.on('sites-changed', () => {
    rebuildMenu();
    ui.toToolbar('sites-changed');
    ui.toPanels('sites-changed');
    sendState();
  });
  app.on('before-quit', () => settingsStore.flush());

  rebuildMenu();
  nav.openStartupSite();

  // ---------- Anonymous usage statistics ----------
  const analytics = require('./analytics');
  analytics.track('app_start', {
    platform: process.platform, language: settings.language, profiles: store.getProfiles().list.length,
    favorites: favorites.names().length,
  });
  app.on('before-quit', () => analytics.flush());
}

// Pages and hidden search windows can vanish while Electron still has a script request in flight;
// that rejection is harmless. Anything else is logged.
process.on('unhandledRejection', (e) => {
  if (e && /Render frame was disposed/.test(e.message)) return;
  console.error('Unhandled rejection:', e);
});

app.whenReady().then(start);
app.on('window-all-closed', () => { if (!starting) app.quit(); });
// Hidden search windows would otherwise keep the app running after the main window closes.
// If a page blocks closing, exit anyway (before-quit has already saved everything).
bus.on('main-closed', () => {
  app.quit();
  setTimeout(() => app.exit(0), 3000).unref();
});
