// "More results" in the search panel: which sites are asked, and how pages are remembered
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const fs = require('fs');
const os = require('os');
const path = require('path');

// A user data folder, so the site catalog and saved searches do not touch the real one
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'velvet-test-'));
process.env.VELVET_USER_DATA = dir;
after(() => fs.rmSync(dir, { recursive: true, force: true }));

const handlers = {};
const electron = {
  app: { on() {} },
  ipcMain: { on: (ch, fn) => { handlers[ch] = fn; }, handle: (ch, fn) => { handlers[ch] = fn; } },
  session: {},
};

// What the real site scores would report: which sites count as failing, and what was recorded
const scores = {
  failingNames: new Set(),
  recorded: [],
  record(name, data) { this.recorded.push({ name, ...data }); },
  score: () => 0.5,
  info: () => null,
  failing(name) { return this.failingNames.has(name); },
  flush() {},
};

// The search engine is replaced: these tests are about the IPC side
const engine = {
  starts: [],
  start(q, order, onResult, onDone, concurrency, onActive, sort) {
    this.startArgs = { q, order, onResult, onDone, concurrency, onActive, sort };
    this.starts.push(this.startArgs);
    return 7;
  },
  stop() { this.stopCount = (this.stopCount || 0) + 1; },
  setConcurrency() {},
  setBackground(on) { (this.backgrounds = this.backgrounds || []).push(on); },
  more(q, requests, onResult, onDone) {
    this.moreCount = (this.moreCount || 0) + 1;
    this.moreArgs = { q, requests, onResult, onDone };
  },
};

const origLoad = Module._load;
Module._load = function (req, ...rest) {
  if (req === 'electron') return electron;
  if (req === '@ghostery/adblocker-electron') return { ElectronBlocker: {} };
  if (req === 'cross-fetch') return () => {};
  if (req === '../analytics') return { track() {}, configured: () => false };
  if (req === '../services/search-engine') return { createSearchEngine: () => engine };
  if (req === '../services/site-scores') return { createSiteScores: () => scores };
  return origLoad.call(this, req, ...rest);
};
let registerSearch, bus, settings, catalog;
try {
  ({ registerSearch } = require('../src/main/features/search'));
  bus = require('../src/main/bus');
  settings = require('../src/main/settings').settings;
  catalog = require('../src/main/catalog');
} finally { Module._load = origLoad; }

const sent = [];
const opened = [];
const ui = {
  // toPanel(panel, channel, payload)
  toPanel: (panel, ch, payload) => sent.push({ panel, ch, payload }),
  toToolbar() {},
  showPanel() {},
};
const nav = { openSite: (...args) => opened.push(args) };
registerSearch({ ui, nav });

const send = (ch, ...args) => handlers[ch]({}, ...args);

// Start a search and simulate the engine answering for one site
function searchWithResults(q, site, url, page) {
  send('search-start', q);
  engine.startArgs.onResult({ site, items: [{ url }], page, status: 'ok', ms: 10 });
}

test('search-more: the next page is asked for, links already shown are skipped', () => {
  searchWithResults('more-one', 0, 'https://a.test/v/1', 'https://a.test/search?page=1');
  sent.length = 0;
  engine.moreCount = 0;

  send('search-more', [0]);

  assert.equal(engine.moreCount, 1);
  assert.equal(engine.moreArgs.q, 'more-one');
  assert.equal(engine.moreArgs.requests.length, 1);
  const req = engine.moreArgs.requests[0];
  assert.equal(req.site, 0);
  assert.equal(req.page, 'https://a.test/search?page=1');
  assert.deepEqual([...req.seen], ['https://a.test/v/1']);
  assert.deepEqual(sent.find((m) => m.ch === 'search-more-begin').payload, { id: 7, sites: [0] });

  // The new page is sent to the search panel and remembered
  engine.moreArgs.onResult({ site: 0, items: [{ url: 'https://a.test/v/2' }], page: 'https://a.test/search?page=2', status: 'ok' });
  const res = sent.find((m) => m.ch === 'search-result').payload;
  assert.equal(res.more, true);
  assert.equal(res.page, 'https://a.test/search?page=2');
  assert.deepEqual(res.items.map((i) => i.url), ['https://a.test/v/2']);

  // The next click starts from page 2 and skips both links
  sent.length = 0;
  send('search-more', [0]);
  assert.equal(engine.moreArgs.requests[0].page, 'https://a.test/search?page=2');
  assert.deepEqual([...engine.moreArgs.requests[0].seen].sort(), ['https://a.test/v/1', 'https://a.test/v/2']);
});

test('search-more: a site is asked once at a time and not again without a next page', () => {
  searchWithResults('more-two', 0, 'https://a.test/v/1', 'https://a.test/page/1');
  engine.moreCount = 0;

  send('search-more', [0]);
  send('search-more', [0]); // still loading: ignored
  assert.equal(engine.moreCount, 1);

  // No new results: there is no further page
  sent.length = 0;
  engine.moreArgs.onResult({ site: 0, items: [], page: null, status: 'ok' });
  const res = sent.find((m) => m.ch === 'search-result').payload;
  assert.equal(res.page, null, 'the panel heard about the end of the pages');

  sent.length = 0;
  send('search-more', [0]);
  assert.equal(engine.moreCount, 1, 'not asked again');
});

test('search-more with null asks every site that has results and another page', () => {
  send('search-start', 'more-all');
  const { onResult } = engine.startArgs;
  onResult({ site: 0, items: [{ url: 'https://a.test/v/1' }], page: 'https://a.test/page/1', status: 'ok' });
  onResult({ site: 1, items: [], page: 'https://b.test/page/1', status: 'ok' }); // nothing to continue
  onResult({ site: 2, items: [{ url: 'https://c.test/v/1' }], page: null, status: 'ok' }); // no next page
  engine.moreCount = 0;

  send('search-more', null);

  assert.equal(engine.moreCount, 1);
  assert.deepEqual(engine.moreArgs.requests.map((r) => r.site), [0]);
});

test('watching a result slows the search; the search panel speeds it up again', () => {
  send('search-start', 'background');
  engine.backgrounds = [];

  send('open-result', 0, 'https://a.test/v/1');
  assert.deepEqual(opened.pop(), [0, 'https://a.test/v/1', false, { fromSearch: true }]);
  assert.deepEqual(engine.backgrounds, [true]);

  bus.emit('panel-shown', 'library'); // another panel changes nothing
  assert.deepEqual(engine.backgrounds, [true]);

  bus.emit('panel-shown', 'search'); // back on the results
  assert.deepEqual(engine.backgrounds, [true, false]);
});

// ---------- Hidden words, failing sites and result order ----------
const beginOf = () => sent.filter((m) => m.ch === 'search-begin').at(-1).payload;
const lastResult = () => sent.filter((m) => m.ch === 'search-result').at(-1).payload;
// Put settings back after the test
function withSettings(t, values) {
  const before = {};
  for (const k of Object.keys(values)) { before[k] = settings[k]; settings[k] = values[k]; }
  t.after(() => Object.assign(settings, before));
}

test('a word typed as -word is left out of the query and hides matching results', (t) => {
  withSettings(t, { excludeWords: [] });
  sent.length = 0;

  send('search-start', '  cosplay -Anime   -vr ');
  assert.equal(engine.startArgs.q, 'cosplay', 'only the positive words are searched');
  assert.deepEqual(beginOf().hidden, ['anime', 'vr'], 'both hidden words, lower case');

  engine.startArgs.onResult({
    site: 0,
    items: [
      { title: 'Cosplay Hentai', url: 'https://a.test/1' },
      { title: 'Anime Cosplay', url: 'https://a.test/2' },
      { title: 'VR Cosplay', url: 'https://a.test/3' },
    ],
    page: 'https://a.test/search?q=cosplay',
    status: 'ok',
    ms: 5,
  });
  assert.deepEqual(lastResult().items.map((i) => i.title), ['Cosplay Hentai']);
  assert.deepEqual(scores.recorded.at(-1), { name: catalog.sites[0].name, ok: true, found: true, ms: 5 },
    'the site still counts as having found results');
});

test('words hidden in settings are applied to a search and to its More pages', (t) => {
  withSettings(t, { excludeWords: ['vr', 'anime'] });
  sent.length = 0;

  send('search-start', 'cosplay');
  assert.deepEqual(beginOf().hidden, ['vr', 'anime'], 'the setting words are hidden too');
  engine.startArgs.onResult({
    site: 0,
    items: [{ title: 'Cosplay', url: 'https://a.test/1' }, { title: 'Anime Cosplay', url: 'https://a.test/2' }],
    page: 'https://a.test/search?q=cosplay',
    status: 'ok',
    ms: 5,
  });

  send('search-more', [0]);
  assert.equal(engine.moreArgs.q, 'cosplay', 'the hidden words are not sent to the next page');
  engine.moreArgs.onResult({
    site: 0,
    items: [{ title: 'VR Cosplay', url: 'https://a.test/3' }, { title: 'More Cosplay', url: 'https://a.test/4' }],
    page: 'https://a.test/search?q=cosplay&page=2',
    status: 'ok',
  });
  assert.deepEqual(lastResult().items.map((i) => i.title), ['More Cosplay']);
});

test('a search of only hidden words does nothing', () => {
  engine.startArgs = null;
  sent.length = 0;
  send('search-start', '-anime -vr');
  assert.equal(engine.startArgs, null, 'the engine is not started');
  assert.deepEqual(sent, [], 'the panel hears nothing');
});

test('failing sites are skipped, unless the setting is off; favorites are always searched', (t) => {
  withSettings(t, { skipFailingSites: true });
  const [first, second] = catalog.sites.map((s, i) => ({ s, i })).filter(({ s }) => !s.removed).slice(0, 2);
  t.after(() => catalog.favorites.remove(first.s.name));
  scores.failingNames = new Set([first.s.name, second.s.name]);
  t.after(() => { scores.failingNames = new Set(); });

  sent.length = 0;
  send('search-start', 'failing-one');
  assert.ok(!engine.startArgs.order.includes(first.i), 'the failing site is not searched');
  assert.ok(!engine.startArgs.order.includes(second.i));
  assert.equal(beginOf().skipped, 2, 'the panel is told how many were left out');

  catalog.favorites.toggle(first.s.name);
  send('search-start', 'failing-two');
  assert.equal(engine.startArgs.order[0], first.i, 'a favorite is searched first even when failing');
  assert.equal(beginOf().skipped, 1, 'only the other failing site is skipped');

  settings.skipFailingSites = false;
  send('search-start', 'failing-three');
  assert.ok(engine.startArgs.order.includes(first.i) && engine.startArgs.order.includes(second.i));
  assert.equal(beginOf().skipped, 0, 'nothing is skipped when the setting is off');
});

test('the result order is passed to the engine and is part of the search key', (t) => {
  withSettings(t, { searchSort: 'newest' });
  sent.length = 0;

  send('search-start', 'sorted-query');
  assert.equal(engine.startArgs.sort, 'newest');
  assert.equal(beginOf().sort, 'newest');
  engine.startArgs.onDone({ id: 7 }); // finish the search

  engine.startArgs = null;
  send('search-start', 'sorted-query'); // same query and order: replayed from memory
  assert.equal(engine.startArgs, null, 'the engine does not run again');

  settings.searchSort = 'views';
  send('search-start', 'sorted-query'); // another order is another search
  assert.equal(engine.startArgs.sort, 'views');
  assert.equal(beginOf().sort, 'views');
});

// ---------- Recent searches: replay, stop, forget and restore ----------
test('a finished search is replayed from memory; fresh runs it again', () => {
  send('search-start', 'replay-me');
  const first = engine.startArgs;
  first.onResult({ site: 0, items: [{ title: 'Replay', url: 'https://a.test/replay' }], page: 'https://a.test/page/1', status: 'ok', ms: 1 });
  first.onDone({ id: 7 });

  sent.length = 0;
  engine.startArgs = null;
  send('search-start', '  replay-me  ');
  assert.equal(engine.startArgs, null, 'the engine does not run again');
  const begin = sent.find((m) => m.ch === 'search-begin').payload;
  assert.equal(begin.q, 'replay-me', 'the query is trimmed');
  assert.equal(begin.cached, true);
  assert.equal(sent.find((m) => m.ch === 'search-result').payload.items[0].url, 'https://a.test/replay');
  assert.deepEqual(sent.find((m) => m.ch === 'search-done').payload, { id: 7, stopped: false });

  send('search-start', 'replay-me', { fresh: true });
  assert.ok(engine.startArgs, 'fresh ignores the memory');
  assert.equal(engine.startArgs.q, 'replay-me');
  engine.startArgs.onDone({ id: 8 });
});

test('stopping a search keeps what it found and marks it stopped', () => {
  send('search-start', 'stop-me');
  engine.startArgs.onResult({
    site: 0,
    items: [{ title: 'Half', url: 'https://a.test/half' }],
    page: 'https://a.test/page/1',
    status: 'ok',
    ms: 3,
  });
  sent.length = 0;

  const stops = engine.stopCount || 0;
  send('search-stop');
  assert.equal(engine.stopCount, stops + 1);
  assert.deepEqual(sent.find((m) => m.ch === 'search-done').payload, { stopped: true });

  const entry = handlers['search-recent']().find((x) => x.q === 'stop-me');
  assert.equal(entry.done, true);
  assert.equal(entry.stopped, true);
  assert.equal(entry.found, 1, 'the result found before stopping is kept');
});

test('recent searches can be forgotten one by one or all at once', () => {
  const finish = (q) => {
    send('search-start', q);
    engine.startArgs.onDone({ id: 7 });
  };
  finish('forget-a');
  finish('forget-b');

  const keyA = handlers['search-recent']().find((x) => x.q === 'forget-a').key;
  send('search-forget', keyA);
  let list = handlers['search-recent']();
  assert.equal(list.some((x) => x.q === 'forget-a'), false);
  assert.equal(list.some((x) => x.q === 'forget-b'), true);
  assert.equal(sent.filter((m) => m.ch === 'search-recent').at(-1).payload.some((x) => x.q === 'forget-a'), false);

  // The search that is running is kept when everything else is forgotten
  send('search-start', 'forget-live');
  const liveKey = handlers['search-recent']().find((x) => x.q === 'forget-live').key;
  send('search-forget', liveKey);
  assert.ok(handlers['search-recent']().some((x) => x.q === 'forget-live'), 'a running search is not forgotten');
  send('search-forget');
  assert.deepEqual(handlers['search-recent']().map((x) => x.q), ['forget-live']);

  send('search-stop');
  send('search-forget');
  assert.deepEqual(handlers['search-recent'](), []);
});

test('restoring a remembered search shows it again without searching', () => {
  send('search-start', 'restore-old');
  engine.startArgs.onResult({
    site: 0,
    items: [{ title: 'Old', url: 'https://a.test/old' }],
    page: 'https://a.test/old/2',
    status: 'ok',
    ms: 2,
  });
  engine.startArgs.onDone({ id: 7 });
  const key = handlers['search-recent']().find((x) => x.q === 'restore-old').key;

  send('search-start', 'restore-live');
  const stops = engine.stopCount || 0;
  sent.length = 0;
  engine.startArgs = null;
  send('search-restore', key);

  assert.equal(engine.stopCount, stops + 1, 'the running search is stopped');
  assert.equal(engine.startArgs, null, 'nothing new is searched');
  const begin = sent.find((m) => m.ch === 'search-begin').payload;
  assert.equal(begin.q, 'restore-old');
  assert.equal(begin.cached, true);
  assert.equal(sent.find((m) => m.ch === 'search-result').payload.items[0].url, 'https://a.test/old');
  assert.deepEqual(sent.find((m) => m.ch === 'search-done').payload, { id: 7, stopped: false });

  const live = handlers['search-recent']().find((x) => x.q === 'restore-live');
  assert.equal(live.done, true);
  assert.equal(live.stopped, true);

  sent.length = 0;
  send('search-restore', 'no-such-key');
  assert.deepEqual(sent, []);
  send('search-forget');
});

test('search-more does nothing when nothing is remembered', () => {
  send('search-forget');
  engine.moreCount = 0;
  send('search-more', [0]);
  assert.equal(engine.moreCount, 0);
});
