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
function film({ title = 'A Film', href = 'https://a.test/v/1', previewEls = [], img = null } = {}) {
  const card = { innerText: '12:34 HD', querySelector: () => null, querySelectorAll: () => previewEls };
  const link = {
    href, innerText: title, dataset: {}, tagName: 'A',
    getAttribute: (n) => (n === 'title' ? title : null),
    querySelector: (sel) => (sel === 'img' ? img : null),
    closest: () => card,
  };
  return link;
}

const page = (links) => vm.runInNewContext(extractScript('film'), {
  document: { querySelectorAll: (sel) => (sel === 'a[href]' ? links : []) },
  location: { href: 'https://a.test/search?q=film' },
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
    webm: '/media/w.webm',
    mp4: '/media/x.mp4',
  };
  for (const [key, url] of Object.entries(cases)) {
    const element = el({ dataset: { [key]: url } });
    const got = page([film({ previewEls: [element] })])[0].pv;
    assert.equal(got, url.startsWith('/') ? 'https://a.test' + url : url, key);
  }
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

test('the extraction script is valid JavaScript', () => {
  assert.doesNotThrow(() => new Function('return ' + extractScript('a b')));
});
