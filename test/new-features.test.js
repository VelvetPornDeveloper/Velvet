// Site reliability scores and the site probe.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createSiteScores, scoreOf, PRIOR } = require('../src/main/services/site-scores');

test('site scores: reliable, fast sites score higher and are saved', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'as-scores-')), 's.json');
  let now = 1000;
  const s = createSiteScores(file, () => now);
  assert.strictEqual(s.score('A'), scoreOf(PRIOR));
  assert.strictEqual(s.info('A'), null);
  for (let i = 0; i < 6; i++) { s.record('A', { ok: true, found: true, ms: 2000 }); s.record('B', { ok: false, found: false, ms: 25000 }); }
  assert.ok(s.score('A') > scoreOf(PRIOR) && scoreOf(PRIOR) > s.score('B'));
  assert.strictEqual(s.info('A').n, 6);
  s.flush();
  assert.strictEqual(createSiteScores(file, () => now).info('A').n, 6);
  now += 91 * 864e5; // not searched for 90+ days: forgotten
  assert.strictEqual(createSiteScores(file, () => now).info('A'), null);
});

test('site probe: answer time is measured, redirects included', async () => {
  const { probeSite } = require('../src/main/services/site-probe');
  const site = { url: 'https://a.example/', domains: ['a.example'] };
  const res = (status, headers = {}) => ({ status, headers: { get: (k) => headers[k.toLowerCase()] || null }, body: null });
  let hop = 0;
  const fetchFn = async () => {
    await new Promise((r) => setTimeout(r, 30));
    return hop++ === 0 ? res(302, { location: '/home' }) : res(200);
  };
  const r = await probeSite(site, fetchFn);
  assert.strictEqual(r.s, 'ok');
  assert.ok(r.ms >= 55 && r.ms < 2000, String(r.ms)); // two answers of ~30 ms
  const away = await probeSite({ ...site, url: 'https://b.example/' }, async () => res(200));
  assert.strictEqual(away.s, 'moved');
  assert.ok(away.ms >= 0);
  const down = await probeSite(site, async () => { throw new Error('offline'); });
  assert.deepStrictEqual(down, { s: 'down' });
});
