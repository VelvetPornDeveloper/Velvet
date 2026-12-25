// Network settings: DNS-over-HTTPS and proxy, applied to every session at once
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

const resolverCalls = [];
const appHandlers = {};
let failResolver = false;
const pages = [];
let netFetch = async () => { throw new Error('offline'); };

const makeSession = (name) => {
  const s = {
    name,
    proxies: [],
    // The new browser-identity hook registers itself on every session
    webRequest: { onBeforeSendHeaders(filter, fn) { s.headerHook = { filter, fn }; } },
    setProxy(config) { s.proxies.push(config); return Promise.resolve(); },
    closed: 0,
    closeAllConnections() { s.closed++; return Promise.resolve(); },
  };
  return s;
};
const defaultSession = makeSession('default');

const origLoad = Module._load;
Module._load = function (req, ...rest) {
  if (req === 'electron') {
    return {
      app: {
        configureHostResolver: (o) => { if (failResolver) throw new Error('nope'); resolverCalls.push(o); },
        on: (event, fn) => { appHandlers[event] = fn; },
      },
      session: { defaultSession },
      webContents: { getAllWebContents: () => pages },
      net: { fetch: (...a) => netFetch(...a) },
    };
  }
  return origLoad.call(this, req, ...rest);
};
let network, bus, settings;
try {
  network = require('../src/main/features/network');
  bus = require('../src/main/bus');
  settings = require('../src/main/settings').settings;
} finally { Module._load = origLoad; }

// Register once: the module then listens for settings changes for the rest of the file
const before = { dns: settings.dns, dnsCustom: settings.dnsCustom, proxy: settings.proxy, randomUserAgent: settings.randomUserAgent };
settings.dns = 'off';
settings.dnsCustom = '';
settings.proxy = '';
settings.randomUserAgent = true;
network.registerNetwork();
test.after(() => Object.assign(settings, before));

// Run the request-header hook the browser identity installs on a session
function headersFor(details, session = defaultSession) {
  let result = null;
  session.headerHook.fn({ requestHeaders: { 'User-Agent': 'old', Accept: '*/*' }, ...details }, (r) => { result = r; });
  return result;
}

function reset() {
  resolverCalls.length = 0;
  for (const s of [defaultSession]) s.proxies.length = 0;
}

test('the DNS modes and the default network settings', () => {
  assert.deepEqual(network.DNS_MODES, ['off', 'cloudflare', 'google', 'quad9', 'adguard', 'custom']);
  assert.deepEqual(resolverCalls.at(-1), { secureDnsMode: 'off' }, 'DNS-over-HTTPS off by default');
  assert.deepEqual(defaultSession.proxies.at(-1), { mode: 'system' }, 'the system proxy by default');
});

test('each DNS-over-HTTPS provider uses its own server', () => {
  const servers = {
    cloudflare: 'https://cloudflare-dns.com/dns-query',
    google: 'https://dns.google/dns-query',
    quad9: 'https://dns.quad9.net/dns-query',
    adguard: 'https://dns.adguard-dns.com/dns-query',
  };
  reset();
  for (const [mode, server] of Object.entries(servers)) {
    settings.dns = mode;
    bus.emit('setting', 'dns');
    assert.deepEqual(resolverCalls.at(-1), { secureDnsMode: 'secure', secureDnsServers: [server] }, mode);
  }
  settings.dns = 'custom';
  settings.dnsCustom = 'https://dns.example/dns-query';
  bus.emit('setting', 'dnsCustom');
  assert.deepEqual(resolverCalls.at(-1), { secureDnsMode: 'secure', secureDnsServers: ['https://dns.example/dns-query'] });
});

test('an unknown or empty DNS address falls back to the system DNS', () => {
  reset();
  settings.dns = 'custom';
  settings.dnsCustom = '';
  bus.emit('setting', 'dns');
  assert.deepEqual(resolverCalls.at(-1), { secureDnsMode: 'off' });

  settings.dns = 'some-old-value';
  bus.emit('setting', 'dns');
  assert.deepEqual(resolverCalls.at(-1), { secureDnsMode: 'off' });

  failResolver = true;
  assert.doesNotThrow(() => bus.emit('setting', 'dns'), 'a failing resolver does not crash the app');
  failResolver = false;
});

test('the proxy is applied to the default session and to every new session', () => {
  reset();
  settings.proxy = 'socks5://127.0.0.1:9050';
  bus.emit('setting', 'proxy');
  const fixed = { mode: 'fixed_servers', proxyRules: 'socks5://127.0.0.1:9050', proxyBypassRules: '<local>' };
  assert.deepEqual(defaultSession.proxies.at(-1), fixed);

  const searchSession = makeSession('search');
  appHandlers['session-created'](searchSession);
  assert.deepEqual(searchSession.proxies.at(-1), fixed, 'a session created later gets it too');

  settings.proxy = '';
  bus.emit('setting', 'proxy');
  assert.deepEqual(defaultSession.proxies.at(-1), { mode: 'system' });
  assert.deepEqual(searchSession.proxies.at(-1), { mode: 'system' });
});

test('changing one network setting does not touch the other', () => {
  reset();
  settings.proxy = 'socks5://127.0.0.1:9050';
  bus.emit('setting', 'proxy');
  assert.equal(defaultSession.proxies.length, 1);
  const resolverBefore = resolverCalls.length;

  settings.dns = 'cloudflare';
  bus.emit('setting', 'dns');
  assert.equal(defaultSession.proxies.length, 1, 'the proxy is not set again');
  assert.equal(resolverCalls.length, resolverBefore + 1, 'only the DNS changes');

  settings.proxy = 'http://proxy.example:8080';
  bus.emit('setting', 'proxy');
  assert.equal(defaultSession.proxies.length, 2);
});

// ---------- A different browser identity for each site ----------
test('the identity hook watches http and https requests on every session', (t) => {
  withRandom(t, true);
  assert.deepEqual(defaultSession.headerHook.filter, { urls: ['http://*/*', 'https://*/*'] });

  const searchSession = makeSession('search');
  appHandlers['session-created'](searchSession);
  assert.ok(searchSession.headerHook, 'a session created later is hooked too');
});

test('a site sees its own Chrome or Edge, and its subresources see the same one', (t) => {
  withRandom(t, true);
  const page = headersFor({ url: 'https://www.a.test/watch', resourceType: 'mainFrame' });
  const ua = page.requestHeaders['User-Agent'];
  assert.match(ua, /^Mozilla\/5\.0 \(.+\) AppleWebKit\/537\.36 \(KHTML, like Gecko\) Chrome\/\d+\.0\.0\.0 Safari\/537\.36( Edg\/\d+\.0\.0\.0)?$/);
  assert.equal(page.requestHeaders.Accept, '*/*', 'other request headers are kept');
  assert.match(page.requestHeaders['sec-ch-ua'], /Chromium/);
  assert.equal(page.requestHeaders['sec-ch-ua-mobile'], '?0');
  assert.match(page.requestHeaders['sec-ch-ua-platform'], /^"(Windows|macOS|Linux)"$/);

  const sub = headersFor({
    url: 'https://cdn.other.test/v.mp4',
    resourceType: 'media',
    webContents: { isDestroyed: () => false, getURL: () => 'https://www.a.test/watch' },
  });
  assert.equal(sub.requestHeaders['User-Agent'], ua, 'the page site’s identity, not the CDN’s');
  assert.equal(sub.requestHeaders['sec-ch-ua-platform'], page.requestHeaders['sec-ch-ua-platform']);

  const same = headersFor({ url: 'https://a.test/other', resourceType: 'mainFrame' });
  assert.equal(same.requestHeaders['User-Agent'], ua, 'one identity for the whole site');
});

test('old client hints are replaced, and a site without a host is left alone', (t) => {
  withRandom(t, true);
  const r = headersFor({
    url: 'https://b.test/',
    resourceType: 'mainFrame',
  });
  // Call once with hints that must be removed
  let out = null;
  defaultSession.headerHook.fn({
    url: 'https://b.test/',
    resourceType: 'mainFrame',
    requestHeaders: { 'User-Agent': 'x', 'Sec-CH-UA': '"Old"', 'SEC-CH-UA-MOBILE': '?1', 'sec-ch-ua-platform': '"Old"' },
  }, (v) => { out = v; });
  const h = out.requestHeaders;
  assert.ok(!Object.keys(h).some((k) => /^sec-ch-ua$/i.test(k) && k !== 'sec-ch-ua'), 'old hint key removed');
  assert.equal(h['sec-ch-ua-mobile'], '?0');
  assert.match(h['sec-ch-ua-platform'], /^"(Windows|macOS|Linux)"$/);
  assert.ok(r, 'a normal host is handled');

  // No host at all (e.g. a malformed address): the request is untouched
  assert.deepEqual(headersFor({ url: '', resourceType: 'mainFrame' }), {});
});

test('the random identity can be switched off', (t) => {
  withRandom(t, false);
  assert.deepEqual(headersFor({ url: 'https://a.test/', resourceType: 'mainFrame' }), {});
});

test('the User-Agent and the client hints describe the same browser', (t) => {
  withRandom(t, true);
  for (const site of ['c.test', 'd.test', 'e.test', 'f.test', 'g.test', 'h.test']) {
    const h = headersFor({ url: `https://${site}/`, resourceType: 'mainFrame' }).requestHeaders;
    const ua = h['User-Agent'];
    const platform = /Windows NT/.test(ua) ? '"Windows"' : /Macintosh/.test(ua) ? '"macOS"' : '"Linux"';
    assert.equal(h['sec-ch-ua-platform'], platform, site + ': platform hint matches the UA');
    assert.equal(/Edg\//.test(ua), h['sec-ch-ua'].includes('Microsoft Edge'), site + ': brand matches the UA');
    assert.match(h['sec-ch-ua'], /^"Chromium";v="\d+", "(.+)";v="\d+", "Not_A Brand";v="24"$/, site);
  }
});

test('a request from a page that is closing uses its own address', (t) => {
  withRandom(t, true);
  const direct = headersFor({ url: 'https://cdn.test/', resourceType: 'mainFrame' }).requestHeaders;
  const closing = headersFor({
    url: 'https://cdn.test/clip.mp4',
    resourceType: 'media',
    webContents: { isDestroyed: () => true, getURL: () => { throw new Error('gone'); } },
  });
  assert.equal(closing.requestHeaders['User-Agent'], direct['User-Agent']);

  // Still alive, but its address cannot be read: the request's own host is used
  const unreadable = headersFor({
    url: 'https://cdn.test/webm',
    resourceType: 'media',
    webContents: { isDestroyed: () => false, getURL: () => { throw new Error('not ready'); } },
  });
  assert.equal(unreadable.requestHeaders['User-Agent'], direct['User-Agent']);

  const blank = headersFor({
    url: 'https://cdn.test/blank',
    resourceType: 'media',
    webContents: { isDestroyed: () => false, getURL: () => '' },
  });
  assert.equal(blank.requestHeaders['User-Agent'], direct['User-Agent']);
});

test('a session that refuses the proxy does not stop the others', async () => {
  reset();
  settings.proxy = 'http://proxy.example:8080';
  const origError = console.error;
  const errors = [];
  console.error = (...args) => errors.push(args.join(' '));
  try {
    let refuse = true;
    const refusing = makeSession('refusing');
    refusing.setProxy = () => {
      if (!refuse) return Promise.resolve();
      refuse = false;
      return Promise.reject(new Error('proxy blocked'));
    };
    appHandlers['session-created'](refusing);

    const other = makeSession('other');
    appHandlers['session-created'](other);
    await new Promise((r) => setImmediate(r));

    assert.match(errors.join('\n'), /Proxy could not be set: proxy blocked/);
    assert.deepEqual(other.proxies.at(-1), {
      mode: 'fixed_servers',
      proxyRules: 'http://proxy.example:8080',
      proxyBypassRules: '<local>',
    }, 'the next session still gets the proxy');

    settings.proxy = '';
    bus.emit('setting', 'proxy');
    assert.deepEqual(other.proxies.at(-1), { mode: 'system' });
  } finally {
    console.error = origError;
    settings.proxy = '';
  }
});

test('the page gets the same User-Agent as its requests', (t) => {
  withRandom(t, true);
  const sent = [];
  const events = {};
  const wc = {
    getUserAgent: () => '',
    setUserAgent: (ua) => sent.push(ua),
    on: (event, fn) => { events[event] = fn; },
  };
  appHandlers['web-contents-created']({}, wc);
  const header = headersFor({ url: 'https://www.a.test/watch', resourceType: 'mainFrame' }).requestHeaders['User-Agent'];

  events['did-start-navigation']({ isMainFrame: true, url: 'https://www.a.test/watch' });
  assert.equal(sent.at(-1), header);

  events['did-start-navigation']({ isMainFrame: false, url: 'https://a.test/frame' });
  assert.equal(sent.length, 1, 'sub-frames are not touched');
  events['did-start-navigation']({ isMainFrame: true, url: 'ftp://a.test/file' });
  assert.equal(sent.length, 1, 'only web pages get an identity');

  settings.randomUserAgent = false;
  events['did-start-navigation']({ isMainFrame: true, url: 'https://a.test/other' });
  assert.equal(sent.length, 1, 'off: nothing is changed');
});

// The identity setting is global; put it back after each test
function withRandom(t, value) {
  const beforeValue = settings.randomUserAgent;
  settings.randomUserAgent = value;
  t.after(() => { settings.randomUserAgent = beforeValue; });
}

// ---------- Proxy: sign-in, leaks and the connection test ----------
test('a new proxy closes open connections and keeps WebRTC inside the proxy', async (t) => {
  t.after(() => { settings.proxy = ''; pages.length = 0; });
  const policies = [];
  pages.push({ setWebRTCIPHandlingPolicy: (p) => policies.push(p) });
  const closed = defaultSession.closed;
  settings.proxy = 'socks5://127.0.0.1:9050';
  bus.emit('setting', 'proxy');
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(policies, ['disable_non_proxied_udp']);
  assert.equal(defaultSession.closed, closed + 1);

  const page = { on() {}, setWebRTCIPHandlingPolicy: (p) => policies.push('new ' + p) };
  appHandlers['web-contents-created']({}, page);
  assert.equal(policies.at(-1), 'new disable_non_proxied_udp', 'pages opened later too');

  settings.proxy = '';
  bus.emit('setting', 'proxy');
  assert.equal(policies.at(-1), 'default');
});

test('the password goes only to the proxy in the settings, a few times at most', (t) => {
  t.after(() => Object.assign(settings, { proxy: '', proxyUser: '', proxyPass: '' }));
  const ask = (auth, url = 'https://a.test/') => {
    let given = null;
    appHandlers.login({ preventDefault() {} }, null, { url }, { isProxy: true, host: 'proxy.example', ...auth }, (...a) => { given = a; });
    return given;
  };
  Object.assign(settings, { proxy: 'http://proxy.example:8080', proxyUser: 'me', proxyPass: 'secret' });
  bus.emit('setting', 'proxyAuth');
  assert.deepEqual(ask({}), ['me', 'secret']);
  assert.equal(ask({ isProxy: false }), null, 'a site that asks for a password gets nothing');
  assert.equal(ask({ host: 'other.example' }), null, 'another proxy gets nothing');
  for (let i = 0; i < 3; i++) ask({});
  assert.equal(ask({}), null, 'wrong password: no endless loop');
  bus.emit('setting', 'proxyAuth');
  assert.deepEqual(ask({}), ['me', 'secret'], 'a changed password is tried again');
  settings.proxyUser = '';
  assert.equal(ask({}, 'https://b.test/'), null);
});

test('the connection test reports the address and Tor, or a failure', async () => {
  netFetch = async () => ({ ok: true, json: async () => ({ IP: '192.0.2.7', IsTor: true }) });
  const r = await network.testConnection();
  assert.equal(r.ok, true);
  assert.equal(r.ip, '192.0.2.7');
  assert.equal(r.tor, true);
  netFetch = async () => { throw new Error('refused'); };
  assert.deepEqual(await network.testConnection(), { ok: false });
});
