// The site list that comes with the app can have a site without a group:
// it belongs to "Other" (the bundled list normally has a group for every site)
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'velvet-catalog-bundled-'));
process.env.VELVET_USER_DATA = dir;
after(() => fs.rmSync(dir, { recursive: true, force: true }));

const catalogFile = path.join(__dirname, '../src/main/catalog.js');
const bundled = [
  { name: 'Grouped One', url: 'https://one.test/', group: 'popularTubes', domains: ['one.test'] },
  { name: 'No Group', url: 'https://nogroup.test/', domains: ['nogroup.test'] },
  { name: 'Grouped Two', url: 'https://two.test/', group: 'jav', domains: ['two.test'] },
];

// Only the catalog gets the list without a group; nothing else loads this module here
const origLoad = Module._load;
Module._load = function (request, parent, ...rest) {
  if (request === '../data/sites' && parent && path.resolve(parent.filename) === catalogFile) return bundled;
  return origLoad.call(this, request, parent, ...rest);
};
let catalog;
try { catalog = require('../src/main/catalog'); } finally { Module._load = origLoad; }

test('a bundled site with no group belongs to Other', () => {
  assert.equal(catalog.siteListSource, 'bundled');
  assert.deepEqual(catalog.bundledGroups, ['popularTubes', 'other', 'jav']);
  assert.deepEqual(catalog.groupIds, ['popularTubes', 'other', 'jav']);
  assert.equal(catalog.publicList().find((s) => s.name === 'No Group').group, 'other');
  assert.equal(catalog.publicList().find((s) => s.name === 'Grouped One').group, 'popularTubes');
});
