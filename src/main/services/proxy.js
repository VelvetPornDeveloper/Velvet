// Proxy addresses: what can be typed in settings, and what Chromium gets. Pure helpers.
//   http://host:port   https://host:port (encrypted to the proxy)   socks5://host:port (e.g. Tor)
// With socks5 the site names are looked up by the proxy too, so nothing leaks to the local DNS.
const SCHEMES = ['http', 'https', 'socks5', 'socks4', 'socks'];
const ADDRESS = new RegExp(`^(${SCHEMES.join('|')})://(\\[[0-9a-f:.]+\\]|[\\w-]+(?:\\.[\\w-]+)*)(?::(\\d{1,5}))?/?$`, 'i');

// { scheme, host, port } or null when the text is not a proxy address
function parseProxy(text) {
  const m = ADDRESS.exec(String(text || '').trim());
  if (!m) return null;
  const port = m[3] ? Number(m[3]) : null;
  if (port !== null && (port < 1 || port > 65535)) return null;
  return { scheme: m[1].toLowerCase(), host: m[2].toLowerCase(), port };
}

// The address as it is stored: '' for none, null when it is not valid
function cleanProxy(text) {
  if (typeof text !== 'string' || text.length > 200) return null;
  if (!text.trim()) return '';
  const p = parseProxy(text);
  return p && `${p.scheme}://${p.host}${p.port ? ':' + p.port : ''}`;
}

// Chromium can sign in to HTTP and HTTPS proxies only, not to SOCKS ones
const canSignIn = (text) => ['http', 'https'].includes((parseProxy(text) || {}).scheme);

module.exports = { parseProxy, cleanProxy, canSignIn };
