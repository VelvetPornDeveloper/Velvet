// Switches the site's player to its highest quality once per page.
const { settings } = require('../settings');
const { t } = require('../i18n');
const { inFrames } = require('../services/video');
const { bestQualityScript } = require('../services/best-quality');

const POLL_MS = 2000;

function registerBestQuality({ ui }) {
  let busy = false;
  setInterval(async () => {
    if (busy || settings.bestQuality === false || ui.activePanel) return;
    busy = true;
    try {
      const hit = await inFrames(ui.wc, bestQualityScript, (r) => !!r);
      if (hit) ui.toToolbar('toast', t('qualitySet').replace('{q}', hit.result));
    } catch { /* frame gone */ } finally { busy = false; }
  }, POLL_MS);
}

module.exports = { registerBestQuality };
