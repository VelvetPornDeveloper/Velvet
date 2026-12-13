// Velvet's own line icons (24×24, drawn with the current text colour). Loaded first on every page.
//   <span data-icon="search"></span>  → filled in by applyIcons()
//   el.append(icon('star'))           → an <svg class="icon icon-star">
// Each icon is a list of SVG elements: [tag, { attributes }]. *Filled variants use fill instead
// of a stroke.

const SVG_NS = 'http://www.w3.org/2000/svg';
const P = (d) => ['path', { d }];
const C = (cx, cy, r) => ['circle', { cx, cy, r }];

const ICONS = {
  back: [P('M19 12H5'), P('M12 19l-7-7 7-7')],
  forward: [P('M5 12h14'), P('M12 5l7 7-7 7')],
  up: [P('M12 19V5'), P('M5 12l7-7 7 7')],
  down: [P('M12 5v14'), P('M19 12l-7 7-7-7')],
  reload: [P('M20 11a8 8 0 1 0-2.3 5.7'), P('M20 4v7h-7')],
  refresh: [P('M4 12a8 8 0 0 1 13.7-5.7L20 8'), P('M20 3v5h-5'), P('M20 12a8 8 0 0 1-13.7 5.7L4 16'), P('M4 21v-5h5')],
  undo: [P('M9 14L4 9l5-5'), P('M4 9h10.5a5.5 5.5 0 0 1 0 11H11')],
  clean: [P('M14.5 3.5l6 6'), P('M17.5 6.5L11 13'), P('M11 13l-6.5 1.5L3 21l6.5-1.5L11 13z'), P('M5 4v2M4 5h2'), P('M20 15v2M19 16h2')],
  home: [P('M3 11l9-7 9 7'), P('M5 10v10h5v-6h4v6h5V10')],
  search: [C(11, 11, 7), P('M20 20l-4-4')],
  library: [P('M4 4h4v16H4z'), P('M10 4h4v16h-4z'), P('M16.5 4.6l3.8-1 3.7 14.5-3.8 1z')],
  bookmark: [P('M6 3h12v18l-6-4.5L6 21z')],
  bookmarkFilled: [P('M6 3h12v18l-6-4.5L6 21z')],
  pip: [['rect', { x: 2.5, y: 4.5, width: 19, height: 15, rx: 2 }], ['rect', { x: 12, y: 12, width: 7, height: 5, rx: 1 }]],
  mini: [['rect', { x: 3, y: 4, width: 18, height: 16, rx: 2 }], P('M13 13h5v4h-5z'), P('M7 8l3 3'), P('M7 11V8h3')],
  miniExit: [P('M15 3h6v6'), P('M9 21H3v-6'), P('M21 3l-7 7'), P('M3 21l7-7')],
  moon: [P('M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z')],
  sun: [C(12, 12, 4), P('M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4')],
  star: [P('M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9z')],
  starFilled: [P('M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9z')],
  settings: [C(12, 12, 3), P('M19.4 13.5a7.6 7.6 0 0 0 0-3l2-1.6-2-3.4-2.4 1a7.5 7.5 0 0 0-2.6-1.5L14 2.5h-4l-.4 2.5A7.5 7.5 0 0 0 7 6.5l-2.4-1-2 3.4 2 1.6a7.6 7.6 0 0 0 0 3l-2 1.6 2 3.4 2.4-1a7.5 7.5 0 0 0 2.6 1.5l.4 2.5h4l.4-2.5a7.5 7.5 0 0 0 2.6-1.5l2.4 1 2-3.4z')],
  sliders: [P('M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0'), C(16, 6, 2), C(10, 12, 2), C(18, 18, 2)],
  prev: [P('M19 5v14L9 12z'), P('M5 5v14')],
  next: [P('M5 5v14l10-7z'), P('M19 5v14')],
  results: [P('M9 15L4 10l5-5'), P('M4 10h11a5 5 0 0 1 5 5v4')],
  play: [P('M7 4.5v15L19.5 12z')],
  playCircle: [C(12, 12, 9.5), P('M10 8.5v7l5.5-3.5z')],
  history: [P('M3.5 12a8.5 8.5 0 1 0 2.5-6'), P('M3 4v4h4'), P('M12 8v4l3 2')],
  clock: [C(12, 12, 9), P('M12 7v5l3 2')],
  stats: [P('M4 20V10'), P('M10 20V4'), P('M16 20v-7'), P('M21 20H3')],
  plus: [P('M12 5v14M5 12h14')],
  import: [P('M12 3v12'), P('M7 10l5 5 5-5'), P('M4 17v3h16v-3')],
  lock: [['rect', { x: 4.5, y: 10.5, width: 15, height: 10, rx: 2 }], P('M8 10.5V7a4 4 0 0 1 8 0v3.5')],
  globe: [C(12, 12, 9), P('M3 12h18'), P('M12 3a14 14 0 0 1 0 18a14 14 0 0 1 0-18z')],
  bolt: [P('M13 2L4 14h7l-1 8 9-12h-7z')],
  user: [C(12, 8, 4), P('M4 21a8 8 0 0 1 16 0')],
  close: [P('M6 6l12 12M18 6L6 18')],
  check: [P('M4.5 12.5l5 5L20 7')],
  coffee: [P('M4 9h12v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z'), P('M16 10h1.5a2.5 2.5 0 0 1 0 5H16'), P('M8 2.5c-.8 1 .8 2 0 3M12 2.5c-.8 1 .8 2 0 3')],
  shield: [P('M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z')],
  palette: [P('M12 3a9 9 0 0 0 0 18c1.2 0 1.8-.8 1.8-1.7 0-1.2-1-1.6-1-2.6 0-1 .8-1.7 1.8-1.7H17a4 4 0 0 0 4-4C21 6.6 17 3 12 3z'), C(7.5, 11, 1), C(10, 7, 1), C(15, 7, 1)],
  cloud: [P('M7 19a5 5 0 0 1-.6-10A6.5 6.5 0 0 1 19 10a4.5 4.5 0 0 1-.5 9z')],
  info: [C(12, 12, 9), P('M12 11v6'), P('M12 7.5v.01')],
  warning: [P('M12 3.5L2.5 20h19z'), P('M12 10v4.5'), P('M12 17.5v.01')],
  moved: [P('M14 5l6 6-6 6'), P('M20 11H9a5 5 0 0 0-5 5v3')],
  hourglass: [P('M6 3h12M6 21h12'), P('M7 3c0 5 10 5 10 9s-10 4-10 9'), P('M17 3c0 5-10 5-10 9s10 4 10 9')],
  layers: [P('M12 3l9 5-9 5-9-5z'), P('M3 13l9 5 9-5')],
  download: [P('M12 3v12'), P('M7 10l5 5 5-5'), P('M4 21h16')],
  update: [P('M12 21V9'), P('M7 14l5-5 5 5'), P('M4 3h16')],
  sites: [['rect', { x: 3, y: 3, width: 7, height: 7, rx: 1.5 }], ['rect', { x: 14, y: 3, width: 7, height: 7, rx: 1.5 }], ['rect', { x: 3, y: 14, width: 7, height: 7, rx: 1.5 }], ['rect', { x: 14, y: 14, width: 7, height: 7, rx: 1.5 }]],
  chevronLeft: [P('M15 5l-7 7 7 7')],
  chevronRight: [P('M9 5l7 7-7 7')],
  stop: [['rect', { x: 6, y: 6, width: 12, height: 12, rx: 1.5 }]],
  dot: [C(12, 12, 4)],
  ring: [C(12, 12, 4)],
};
const FILLED = new Set(['bookmarkFilled', 'starFilled', 'dot']);

// An <svg> for one icon; unknown names give an empty icon (never throws)
function icon(name, cls = '') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.setAttribute('class', ('icon icon-' + name + (cls ? ' ' + cls : '')).trim());
  const filled = FILLED.has(name);
  svg.setAttribute('fill', filled ? 'currentColor' : 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', filled ? '1.5' : '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  for (const [tag, attrs] of ICONS[name] || []) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    svg.appendChild(el);
  }
  return svg;
}

// Put an icon first in el, replacing the icon it had (text after it stays)
function setIcon(el, name, cls) {
  if (!el) return;
  const old = el.querySelector(':scope > svg.icon');
  if (old) old.remove();
  el.prepend(icon(name, cls));
}

// An element's content: icon, then text (replaces both)
function setIconText(el, name, text) {
  if (!el) return;
  el.textContent = '';
  el.append(icon(name));
  if (text) el.append(document.createTextNode(' ' + text));
}

// Every [data-icon] element on the page gets its icon (once)
function applyIcons(root = document) {
  for (const el of root.querySelectorAll('[data-icon]')) {
    if (el.querySelector(':scope > svg.icon')) continue;
    el.prepend(icon(el.dataset.icon));
  }
}
applyIcons();
