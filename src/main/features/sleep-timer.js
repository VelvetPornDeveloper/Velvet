// Sleep timer: pause the video (or quit the app) after a set time or when the video ends.
// While it is set to "end of this video", and right after it fires, a playlist does not go on
// to the next video.
const { app, ipcMain, Menu, Notification } = require('electron');
const { t } = require('../i18n');
const { settings } = require('../settings');
const analytics = require('../analytics');
const { createSleepTimer } = require('../services/sleep-timer');
const { findVideo, controlVideo } = require('../services/video');

const CHOICES = [15, 30, 45, 60, 90, 120];
const POLL_MS = 2000;
const QUIET_AFTER_FIRE_MS = 5 * 60000; // no next playlist video for a while after firing

function registerSleepTimer({ ui }) {
  let firedAt = 0;

  const notify = (body) => {
    if (Notification.isSupported()) new Notification({ title: t('sleepTimer'), body, silent: true }).show();
  };

  const timer = createSleepTimer({
    onChange: (st) => ui.toToolbar('sleep-state', st),
    onWarn: () => {
      notify(t('sleepWarn'));
      ui.toToolbar('toast', '🌙 ' + t('sleepWarn'));
    },
    onFire: async () => {
      firedAt = Date.now();
      analytics.track('sleep_timer_fired', { action: settings.sleepAction });
      if (settings.sleepAction === 'quit') { app.quit(); return; }
      await controlVideo(ui.wc, 'pause');
      if (ui.win.isFullScreen()) ui.win.setFullScreen(false);
      ui.toToolbar('toast', '🌙 ' + t('sleepDone'));
      notify(t('sleepDone'));
    },
  });

  // "End of this video" mode: watch the main video
  let busy = false;
  setInterval(async () => {
    if (busy || timer.status().mode !== 'end') return;
    busy = true;
    try {
      const v = await findVideo(ui.wc);
      if (v && !v.paused) timer.videoProgress(v.t, v.d);
    } finally { busy = false; }
  }, POLL_MS);

  const start = (min) => { timer.start(min); analytics.track('sleep_timer', { minutes: min }); };
  const endOfVideo = () => { timer.endOfVideo(); analytics.track('sleep_timer', { minutes: 0 }); };

  function showMenu() {
    const st = timer.status();
    const items = [
      { label: t('sleepTimer'), enabled: false },
      ...CHOICES.map((m) => ({ label: t('minutes').replace('{m}', m), click: () => start(m) })),
      { label: t('sleepEndOfVideo'), type: 'checkbox', checked: st.mode === 'end', click: endOfVideo },
    ];
    if (st.mode !== 'off') {
      items.push({ type: 'separator' });
      if (st.mode === 'time') items.push({ label: t('sleepExtend'), click: () => timer.extend(10) });
      items.push({ label: t('sleepCancel'), click: () => timer.cancel() });
    }
    Menu.buildFromTemplate(items).popup({ window: ui.win });
  }

  ipcMain.on('sleep-menu', showMenu);
  ipcMain.handle('sleep-state', () => timer.status());

  return {
    showMenu,
    start,
    endOfVideo,
    cancel: () => timer.cancel(),
    status: () => timer.status(),
    // Lets an automatic "play next" wait for the timer
    blocksAutoNext: () => timer.status().mode === 'end' || Date.now() - firedAt < QUIET_AFTER_FIRE_MS,
  };
}

module.exports = { registerSleepTimer };
