const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const Module = require('node:module');

// security.js needs electron and the ad blocker only for its other parts
const load = () => {
  const orig = Module._load;
  Module._load = function (req, ...rest) {
    if (req === 'electron') return { app: { on() {} }, session: {} };
    if (req === '@ghostery/adblocker-electron') return { ElectronBlocker: {} };
    if (req === 'cross-fetch') return () => {};
    return orig.call(this, req, ...rest);
  };
  try { return require('../src/main/security').antiPopupScript; } finally { Module._load = orig; }
};

test("a site's confirm box: yes right after the user's click, no when the site asks by itself", () => {
  const listeners = {};
  const win = { addEventListener: (ev, fn) => { listeners[ev] = fn; }, document: { addEventListener() {} } };
  win.window = win;
  vm.runInNewContext(load(), Object.assign(win, { Object, Date }));
  assert.equal(win.confirm('Switch category?'), false, 'no user input yet');
  listeners.mousedown({ isTrusted: false });
  assert.equal(win.confirm('x'), false, 'a click made by the page itself does not count');
  listeners.mousedown({ isTrusted: true });
  assert.equal(win.confirm('Switch category?'), true, 'right after a real click');
  assert.equal(win.alert('x'), undefined);
  assert.equal(win.prompt('x'), null);
});
