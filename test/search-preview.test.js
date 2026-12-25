// Preview clips (short videos a site plays on hover) scraped from a results page
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const Module = require('node:module');

// search-engine.js takes BrowserWindow from electron; stub it for the module load
const origLoad = Module._load;
Module._load = function (req, ...rest) {
  if (req === 'electron') return { BrowserWindow: function () {} };
  return origLoad.call(this, req, ...rest);
};
let extractScript;
try { ({ extractScript } = require('../src/main/services/search-engine')); } finally { Module._load = origLoad; }

// A result card's element that may carry a preview address
function el({ dataset = {}, tagName = 'DIV', attrs = {} } = {}) {
  return { dataset, tagName, getAttribute: (n) => (n in attrs ? attrs[n] : null) };
}

// One result link on a page; `previewEls` are what the card returns for the preview selectors
function film({
  title = 'A Film', href = 'https://a.test/v/1', previewEls = [], img = null,
  text = title, attrs = {}, cardText = '12:34 HD', cardHd = false,
} = {}) {
  const values = { title, ...attrs };
  const card = {
    innerText: cardText,
    querySelector: () => (cardHd ? {} : null),
    querySelectorAll: () => previewEls,
  };
  const link = {
    href, innerText: text, dataset: {}, tagName: 'A',
    getAttribute: (n) => (n in values ? values[n] : null),
    querySelector: (sel) => (sel === 'img' ? img : null),
    closest: () => card,
  };
  return link;
}

const page = (links, q = 'film', href = 'https://a.test/search?q=film') => vm.runInNewContext(extractScript(q), {
  document: { querySelectorAll: (sel) => (sel === 'a[href]' ? links : []) },
  location: { href },
  URL,
});

test('the thumbnail, title and size are still scraped', () => {
  const [r] = page([film()]);
  assert.equal(r.title, 'A Film');
  assert.equal(r.url, 'https://a.test/v/1');
  assert.equal(r.dur, 12 * 60 + 34);
  assert.equal(r.hd, true);
  assert.equal(r.pv, '', 'no preview on this card');
});

test('a preview clip on the card or the link is kept', () => {
  const fromCard = page([film({ previewEls: [el({ dataset: { preview: 'https://cdn.test/p.webm' } })] })]);
  assert.equal(fromCard[0].pv, 'https://cdn.test/p.webm');

  const link = film();
  link.dataset.preview = '//cdn.test/p.mp4';
  assert.equal(page([link])[0].pv, 'https://cdn.test/p.mp4');

  const relative = page([film({ previewEls: [el({ dataset: { trailer: '/media/p.m4v' } })] })]);
  assert.equal(relative[0].pv, 'https://a.test/media/p.m4v', 'relative addresses are resolved');
});

test('a <video> or <source> in the card is used', () => {
  const video = page([film({ previewEls: [el({ tagName: 'VIDEO', attrs: { src: 'https://cdn.test/v.mp4?t=1' } })] })]);
  assert.equal(video[0].pv, 'https://cdn.test/v.mp4?t=1');

  const source = page([film({ previewEls: [el({ tagName: 'SOURCE', attrs: { 'data-src': '/v/s.webm' } })] })]);
  assert.equal(source[0].pv, 'https://a.test/v/s.webm');
});

test('preview data attributes on the thumbnail and the card are read', () => {
  const img = {
    alt: 'A Film', currentSrc: '', src: 'https://cdn.test/thumb.jpg',
    dataset: { preview: 'https://cdn.test/thumb.webm' },
  };
  assert.equal(page([film({ img })])[0].pv, 'https://cdn.test/thumb.webm');

  const cases = {
    mediabook: 'https://cdn.test/m.mp4',
    videoPreview: 'https://cdn.test/v.mp4',
    trailer: 'https://cdn.test/t.m4v',
    previewUrl: 'https://cdn.test/u.webm',
    webm: '/media/w.webm',
    mp4: '/media/x.mp4',
    thumbVideo: '/media/thumb.webm',
  };
  for (const [key, url] of Object.entries(cases)) {
    const element = el({ dataset: { [key]: url } });
    const got = page([film({ previewEls: [element] })])[0].pv;
    assert.equal(got, url.startsWith('/') ? 'https://a.test' + url : url, key);
  }

  const upper = page([film({ previewEls: [el({ tagName: 'SOURCE', attrs: { src: '/v/upper.MP4?t=2' } })] })]);
  assert.equal(upper[0].pv, 'https://a.test/v/upper.MP4?t=2', 'extensions are case-insensitive and keep the query');
});

test('images and other addresses are not preview clips', () => {
  assert.equal(page([film({ previewEls: [el({ dataset: { preview: 'https://cdn.test/thumb.jpg' } })] })])[0].pv, '');
  assert.equal(page([film({ previewEls: [el({ dataset: { preview: '/not-a-video' } })] })])[0].pv, '');
  assert.equal(page([film({ previewEls: [el()] })])[0].pv, '');
});

test('the first preview that is a video wins', () => {
  const els = [
    el({ dataset: { preview: 'https://cdn.test/thumb.jpg' } }),
    el({ dataset: { preview: '/media/real.webm' } }),
    el({ dataset: { preview: '/media/later.mp4' } }),
  ];
  assert.equal(page([film({ previewEls: els })])[0].pv, 'https://a.test/media/real.webm');
});

test('a title comes from the link title, the image alt or the link text', () => {
  const altOnly = { alt: 'Alt Film', currentSrc: '', src: '', dataset: {} };
  assert.equal(page([film({ attrs: { title: null }, img: altOnly })])[0].title, 'Alt Film');

  const textOnly = film({ attrs: { title: null }, text: 'Visible Film' });
  assert.equal(page([textOnly])[0].title, 'Visible Film');

  const spaced = film({ title: '  A   Film  ' });
  assert.equal(page([spaced])[0].title, 'A Film', 'whitespace is collapsed');

  const long = film({ title: 'A Film ' + 'x'.repeat(130) });
  assert.equal(page([long])[0].title.length, 120, 'titles are cut to 120 characters');
});

test('links that are not new results are skipped', () => {
  const empty = (links, q, href) => assert.equal(page(links, q, href).length, 0);
  const here = 'https://a.test/search?q=film';
  empty([film({ href: here + '#top' })], 'film', here);
  empty([film({ href: 'https://a.test/search?q=film&page=2' })]);
  empty([film({ href: 'ftp://a.test/v/1' })]);
  empty([film({ title: 'Unrelated' })]);
  empty([film({ title: 'Film ' + 'x'.repeat(160) })]);

  const duplicate = film();
  assert.equal(page([duplicate, duplicate]).length, 1, 'the same link is listed once');
});

test('every word of the query must be in the result title', () => {
  assert.equal(page([film({ title: 'A Film' })], 'film festival').length, 0);
  assert.equal(page([film({ title: 'A Film Festival' })], 'film festival').length, 1);
});

test('the thumbnail prefers the loaded address, then the attributes', () => {
  const image = (fields) => ({ alt: 'A Film', currentSrc: '', src: '', dataset: {}, ...fields });
  const imgOf = (fields) => page([film({ img: image(fields) })])[0].img;

  assert.equal(imgOf({ currentSrc: 'https://cdn.test/current.jpg', src: 'https://cdn.test/src.jpg' }), 'https://cdn.test/current.jpg');
  assert.equal(imgOf({ src: 'https://cdn.test/src.jpg', dataset: { src: 'https://cdn.test/data.jpg' } }), 'https://cdn.test/src.jpg');
  assert.equal(imgOf({ dataset: { src: 'https://cdn.test/data.jpg', lazySrc: 'https://cdn.test/lazy.jpg' } }), 'https://cdn.test/data.jpg');
  assert.equal(imgOf({ dataset: { lazySrc: 'https://cdn.test/lazy.jpg' } }), 'https://cdn.test/lazy.jpg');
  assert.equal(imgOf({ src: 'data:image/gif;base64,AAAA' }), '', 'inline images are not used');
});

test('durations of any length and HD badges are read from the card', () => {
  assert.equal(page([film({ cardText: '1:02:03 HD' })])[0].dur, 3723, 'hours are supported');
  assert.equal(page([film({ cardText: 'No duration here' })])[0].dur, 0);
  assert.equal(page([film({ cardText: 'No duration here', cardHd: true })])[0].hd, true, 'an HD badge in the card');
});

test('at most 48 results are kept from one page', () => {
  const links = Array.from({ length: 60 }, (_v, i) => film({ title: 'Film ' + i, href: 'https://a.test/v/' + i }));
  assert.equal(page(links).length, 48);
});

test('the extraction script is valid JavaScript', () => {
  assert.doesNotThrow(() => new Function('return ' + extractScript('a b')));
});
