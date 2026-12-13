// Autoplay, the same volume on every video, and the next playlist item when a video ends.
const settingsStore = require('../settings');
const { settings } = settingsStore;
const { inFrames } = require('../services/video');
const { playbackScript } = require('../services/playback');
const bus = require('../bus');

const POLL_MS = 1000;

function registerPlayback({ ui }) {
  let busy = false;
  setInterval(async () => {
    if (busy || ui.activePanel) return; // a screen over the site: the video is paused on purpose
    busy = true;
    try {
      const opts = {
        autoplay: settings.autoPlay !== false,
        volume: settings.keepVolume !== false && typeof settings.videoVolume === 'number' ? settings.videoVolume : null,
      };
      const hit = await inFrames(ui.wc, playbackScript(opts), (r) => !!r, true);
      if (!hit) return;
      const r = hit.result;
      if (typeof r.userVolume === 'number' && settings.keepVolume !== false && r.userVolume !== settings.videoVolume) {
        settings.videoVolume = Math.max(0, Math.min(1, r.userVolume));
        settingsStore.saveSoon();
      }
      if (r.ended) bus.emit('video-ended');
    } catch { /* frame gone */ } finally { busy = false; }
  }, POLL_MS);
}

module.exports = { registerPlayback };
