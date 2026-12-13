// Keyboard and headset media keys (play / pause, next, previous: playlist step or ±10 s) control the video on the
// site, also while Velvet is in the background. The keys are taken only while the page
// has a video, so other players keep them the rest of the time.
const { globalShortcut, app } = require('electron');
const { t } = require('../i18n');
const analytics = require('../analytics');
const { findVideo, controlVideo } = require('../services/video');

const POLL_MS = 3000;
const KEYS = ['MediaPlayPause', 'MediaNextTrack', 'MediaPreviousTrack', 'MediaStop'];

function registerMediaKeys({ ui, library }) {
  const toast = (text) => ui.toToolbar('toast', { text, ms: 1500 });
  const control = async (action, value) => {
    const r = await controlVideo(ui.wc, action, value);
    if (!r) { toast(t('noVideo')); return; }
    toast(action === 'seek' ? '⏪ ' + Math.round(r.t) + ' s' : r.paused ? '⏸' : '▶');
  };
  const inPlaylist = () => !!library.activePlaylistState();
  const handlers = {
    MediaPlayPause: () => control('toggle', 0),
    MediaStop: () => control('pause', 0),
    MediaNextTrack: () => (inPlaylist() ? library.playlistStep(1) : control('seek', 10)),
    MediaPreviousTrack: () => (inPlaylist() ? library.playlistStep(-1) : control('seek', -10)),
  };

  let taken = false, lastTracked = 0;
  const take = (on) => {
    if (on === taken) return;
    taken = on;
    for (const key of KEYS) {
      try {
        if (!on) { globalShortcut.unregister(key); continue; }
        globalShortcut.register(key, () => {
          handlers[key]();
          if (Date.now() - lastTracked > 60000) { lastTracked = Date.now(); analytics.track('media_keys'); }
        });
      } catch { /* key not available on this system */ }
    }
  };

  let busy = false;
  setInterval(async () => {
    if (busy || ui.wc.isDestroyed()) return;
    busy = true;
    try { take(!!(await findVideo(ui.wc))); } finally { busy = false; }
  }, POLL_MS);
  app.on('will-quit', () => take(false));
  return { handlers };
}

module.exports = { registerMediaKeys };
