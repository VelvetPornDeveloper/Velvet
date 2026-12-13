const test = require('node:test');
const assert = require('node:assert/strict');
const { parseVersion, compareVersions, readRelease, checkForUpdate, RELEASES_PAGE } = require('../src/main/services/update-check');

const response = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

test('parseVersion reads tags with or without v', () => {
  assert.deepEqual(parseVersion('v1.2.3'), [1, 2, 3]);
  assert.deepEqual(parseVersion('10.0.1-beta.2'), [10, 0, 1]);
  assert.equal(parseVersion('latest'), null);
  assert.equal(parseVersion(undefined), null);
});

test('compareVersions compares numerically, not as text', () => {
  assert.ok(compareVersions('1.0.10', '1.0.9') > 0);
  assert.ok(compareVersions('v1.0.1', '1.0.0') > 0);
  assert.ok(compareVersions('1.0.0', '1.1.0') < 0);
  assert.equal(compareVersions('v2.0.0', '2.0.0'), 0);
  assert.equal(compareVersions('nightly', '1.0.0'), 0);
});

test('readRelease skips drafts and prereleases and keeps only GitHub links', () => {
  assert.equal(readRelease({ tag_name: 'v2.0.0', draft: true }), null);
  assert.equal(readRelease({ tag_name: 'v2.0.0', prerelease: true }), null);
  assert.equal(readRelease({ tag_name: 'nightly' }), null);
  assert.deepEqual(readRelease({ tag_name: 'v2.0.0', html_url: 'https://github.com/x/y/releases/tag/v2.0.0', body: 'notes' }),
    { version: '2.0.0', url: 'https://github.com/x/y/releases/tag/v2.0.0', notes: 'notes' });
  assert.equal(readRelease({ tag_name: 'v2.0.0', html_url: 'https://evil.example/' }).url, RELEASES_PAGE);
});

test('checkForUpdate: newer, same and older releases', async () => {
  const fetchTag = (tag) => async () => response(200, { tag_name: tag, html_url: 'https://github.com/x/y/releases/tag/' + tag });
  const newer = await checkForUpdate('1.0.1', fetchTag('v1.1.0'));
  assert.equal(newer.status, 'available');
  assert.equal(newer.latest.version, '1.1.0');
  assert.equal((await checkForUpdate('1.0.1', fetchTag('v1.0.1'))).status, 'latest');
  assert.equal((await checkForUpdate('1.2.0', fetchTag('v1.1.0'))).status, 'latest');
});

test('checkForUpdate fails quietly on errors, bad answers and timeouts', async () => {
  assert.equal((await checkForUpdate('1.0.0', async () => { throw new Error('offline'); })).status, 'failed');
  assert.equal((await checkForUpdate('1.0.0', async () => response(404, {}))).status, 'failed');
  assert.equal((await checkForUpdate('1.0.0', async () => response(200, { message: 'rate limited' }))).status, 'failed');
  const hang = (_url, { signal }) => new Promise((_res, rej) => signal.addEventListener('abort', () => rej(new Error('aborted'))));
  assert.equal((await checkForUpdate('1.0.0', hang, { timeoutMs: 20 })).status, 'failed');
});

test('notesText turns release Markdown into short plain text', () => {
  const { notesText } = require('../src/main/services/update-check');
  const md = 'Adds **bold** things.\n\n### Changes\n\n- Fix [the bug](https://x.y/1)\n* Two\n\n**Full changelog**: https://github.com/a/b/compare/v1...v2\n';
  assert.strictEqual(notesText(md), 'Adds bold things.\n\nChanges\n\n• Fix the bug\n• Two');
  assert.strictEqual(notesText(''), '');
  const long = Array.from({ length: 100 }, (_, i) => '- line ' + i).join('\n');
  const out = notesText(long, 100);
  assert.ok(out.length <= 102 && out.endsWith('\n…'), out);
});
