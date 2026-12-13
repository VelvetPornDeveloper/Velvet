// Multi-site search engine.
// Each site is searched in a hidden, muted, hardened browser window: we open the site,
// find its search box, type the query, submit it and scrape result links from the page.
// Results are reported per site as soon as they arrive, so the UI can update live.

const fs = require('fs');
// The page scripts here are also used without Electron, so a failed load is not fatal
let BrowserWindow = null;
try { ({ BrowserWindow } = require('electron')); } catch { /* not running inside Electron */ }
const { createPool } = require('./worker-pool');

const DEFAULT_CONCURRENCY = 6; // sites searched in parallel (per search, changeable while it runs)
const MAX_CONCURRENCY = 24;   // each one is a hidden browser window; never more than this
const SITE_TIMEOUT = 25000;   // hard limit per site (ms)
const LOAD_TIMEOUT = 12000;   // page load limit (ms)
const MAX_RESULTS = 48;       // results kept per site
const BACKGROUND_SHARE = 0.1; // a result was opened: the search goes on with 10% of its workers
// How many sites to search at once while the user watches a result (never fewer than one)
const backgroundSize = (concurrency) => Math.max(1, Math.round(concurrency * BACKGROUND_SHARE));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// The losing promise may still reject later (e.g. after stop); keep that from becoming unhandled
const withTimeout = (p, ms) => { p.catch(() => {}); return Promise.race([p, sleep(ms).then(() => { throw new Error('timeout'); })]); };

// Runs inside a site page: find a visible search box, type the query and submit it.
// Resolves to true if a search box was found.
const submitSearchScript = (q) => `(async () => {
  const q = ${JSON.stringify(q)};
  const SEL = 'input[type=search], input[name=q], input[name=s], input[name*=search i], input[name*=keyword i],'
    + ' input[name*=query i], input[placeholder*=search i], input[aria-label*=search i], input[id*=search i]';
  const visible = (el) => el && el.getClientRects().length > 0 && !el.disabled;
  const find = () => [...document.querySelectorAll(SEL)].find(visible);
  let input = find();
  if (!input) {
    // Many sites hide the box behind a search icon
    const toggle = [...document.querySelectorAll(
      '[aria-label*=search i], button[class*=search i], [class*=search-icon i], [class*=searchIcon i]'
    )].find(visible);
    if (toggle) { toggle.click(); await new Promise((r) => setTimeout(r, 800)); input = find(); }
  }
  if (!input) return false;
  input.focus();
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  setter.call(input, q); // works with React/Vue controlled inputs
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
  const key = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true };
  ['keydown', 'keypress', 'keyup'].forEach((t) => input.dispatchEvent(new KeyboardEvent(t, key)));
  if (input.form) { try { input.form.requestSubmit(); } catch { try { input.form.submit(); } catch {} } }
  return true;
})()`;

// Runs inside a site page: collect links whose text / title / image alt matches every query word.
const extractScript = (q) => `(() => {
  const words = ${JSON.stringify(q.toLowerCase().split(/\s+/).filter(Boolean))};
  const out = [], seen = new Set();
  const clean = (s) => (s || '').replace(/\\s+/g, ' ').trim();
  for (const a of document.querySelectorAll('a[href]')) {
    const img = a.querySelector('img');
    const text = clean(a.getAttribute('title')) || clean(img && img.alt) || clean(a.innerText);
    const low = text.toLowerCase();
    if (!text || text.length > 160 || !words.every((w) => low.includes(w))) continue;
    const href = a.href;
    if (!/^https?:/.test(href) || seen.has(href) || href.split('#')[0] === location.href.split('#')[0]) continue;
    if (/\\/search\\b|[?&](q|s|query|keyword)=/i.test(href)) continue; // links back to search pages
    seen.add(href);
    let src = img ? (img.currentSrc || img.src || img.dataset.src || img.dataset.lazySrc || '') : '';
    if (!/^https?:/.test(src)) src = '';
    // Duration ("12:34", "1:02:03") and HD badge from the result's card
    const card = a.closest('li, article, [class*=item i], [class*=card i], [class*=thumb i], [class*=video i]') || a;
    const meta = clean(card.innerText).slice(0, 400);
    const dm = meta.match(/(?:^|[^\\d:])((?:\\d{1,2}:)?\\d{1,2}:\\d{2})(?![\\d:])/);
    const dur = dm ? dm[1].split(':').reduce((t, n) => t * 60 + Number(n), 0) : 0;
    const hd = /\\b(HD|FHD|UHD|4K|720p|1080p|1440p|2160p)\\b/.test(meta + ' ' + text)
      || !!card.querySelector('[class*=hd i], [class*=quality i]');
    // Short preview clip the site plays on hover (data-* attribute or a <video> in the card)
    let pv = '';
    for (const el of [a, img, card, ...card.querySelectorAll('[data-preview], [data-mediabook], [data-trailer], [data-video-preview], [data-webm], [data-mp4], video, video source')]) {
      if (!el) continue;
      const d = el.dataset || {};
      const c = d.preview || d.mediabook || d.trailer || d.videoPreview || d.previewUrl || d.webm || d.mp4 || d.thumbVideo
        || (el.tagName === 'VIDEO' || el.tagName === 'SOURCE' ? el.getAttribute('src') || el.getAttribute('data-src') : '');
      if (!c) continue;
      let u = ''; try { u = new URL(c, location.href).href; } catch {}
      if (/^https?:/.test(u) && /\\.(mp4|webm|m4v)(\\?|$)/i.test(u)) { pv = u; break; }
    }
    out.push({ title: text.slice(0, 120), url: href, img: src, dur, hd, pv });
    if (out.length >= ${MAX_RESULTS}) break;
  }
  return out;
})()`;

// Runs inside a results page: the address of the next results page, or null.
// rel=next, a "Next" / "›" / "»" link, the link to the page after the current one, then the
// page number in the address (?page=2, /page/2/) as a last resort.
const nextPageScript = `(() => {
  const visible = (el) => el.getClientRects().length > 0;
  const ok = (h) => h && /^https?:/.test(h) && h.split('#')[0] !== location.href.split('#')[0];
  const rel = document.querySelector('a[rel~=next][href], link[rel~=next][href]');
  if (rel && ok(rel.href)) return rel.href;
  const links = [...document.querySelectorAll('a[href]')].filter(visible);
  const label = (a) => (a.getAttribute('aria-label') || a.getAttribute('title') || a.innerText || '').replace(/\\s+/g, ' ').trim();
  const NEXT = /^(next|next page|next ›|next »|›|»|>|>>|→|sonraki|weiter|nächste|suivant|siguiente|próxima|seguinte|successivo|следующая|далее|下一页|次へ|次のページ)$/i;
  const next = links.find((a) => NEXT.test(label(a)) || /(^|[-_ ])next([-_ ]|$)/i.test(a.className) || /^next/i.test(a.getAttribute('aria-label') || ''));
  if (next && ok(next.href)) return next.href;
  // The page after the current one in the page list
  const cur = document.querySelector('[aria-current=page], .pagination .active, .pagination .current, [class*=pagination i] [class*=active i], [class*=pager i] [class*=active i], [class*=pagination i] [class*=current i]');
  const n = cur ? parseInt((cur.innerText || '').trim(), 10) : 1;
  const after = links.find((a) => label(a) === String((n || 1) + 1));
  if (after && ok(after.href)) return after.href;
  // Page number in the address
  const u = location.href;
  const bump = (m, pre, num) => pre + (Number(num) + 1);
  if (/[?&](page|p|pg|pagenum|page_num)=\\d+/i.test(u)) return u.replace(/([?&](?:page|p|pg|pagenum|page_num)=)(\\d+)/i, bump);
  if (/\\/page\\/\\d+/i.test(u)) return u.replace(/(\\/page\\/)(\\d+)/i, bump);
  return null;
})()`;

// Result order a search can ask for. 'relevance' keeps the site's own order.
const SORTS = ['relevance', 'newest', 'views', 'rating', 'longest'];
// Runs inside a results page: the address of the same results sorted by `sort`, or null.
// A link counts when its text names the order (several languages) or its address carries a known
// sort parameter, and it still searches for the query (so a home page "Newest" link is not used).
const sortScript = (sort, q) => `(() => {
  const sort = ${JSON.stringify(sort)};
  const words = ${JSON.stringify(q.toLowerCase().split(/\s+/).filter(Boolean))};
  const TEXT = {
    newest: '^(newest|latest|most recent|recent|new|date|date added|upload date|newest first|neueste|neu|nouveaut[ée]s|r[ée]cents?|recientes|m[aá]s recientes|novos|recentes|новые|свежие|最新|新着|mới nhất|en yeni)$',
    views: '^(most viewed|most views|views|most popular|popular|popularity|viewed|top viewed|meistgesehen|beliebt|populaires?|plus vus|m[aá]s vistos|populares|mais vistos|популярные|просмотры|人気|再生数|xem nhiều|en çok izlenen)$',
    rating: '^(top rated|best rated|highest rated|rating|rated|best|most liked|top|bestbewertet|mieux not[ée]s|mejor valorados|mais bem avaliados|лучшие|рейтинг|高評価|評価順|đánh giá cao|en iyi)$',
    longest: '^(longest|duration|length|long|longest first|längste|plus longs?|m[aá]s largos|mais longos|длинные|по длительности|長い順|再生時間|dài nhất|en uzun)$',
  };
  const HREF = {
    newest: '[?&](o|order|sort|sort_by|orderby|s|filter)=(mr|new|newest|latest|recent|date|uploaddate|added|post_date|most-recent|mostrecent)\\\\b|/(newest|latest|recent|new|most-recent)(/|$|[?])',
    views: '[?&](o|order|sort|sort_by|orderby|s)=(mv|views|viewed|popular|most-viewed|mostviewed|video_viewed|most_viewed|top-weekly)\\\\b|/(most-viewed|mostviewed|popular|most-popular)(/|$|[?])',
    rating: '[?&](o|order|sort|sort_by|orderby|s)=(tr|rating|rated|top|top-rated|toprated|best|rating_desc|most_favourited|likes)\\\\b|/(top-rated|toprated|best|rated|top)(/|$|[?])',
    longest: '[?&](o|order|sort|sort_by|orderby|s)=(lg|length|duration|longest|long|dur)\\\\b|/(longest|duration|long)(/|$|[?])',
  };
  const text = new RegExp(TEXT[sort], 'i'), href = new RegExp(HREF[sort], 'i');
  const here = location.href.split('#')[0];
  const keepsQuery = (u) => { let d = u; try { d = decodeURIComponent(u).toLowerCase().replace(/[+_-]/g, ' '); } catch {} return words.every((w) => d.includes(w)); };
  const label = (a) => (a.getAttribute('aria-label') || a.getAttribute('title') || a.innerText || '').replace(/\\s+/g, ' ').trim();
  const links = [...document.querySelectorAll('a[href]')].filter((a) => a.href && /^https?:/.test(a.href) && a.href.split('#')[0] !== here);
  const ok = (a) => keepsQuery(a.href) && new URL(a.href).host === location.host;
  const byText = links.find((a) => text.test(label(a)) && ok(a));
  if (byText) return byText.href;
  const byHref = links.find((a) => href.test(a.href) && ok(a));
  if (byHref) return byHref.href;
  // Sort chosen from a drop-down whose options are addresses
  for (const o of document.querySelectorAll('select option[value]')) {
    const v = o.value; if (!v) continue;
    let u; try { u = new URL(v, location.href).href; } catch { continue; }
    if ((text.test(o.textContent.trim()) || href.test(u)) && keepsQuery(u) && new URL(u).host === location.host) return u;
  }
  return null;
})()`;

/**
 * @param {object} opts
 * @param {Array}    opts.sites        site list
 * @param {Set}      opts.ownWindows   app-owned windows (so they are not auto-destroyed)
 * @param {Function} opts.siteAllows   (site, url) => boolean
 * @param {string}   opts.antiPopupScript
 * @param {string}   opts.cacheFile    where learned search URL templates are stored
 */
function createSearchEngine({ sites, ownWindows, siteAllows, antiPopupScript, cacheFile }) {
  let templates = {};
  try { templates = JSON.parse(fs.readFileSync(cacheFile, 'utf8')); } catch { templates = {}; }
  const saveTemplates = () => {
    try { fs.writeFileSync(cacheFile, JSON.stringify(templates, null, 2)); } catch {}
  };

  let currentId = 0;
  let workers = [];

  function makeWorker() {
    const w = new BrowserWindow({
      show: false, width: 1280, height: 800,
      // disableDialogs: a site's alert / confirm box would stall its search
      webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false, disableDialogs: true },
    });
    ownWindows.add(w);
    const wc = w.webContents;
    wc.setAudioMuted(true);
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    // Only let the page navigate within the site being searched
    const guard = (e, url) => { if (!w.site || !siteAllows(w.site, url)) e.preventDefault(); };
    wc.on('will-navigate', guard);
    wc.on('will-redirect', (e, url, _inPlace, isMainFrame) => { if (isMainFrame) guard(e, url); });
    wc.on('dom-ready', () => { try { wc.executeJavaScript(antiPopupScript).catch(() => {}); } catch { /* gone */ } });
    w.on('closed', () => ownWindows.delete(w));
    return w;
  }

  const load = (w, url) => withTimeout(w.webContents.loadURL(url).catch(() => {}), LOAD_TIMEOUT).catch(() => {});
  // async: a destroyed window throws synchronously; turn that into a rejection
  const run = async (w, code) => w.webContents.executeJavaScript(code, true);

  // Learn a reusable search URL like "https://site/search?q={q}" from where the search landed
  function learnTemplate(site, url, q) {
    if (!url || url.replace(/\/$/, '') === site.url.replace(/\/$/, '')) return;
    const forms = [encodeURIComponent(q), q.replace(/ /g, '+'), q.replace(/ /g, '%20'), q.replace(/ /g, '-'), q];
    const hit = forms.find((f) => url.includes(f));
    if (!hit) return;
    templates[site.name] = url.replace(hit, '{q}');
    saveTemplates();
  }

  async function searchSite(w, site, q, alive, sort = 'relevance') {
    w.site = site;
    const tpl = templates[site.name];
    if (tpl) {
      await load(w, tpl.replace('{q}', encodeURIComponent(q)));
    } else {
      await load(w, site.url);
      await sleep(1500); // let SPAs render their header
      if (!alive()) return { items: [], page: null };
      let found = await run(w, submitSearchScript(q)).catch(() => null);
      if (found === null) { await sleep(1500); found = await run(w, submitSearchScript(q)).catch(() => false); }
      if (!found) {
        // Last resort: the most common search URL pattern
        await load(w, new URL('/search?q=' + encodeURIComponent(q), site.url).href);
      }
    }
    let best = await collect(w, q, alive);
    let page = w.webContents.getURL();
    if (best.length && !tpl) learnTemplate(site, page, q); // the unsorted address is the reusable one
    // A sort was asked for: follow the results page's own sort link, if it has one
    let sorted = false;
    if (sort !== 'relevance' && best.length && alive()) {
      const to = await run(w, sortScript(sort, q)).catch(() => null);
      if (to && to !== page && siteAllows(site, to)) {
        await load(w, to);
        const again = await collect(w, q, alive);
        if (again.length) { best = again; page = w.webContents.getURL() || to; sorted = true; }
      }
    }
    // Keep only links that stay on the site's own domains
    return { items: best.filter((it) => siteAllows(site, it.url)), page, sorted };
  }

  // Poll a loaded results page until its result count stops growing
  async function collect(w, q, alive) {
    let best = [];
    for (let i = 0; i < 8 && alive(); i++) {
      await sleep(1000);
      const r = await run(w, extractScript(q)).catch(() => []);
      if (r.length > best.length) best = r;
      else if (best.length && r.length === best.length) break;
    }
    return best;
  }

  // The next results page of one site: { items (not seen before), page } or { items: [], page: null }
  async function morePage(w, site, q, page, seen, alive) {
    w.site = site;
    await load(w, page);
    await sleep(800);
    if (!alive()) return { items: [], page: null };
    const next = await run(w, nextPageScript).catch(() => null);
    if (!next || !siteAllows(site, next) || next === page) return { items: [], page: null };
    await load(w, next);
    const items = (await collect(w, q, alive)).filter((it) => siteAllows(site, it.url) && !seen.has(it.url));
    return { items, page: w.webContents.getURL() || next };
  }

  // Always a finite number of workers, 1..MAX_CONCURRENCY. 0 (the old "every site at once") means the most allowed
  const clampConcurrency = (n) => {
    if (n === 0 || n === Infinity) return MAX_CONCURRENCY;
    return Math.max(1, Math.min(MAX_CONCURRENCY, Math.round(n) || DEFAULT_CONCURRENCY));
  };
  let pool = null;
  let wanted = DEFAULT_CONCURRENCY; // the setting, already clamped to 1..MAX_CONCURRENCY
  let background = false;
  const effectiveSize = () => (background ? backgroundSize(wanted) : wanted);

  function destroyWorkers() {
    for (const w of workers) if (!w.isDestroyed()) w.destroy();
    workers = [];
  }

  /**
   * Start a search. Previous searches are cancelled.
   * @param {string} q
   * @param {number[]} order   site indexes, in search order (favorites first)
   * @param {Function} onResult  ({ id, site, items, status, ms }) – ms: how long that site took
   * @param {Function} onDone    ({ id })
   * @param {number}   [concurrency]
   * @param {Function} [onActive]  ({ id, active }) – how many sites are being searched right now
   */
  function start(q, order, onResult, onDone, concurrency = DEFAULT_CONCURRENCY, onActive = () => {}, sort = 'relevance') {
    if (!SORTS.includes(sort)) sort = 'relevance';
    stop();
    const id = ++currentId;
    const alive = () => id === currentId;
    let active = 0;
    const report = (d) => { active += d; if (alive()) onActive({ id, active }); };
    wanted = clampConcurrency(concurrency);
    background = false;
    pool = createPool({
      items: order,
      size: effectiveSize(),
      make: () => { const w = makeWorker(); workers.push(w); return w; },
      drop: (w) => { workers = workers.filter((x) => x !== w); if (!w.isDestroyed()) w.destroy(); },
      isAlive: alive,
      task: async (w, idx) => {
        let items = [], page = null, sorted = false, status = 'ok';
        const t0 = Date.now();
        report(1);
        try { ({ items, page, sorted } = await withTimeout(searchSite(w, sites[idx], q, alive, sort), SITE_TIMEOUT)); }
        catch { status = 'error'; }
        finally { report(-1); }
        if (alive()) onResult({ id, site: idx, items, page, sorted, status, ms: Date.now() - t0 });
      },
      onDone: () => { pool = null; onDone({ id }); },
    });
    return id;
  }

  // The "sites searched at the same time" setting changed: the running search follows it
  function setConcurrency(n) {
    wanted = clampConcurrency(n);
    if (pool) pool.setSize(effectiveSize());
  }

  // on: the user is watching a result, so the search keeps going slowly in the background;
  // off: the results are on screen again and the search goes back to full speed
  function setBackground(on) {
    if (background === !!on) return;
    background = !!on;
    if (pool) pool.setSize(effectiveSize());
  }

  // ---------- More pages ----------
  // Its own small pool, so it runs beside a search that is still going; a new search or stop()
  // cancels it. requests: [{ site, page, seen: Set of urls already shown }]
  const MORE_CONCURRENCY = 4;
  let moreId = 0;
  let moreWorkers = [];
  function more(q, requests, onResult, onDone = () => {}) {
    const id = ++moreId;
    const searchId = currentId;
    const alive = () => id === moreId && searchId === currentId;
    createPool({
      items: requests,
      // as many at once as the search setting allows (at least MORE_CONCURRENCY)
      size: Math.min(Math.max(MORE_CONCURRENCY, wanted), MAX_CONCURRENCY, requests.length),
      make: () => { const w = makeWorker(); moreWorkers.push(w); return w; },
      drop: (w) => { moreWorkers = moreWorkers.filter((x) => x !== w); if (!w.isDestroyed()) w.destroy(); },
      isAlive: alive,
      task: async (w, r) => {
        let res = { items: [], page: null }, status = 'ok';
        try { res = await withTimeout(morePage(w, sites[r.site], q, r.page, r.seen, alive), SITE_TIMEOUT); }
        catch { status = 'error'; }
        if (alive()) onResult({ site: r.site, items: res.items, page: res.page, status });
      },
      onDone: () => onDone(),
    });
  }
  function stopMore() {
    moreId++;
    for (const w of moreWorkers) if (!w.isDestroyed()) w.destroy();
    moreWorkers = [];
  }

  function stop() {
    currentId++;
    pool = null;
    destroyWorkers();
    stopMore();
  }

  return { start, stop, setConcurrency, setBackground, more };
}

module.exports = { createSearchEngine, SORTS, sortScript, nextPageScript, extractScript, backgroundSize };
