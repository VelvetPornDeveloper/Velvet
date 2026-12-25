// Protection against popups, redirects, ads and unwanted windows.
const { app, net } = require('electron');
const { ElectronBlocker } = require('@ghostery/adblocker-electron');
const { settings } = require('./settings');

// Injected into every site page and iframe: neutralizes JS APIs used to open popups
const antiPopupScript = `
(() => {
  const noop = () => null;
  try { Object.defineProperty(window, 'open', { value: noop, writable: false }); } catch {}
  // No alert / prompt boxes. confirm(): "yes" only right after the user clicked or pressed a key
  // (the site asks about something the user chose, e.g. "switch to this category?"); a box the
  // site raises by itself gets "no"
  if (!window.__asConfirmWatch) {
    window.__asConfirmWatch = true;
    window.__asUserAt = 0;
    const mark = (e) => { if (e.isTrusted) window.__asUserAt = Date.now(); };
    for (const ev of ['pointerdown', 'mousedown', 'keydown', 'touchstart', 'click']) addEventListener(ev, mark, true);
  }
  window.alert = () => {}; window.prompt = () => null;
  window.confirm = () => Date.now() - (window.__asUserAt || 0) < 5000;
  // Neutralize target=_blank links and fake click hijackers
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a');
    if (a && a.target === '_blank') { a.removeAttribute('target'); }
  }, true);
})();
`;

// The app's own windows; any other window is destroyed as soon as it appears
const ownWindows = new Set();

let blocker = null;
let ses = null;

// Turn the ad / tracker blocker on or off
function setAdblock(on) {
  if (!blocker || !ses) return;
  try {
    if (on && !blocker.isBlockingEnabled(ses)) blocker.enableBlockingInSession(ses);
    if (!on && blocker.isBlockingEnabled(ses)) blocker.disableBlockingInSession(ses);
  } catch (e) { console.error('Failed to toggle adblock:', e.message); }
}

// Permissions + ad blocker (EasyList etc.) for the browsing session
async function setupSession(session) {
  ses = session;
  // Only fullscreen and pointer lock; notifications, geolocation etc. are denied
  const allowed = ['fullscreen', 'pointerLock'];
  ses.setPermissionRequestHandler((_wc, perm, cb) => cb(allowed.includes(perm)));
  ses.setPermissionCheckHandler((_wc, perm) => allowed.includes(perm));
  try {
    // Electron's fetch, not Node's: it uses the proxy and the secure DNS from the settings
    blocker = await ElectronBlocker.fromPrebuiltAdsAndTracking((url) => net.fetch(url));
    setAdblock(settings.adblock);
  } catch (e) {
    console.error('Failed to load adblocker:', e.message);
  }
}

// Destroy every window that is not one of the app's own (checked after creation finishes)
function guardWindows() {
  app.on('browser-window-created', (_e, w) => { setImmediate(() => { if (!ownWindows.has(w)) w.destroy(); }); });
}

// Lock down the web contents that shows streaming sites
function hardenSiteContents(contents, isAllowedUrl) {
  // 1) Deny every new window / popup request
  contents.setWindowOpenHandler(({ url }) => {
    console.log('[popup blocked]', url);
    return { action: 'deny' };
  });
  // 2) Block main-frame navigation to foreign sites
  const guard = (e, url) => {
    if (!isAllowedUrl(url)) { e.preventDefault(); console.log('[navigation blocked]', url); }
  };
  contents.on('will-navigate', guard);
  contents.on('will-redirect', (e, url, _inPlace, isMainFrame) => { if (isMainFrame) guard(e, url); });
  // 3) Inject the anti-popup script into every page and iframe
  contents.on('dom-ready', () => contents.executeJavaScript(antiPopupScript).catch(() => {}));
  contents.on('did-frame-finish-load', () => {
    for (const f of contents.mainFrame.framesInSubtree) {
      try { f.executeJavaScript(antiPopupScript).catch(() => {}); } catch { /* frame gone */ }
    }
  });
}

// The app's local pages never open windows or navigate away
function lockLocalPage(contents) {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', (e) => e.preventDefault());
}

module.exports = { antiPopupScript, ownWindows, setAdblock, setupSession, guardWindows, hardenSiteContents, lockLocalPage };
