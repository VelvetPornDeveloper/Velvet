// The script that finds the next results page on a site's results page
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { nextPageScript } = require('../src/main/services/search-engine');

// Minimal page: links with a label / class / aria-label, an optional current-page marker and an
// optional <a rel="next">. Only the selectors the script uses are answered.
function page({ href = 'https://a.test/search?q=x', rel = null, links = [], current = null } = {}) {
  const el = (o) => ({
    href: o.href || '',
    innerText: o.text || '',
    className: o.className || '',
    getAttribute: (name) => (name === 'aria-label' ? o.aria || null : name === 'title' ? o.title || null : null),
    getClientRects: () => [{}], // visible
  });
  const all = links.map(el);
  const relEl = rel ? el({ href: rel }) : null;
  const cur = current ? el(current) : null;
  const document = {
    querySelector: (sel) => (sel.startsWith('a[rel~=next]') ? relEl : sel.startsWith('[aria-current=page]') ? cur : null),
    querySelectorAll: (sel) => (sel === 'a[href]' ? all : []),
  };
  return vm.runInNewContext(nextPageScript, { document, location: { href } });
}

test('next page: rel=next wins over the other links', () => {
  const next = page({
    rel: 'https://a.test/search?q=x&page=2',
    links: [{ href: 'https://a.test/search?q=x&page=9', text: 'Next' }],
  });
  assert.equal(next, 'https://a.test/search?q=x&page=2');
});

test('next page: "Next", "›" and "»" links are found', () => {
  for (const text of ['Next', 'next page', 'Next ›', '›', '»', '>', '→', 'Sonraki', 'Weiter', '下一页']) {
    const next = page({ links: [{ href: 'https://a.test/search?q=x&page=2', text }] });
    assert.equal(next, 'https://a.test/search?q=x&page=2', text);
  }
});

test('next page: a next-class or next-aria link is used too', () => {
  assert.equal(
    page({ links: [{ href: 'https://a.test/search?q=x&page=2', text: '', className: 'pagination-next' }] }),
    'https://a.test/search?q=x&page=2'
  );
  assert.equal(
    page({ links: [{ href: 'https://a.test/search?q=x&page=2', text: '', aria: 'next page' }] }),
    'https://a.test/search?q=x&page=2'
  );
});

test('next page: the link after the current page number', () => {
  const next = page({
    links: [
      { href: 'https://a.test/search?q=x&page=1', text: '1' },
      { href: 'https://a.test/search?q=x&page=3', text: '3' },
    ],
    current: { text: '2' },
  });
  assert.equal(next, 'https://a.test/search?q=x&page=3');
});

test('next page: the page number in the address is the last resort', () => {
  assert.equal(page({ href: 'https://a.test/search?q=x&page=2' }), 'https://a.test/search?q=x&page=3');
  assert.equal(page({ href: 'https://a.test/search?q=x&p=4' }), 'https://a.test/search?q=x&p=5');
  assert.equal(page({ href: 'https://a.test/videos/page/2/' }), 'https://a.test/videos/page/3/');
});

test('next page: none when the only link is the page already shown', () => {
  const href = 'https://a.test/search?q=x';
  assert.equal(page({ href, links: [{ href, text: 'Next' }, { href: href + '#top', text: '»' }] }), null);
});

test('next page: none without a next link or a page number', () => {
  assert.equal(page({ href: 'https://a.test/search?q=x' }), null);
  assert.equal(page({ links: [{ href: 'https://a.test/v/1', text: 'A film' }] }), null);
});

test('next page script is valid JavaScript', () => {
  assert.doesNotThrow(() => new Function('return ' + nextPageScript));
});
