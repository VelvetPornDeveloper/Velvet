// Presses the player's "Skip ad" button as soon as it can be pressed.
const { settings } = require('../settings');
const { t } = require('../i18n');
const { inFrames } = require('../services/video');
const { adSkipScript } = require('../services/ad-skip');

const POLL_MS = 1000;

function registerAdSkip({ ui, nav }) {
  let busy = false;
  setInterval(async () => {
    if (busy || settings.autoSkipAds === false || ui.activePanel) return;
    busy = true;
    try {
      const hit = await inFrames(ui.wc, adSkipScript, (r) => !!r, true);
      if (!hit) return;
      ui.toToolbar('toast', '⏭ ' + t('adSkipped'));
    } finally { busy = false; }
  }, POLL_MS);
}

module.exports = { registerAdSkip };
