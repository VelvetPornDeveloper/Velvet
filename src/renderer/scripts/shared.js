// Helpers shared by every renderer page, loaded before the page's own script.
// Also loaded with require() by the main process and the unit tests: title-key, quality and
// fuzzy add their functions to module.exports there, and to the page's globals in a browser.

// ==================== util.js ====================
// Small helpers shared by every renderer page (loaded before the page script).

// Shortcut for document.getElementById
const $ = (id) => document.getElementById(id);

// Seconds -> "m:ss" or "h:mm:ss"
const fmtTime = (sec) => {
  sec = Math.max(0, Math.round(sec));
  const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = String(sec % 60).padStart(2, '0');
  return h ? h + ':' + String(m).padStart(2, '0') + ':' + s : m + ':' + s;
};

// Apply language code and text direction (ltr / rtl) to the document
// (the same payload also carries the resolved theme: 'dark' or 'light')
const setDocumentLanguage = (p) => {
  document.documentElement.lang = p.lang;
  document.documentElement.dir = p.dir;
  document.documentElement.dataset.theme = p.theme || 'dark';
};

// Translate the page: language and direction, the window title (a strings key), every
// [data-t] element's text and every [data-t-placeholder] input's placeholder
const translatePage = (p, titleKey) => {
  setDocumentLanguage(p);
  if (titleKey) document.title = p.strings[titleKey];
  document.querySelectorAll('[data-t]').forEach((el) => { el.textContent = p.strings[el.dataset.t]; });
  document.querySelectorAll('[data-t-placeholder]').forEach((el) => { el.placeholder = p.strings[el.dataset.tPlaceholder] || ''; });
};

// Fill "{name}" placeholders of a translated string
const fill = (s, vars) => (s || '').replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));

// Dialog windows: the Close button and Esc close the window
const wireDialogClose = () => {
  $('close').addEventListener('click', () => api.closeWindow());
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') api.closeWindow(); });
};

// History entries that were started but not finished, most recent first
const inProgress = (history) => (history || []).filter((it) => it.position > 0 && it.duration > 0);

// Film card (cover, title, optional sub line and resume bar) used by search and library
function makeCard({ title, img, sub, position, duration, tip, onClick }) {
  const b = document.createElement('button');
  b.className = 'result';
  b.title = tip || title;
  const thumb = document.createElement('div');
  thumb.className = 'thumb';
  if (img) {
    const im = document.createElement('img');
    im.src = img; im.loading = 'lazy'; im.referrerPolicy = 'no-referrer'; im.alt = '';
    im.addEventListener('error', () => im.remove());
    thumb.appendChild(im);
  }
  if (position > 0 && duration > 0) {
    const bar = document.createElement('div'); bar.className = 'progress-bar';
    const fill = document.createElement('div'); fill.style.width = Math.min(100, 100 * position / duration) + '%';
    bar.appendChild(fill); thumb.appendChild(bar);
  }
  const t = document.createElement('span'); t.className = 'result-title'; t.textContent = title;
  b.append(thumb, t);
  if (sub) { const s = document.createElement('span'); s.className = 'result-site'; s.textContent = sub; b.appendChild(s); }
  if (onClick) b.addEventListener('click', onClick);
  return b;
}

// ==================== title-key.js ====================
// Same film on different sites: compare titles without case, accents, years, punctuation and
// filler words ("watch", "online", "HD"...). Used by the search page; also loaded by unit tests.
(function (root) {
  const FILLER = /\b(watch|online|free|full|movie|film|hd|hdrip|bluray|webrip|1080p|720p|480p|4k|stream(ing)?|subbed|dubbed|eng(lish)? sub)\b/g;
  const titleKey = (t) => String(t).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/\(?\b(19|20)\d\d\b\)?/g, ' ').replace(FILLER, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  // Release year written in a title ("Dune (2021)", "Dune 2021"), or 0
  const yearOf = (t) => {
    const m = String(t).match(/(?:^|[^\d])((?:19|20)\d\d)(?:[^\d]|$)/);
    return m ? Number(m[1]) : 0;
  };
  // How well a site result matches a film:
  //   3 same title, same year (± 1, release dates differ between countries) or no year known
  //   2 same title, another year (remake / other version: "Dune (1984)")
  //   1 title starts with the film's title (sequel / part: "Dune Part Two"); film title ≥ 3 chars
  //   0 no match
  const filmMatch = (resultTitle, film) => {
    const k = titleKey(resultTitle);
    if (!k) return 0;
    const keys = [film.title, film.original].filter(Boolean).map(titleKey).filter(Boolean);
    if (keys.includes(k)) {
      const a = yearOf(resultTitle), b = Number(film.year) || 0;
      return !a || !b || Math.abs(a - b) <= 1 ? 3 : 2;
    }
    return keys.some((f) => f.length >= 3 && k.startsWith(f + ' ')) ? 1 : 0;
  };
  const matchesFilm = (resultTitle, film) => filmMatch(resultTitle, film) > 0;
  // Duration filter buckets (seconds; 0 = unknown, always shown)
  const durationOk = (sec, bucket) => {
    if (!sec || !bucket || bucket === 'any') return true;
    if (bucket === 'short') return sec < 600;
    if (bucket === 'mid') return sec >= 600 && sec <= 1800;
    if (bucket === 'long') return sec > 1800;
    return true;
  };
  const api = { titleKey, yearOf, filmMatch, matchesFilm, durationOk };
  if (typeof module !== 'undefined' && module.exports) Object.assign(module.exports, api);
  else Object.assign(root, api);
})(this);

// ==================== quality.js ====================
// Video quality written in a result title: "Dune (2021) 1080p", "… HDCAM", "… 4K".
// rank: higher is better; CAM / telesync copies rank lowest. Also loaded by unit tests.
(function (root) {
  const RULES = [
    [/\b(2160p|4k|uhd)\b/i, '4K', 5],
    [/\b(1080p|fhd|full\s*hd)\b/i, '1080p', 4],
    [/\b(720p)\b/i, '720p', 3],
    [/\b(hd(?!cam|ts|tc|rip)|hdrip|web-?dl|webrip|bluray|blu-ray|brrip)\b/i, 'HD', 3],
    [/\b(480p|360p|sd|dvdrip|dvdscr)\b/i, 'SD', 2],
    [/\b(cam|camrip|hdcam|ts|hdts|telesync|tc|telecine)\b/i, 'CAM', 0],
  ];
  function qualityOf(title) {
    const t = String(title || '');
    // CAM wins over "HD" in titles like "HDCAM" / "HD TS"
    if (/\b(cam|camrip|hdcam|hdts|telesync|telecine)\b/i.test(t)) return { label: 'CAM', rank: 0 };
    for (const [re, label, rank] of RULES) if (re.test(t)) return { label, rank };
    return null;
  }
  if (typeof module !== 'undefined' && module.exports) Object.assign(module.exports, { qualityOf });
  else root.qualityOf = qualityOf;
})(this);

// ==================== fuzzy.js ====================
// Fuzzy matching for the command palette: every query character must appear in order.
// Matches at word starts and consecutive runs score higher. Also loaded by unit tests.
(function (root) {
  const fold = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');

  // Score of text for query; -1 = no match. Returns { score, hits } (hit indexes for highlighting).
  function fuzzyMatch(query, text) {
    const q = fold(query).replace(/\s+/g, '');
    const t = fold(text);
    if (!q) return { score: 0, hits: [] };
    const hits = [];
    let score = 0, ti = 0, prev = -2;
    for (const ch of q) {
      const i = t.indexOf(ch, ti);
      if (i < 0) return { score: -1, hits: [] };
      const wordStart = i === 0 || /[\s\-_.:/(]/.test(t[i - 1]);
      score += 1 + (wordStart ? 8 : 0) + (i === prev + 1 ? 5 : 0);
      hits.push(i);
      prev = i; ti = i + 1;
    }
    // Prefer shorter texts and earlier first hits
    score -= Math.min(10, t.length / 10) + hits[0] * 0.5;
    if (t.startsWith(q)) score += 15;
    return { score, hits };
  }

  // Filter and sort items { label, sub?, rank? } by query
  function fuzzyFilter(query, items, limit = 50) {
    if (!String(query).trim()) return items.slice(0, limit).map((item) => ({ item, hits: [] }));
    const out = [];
    for (const item of items) {
      const m = fuzzyMatch(query, item.label);
      const ms = item.sub ? fuzzyMatch(query, item.sub) : { score: -1 };
      const best = Math.max(m.score, ms.score - 10);
      if (best >= 0) out.push({ item, hits: m.score >= 0 ? m.hits : [], score: best + (item.rank || 0) });
    }
    return out.sort((a, b) => b.score - a.score).slice(0, limit);
  }

  if (typeof module !== 'undefined' && module.exports) Object.assign(module.exports, { fuzzyMatch, fuzzyFilter });
  else Object.assign(root, { fuzzyMatch, fuzzyFilter });
})(this);
