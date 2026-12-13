// Search worker pool: the number of workers can change while a search runs
const test = require('node:test');
const assert = require('node:assert/strict');
const { createPool } = require('../src/main/services/worker-pool');

// Tasks that finish only when released, so the test decides the order
function harness(items, size) {
  const made = [], dropped = [], started = [], waiting = new Map();
  let done = 0;
  const pool = createPool({
    items, size,
    make: () => { const w = { id: made.length }; made.push(w); return w; },
    drop: (w) => dropped.push(w.id),
    task: (w, item) => new Promise((resolve) => { started.push(item); waiting.set(item, resolve); }),
    onDone: () => { done++; },
  });
  const finish = async (item) => { waiting.get(item)(); waiting.delete(item); await new Promise((r) => setImmediate(r)); };
  return { pool, made, dropped, started, finish, done: () => done };
}

test('worker pool: more workers join a running queue at once', async () => {
  const h = harness([1, 2, 3, 4, 5, 6], 2);
  assert.deepEqual(h.started, [1, 2]);
  h.pool.setSize(4);
  assert.deepEqual(h.started, [1, 2, 3, 4]);
  assert.equal(h.pool.size(), 4);
  for (const i of [1, 2, 3, 4]) await h.finish(i);
  assert.deepEqual(h.started, [1, 2, 3, 4, 5, 6]);
  await h.finish(5); await h.finish(6);
  assert.equal(h.done(), 1);
  assert.equal(h.dropped.length, h.made.length);
});

test('worker pool: fewer workers stop after the item in hand', async () => {
  const h = harness([1, 2, 3, 4, 5], 3);
  h.pool.setSize(1);
  assert.deepEqual(h.started, [1, 2, 3]); // nothing started is cut off
  await h.finish(1);
  assert.equal(h.pool.size(), 2);          // that worker left instead of taking item 4
  await h.finish(2);
  assert.equal(h.pool.size(), 1);
  await h.finish(3);
  assert.deepEqual(h.started, [1, 2, 3, 4]);
  await h.finish(4); await h.finish(5);
  assert.equal(h.done(), 1);
  assert.equal(h.dropped.length, 3);
});

test('worker pool: never more workers than items; an unlimited size is never used', async () => {
  const h = harness([1, 2], 6);
  assert.equal(h.pool.size(), 2);
  h.pool.setSize(10);
  assert.equal(h.pool.size(), 2);
  const all = harness([1, 2, 3, 4, 5], Infinity);
  assert.equal(all.pool.size(), 1, 'Infinity is not one worker per item');
  all.pool.setSize(Infinity);
  assert.equal(all.pool.size(), 1);
  const e = harness([], 3);
  await new Promise((r) => setImmediate(r));
  assert.equal(e.done(), 1);
  assert.equal(e.made.length, 0);
});

test('worker pool: a cancelled run takes no new items and does not report done', async () => {
  let alive = true, done = 0;
  const started = [], waiting = [];
  createPool({ items: [1, 2, 3], size: 1, make: () => ({}), drop: () => {}, isAlive: () => alive,
    task: (_w, i) => new Promise((r) => { started.push(i); waiting.push(r); }), onDone: () => { done++; } });
  alive = false;
  waiting[0]();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(started, [1]);
  assert.equal(done, 0);
});
