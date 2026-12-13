// Confirms the site's "I am 18 or older" age check by itself.
const { t } = require('../i18n');
const { inFrames } = require('../services/video');
const { ageGateScript } = require('../services/age-gate');

const POLL_MS = 1500;

function registerAgeGate({ ui }) {
  let busy = false;
  setInterval(async () => {
    if (busy || ui.activePanel) return;
    busy = true;
    try {
      const hit = await inFrames(ui.wc, ageGateScript, (r) => !!r, true);
      if (hit) ui.toToolbar('toast', '🔞 ' + t('ageConfirmed'));
    } finally { busy = false; }
  }, POLL_MS);
}

module.exports = { registerAgeGate };
