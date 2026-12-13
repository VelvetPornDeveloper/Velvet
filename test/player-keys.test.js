// Video keyboard controls (Ctrl + key while the site view has focus)
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

// The player only needs a few main-process pieces; no Electron binary in unit tests
let result = null;
const calls = [];
let toasts = [];
let inputHandler = null;

const origLoad = Module._load;
Module._load = function (req, ...rest) {
  if (req === 'electron') return { ipcMain: { on() {} } };
  if (req === '../i18n') return { t: (key) => key };
  if (req === '../services/video') {
    return {
      togglePip: async () => 'ok',
      controlVideo: (...args) => { calls.push(args); return Promise.resolve(result); },
    };
  }
  if (req === '../analytics') return { track() {} };
  return origLoad.call(this, req, ...rest);
};
let registerPlayer;
try { ({ registerPlayer } = require('../src/main/features/player')); } finally { Module._load = origLoad; }

const wc = { on: (event, fn) => { if (event === 'before-input-event') inputHandler = fn; } };
const ui = {
  wc,
  toToolbar: (ch, payload) => toasts.push({ ch, payload }),
  toggleMini() {},
};
registerPlayer({ ui });

// The state a video control reports back
const video = (over = {}) => ({ t: 30, d: 600, volume: 0.5, rate: 1.25, paused: false, ...over });
function reset(r = video()) {
  result = r;
  calls.length = 0;
  toasts = [];
}
// Ctrl + key by default; the page gets the key back unless preventDefault is called
function press(key, input = {}) {
  let prevented = false;
  const e = { preventDefault: () => { prevented = true; } };
  inputHandler(e, { type: 'keyDown', key, control: true, shift: false, alt: false, meta: false, ...input });
  return prevented;
}
const settle = () => new Promise((r) => setImmediate(r));

test('Ctrl + arrows, volume and rate keys control the video', async () => {
  const keys = [
    ['ArrowRight', 'seek', 10],
    ['ArrowLeft', 'seek', -10],
    ['ArrowUp', 'volume', 0.1],
    ['ArrowDown', 'volume', -0.1],
    [']', 'rate', 0.25],
    ['[', 'rate', -0.25],
    ['\\', 'rateReset', 0],
    [' ', 'toggle', 0],
  ];
  for (const [key, action, value] of keys) {
    reset();
    assert.equal(press(key), true, key + ' is handled');
    await settle();
    const [target, gotAction, gotValue] = calls.at(-1);
    assert.equal(target, wc);
    assert.equal(gotAction, action, key);
    assert.equal(gotValue, value, key);
  }
});

test('the removed Ctrl+. skip-forward shortcut does nothing', async () => {
  reset();
  assert.equal(press('.'), false, 'the page keeps the key');
  await settle();
  assert.deepEqual(calls, [], 'the video is not controlled');
  assert.deepEqual(toasts, [], 'no message is shown');
});

test('other modifiers, key-up events and unknown keys are ignored', async () => {
  reset();
  for (const input of [{ shift: true }, { alt: true }, { meta: true }, { control: false }, { type: 'keyUp' }]) {
    assert.equal(press('ArrowRight', input), false, JSON.stringify(input));
  }
  assert.equal(press('x'), false, 'unknown key');
  await settle();
  assert.deepEqual(calls, []);
});

test('on-screen messages show position, volume and rate', async () => {
  reset();
  press('ArrowRight');
  await settle();
  assert.deepEqual(toasts.at(-1), { ch: 'toast', payload: { text: '⏩ 0:30 / 10:00', ms: 1500 } });

  press('ArrowUp');
  await settle();
  assert.deepEqual(toasts.at(-1), { ch: 'toast', payload: { text: '🔊 50%', ms: 1500 } });

  press(']');
  await settle();
  assert.deepEqual(toasts.at(-1), { ch: 'toast', payload: { text: '⏱ 1.25×', ms: 1500 } });

  press(' ');
  await settle();
  assert.deepEqual(toasts.at(-1), { ch: 'toast', payload: { text: '▶', ms: 1500 } }, 'playing');
});

test('no video on the page: the toolbar says so', async () => {
  reset(null);
  press('ArrowRight');
  await settle();
  assert.deepEqual(toasts.at(-1), { ch: 'toast', payload: 'noVideo' });
});
