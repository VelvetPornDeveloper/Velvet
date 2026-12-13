// Closes the site's own pop-up windows ("Welcome", "Join our Discord"…) that open by themselves.
const { settings } = require('../settings');
const { t } = require('../i18n');
const analytics = require('../analytics');
const { inFrames } = require('../services/video');
const { closePopupScript, popupScript } = require('../services/popup-close');

const forceScript = popupScript(true);

const POLL_MS = 1500;

function registerPopupClose({ ui, nav }) {
  let busy = false;
  setInterval(async () => {
    if (busy || settings.autoClosePopups === false || ui.activePanel) return;
    busy = true;
    try {
      // userGesture: some dialogs ignore clicks that are not from the user
      const hit = await inFrames(ui.wc, closePopupScript, (r) => !!r, true);
      if (!hit) return;
      ui.toToolbar('toast', '✕ ' + t('popupClosed'));
      analytics.track('popup_close', { site: nav.current.name });
    } finally { busy = false; }
  }, POLL_MS);

  // Ctrl+Shift+X: close the pop-up in front now, even one the automatic check leaves alone
  const closeNow = async () => {
    const hit = await inFrames(ui.wc, forceScript, (r) => !!r, true);
    ui.toToolbar('toast', hit ? '✕ ' + t('popupClosed') : t('noPopup'));
    if (hit) analytics.track('popup_close', { site: nav.current.name, by: 'hand' });
  };
  return { closeNow };
}

module.exports = { registerPopupClose };
