// Proxy addresses typed in the settings
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseProxy, cleanProxy, canSignIn } = require('../src/main/services/proxy');
const sync = require('../src/main/services/sync-file');

test('http, https and socks5 addresses are accepted', () => {
  assert.deepEqual(parseProxy('socks5://127.0.0.1:9050'), { scheme: 'socks5', host: '127.0.0.1', port: 9050 });
  assert.equal(cleanProxy(' HTTP://Proxy.Example:8080/ '), 'http://proxy.example:8080');
  assert.equal(cleanProxy('https://proxy.example'), 'https://proxy.example');
  assert.equal(cleanProxy('socks5://[::1]:9050'), 'socks5://[::1]:9050');
  assert.equal(cleanProxy('   '), '', 'empty: the system settings');
});

test('anything else is refused', () => {
  for (const bad of ['127.0.0.1:9050', 'ftp://a.test:21', 'http://a.test:0', 'http://a.test:70000', 'http://user:pw@a.test:80',
    'http://a.test:80;direct://', 'http://a.test:80,direct://', 'http://a b:80', 'http://', 'x'.repeat(300), null, 5]) {
    assert.equal(cleanProxy(bad), null, String(bad));
  }
});

test('only http and https proxies can ask for a password', () => {
  assert.equal(canSignIn('http://a.test:1'), true);
  assert.equal(canSignIn('https://a.test:1'), true);
  assert.equal(canSignIn('socks5://a.test:1'), false);
  assert.equal(canSignIn(''), false);
});

test('the proxy sign-in stays on this device', () => {
  const file = sync.build({ 'settings.json': { proxyUser: 'me', proxyPass: 'secret', theme: 'dark' } }, { device: 'd', app: '1' });
  assert.deepEqual(file.files['settings.json'], { theme: 'dark' });
});
