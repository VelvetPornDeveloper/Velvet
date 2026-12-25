// Network: DNS-over-HTTPS and a proxy, so sites blocked by the ISP's DNS or network can be reached.
// Both apply to every session (the profile's, search workers, health check) and change at once,
// without a restart.
const { app, session, webContents, net } = require('electron');
const bus = require('../bus');
const { settings } = require('../settings');
const { parseProxy, canSignIn } = require('../services/proxy');

// settings.dns: 'off' | one of these | 'custom' (settings.dnsCustom)
const DOH_SERVERS = {
  cloudflare: 'https://cloudflare-dns.com/dns-query',
  google: 'https://dns.google/dns-query',
  quad9: 'https://dns.quad9.net/dns-query',
  adguard: 'https://dns.adguard-dns.com/dns-query',
};
const DNS_MODES = ['off', ...Object.keys(DOH_SERVERS), 'custom'];

function applyDns() {
  const mode = settings.dns || 'off';
  const server = mode === 'custom' ? settings.dnsCustom : DOH_SERVERS[mode];
  try {
    if (mode === 'off' || !server) app.configureHostResolver({ secureDnsMode: 'off' });
    // secure: only DNS-over-HTTPS, never the ISP's DNS (which is where most blocks happen)
    else app.configureHostResolver({ secureDnsMode: 'secure', secureDnsServers: [server] });
  } catch (e) { console.error('DNS settings could not be applied:', e.message); }
}

// settings.proxy: '' (the system's proxy settings) or e.g. socks5://127.0.0.1:9050
const proxyConfig = () => (settings.proxy
  ? { mode: 'fixed_servers', proxyRules: settings.proxy, proxyBypassRules: '<local>' }
  : { mode: 'system' });
const sessions = new Set();
const applyProxyTo = (s) => s.setProxy(proxyConfig()).then(() => signIn(s)).catch((e) => console.error('Proxy could not be set:', e.message));
// Requests made by the app itself (updates, block lists, site check) never raise the app's 'login'
// event. One request that answers the proxy's question makes the session remember the password.
// Its address does not exist, so no site is contacted.
const SIGN_IN_URL = 'http://velvet.invalid/';
function signIn(s) {
  if (!settings.proxyUser || !canSignIn(settings.proxy)) return null;
  return new Promise((resolve) => {
    const req = net.request({ url: SIGN_IN_URL, session: s, credentials: 'include' });
    const timer = setTimeout(() => { req.abort(); resolve(); }, 5000);
    const done = () => { clearTimeout(timer); resolve(); };
    let asked = false;
    req.on('login', (authInfo, callback) => {
      if (asked || !isOurProxy(authInfo)) return callback();
      asked = true;
      callback(settings.proxyUser, settings.proxyPass || '');
    });
    req.on('response', (res) => { res.on('data', () => {}); res.on('error', () => {}); done(); });
    req.on('error', done);
    req.on('close', done);
    req.end();
  });
}
// WebRTC would show the real IP address past the proxy: with a proxy it may only go through it
const webRtcPolicy = () => (settings.proxy ? 'disable_non_proxied_udp' : 'default');
const protectWebRtc = (wc) => { try { wc.setWebRTCIPHandlingPolicy(webRtcPolicy()); } catch { /* closing */ } };
const applyProxy = () => Promise.all([...sessions].map((s) => applyProxyTo(s)));
let changing = Promise.resolve(); // a proxy change that is being applied
async function changeProxy() {
  for (const wc of webContents.getAllWebContents()) protectWebRtc(wc);
  await applyProxy();
  // Open connections would go on without the new proxy
  await Promise.all([...sessions].map((s) => s.closeAllConnections().catch(() => {})));
}

// ---------- Proxy user name and password (HTTP / HTTPS proxies) ----------
// Asked again and again when they are wrong: give up after a few tries in a short time
const LOGIN_TRIES = 4;
const LOGIN_WINDOW_MS = 10000;
let logins = [];
// Only the proxy set in the settings gets the password
const isOurProxy = (authInfo) => authInfo.isProxy
  && String(authInfo.host).toLowerCase() === parseProxy(settings.proxy).host.replace(/^\[|\]$/g, '');
function onLogin(event, _wc, details, authInfo, callback) {
  if (!settings.proxyUser || !canSignIn(settings.proxy) || !isOurProxy(authInfo)) return;
  const url = String((details && details.url) || '');
  const now = Date.now();
  logins = logins.filter((l) => now - l.at < LOGIN_WINDOW_MS);
  if (logins.filter((l) => l.url === url).length >= LOGIN_TRIES) return;
  logins.push({ url, at: now });
  event.preventDefault();
  callback(settings.proxyUser, settings.proxyPass || '');
}

// Settings → "Test connection": the address sites see, and whether it is a Tor exit
const TEST_URL = 'https://check.torproject.org/api/ip';
async function testConnection({ timeoutMs = 20000 } = {}) {
  await changing;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const t0 = Date.now();
  try {
    const r = await net.fetch(TEST_URL, { signal: ctrl.signal, cache: 'no-store' });
    if (!r.ok) return { ok: false };
    const { IP, IsTor } = await r.json();
    return { ok: true, ip: String(IP || '').slice(0, 45), tor: IsTor === true, ms: Date.now() - t0 };
  } catch { return { ok: false }; } finally { clearTimeout(timer); }
}

// ---------- A different browser identity (User-Agent) for each site ----------
// Each site sees its own ordinary desktop Chrome or Edge, picked at random once per app run and
// kept for the whole run (a browser that changes between requests looks odd). The header, the
// client hints and navigator.userAgent agree. Versions stay near the real engine's, so pages work.
const PLATFORMS = [
  { ua: 'Windows NT 10.0; Win64; x64', hint: 'Windows' },
  { ua: 'Macintosh; Intel Mac OS X 10_15_7', hint: 'macOS' },
  { ua: 'X11; Linux x86_64', hint: 'Linux' },
];
const runSeed = Math.floor(Math.random() * 2 ** 31);
const hash = (s) => { let h = runSeed; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0; return h; };
// example.co.uk -> co.uk is close enough: what matters is one identity for one site
const siteOf = (host) => String(host || '').toLowerCase().replace(/^www\./, '').split('.').slice(-2).join('.');
const identities = new Map();
function identityFor(host) {
  const site = siteOf(host);
  if (!site) return null;
  if (!identities.has(site)) {
    const h = hash(site);
    const major = Number(String(process.versions.chrome || '130').split('.')[0]) - (h % 4);
    const p = PLATFORMS[(h >>> 3) % PLATFORMS.length];
    const edge = (h >>> 6) % 4 === 0 && p.hint !== 'Linux';
    const ua = `Mozilla/5.0 (${p.ua}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`
      + (edge ? ` Edg/${major}.0.0.0` : '');
    const brand = edge ? 'Microsoft Edge' : 'Google Chrome';
    identities.set(site, {
      ua,
      hints: {
        'sec-ch-ua': `"Chromium";v="${major}", "${brand}";v="${major}", "Not_A Brand";v="24"`,
        'sec-ch-ua-mobile': '?0',
        'sec-ch-ua-platform': `"${p.hint}"`,
      },
    });
  }
  return identities.get(site);
}
const hostOf = (u) => { try { return new URL(u).hostname; } catch { return ''; } };
const useRandom = () => settings.randomUserAgent !== false;
// The site whose page made the request (a video CDN is asked as the page's site)
function pageHost(details) {
  if (details.resourceType === 'mainFrame') return hostOf(details.url);
  const wc = details.webContents;
  try { if (wc && !wc.isDestroyed()) return hostOf(wc.getURL()) || hostOf(details.url); } catch { /* closing */ }
  return hostOf(details.url);
}
function hookIdentity(s) {
  s.webRequest.onBeforeSendHeaders({ urls: ['http://*/*', 'https://*/*'] }, (details, done) => {
    if (!useRandom()) return done({});
    const id = identityFor(pageHost(details));
    if (!id) return done({});
    const headers = { ...details.requestHeaders, 'User-Agent': id.ua };
    for (const k of Object.keys(headers)) if (/^sec-ch-ua/i.test(k)) delete headers[k];
    Object.assign(headers, id.hints);
    done({ requestHeaders: headers });
  });
}
// navigator.userAgent in the page matches the header
function hookPages() {
  app.on('web-contents-created', (_e, wc) => {
    protectWebRtc(wc);
    wc.on('did-start-navigation', (d) => {
      if (!d.isMainFrame || !useRandom() || !/^https?:/.test(d.url)) return;
      const id = identityFor(hostOf(d.url));
      if (id && wc.getUserAgent() !== id.ua) wc.setUserAgent(id.ua);
    });
  });
}

// Call once the app is ready, before any window or session is created. Resolves when the proxy is
// in use: a request made before that would go out without it.
function registerNetwork() {
  applyDns();
  sessions.add(session.defaultSession);
  hookIdentity(session.defaultSession);
  app.on('session-created', (s) => { sessions.add(s); applyProxyTo(s); hookIdentity(s); });
  hookPages();
  app.on('login', onLogin);
  const ready = applyProxy();
  bus.on('setting', (key) => {
    if (key === 'dns' || key === 'dnsCustom') applyDns();
    if (key === 'proxy') changing = changeProxy();
    if (key === 'proxyAuth') { logins = []; changing = changeProxy(); }
  });
  return ready;
}

module.exports = { registerNetwork, testConnection, DNS_MODES };
