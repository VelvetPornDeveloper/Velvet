// Search engine: next results pages ("More") and the slower background search
const test = require('node:test');
const assert = require('node:assert/strict');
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
const { createSearchEngine, nextPageScript, backgroundSize } = engineModule;

// One engine with its own answers: answer(url, code) -> script result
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
const flush = () => new Promise((r) => setImmediate(r));

// Let mocked timers run in small steps until `done()` is true (promises settle between steps)
async function runTime(t, ms, done, step = 50) {
  for (let i = 0; i < ms / step && !done(); i++) {
    t.mock.timers.tick(step);
    await flush();
  }
  await flush();
}

test('more: the next page is added once, without links already shown or from other sites', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const engine = makeEngine(t, [siteOf('a')], (url, code) => {
    if (code === nextPageScript) return url.includes('page=1') ? 'https://a.test/search?q=x&page=2' : null;
    if (isExtract(code)) {
      return url.includes('page=2')
        ? [
            { title: 'new', url: 'https://a.test/v/new' },
            { title: 'seen', url: 'https://a.test/v/seen' },
            { title: 'elsewhere', url: 'https://b.test/v/x' },
          ]
        : [];
    }
    return true;
  });

  const results = [];
  let done = false;
  engine.more('x', [{ site: 0, page: 'https://a.test/search?q=x&page=1', seen: new Set(['https://a.test/v/seen']) }],
    (r) => results.push(r), () => { done = true; });
  await runTime(t, 6000, () => done);

  assert.equal(done, true);
  assert.equal(results.length, 1);
  assert.equal(results[0].site, 0);
  assert.equal(results[0].status, 'ok');
  assert.equal(results[0].page, 'https://a.test/search?q=x&page=2');
  assert.deepEqual(results[0].items.map((i) => i.url), ['https://a.test/v/new']);
  assert.deepEqual(state.loads, ['https://a.test/search?q=x&page=1', 'https://a.test/search?q=x&page=2']);
});

for (const [name, next] of [
  ['there is no next link', null],
  ['the next link leaves the site', 'https://b.test/search?q=x&page=2'],
]) {
  test(`more: no further page when ${name}`, async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const engine = makeEngine(t, [siteOf('a')], (url, code) => {
      if (code === nextPageScript) return next;
      if (isExtract(code)) return [{ title: 'first', url: 'https://a.test/v/1' }];
      return true;
    });

    const results = [];
    let done = false;
    engine.more('x', [{ site: 0, page: 'https://a.test/search?q=x&page=1', seen: new Set() }],
      (r) => results.push(r), () => { done = true; });
    await runTime(t, 4000, () => done);

    assert.equal(done, true);
    assert.equal(results.length, 1);
    assert.deepEqual(results[0].items, []);
    assert.equal(results[0].page, null);
    assert.deepEqual(state.loads, ['https://a.test/search?q=x&page=1'], 'the next page is not loaded');
  });
}

test('more: a new search cancels the pages still loading', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const engine = makeEngine(t, [siteOf('a')], (url, code) => {
    if (code === nextPageScript) return 'https://a.test/search?q=x&page=2';
    if (isExtract(code)) return [{ title: 'x', url: 'https://a.test/v/2' }];
    return true;
  });

  const results = [];
  let done = false;
  engine.more('x', [{ site: 0, page: 'https://a.test/search?q=x&page=1', seen: new Set() }],
    (r) => results.push(r), () => { done = true; });
  engine.start('y', [], () => {}, () => {}); // a new search replaces the old one
  await runTime(t, 4000, () => done);

  assert.deepEqual(results, []);
  assert.equal(done, false, 'a cancelled run does not report done');
  assert.deepEqual(state.loads, ['https://a.test/search?q=x&page=1'], 'the next page is never loaded');
  assert.ok(state.windows.every((w) => w.destroyed), 'its windows are destroyed');
});

test('a search reports the page its results came from and keeps links on the site', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const engine = makeEngine(t, [siteOf('a')], (url, code) => {
    if (isSubmit(code)) return true;
    if (isExtract(code)) {
      return [
        { title: 'own', url: 'https://a.test/v/1' },
        { title: 'elsewhere', url: 'https://b.test/v/2' },
      ];
    }
    return true;
  });

  const results = [];
  let done = false;
  engine.start('x', [0], (r) => results.push(r), () => { done = true; }, 4);
  await runTime(t, 8000, () => done);

  assert.equal(done, true);
  assert.equal(results.length, 1);
  assert.equal(results[0].page, 'https://a.test/');
  assert.deepEqual(results[0].items.map((i) => i.url), ['https://a.test/v/1']);
});

test('background search: a tenth of the workers, at least one', () => {
  assert.equal(backgroundSize(10), 1);
  assert.equal(backgroundSize(24), 2);
  assert.equal(backgroundSize(15), 2);
  assert.equal(backgroundSize(20), 2);
  assert.equal(backgroundSize(6), 1);
  assert.equal(backgroundSize(1), 1);
  assert.equal(backgroundSize(4), 1, 'never fewer than one');
});
