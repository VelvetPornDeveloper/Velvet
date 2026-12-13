const test = require('node:test');
const assert = require('node:assert/strict');
const sites = require('../src/data/sites');
const { siteAllows } = require('../src/main/catalog');
const en = require('../src/locales/en.json');

test('every site has a unique name, an https url and its own domain', () => {
  const names = new Set();
  for (const s of sites) {
    assert.ok(s.name && !names.has(s.name), 'duplicate or empty name: ' + s.name);
    names.add(s.name);
    const u = new URL(s.url);
    assert.match(u.protocol, /^https?:$/, s.name);
    assert.ok(Array.isArray(s.domains) && s.domains.length, s.name + ' has no domains');
    assert.ok(siteAllows(s, s.url), `${s.name}: url host not in its domains`);
  }
});

test('every group has a translated name', () => {
  for (const g of new Set(sites.map((s) => s.group))) assert.ok(en['group_' + g], 'missing group_' + g);
});

test('siteAllows: own domains and subdomains only', () => {
  const site = { domains: ['example.com'] };
  assert.ok(siteAllows(site, 'https://example.com/film'));
  assert.ok(siteAllows(site, 'https://www.example.com/'));
  assert.ok(!siteAllows(site, 'https://example.com.evil.net/'));
  assert.ok(!siteAllows(site, 'https://notexample.com/'));
  assert.ok(!siteAllows(site, 'not a url'));
});

test('a newer site list is used while the app runs without moving any site', () => {
  const catalog = require('../src/main/catalog');
  const { sites, groupIds, updateSites, isEnabled } = catalog;
  const before = sites.map((s) => ({ ...s, domains: [...s.domains] }));
  const groupsBefore = [...groupIds];
  try {
    const first = sites[0], second = sites[1];
    const next = sites.slice(2).map((s) => ({ ...s, domains: [...s.domains] })); // the first two dropped
    next.push({ ...first, url: 'https://new.' + first.domains[0] + '/', domains: ['new.' + first.domains[0], ...first.domains] }); // came back, moved
    next.push({ group: 'movies', name: 'Brand New', url: 'https://brand-new.example/', domains: ['brand-new.example'] });
    const r = updateSites(next);
    assert.deepEqual(r, { added: 1, changed: 1, removed: 1 });
    // Same places: index 0 is still the first site (updated), index 1 is kept but marked removed
    assert.equal(sites[0], first);
    assert.equal(first.url, 'https://new.' + before[0].domains[0] + '/');
    assert.equal(sites[1], second);
    assert.equal(second.removed, true);
    assert.equal(isEnabled(second), false);
    assert.equal(sites[sites.length - 1].name, 'Brand New');
    assert.equal(sites.length, before.length + 1);
    // Applying the same list again changes nothing
    assert.deepEqual(updateSites(next), { added: 0, changed: 0, removed: 0 });
  } finally {
    sites.splice(0, sites.length, ...before);
    groupIds.splice(0, groupIds.length, ...groupsBefore);
  }
});
