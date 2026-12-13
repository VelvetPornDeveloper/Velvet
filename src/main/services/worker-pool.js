// A queue worked off by a number of workers that can change while it runs (search-engine.js:
// the "sites searched at the same time" setting applies to a running search). More workers
// join at once; extra ones stop after the item in hand, so nothing started is cut off.
//   make()          -> a new worker
//   drop(w)         the worker is no longer needed
//   task(w, item)   promise; errors are the task's own business (a rejection is ignored)
//   isAlive()       false once the run was cancelled: no new items, no onDone
//   onDone()        every item handled
function createPool({ items, size, make, drop, task, isAlive = () => true, onDone = () => {} }) {
  const queue = [...items];
  const workers = [];
  const sizeOf = (n) => (Number.isFinite(n) ? Math.max(1, Math.floor(n) || 1) : 1); // never unlimited
  let target = sizeOf(size);
  let running = 0;
  let ended = false;

  const finish = () => {
    if (ended || !isAlive()) return;
    ended = true;
    for (const w of workers.splice(0)) drop(w);
    onDone();
  };
  const loop = async (w) => {
    while (isAlive() && queue.length) {
      if (workers.length > target) {
        workers.splice(workers.indexOf(w), 1);
        drop(w);
        return;
      }
      const item = queue.shift();
      try { await task(w, item); } catch { /* the task reports its own errors */ }
    }
  };
  const spawn = () => {
    const w = make();
    workers.push(w);
    running++;
    loop(w).finally(() => { if (--running === 0) finish(); });
  };
  const grow = () => {
    let add = Math.min(target - workers.length, queue.length);
    while (add-- > 0 && isAlive()) spawn();
  };

  grow();
  if (!running) Promise.resolve().then(finish);
  return {
    setSize(n) {
      target = sizeOf(n);
      if (isAlive() && !ended) grow();
    },
    size: () => workers.length,
    pending: () => queue.length,
  };
}

module.exports = { createPool };
