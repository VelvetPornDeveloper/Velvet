const test = require('node:test');
const assert = require('node:assert/strict');
const { createSleepTimer } = require('../src/main/services/sleep-timer');

// Fake clock: timers run when advance() passes their time
function fakeClock() {
  let now = 0, id = 0;
  const timers = new Map();
  return {
    now: () => now,
    setTimer: (fn, ms) => { timers.set(++id, { fn, at: now + ms }); return id; },
    clearTimer: (i) => timers.delete(i),
    advance(ms) {
      now += ms;
      for (const [i, t] of [...timers].sort((a, b) => a[1].at - b[1].at)) {
        if (t.at <= now && timers.has(i)) { timers.delete(i); t.fn(); }
      }
    },
  };
}

test('fires after the chosen minutes, warning one minute before', () => {
  const c = fakeClock(); const log = [];
  const s = createSleepTimer({ ...c, onFire: () => log.push('fire'), onWarn: () => log.push('warn') });
  s.start(30);
  assert.equal(s.status().remaining, 1800);
  c.advance(29 * 60000); assert.deepEqual(log, ['warn']);
  c.advance(60000); assert.deepEqual(log, ['warn', 'fire']);
  assert.equal(s.status().mode, 'off');
});

test('extend adds time, cancel stops it', () => {
  const c = fakeClock(); let fired = 0;
  const s = createSleepTimer({ ...c, onFire: () => fired++ });
  s.start(15); s.extend(10);
  c.advance(20 * 60000); assert.equal(fired, 0);
  assert.equal(s.status().remaining, 300);
  s.cancel(); c.advance(60 * 60000); assert.equal(fired, 0);
});

test('end-of-video mode fires only near the end', () => {
  const c = fakeClock(); let fired = 0; const changes = [];
  const s = createSleepTimer({ ...c, onFire: () => fired++, onChange: (st) => changes.push(st.mode) });
  s.endOfVideo();
  assert.equal(s.videoProgress(100, 3000), false);
  assert.equal(s.videoProgress(2999, 3000), true);
  assert.equal(fired, 1);
  assert.equal(s.videoProgress(2999, 3000), false); // already off
  assert.deepEqual(changes, ['end', 'off']);
});
