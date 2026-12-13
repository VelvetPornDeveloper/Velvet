// Sleep timer state, independent of Electron (the clock and timers can be injected for tests).
//   mode 'off'  – not running
//   mode 'time' – fires at endsAt
//   mode 'end'  – fires when the current video ends (checked by the caller with videoEnded())
const WARN_SEC = 60;

function createSleepTimer({ onFire, onWarn, onChange, now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let state = { mode: 'off' };
  let fireT = null, warnT = null;

  const clear = () => { clearTimer(fireT); clearTimer(warnT); fireT = warnT = null; };
  const changed = () => onChange && onChange(status());

  function status() {
    if (state.mode === 'time') return { mode: 'time', endsAt: state.endsAt, remaining: Math.max(0, Math.round((state.endsAt - now()) / 1000)) };
    return { mode: state.mode };
  }

  function fire() {
    clear();
    state = { mode: 'off' };
    changed();
    onFire && onFire();
  }

  function schedule(endsAt) {
    clear();
    state = { mode: 'time', endsAt };
    const ms = endsAt - now();
    fireT = setTimer(fire, Math.max(0, ms));
    if (ms > WARN_SEC * 1000) warnT = setTimer(() => onWarn && onWarn(WARN_SEC), ms - WARN_SEC * 1000);
    changed();
  }

  return {
    status,
    start(minutes) { if (minutes > 0) schedule(now() + minutes * 60000); },
    // Adds time to a running timer, or starts one
    extend(minutes) { schedule((state.mode === 'time' ? state.endsAt : now()) + minutes * 60000); },
    endOfVideo() { clear(); state = { mode: 'end' }; changed(); },
    cancel() { if (state.mode === 'off') return; clear(); state = { mode: 'off' }; changed(); },
    // Called by the video poller: in 'end' mode fire once the video is (almost) over
    videoProgress(t, d) {
      if (state.mode === 'end' && isFinite(d) && d > 0 && d - t <= 2) { fire(); return true; }
      return false;
    },
  };
}

module.exports = { createSleepTimer, WARN_SEC };
