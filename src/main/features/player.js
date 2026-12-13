// Picture-in-picture, the mini player and keyboard controls for the video on any site.
const { ipcMain } = require('electron');
const { t } = require('../i18n');
const { togglePip, controlVideo } = require('../services/video');
const analytics = require('../analytics');
const bus = require('../bus');

const fmt = (sec) => {
  sec = Math.max(0, Math.round(sec));
  const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = String(sec % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
};

// Ctrl + key while the site view has focus (Ctrl+Shift+arrows stay playlist shortcuts)
const KEYS = {
  ArrowRight: ['seek', 10],
  ArrowLeft: ['seek', -10],
  ArrowUp: ['volume', 0.1],
  ArrowDown: ['volume', -0.1],
  ']': ['rate', 0.25],
  '[': ['rate', -0.25],
  '\\': ['rateReset', 0],
  ' ': ['toggle', 0],
};

// Short on-screen message for the result of a control
function osd(action, r, value) {
  switch (action) {
    case 'seek': return `${value > 0 ? '⏩' : '⏪'} ${fmt(r.t)} / ${fmt(r.d)}`;
    case 'volume': return `🔊 ${Math.round(r.volume * 100)}%`;
    case 'rate': case 'rateReset': return `⏱ ${r.rate}×`;
    default: return r.paused ? '⏸' : '▶';
  }
}

function registerPlayer({ ui }) {
  // Switching to another screen (search, library) pauses the video; PiP and the mini player
  // do not, as they are meant for watching on
  // (running a search opens the search screen, so it pauses too)
  bus.on('site-hidden', () => { controlVideo(ui.wc, 'pause').catch(() => {}); });

  // Native picture-in-picture; falls back to the mini player when the page refuses
  const pip = async () => {
    const r = await togglePip(ui.wc);
    analytics.track('pip', { result: r });
    if (r === 'none') ui.toToolbar('toast', t('noVideo'));
    else if (r === 'fail') ui.toggleMini();
  };
  ipcMain.on('pip', pip);
  ipcMain.on('mini', () => { analytics.track('mini_player'); ui.toggleMini(); });

  let lastTracked = 0;
  ui.wc.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown' || !input.control || input.shift || input.alt || input.meta) return;
    const key = KEYS[input.key];
    if (!key) return;
    e.preventDefault();
    const [action, value] = key;
    controlVideo(ui.wc, action, value).then((r) => {
      ui.toToolbar('toast', r ? { text: osd(action, r, value), ms: 1500 } : t('noVideo'));
      if (r && Date.now() - lastTracked > 60000) { lastTracked = Date.now(); analytics.track('player_keys'); }
    });
  });

  return { pip, toggleMini: ui.toggleMini };
}

module.exports = { registerPlayer };
