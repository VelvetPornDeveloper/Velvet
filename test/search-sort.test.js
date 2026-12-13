// Result order: the site's own sort link is followed (newest / views / rating / longest)
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const Module = require('node:module');
const path = require('path');
const { tempDir } = require('./helpers');

const siteOf = (name) => ({ name, url: `https://${name}.test/`, domains: [`${name}.test`] });
const allows = (site, url) => { try { const h = new URL(url).hostname; return site.domains.some((d) => h === d || h.endsWith('.' + d)); } catch { return false; } };

// Hidden windows that answer from the current test's `state` instead of loading real pages
let state = null;
class FakeWindow {
  constructor() {
    this.destroyed = false;
    this.site = null;
    const wc = {
      url: '',
      setAudioMuted() {},
      setWindowOpenHandler() {},
      on() {},
      loadURL(url) { this.url = url; state.loads.push(url); return Promise.resolve(); },
      getURL() { return this.url; },
      executeJavaScript(code) { return Promise.resolve(state.answer(this.url, code)); },
    };
    this.webContents = wc;
    state.windows.push(this);
  }
  on() {}
  isDestroyed() { return this.destroyed; }
  destroy() { this.destroyed = true; }
}

// search-engine.js takes BrowserWindow from electron; stub it once for the whole file
const origLoad = Module._load;
Module._load = function (req, ...rest) {
  if (req === 'electron') return { BrowserWindow: FakeWindow };
  return origLoad.call(this, req, ...rest);
};
let engineModule;
try { engineModule = require('../src/main/services/search-engine'); } finally { Module._load = origLoad; }
const { createSearchEngine, SORTS, sortScript } = engineModule;

// ---------- The script that runs inside a results page ----------
// Links with a label / address, and the options of a sort drop-down. Only the two selectors the
// script uses are answered.
function page({ sort = 'newest', q = 'x', href = 'https://a.test/search?q=x', links = [], options = [] } = {}) {
  const el = (o) => ({
    href: o.href || '',
    innerText: o.text || '',
    value: o.value || '',
    textContent: o.text || '',
    getAttribute: (name) => (name === 'aria-label' ? o.aria || null : name === 'title' ? o.title || null : null),
  });
  const document = {
    querySelectorAll: (sel) => (sel === 'a[href]' ? links.map(el) : sel === 'select option[value]' ? options.map(el) : []),
  };
  return vm.runInNewContext(sortScript(sort, q), {
    document,
    location: { href, host: new URL(href).host },
    URL,
    decodeURIComponent,
  });
}

test('the result orders a search can ask for', () => {
  assert.deepEqual(SORTS, ['relevance', 'newest', 'views', 'rating', 'longest']);
});

test('sort: a link whose text names the order', () => {
  const href = 'https://a.test/search?q=x&o=mr';
  assert.equal(page({ links: [{ href, text: 'Newest' }] }), href);
  assert.equal(page({ sort: 'views', links: [{ href: 'https://a.test/search?q=x&o=mv', text: 'Most viewed' }] }), 'https://a.test/search?q=x&o=mv');
  assert.equal(page({ sort: 'rating', links: [{ href: 'https://a.test/search?q=x&o=tr', text: 'Top rated' }] }), 'https://a.test/search?q=x&o=tr');
  assert.equal(page({ sort: 'longest', links: [{ href: 'https://a.test/search?q=x&o=lg', text: 'Longest' }] }), 'https://a.test/search?q=x&o=lg');
});

test('sort: labels in other languages are recognised', () => {
  assert.equal(page({ links: [{ href: 'https://a.test/s?q=x&o=mr', text: 'Neueste' }] }), 'https://a.test/s?q=x&o=mr');
  assert.equal(page({ sort: 'views', links: [{ href: 'https://a.test/s?q=x&o=mv', text: 'Meistgesehen' }] }), 'https://a.test/s?q=x&o=mv');
  assert.equal(page({ sort: 'rating', links: [{ href: 'https://a.test/s?q=x&o=tr', text: 'Mejor valorados' }] }), 'https://a.test/s?q=x&o=tr');
  assert.equal(page({ sort: 'longest', links: [{ href: 'https://a.test/s?q=x&o=lg', text: 'En uzun' }] }), 'https://a.test/s?q=x&o=lg');
});

test('sort: a link whose address carries the sort parameter', () => {
  const orders = { newest: 'mr', views: 'mv', rating: 'tr', longest: 'lg' };
  for (const [sort, o] of Object.entries(orders)) {
    const href = `https://a.test/search?q=x&o=${o}`;
    assert.equal(page({ sort, links: [{ href, text: '' }] }), href, sort);
  }
});

test('sort: a sort link for another query or another site is not used', () => {
  // A "Newest" link on the site's home page does not search for the query
  assert.equal(page({ links: [{ href: 'https://a.test/newest', text: 'Newest' }] }), null);
  // A search for "x" is not sent to a page without "x" in its address
  assert.equal(page({ links: [{ href: 'https://a.test/search?q=y&o=mr', text: 'Newest' }] }), null);
  // Another site's results page
  assert.equal(page({ links: [{ href: 'https://b.test/search?q=x&o=mr', text: 'Newest' }] }), null);
  // The page already shown
  assert.equal(page({ href: 'https://a.test/search?q=x&o=mr', links: [{ href: 'https://a.test/search?q=x&o=mr', text: 'Newest' }] }), null);
});

test('sort: an order chosen from a drop-down whose options are addresses', () => {
  const href = page({ links: [], options: [{ value: '/search?q=x&o=mr', text: 'Newest' }] });
  assert.equal(href, 'https://a.test/search?q=x&o=mr');
  // An option for another query is not used
  assert.equal(page({ links: [], options: [{ value: '/search?q=y&o=mr', text: 'Newest' }] }), null);
});

test('sort: no matching link or option', () => {
  assert.equal(page({ links: [{ href: 'https://a.test/v/1', text: 'A film' }] }), null);
  assert.equal(page({ links: [] }), null);
});

test('sort scripts are valid JavaScript', () => {
  for (const sort of SORTS) assert.doesNotThrow(() => new Function('return ' + sortScript(sort, 'a b')), sort);
});

// ---------- The engine follows the sort link ----------
function makeEngine(t, sites, answer) {
  state = { answer, loads: [], windows: [] };
  return createSearchEngine({
    sites,
    ownWindows: new Set(),
    siteAllows: allows,
    antiPopupScript: '',
    cacheFile: path.join(tempDir(t), 'search-templates.json'),
  });
}

const isSubmit = (code) => code.includes('input[type=search]');
const isExtract = (code) => code.includes('const words =');
const isSort = (code) => code.includes('const sort =');
const flush = () => new Promise((r) => setImmediate(r));

// Let mocked timers run in small steps until `done()` is true (promises settle between steps)
async function runTime(t, ms, done, step = 50) {
  for (let i = 0; i < ms / step && !done(); i++) {
    t.mock.timers.tick(step);
    await flush();
  }
  await flush();
}

// A site that answers a normal and a sorted results page
function sortingSite(t, { sortUrl = 'https://a.test/search?q=x&o=mr', sortItems = [{ title: 'sorted', url: 'https://a.test/v/sorted' }] } = {}) {
  let sortRuns = 0;
  const engine = makeEngine(t, [siteOf('a')], (url, code) => {
    if (isSubmit(code)) return true;
    if (isSort(code)) { sortRuns++; return sortUrl; } // before isExtract: the sort script also has "const words"
    if (isExtract(code)) {
      return url.includes('o=mr') ? sortItems : [{ title: 'original', url: 'https://a.test/v/1' }];
    }
    return true;
  });
  return { engine, sortRuns: () => sortRuns };
}

const startSearch = (engine, sort) => {
  const results = [];
  let done = false;
  engine.start('x', [0], (r) => results.push(r), () => { done = true; }, 4, () => {}, sort);
  return { results, done: () => done };
};

test('engine: a sort link is followed and its results are used', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { engine, sortRuns } = sortingSite(t);
  const s = startSearch(engine, 'newest');
  await runTime(t, 12000, s.done);

  assert.equal(s.done(), true);
  assert.equal(sortRuns(), 1, 'the sort script runs once');
  const r = s.results[0];
  assert.equal(r.sorted, true);
  assert.equal(r.page, 'https://a.test/search?q=x&o=mr', 'results are reported from the sorted page');
  assert.deepEqual(r.items.map((i) => i.url), ['https://a.test/v/sorted']);
  assert.ok(state.loads.includes('https://a.test/search?q=x&o=mr'), 'the sorted page was loaded');
});

test('engine: relevance keeps the site order; no sort link keeps the first page', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  {
    const { engine, sortRuns } = sortingSite(t);
    const s = startSearch(engine, 'relevance');
    await runTime(t, 12000, s.done);
    assert.equal(sortRuns(), 0, 'the sort script does not run for relevance');
    assert.equal(s.results[0].sorted, false);
    assert.deepEqual(s.results[0].items.map((i) => i.url), ['https://a.test/v/1']);
  }
  {
    const { engine, sortRuns } = sortingSite(t, { sortUrl: null });
    const s = startSearch(engine, 'views');
    await runTime(t, 12000, s.done);
    assert.equal(sortRuns(), 1);
    assert.equal(s.results[0].sorted, false);
    assert.deepEqual(s.results[0].items.map((i) => i.url), ['https://a.test/v/1'], 'the first page is kept');
  }
});

test('engine: an unknown sort is treated as relevance', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { engine, sortRuns } = sortingSite(t);
  const s = startSearch(engine, 'best of all time');
  await runTime(t, 12000, s.done);
  assert.equal(sortRuns(), 0);
  assert.equal(s.results[0].sorted, false);
});

test('engine: a sort link that leaves the site is not followed', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { engine } = sortingSite(t, { sortUrl: 'https://b.test/search?q=x&o=mr' });
  const s = startSearch(engine, 'newest');
  await runTime(t, 12000, s.done);
  assert.equal(s.results[0].sorted, false);
  assert.ok(!state.loads.includes('https://b.test/search?q=x&o=mr'), 'the other site is never loaded');
  assert.deepEqual(s.results[0].items.map((i) => i.url), ['https://a.test/v/1']);
});
