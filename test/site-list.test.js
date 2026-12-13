const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { parseSitesSource, checkSites, sameSites, newNames, fetchSites } = require('../src/main/services/site-list');
const bundled = require('../src/data/sites');

const groups = [...new Set(bundled.map((s) => s.group))];
const site = (name, extra = {}) => ({ group: 'movies', name, url: `https://${name.toLowerCase()}.to/`, domains: [`${name.toLowerCase()}.to`], ...extra });
const tenSites = (prefix = 'S') => Array.from({ length: 10 }, (_, k) => site(prefix + k));
const source = (list) => '// comment\nmodule.exports = ' + JSON.stringify(list) + ';\n';
const response = (status, text) => ({ ok: status === 200, status, text: async () => text });

// The app downloads this very file: it must stay readable without running it
test('the real sites.js reads as data, exactly as require() sees it', () => {
  const text = fs.readFileSync(path.join(__dirname, '../src/data/sites.js'), 'utf8');
  const parsed = parseSitesSource(text);
  assert.deepEqual(parsed, bundled);
  const checked = checkSites(parsed, groups);
  assert.equal(checked.length, bundled.length, 'every bundled site passes the checks');
  assert.ok(sameSites(checked, bundled));
});

test('parser: comments, single quotes, unquoted keys, trailing commas', () => {
  const list = parseSitesSource(`/* block */ module.exports = [
    // line comment
    { group: 'movies', "name": "A \\"quoted\\" one", url: "https://a.to/", domains: ["a.to",], n: 1, ok: true, x: null, },
  ];`);
  assert.deepEqual(list, [{ group: 'movies', name: 'A "quoted" one', url: 'https://a.to/', domains: ['a.to'], n: 1, ok: true, x: null }]);
});

test('parser refuses code: calls, functions, template strings, extra statements', () => {
  for (const bad of [
    'module.exports = [require("child_process")];',
    'module.exports = [(() => 1)()];',
    'module.exports = [`x`];',
    'module.exports = []; process.exit(1);',
    'process.exit(1); module.exports = [];',
    'module.exports = [{ __proto__: { polluted: 1 } }];',
  ]) assert.throws(() => parseSitesSource(bad), Error, bad);
  assert.equal({}.polluted, undefined);
});

test('checkSites drops bad entries and keeps good ones', () => {
  const list = [
    ...tenSites(),
    site('NoDomains', { domains: [] }),
    site('ForeignUrl', { url: 'https://elsewhere.com/' }),
    site('Js', { url: 'javascript:alert(1)' }),
    site('BadHost', { domains: ['not a host'] }),
    site('S0'), // duplicate name
    site('NewGroup', { group: 'brandNewGroup' }),
    site('Sub', { url: 'https://www.sub.to/x', domains: ['sub.to'] }),
  ];
  const checked = checkSites(list, groups);
  assert.deepEqual(checked.map((s) => s.name), [...tenSites().map((s) => s.name), 'NewGroup', 'Sub']);
  assert.equal(checked.find((s) => s.name === 'NewGroup').group, 'other', 'unknown group goes to Other');
});

test('checkSites refuses a list that is too short or not a list', () => {
  assert.equal(checkSites(tenSites().slice(0, 9), groups), null);
  assert.equal(checkSites({ length: 20 }, groups), null);
});

test('sameSites and newNames', () => {
  const a = tenSites();
  assert.ok(sameSites(a, tenSites()));
  assert.ok(!sameSites(a, [...a.slice(1), a[0]]), 'order matters');
  assert.ok(!sameSites(a, a.map((s, k) => (k ? s : { ...s, url: 'https://s0.to/new' }))));
  assert.deepEqual(newNames(a, [...a, site('Fresh')]), ['Fresh']);
});

test('fetchSites: good source, HTTP error, broken source, network failure', async () => {
  const list = [...tenSites(), site('Fresh')];
  assert.equal((await fetchSites(async () => response(200, source(list)), groups)).length, 11);
  assert.equal(await fetchSites(async () => response(404, ''), groups), null);
  assert.equal(await fetchSites(async () => response(200, 'module.exports = [oops];'), groups), null);
  assert.equal(await fetchSites(async () => { throw new Error('offline'); }, groups), null);
});
