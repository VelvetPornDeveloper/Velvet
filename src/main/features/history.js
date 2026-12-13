// Watch history and "continue where you left off".
// Every video page is recorded; every 5 s the main video's position is saved,
// and when a page is reopened the video is moved back to the saved position.
const { app } = require('electron');
const bus = require('../bus');
const { t } = require('../i18n');
const { settings } = require('../settings');

const POLL_MS = 5000;
const MAX_STEP_SEC = 15; // more than this between polls = a seek, not watching
const RESUME_WINDOW_MS = 3 * 60000; // keep retrying the seek for this long
const MIN_RESUME_SEC = 30;
const COUNT_VIEW_SEC = 120; // real playback needed before a page counts as one view
const analytics = require('../analytics');

const { videoScript, findVideo: findVideoIn } = require('../services/video');

const fmtTime = (sec) => {
  sec = Math.max(0, Math.round(sec));
  const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = String(sec % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
};

function registerHistory({ ui, nav, historyStore: history, statsStore: stats }) {
  const { wc } = ui;

  const findVideo = () => findVideoIn(wc);

  let pageKey = null;       // history URL of the page being watched
  let sample = null;        // { key, t } last playback position, for watch-time statistics
  const finishedKeys = new Set(); // pages already counted as finished
  const viewed = new Map();       // page -> seconds played, until it is counted as a view
  const countedKeys = new Set();  // pages already sent as a view in this run
  let pendingResume = null; // { url, pos, until, toasted }

  // Video pages only: not the site's home page or its search pages
  const isContentPage = (url) => nav.isAllowedUrl(url)
    && url.replace(/\/$/, '') !== nav.current.url.replace(/\/$/, '')
    && !/\/search\b|[?&](q|s|query|keyword)=/i.test(url);

  const recordVisit = (url) => {
    if (!settings.saveHistory || settings.privateMode || !isContentPage(url)) { pageKey = null; pendingResume = null; return; }
    if (url === pageKey) return;
    pageKey = url;
    const prev = history.get(url);
    pendingResume = prev && prev.position > MIN_RESUME_SEC
      ? { url, pos: prev.position, until: Date.now() + RESUME_WINDOW_MS } : null;
    history.touch({ url, title: wc.getTitle(), site: nav.current.name });
    bus.emit('library');
  };
  wc.on('did-navigate', (_e, url) => recordVisit(url));
  wc.on('did-navigate-in-page', (_e, url, isMainFrame) => { if (isMainFrame) recordVisit(url); });
  wc.on('page-title-updated', (_e, title) => { if (pageKey) history.update(pageKey, { title }); });
  wc.on('did-stop-loading', async () => {
    if (!pageKey) return;
    const img = await wc.executeJavaScript(
      "(document.querySelector('meta[property=\"og:image\"]') || {}).content || ''", true).catch(() => '');
    history.update(pageKey, { title: wc.getTitle(), img });
  });

  // Turning history off stops tracking the current page
  bus.on('setting', (key) => { if ((key === 'saveHistory' || key === 'privateMode') && (!settings.saveHistory || settings.privateMode)) { pageKey = null; pendingResume = null; } });

  // Anonymous view count per site: once per page per run, after real playback. Only the site's
  // name is sent (as the GA page title); the address and the page title never are
  const countView = (key, played) => {
    viewed.set(key, played);
    if (played < COUNT_VIEW_SEC) return;
    countedKeys.add(key);
    viewed.delete(key);
    const site = nav.current.name;
    analytics.trackUnlinked('page_view', { page_title: site, page_location: 'app://velvet/watch', site });
  };

  // Resume to the saved position if needed, otherwise save the current position
  let polling = false;
  setInterval(async () => {
    if (polling || !pageKey || !settings.saveHistory || settings.privateMode || ui.activePanel) return;
    polling = true;
    try {
      const key = pageKey;
      const v = await findVideo();
      if (!v || key !== pageKey) return;
      const r = pendingResume;
      if (r && r.url === key) {
        if (Date.now() > r.until) pendingResume = null;
        else if (v.t < r.pos - 10) {
          // Not there yet: seek (players may reset on first play, so retry until confirmed)
          try { await v.frame.executeJavaScript(videoScript(r.pos)); } catch { /* frame gone */ }
          if (!r.toasted) { r.toasted = true; ui.toToolbar('toast', t('resumeAt').replace('{t}', fmtTime(r.pos))); }
          return; // don't overwrite the saved position meanwhile
        } else pendingResume = null; // reached the saved position
      }
      history.setProgress(key, v.t, v.d);
      // Statistics: count real playback between two polls (capped, so seeking does not count)
      if (!v.paused && sample && sample.key === key) {
        const delta = v.t - sample.t;
        if (delta > 0 && delta <= MAX_STEP_SEC) {
          stats.addTime(nav.current.name, delta);
          if (!countedKeys.has(key)) countView(key, (viewed.get(key) || 0) + delta);
        }
      }
      sample = { key, t: v.t };
      if (v.d - v.t < 60 && !finishedKeys.has(key)) {
        finishedKeys.add(key);
        stats.addFinished();
      }
    } finally { polling = false; }
  }, POLL_MS);

  app.on('before-quit', () => { history.flush(); stats.flush(); });
}

module.exports = { registerHistory };
