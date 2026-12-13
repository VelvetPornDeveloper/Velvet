// Network: DNS-over-HTTPS and a proxy, so sites blocked by the ISP's DNS or network can be reached.
// Both apply to every session (the profile's, search workers, health check) and change at once,
// without a restart.
const { app, session } = require('electron');
const bus = require('../bus');
const { settings } = require('../settings');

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
const applyProxyTo = (s) => s.setProxy(proxyConfig()).catch((e) => console.error('Proxy could not be set:', e.message));
const applyProxy = () => { for (const s of sessions) applyProxyTo(s); };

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
    wc.on('did-start-navigation', (d) => {
      if (!d.isMainFrame || !useRandom() || !/^https?:/.test(d.url)) return;
      const id = identityFor(hostOf(d.url));
      if (id && wc.getUserAgent() !== id.ua) wc.setUserAgent(id.ua);
    });
  });
}

// Call once the app is ready, before any window or session is created
function registerNetwork() {
  applyDns();
  sessions.add(session.defaultSession);
  hookIdentity(session.defaultSession);
  app.on('session-created', (s) => { sessions.add(s); applyProxyTo(s); hookIdentity(s); });
  hookPages();
  applyProxy();
  bus.on('setting', (key) => {
    if (key === 'dns' || key === 'dnsCustom') applyDns();
    if (key === 'proxy') applyProxy();
  });
}

module.exports = { registerNetwork, DNS_MODES };
