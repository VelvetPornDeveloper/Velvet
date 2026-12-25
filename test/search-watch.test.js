// Saved searches checked in the background: new videos are counted and announced
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'velvet-test-'));
process.env.VELVET_USER_DATA = dir;
after(() => fs.rmSync(dir, { recursive: true, force: true }));

const savedFile = path.join(dir, 'saved-searches.json');
const readSaved = () => JSON.parse(fs.readFileSync(savedFile, 'utf8'));

const handlers = {};
const notifications = [];
class FakeNotification {
  static isSupported() { return FakeNotification.supported !== false; }
  constructor(opts) { Object.assign(this, opts); this.events = {}; notifications.push(this); }
  on(event, fn) { this.events[event] = fn; }
  show() { this.shown = true; }
}

const electron = {
  app: { on() {} },
  ipcMain: { on: (ch, fn) => { handlers[ch] = fn; }, handle: (ch, fn) => { handlers[ch] = fn; } },
  session: {},
  Notification: FakeNotification,
};

// Site scores report nothing special; two engines are created: the search one and the watch one
const scores = { record() {}, score: () => 0.5, info: () => null, failing: () => false, flush() {} };
const engines = [];
const makeEngine = () => {
  const e = {
    starts: [], startArgs: null,
    start(q, order, onResult, onDone, concurrency, onActive, sort) {
      if (this.throwNext) { this.throwNext = false; throw new Error('watch engine is down'); }
      this.startArgs = { q, order, onResult, onDone, concurrency, onActive, sort };
      this.starts.push(this.startArgs);
      return 7;
    },
    stop() {}, setConcurrency() {}, setBackground() {}, more() {},
  };
  engines.push(e);
  return e;
};

const origLoad = Module._load;
Module._load = function (req, ...rest) {
  if (req === 'electron') return electron;
  if (req === '@ghostery/adblocker-electron') return { ElectronBlocker: {} };
  if (req === 'cross-fetch') return () => {};
  if (req === '../analytics') return { track() {}, configured: () => false };
  if (req === '../services/search-engine') return { createSearchEngine: () => makeEngine() };
  if (req === '../services/site-scores') return { createSiteScores: () => scores };
  return origLoad.call(this, req, ...rest);
};
let registerSearch, similarQuery, bus, settings;
try {
  ({ registerSearch, similarQuery } = require('../src/main/features/search'));
  bus = require('../src/main/bus');
  settings = require('../src/main/settings').settings;
} finally { Module._load = origLoad; }

const sent = [];
let title = '';
const ui = {
  // toPanel(panel, channel, payload)
  toPanel: (panel, ch, payload) => sent.push({ panel, ch, payload }),
  toToolbar() {},
  showPanel() {},
  win: { shows: 0, focuses: 0, show() { this.shows++; }, focus() { this.focuses++; } },
  wc: { getTitle: () => title },
};
const nav = { openSite() {} };
let api = null;

const flush = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r)); };
const watchArgs = () => engines[1].startArgs;
const searchArgs = () => engines[0].startArgs;

// Answer the watch engine with the links this check found
async function answerWatch(urls) {
  const args = watchArgs();
  for (const url of urls) args.onResult({ site: 0, items: [{ url }], page: url, status: 'ok' });
  args.onDone({ id: 7 });
  await flush();
}

test('saved searches are checked in the background and new videos are announced', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] });
  t.mock.timers.setTime(1_700_000_000_000); // an epoch: never-checked searches are due at once
  t.after(() => { settings.privateMode = false; settings.neutralTitle = false; });
  fs.writeFileSync(savedFile, JSON.stringify([{ q: 'cats', at: Date.now() }]));

  api = registerSearch({ ui, nav });
  assert.equal(engines.length, 2, 'a search engine and a separate watch engine');

  // Nothing runs before the first check is due
  assert.equal(watchArgs(), null);
  t.mock.timers.tick(2 * 60 * 1000 - 1);
  assert.equal(watchArgs(), null);
  t.mock.timers.tick(1);

  const first = watchArgs();
  assert.equal(first.q, 'cats');
  assert.equal(first.sort, 'newest');
  assert.equal(first.concurrency, 3);
  assert.ok(first.order.length > 0 && first.order.length <= 25, 'the sites that work best, at most 25');
  await answerWatch(['https://a.test/1', 'https://a.test/2']);

  let saved = readSaved();
  assert.deepEqual(saved[0].seen, ['https://a.test/1', 'https://a.test/2']);
  assert.equal(saved[0].newCount, 0, 'the first check only learns what exists');
  assert.ok(saved[0].checkedAt > 0, 'the check time is saved');
  assert.equal(notifications.length, 0, 'nothing to announce yet');

  // Three hours later: one new video
  t.mock.timers.tick(3 * 60 * 60 * 1000);
  assert.equal(watchArgs().q, 'cats', 'the search is checked again');
  await answerWatch(['https://a.test/1', 'https://a.test/2', 'https://a.test/3']);
  saved = readSaved();
  assert.equal(saved[0].newCount, 1);
  const note = notifications[0];
  assert.equal(notifications.length, 1);
  assert.equal(note.title, 'Velvet');
  assert.equal(note.body, '1 new videos for “cats”');
  assert.equal(note.silent, true);
  assert.equal(note.shown, true);

  // Clicking the notification opens the search again, fresh
  const searches = engines[0].starts.length;
  note.events.click();
  assert.equal(engines[0].starts.length, searches + 1);
  assert.equal(searchArgs().q, 'cats');
  assert.equal(ui.win.shows, 1);
  assert.equal(ui.win.focuses, 1);

  // Discreet mode: no app name or query in the notification
  settings.privateMode = true;
  t.mock.timers.tick(3 * 60 * 60 * 1000);
  await answerWatch(['https://a.test/4']);
  const discreet = notifications[1];
  assert.equal(discreet.title, 'Browser');
  assert.equal(discreet.body, '1 new items');
  settings.privateMode = false;

  // Without notification support the videos are still counted, silently
  FakeNotification.supported = false;
  t.mock.timers.tick(3 * 60 * 60 * 1000);
  await answerWatch(['https://a.test/6']);
  saved = readSaved();
  assert.equal(saved[0].newCount, 3, 'the new video is counted');
  assert.equal(notifications.length, 2, 'but nothing is shown');
  FakeNotification.supported = true;

  // Running a saved search marks its videos as seen
  bus.emit('search-ran', 'cats', ['https://a.test/5']);
  saved = readSaved();
  assert.equal(saved[0].newCount, 0);
  assert.equal(saved[0].seen[0], 'https://a.test/5');
  assert.equal(new Set(saved[0].seen).size, saved[0].seen.length, 'no duplicate links');

  // A search that is not saved changes nothing
  const fileBefore = fs.readFileSync(savedFile, 'utf8');
  bus.emit('search-ran', 'not a saved search', ['https://a.test/9']);
  assert.equal(fs.readFileSync(savedFile, 'utf8'), fileBefore);

  // Saving the same search again keeps what the watcher learned
  const at = saved[0].at;
  handlers['search-save']({}, 'cats', true);
  saved = readSaved();
  assert.equal(saved.length, 1);
  assert.equal(saved[0].at, at, 'the saved time is kept');
  assert.ok(saved[0].seen.includes('https://a.test/1'));

  // Another case is the same search; it is not added twice
  handlers['search-save']({}, 'CATS', true);
  saved = readSaved();
  assert.equal(saved.filter((x) => x.q.toLowerCase() === 'cats').length, 1);

  // Unsaving removes it
  handlers['search-save']({}, 'cats', false);
  saved = readSaved();
  assert.equal(saved.some((x) => x.q.toLowerCase() === 'cats'), false);

  // A saved search with no positive words is left alone instead of being "checked"
  fs.writeFileSync(savedFile, JSON.stringify([
    { q: '-anime -vr', at: Date.now() },
    { q: 'birds', at: Date.now() },
  ]));
  const watchStarts = engines[1].starts.length;
  t.mock.timers.tick(3 * 60 * 60 * 1000);
  await flush();
  assert.equal(engines[1].starts.length, watchStarts + 1, 'only the search with words is checked');
  assert.equal(watchArgs().q, 'birds');
  await answerWatch(['https://a.test/b1']);
  saved = readSaved();
  const skipped = saved.find((x) => x.q === '-anime -vr');
  assert.equal(skipped.checkedAt, undefined, 'nothing to search for: not marked checked');
  assert.equal(skipped.seen, undefined);
  assert.ok(saved.find((x) => x.q === 'birds').checkedAt > 0);

  // A check that fails is logged, not saved as done, and retried later
  fs.writeFileSync(savedFile, JSON.stringify([{ q: 'birds', at: Date.now(), checkedAt: 0 }]));
  engines[1].throwNext = true;
  const origError = console.error;
  const errors = [];
  console.error = (...args) => errors.push(args.join(' '));
  try {
    t.mock.timers.tick(3 * 60 * 60 * 1000);
    await flush();
  } finally {
    console.error = origError;
  }
  assert.match(errors.join('\n'), /saved search check failed: watch engine is down/);
  assert.equal(readSaved()[0].checkedAt, 0, 'the failed check is not remembered as done');

  t.mock.timers.tick(15 * 60 * 1000);
  assert.equal(watchArgs().q, 'birds', 'the next interval tries again');
  await answerWatch(['https://a.test/b1']);
  assert.ok(readSaved()[0].checkedAt > 0);

  // Only the newest 600 links are remembered, but every new one is counted
  const many = Array.from({ length: 601 }, (_v, i) => `https://a.test/new/${i}`);
  t.mock.timers.tick(3 * 60 * 60 * 1000);
  assert.equal(watchArgs().q, 'birds');
  await answerWatch(many);
  saved = readSaved();
  assert.equal(saved[0].seen.length, 600);
  assert.ok(saved[0].seen.includes('https://a.test/new/0'));
  assert.ok(!saved[0].seen.includes('https://a.test/new/600'));
  assert.equal(saved[0].newCount, 601, 'all new videos are counted');
  assert.equal(notifications.at(-1).body, '601 new videos for “birds”');
});

test('saved searches are trimmed, case-insensitive and kept to 100', () => {
  const save = (q, on = true) => handlers['search-save']({}, q, on);
  const listed = () => handlers['search-saved']({});

  save('  keep-me  ');
  assert.equal(listed()[0].q, 'keep-me', 'surrounding spaces are trimmed');

  const before = fs.readFileSync(savedFile, 'utf8');
  save('    ');
  assert.equal(fs.readFileSync(savedFile, 'utf8'), before, 'an empty query changes nothing');

  save('keep-me', false);
  assert.equal(listed().some((x) => x.q.toLowerCase() === 'keep-me'), false);

  save('KEEP-ME');
  assert.equal(listed()[0].q, 'KEEP-ME', 'the new casing is kept');
  assert.equal(listed().filter((x) => x.q.toLowerCase() === 'keep-me').length, 1, 'one entry per query');

  for (let i = 0; i < 101; i++) save('bulk ' + i);
  const list = listed();
  assert.equal(list.length, 100, 'at most 100 saved searches');
  assert.equal(list[0].q, 'bulk 100', 'the newest first');
  assert.equal(list.some((x) => x.q.toLowerCase() === 'keep-me'), false, 'the oldest fall off');
});

test('similarQuery keeps the main words of a title', () => {
  assert.equal(similarQuery('Naughty Stepsister - Site Name | Free Porn'), 'naughty stepsister');
  assert.equal(similarQuery('Élève coquine — Studio'), 'eleve coquine', 'accents removed, site suffix dropped');
  assert.equal(similarQuery('Naughty Stepsister Takes Huge Toy - Site'), 'naughty stepsister takes', 'at most three words');
  assert.equal(similarQuery('Toy Toy Fun - X'), 'toy fun', 'no duplicate words');
  assert.equal(similarQuery('2024 Best 4K Video — Studio'), '', 'stop words and numbers only');
  assert.equal(similarQuery(''), '');
  assert.equal(similarQuery("Don't Stop - X"), "don't stop", 'apostrophes kept');
});

test('the find-similar action searches the title of the open page', () => {
  title = 'Naughty Stepsister - Site Name | Free Porn';
  const searches = engines[0].starts.length;
  handlers['search-similar']({});

  assert.equal(engines[0].starts.length, searches + 1);
  assert.equal(searchArgs().q, 'naughty stepsister');
  assert.equal(sent.filter((m) => m.ch === 'search-begin').at(-1).payload.q, 'naughty stepsister');
});

test('a title with nothing worth searching for does nothing', () => {
  title = '2024 Best 4K Video — Studio';
  const searches = engines[0].starts.length;
  assert.equal(api.similar(), '', 'no query is returned');
  assert.equal(engines[0].starts.length, searches, 'no search starts');
});
