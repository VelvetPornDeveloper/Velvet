const test = require('node:test');
const assert = require('node:assert/strict');
const { clean, where, describe } = require('../src/main/services/error-text');

test('clean removes paths, addresses, e-mails and ids', () => {
  assert.equal(clean("ENOENT: no such file, open '/home/ali/.config/Velvet/x.json'"), "ENOENT: no such file, open '<path>'");
  assert.equal(clean('EPERM C:\\Users\\ali\\AppData\\x.json'), 'EPERM <path>');
  assert.equal(clean('failed https://site.to/watch?id=1 for a@b.com'), 'failed <url> for <email>');
  assert.equal(clean('id 1234567 bad'), 'id <n> bad');
  assert.equal(clean('first line\nsecond line'), 'first line');
  assert.equal(clean('x'.repeat(300)).length, 100);
});

test('where finds the first frame in the app code', () => {
  const stack = 'TypeError: x\n    at f (/opt/Velvet/resources/app.asar/node_modules/y/index.js:3:1)\n    at g (/opt/Velvet/resources/app.asar/src/main/features/library.js:42:7)';
  assert.equal(where(stack), 'src/main/features/library.js:42');
  assert.equal(where('Error: x\n    at C:\\Program Files\\Velvet\\resources\\app.asar\\src\\main\\menu.js:9:2'), 'src/main/menu.js:9');
  assert.equal(where('Error: x\n    at node:internal/foo:1:1'), '');
});

test('describe handles errors and other values', () => {
  const e = new TypeError('Cannot read properties of undefined');
  assert.equal(describe(e).name, 'TypeError');
  assert.equal(describe(e).message, 'Cannot read properties of undefined');
  assert.deepEqual(describe('boom'), { name: 'NonError', message: 'boom', where: '' });
  assert.equal(describe({ a: 1 }).message, '{"a":1}');
});
