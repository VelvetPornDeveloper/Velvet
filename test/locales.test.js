const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '../src/locales');
const load = (f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
const en = load('en.json');
const placeholders = (s) => (String(s).match(/\{\w+\}/g) || []).sort().join(',');
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));

test('English only', () => assert.deepEqual(files, ['en.json']));

// Keys used in the pages (data-t, data-t-placeholder) must exist, so a removed string cannot
// leave a blank label or placeholder
test('every data-t key in the pages has a translation', () => {
  const pages = path.join(__dirname, '../src/renderer');
  for (const f of fs.readdirSync(pages).filter((f) => f.endsWith('.html'))) {
    const html = fs.readFileSync(path.join(pages, f), 'utf8');
    for (const m of html.matchAll(/data-t(?:-placeholder)?="([^"]+)"/g)) {
      assert.ok(m[1] in en, `${f}: missing translation for ${m[1]}`);
    }
  }
});

for (const f of files) {
  test(`${f}: same keys and placeholders as English`, () => {
    const loc = load(f);
    assert.ok(loc._name, 'missing _name');
    assert.deepEqual(Object.keys(loc).filter((k) => !(k in en)), [], 'unknown keys');
    assert.deepEqual(Object.keys(en).filter((k) => !(k in loc)), [], 'missing keys');
    for (const k of Object.keys(en)) {
      if (k.startsWith('_')) continue;
      assert.equal(placeholders(loc[k]), placeholders(en[k]), `${k}: placeholders differ`);
    }
  });
}
