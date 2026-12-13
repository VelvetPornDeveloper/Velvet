// Panic key: erase this session's traces, then quit at once
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

let windows = [];
const exits = [];
const electronSession = { defaultSession: null };

const origLoad = Module._load;
Module._load = function (req, ...rest) {
  if (req === 'electron') {
    return {
      app: { whenReady: () => ({ then() {} }), on() {}, exit: (code) => exits.push(code) },
      globalShortcut: { register() {}, unregister() {} },
      BrowserWindow: { getAllWindows: () => windows },
      session: electronSession,
    };
  }
  if (req === '../services/video') return { controlVideo: async () => ({}) };
  return origLoad.call(this, req, ...rest);
};
let privacy;
try { privacy = require('../src/main/features/privacy'); } finally { Module._load = origLoad; }

const fakeSession = (name) => ({
  name, storage: 0, cache: 0,
  clearStorageData() { this.storage++; return Promise.resolve(); },
  clearCache() { this.cache++; return Promise.resolve(); },
});
const settle = async () => { for (let i = 0; i < 4; i++) await new Promise((r) => setImmediate(r)); };

test('panic mutes and hides every window, forgets this session and quits', async () => {
  const muted = [], hidden = [];
  windows = [
    { webContents: { setAudioMuted: (m) => muted.push(m) }, hide: () => hidden.push(1) },
    { webContents: { setAudioMuted: (m) => muted.push(m) }, hide: () => hidden.push(2) },
  ];
  const profileSession = fakeSession('profile');
  const defaultSession = fakeSession('default');
  electronSession.defaultSession = defaultSession;
  const historyStore = {
    since: [], flushes: 0,
    forgetSince(t) { this.since.push(t); },
    flush() { this.flushes++; },
  };
  exits.length = 0;

  const { panic } = privacy.registerPrivacy({
    ui: { win: {}, wc: { session: profileSession } },
    setTitle() {},
    historyStore,
  });
  assert.equal(privacy.PANIC_KEY, 'CmdOrCtrl+Shift+Delete');

  panic();
  panic(); // pressed twice: the second press does nothing
  await settle();

  assert.deepEqual(muted, [true, true], 'every window is muted');
  assert.deepEqual(hidden, [1, 2], 'every window is hidden');
  assert.equal(historyStore.since.length, 1, 'history is cleared once');
  assert.ok(historyStore.since[0] <= Date.now(), 'everything from this session');
  assert.equal(historyStore.flushes, 1, 'the removal is saved before quitting');
  assert.deepEqual([profileSession.storage, profileSession.cache], [1, 1], 'the profile session is cleared');
  assert.deepEqual([defaultSession.storage, defaultSession.cache], [1, 1], 'the default session is cleared');
  assert.deepEqual(exits, [0], 'the app quits once');
});

test('panic quits even when storage cannot be cleared', async () => {
  windows = [];
  const bad = {
    clearStorageData: () => Promise.reject(new Error('busy')),
    clearCache: () => Promise.reject(new Error('busy')),
  };
  const failingHistory = {
    forgetSince() { throw new Error('no history'); },
    flush() { throw new Error('no history'); },
  };
  exits.length = 0;

  const { panic } = privacy.registerPrivacy({
    ui: { win: {}, wc: { session: bad } },
    setTitle() {},
    historyStore: failingHistory,
  });
  assert.doesNotThrow(() => panic());
  await settle();
  assert.deepEqual(exits, [0], 'the app still quits');
});
