// Answers the site's cookie banner with "essential cookies only" (or "reject all") by itself.
const { t } = require('../i18n');
const { inFrames } = require('../services/video');
const { cookieScript } = require('../services/cookie-consent');

const POLL_MS = 2000;

function registerCookieConsent({ ui }) {
  let busy = false;
  setInterval(async () => {
    if (busy || ui.activePanel) return;
    busy = true;
    try {
      const hit = await inFrames(ui.wc, cookieScript, (r) => !!r, true);
      if (hit) ui.toToolbar('toast', '🍪 ' + t('cookiesEssential'));
    } finally { busy = false; }
  }, POLL_MS);
}

module.exports = { registerCookieConsent };
