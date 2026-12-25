// The site catalog: name / address lookup, favorites, saved fixes and newer site lists
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'velvet-catalog-'));
process.env.VELVET_USER_DATA = dir;
after(() => fs.rmSync(dir, { recursive: true, force: true }));

const bundled = require('../src/data/sites');
const listFile = path.join(dir, 'site-list.json');
const healthFile = path.join(dir, 'site-health.json');
const favoritesFile = path.join(dir, 'favorites.json');
const overridesFile = path.join(dir, 'site-overrides.json');

// A downloaded list identical to the bundled one: the cached-list branch at start-up
fs.writeFileSync(listFile, JSON.stringify({ fetchedAt: 1, sites: bundled }));

// One site is down, one moved; the rest are unknown or fine
const downName = bundled[0].name;
const movedName = bundled[1].name;
const okName = bundled[2].name;
fs.writeFileSync(healthFile, JSON.stringify({
  checkedAt: 1,
  sites: {
    [downName]: { s: 'down' },
    [movedName]: { s: 'moved' },
    [okName]: { s: 'ok' },
  },
}));

const catalog = require('../src/main/catalog');
const { settings } = require('../src/main/settings');
const { sites, groupIds, favorites, siteListSource } = catalog;
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const writeJson = (file, value) => fs.writeFileSync(file, JSON.stringify(value));

// Put the catalog back as it was after a test that changes sites, groups or fixes
function restoreSites(t) {
  const saved = sites.map((s) => ({ ...s, domains: [...s.domains] }));
  const groups = [...groupIds];
  fs.rmSync(overridesFile, { force: true });
  t.after(() => {
    sites.splice(0, sites.length, ...saved);
    groupIds.splice(0, groupIds.length, ...groups);
    fs.rmSync(overridesFile, { force: true });
  });
}

test('the saved downloaded site list is used instead of the bundled one', () => {
  assert.equal(siteListSource, 'downloaded');
  assert.deepEqual(sites.map((s) => s.name), bundled.map((s) => s.name));
  assert.ok(catalog.bundledGroups.length > 0);
  assert.ok(groupIds.every((g) => catalog.bundledGroups.includes(g)));
});

test('a film is matched to its site by name first, then by address', () => {
  const first = sites[0];
  const second = sites.find((s) => s !== first && s.domains.every((d) => !first.domains.includes(d)));
  assert.ok(second, 'the test needs two sites with separate domains');
  const firstIndex = sites.indexOf(first);
  const secondIndex = sites.indexOf(second);

  assert.equal(catalog.siteOfItem({ site: first.name, url: first.url }), firstIndex);
  assert.equal(catalog.siteOfItem({ site: first.name, url: second.url }), secondIndex, 'wrong name: by address');
  assert.equal(catalog.siteOfItem({ site: 'No Such Site', url: second.url }), secondIndex);
  assert.equal(catalog.siteOfItem({ site: 'No Such Site', url: 'https://no-such-site.invalid/' }), -1);
});

test('favorites are stored by name and only known, enabled sites count', (t) => {
  const [first, second] = sites;
  t.after(() => {
    fs.rmSync(favoritesFile, { force: true });
    favorites.load();
  });

  writeJson(favoritesFile, [first.name, second.name, 'No Such Site', 42]);
  favorites.load();
  assert.deepEqual(favorites.names(), [first.name, second.name], 'unknown names are dropped');
  assert.deepEqual(favorites.indexes(), [sites.indexOf(first), sites.indexOf(second)]);

  favorites.toggle(first.name); // off: the index is found
  assert.deepEqual(favorites.names(), [second.name]);
  favorites.toggle(first.name); // on: added at the end
  assert.deepEqual(favorites.names(), [second.name, first.name]);
  favorites.remove(second.name);
  favorites.remove('No Such Site');
  assert.deepEqual(favorites.names(), [first.name]);
  assert.deepEqual(readJson(favoritesFile), [first.name], 'saved to disk');

  favorites.toggle('No Such Site');
  assert.deepEqual(favorites.indexes(), [sites.indexOf(first)], 'unknown names are not used');
  favorites.remove('No Such Site');

  const before = settings.disabledSites;
  t.after(() => { settings.disabledSites = before; });
  settings.disabledSites = [first.name];
  assert.deepEqual(favorites.indexes(), [], 'a disabled favorite is not used');
  settings.disabledSites = [];
  assert.deepEqual(favorites.indexes(), [sites.indexOf(first)]);

  writeJson(favoritesFile, { not: 'a list' });
  favorites.load();
  assert.deepEqual(favorites.names(), [], 'not a list: empty');
});

test('a site that is down is not usable; a moved one still is', () => {
  const down = sites.find((s) => s.name === downName);
  const moved = sites.find((s) => s.name === movedName);
  const ok = sites.find((s) => s.name === okName);

  assert.equal(catalog.isDown(down), true);
  assert.equal(catalog.isUsable(down), false);
  assert.equal(catalog.isEnabled(down), true, 'still enabled, just unreachable');
  assert.equal(catalog.isDown(moved), false);
  assert.equal(catalog.isUsable(moved), true);
  assert.equal(catalog.isUsable(ok), true);
});

test('saved fixes change addresses and add domains without duplicates', (t) => {
  restoreSites(t);
  const [first, second, third] = sites;
  const secondBefore = { url: second.url, domains: [...second.domains] };
  const thirdBefore = { url: third.url, domains: [...third.domains] };

  writeJson(overridesFile, {
    [first.name]: {
      url: 'https://moved.example/',
      domains: ['moved.example', first.domains[0], 'extra.example'],
    },
    [second.name]: { url: 42, domains: 'not a list' },
    [third.name]: { domains: [third.domains[0], 'second.example'] },
  });

  catalog.applyOverrides();

  assert.equal(first.url, 'https://moved.example/');
  assert.ok(first.domains.includes('moved.example'));
  assert.ok(first.domains.includes('extra.example'));
  assert.equal(first.domains.filter((d) => d === first.domains[0]).length, 1, 'an existing domain is not added twice');
  assert.equal(second.url, secondBefore.url, 'a non-string address is ignored');
  assert.deepEqual(second.domains, secondBefore.domains, 'a non-list domains value is ignored');
  assert.equal(third.url, thirdBefore.url);
  assert.equal(third.domains.filter((d) => d === thirdBefore.domains[0]).length, 1);
  assert.ok(third.domains.includes('second.example'));
});

test('moving a site keeps the old domains and merges later moves', (t) => {
  restoreSites(t);
  const site = sites[3];
  const oldDomains = [...site.domains];

  assert.equal(catalog.moveSite('No Such Site', 'new.example'), false);
  assert.equal(catalog.moveSite(site.name, 'not a host'), false, 'an invalid host is refused');

  assert.equal(catalog.moveSite(site.name, 'www.New-Page.example'), true);
  assert.equal(site.url, 'https://www.New-Page.example/');
  assert.ok(site.domains.includes('new-page.example'), 'www. is removed from the domain');
  for (const d of oldDomains) assert.ok(site.domains.includes(d), 'the old domain stays allowed');
  let saved = readJson(overridesFile);
  assert.equal(saved[site.name].url, 'https://www.New-Page.example/');
  assert.deepEqual(saved[site.name].domains, ['new-page.example']);

  assert.equal(catalog.moveSite(site.name, 'second.example'), true);
  saved = readJson(overridesFile);
  assert.deepEqual(saved[site.name].domains, ['new-page.example', 'second.example']);
  assert.equal(site.url, 'https://second.example/');
  assert.ok(site.domains.includes('new-page.example'));
  assert.ok(site.domains.includes('second.example'));

  // An older fix without a domains list still works
  writeJson(overridesFile, { [site.name]: { url: site.url } });
  assert.equal(catalog.moveSite(site.name, 'third.example'), true);
  saved = readJson(overridesFile);
  assert.deepEqual(saved[site.name].domains, ['third.example']);
  assert.equal(site.url, 'https://third.example/');
});

test('a newer list re-adds, changes and adds sites without moving their places', (t) => {
  restoreSites(t);
  const [first, second, third, fourth] = sites;

  first.removed = true; // it comes back in the new list
  const next = sites.map((s) => ({ name: s.name, url: s.url, group: s.group, domains: [...s.domains] }));

  const secondNext = next.find((s) => s.name === second.name);
  secondNext.group = undefined; // the new list has no group for it
  secondNext.domains = [...second.domains, 'moved.example'];

  third.group = undefined; // no group before or after: the group does not change
  next.find((s) => s.name === third.name).group = undefined;

  next.push({ name: 'Brand New', url: 'https://brand-new.example/', domains: ['brand-new.example'] });

  const result = catalog.updateSites(next);
  assert.deepEqual(result, { added: 1, changed: 2, removed: 0 });
  assert.equal('removed' in first, false, 'a returning site is un-marked');
  assert.equal(second.group, 'other', 'a missing group becomes Other');
  assert.deepEqual(second.domains, secondNext.domains);
  assert.equal(third.group, undefined, 'an unchanged missing group is left alone');
  assert.equal(sites.at(-1).name, 'Brand New');
  assert.equal(sites.at(-1).group, 'other');
  assert.ok(groupIds.includes('other'));
  assert.deepEqual(catalog.updateSites(next), { added: 0, changed: 0, removed: 0 });

  const list = catalog.publicList();
  assert.equal(list.find((s) => s.name === 'Brand New').group, 'other');
  assert.equal(list.find((s) => s.name === third.name).group, 'other');
  assert.equal(list.find((s) => s.name === first.name).removed, undefined);

  fourth.removed = true;
  const shown = catalog.publicList().find((s) => s.name === fourth.name);
  assert.equal(shown.removed, true);
  assert.equal(shown.enabled, false);
});
