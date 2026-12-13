// The main video of a frame: start it when it is new (autoplay), keep the volume the user chose
// last on every video, and report when it ends (playlists go on to the next item).

// Common big "play" overlays of site players (video.js, JW, Plyr, Flowplayer, Fluid, MediaElement…)
const PLAY_SELECTORS = [
  '.vjs-big-play-button', '.jw-display-icon-display', '.jw-icon-display', '.plyr__control--overlaid',
  '.fp-play', '.fp-ui', '.fluid_initial_play', '.mejs__overlay-play', '.ytp-large-play-button',
  '.play-button', '.big-play-button', '.btn-play', '.play-btn', '[class*="play-button"]',
  '[aria-label="Play"]', '[aria-label="play"]', '[title="Play"]',
];

// opts: { autoplay: bool, volume: number 0–1 or null (leave as is) }
// Returns null (no video) or { ended, started, userVolume }:
// ended: the video has just ended (once per video); started: autoplay pressed play just now;
// userVolume: the user changed the volume on this video (number), to keep for the next ones.
const playbackScript = (opts) => `(() => {
  const o = ${JSON.stringify(opts)};
  // The longest video over a minute; before the player loads one (no source / duration yet, until
  // play is pressed) the largest one on screen
  let v = null;
  for (const x of document.querySelectorAll('video')) {
    if (isFinite(x.duration) && x.duration > 60 && (!v || x.duration > v.duration)) v = x;
  }
  if (!v) {
    let area = 320 * 180;
    for (const x of document.querySelectorAll('video')) {
      const r = x.getBoundingClientRect();
      if (isFinite(x.duration) && x.duration <= 60) continue; // previews, ads
      if (r.width * r.height >= area) { area = r.width * r.height; v = x; }
    }
  }
  if (!v) return null;
  const out = { ended: false, started: false, userVolume: null };
  // Real user input in this frame (a volume change right after it is the user's; the app's own
  // keys mark it too, see controlScript). Players that restore their own saved volume are not.
  if (!window.__asInputWatch) {
    window.__asInputWatch = true;
    const mark = (e) => { if (e.isTrusted) window.__asInputAt = Date.now(); };
    for (const ev of ['pointerdown', 'keydown', 'wheel', 'touchstart']) addEventListener(ev, mark, true);
  }
  const byUser = () => Date.now() - (window.__asInputAt || 0) < 1500;
  if (!v.__asPb) {
    v.__asPb = { tries: 0, played: false, ended: false, setVol: null, userVol: null };
    v.addEventListener('play', () => { v.__asPb.played = true; });
    v.addEventListener('ended', () => { v.__asPb.ended = true; });
    // A volume change we did not make is the user's (player slider, keys, mute button)
    v.addEventListener('volumechange', () => {
      const pb = v.__asPb;
      if (byUser()) {
        if (v.muted) return;
        pb.userVol = Math.round(v.volume * 100) / 100;
        pb.setVol = null;
        return;
      }
      // The player put back its own volume while the video starts: use ours again
      if (pb.setVol !== null && Date.now() < pb.holdUntil && Math.abs(v.volume - pb.setVol) > 0.005) v.volume = pb.setVol;
    });
  }
  const pb = v.__asPb;
  // Same volume as the last video (once per video, before or as it starts)
  if (o.volume !== null && pb.setVol === null && pb.userVol === null && !pb.volDone) {
    pb.volDone = true;
    pb.setVol = o.volume;
    pb.holdUntil = Date.now() + 8000;
    v.volume = o.volume;
  }
  // While the video starts, the player may set its own volume without an event we can catch
  if (pb.setVol !== null && Date.now() < pb.holdUntil && !byUser() && Math.abs(v.volume - pb.setVol) > 0.005) v.volume = pb.setVol;
  if (pb.setVol !== null && !v.paused && !pb.holdStarted) { pb.holdStarted = true; pb.holdUntil = Date.now() + 8000; }
  if (pb.userVol !== null) { out.userVolume = pb.userVol; pb.userVol = null; pb.volDone = true; }
  // Autoplay: only a video that has never played, up to 3 tries; a video the user paused is left alone
  if (o.autoplay && v.paused && !v.ended && !pb.played && v.currentTime < 1 && pb.tries < 3) {
    pb.tries++;
    const press = (b) => {
      const r = b.getBoundingClientRect();
      const ev = { bubbles: true, cancelable: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0 };
      for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) { try { b.dispatchEvent(new (t.startsWith('pointer') ? PointerEvent : MouseEvent)(t, ev)); } catch {} }
      b.click();
    };
    // Never a link to another site (ad overlays)
    const foreign = (b) => { const a = b.closest && b.closest('a[href]'); return !!a && !/^(#|javascript:)/i.test(a.getAttribute('href') || '') && a.host !== location.host; };
    // The page refused, or the player loads the video only on its own play button: press it
    const pressPlay = () => {
      for (const sel of ${JSON.stringify(PLAY_SELECTORS)}) {
        const b = document.querySelector(sel);
        if (!b || foreign(b)) continue;
        const r = b.getBoundingClientRect();
        if (r.width < 10 || r.height < 10) continue;
        return press(b);
      }
      // Otherwise whatever covers the middle of the video (the player's start screen)
      const r = v.getBoundingClientRect();
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (top && top !== v && !foreign(top)) press(top);
      else if (top === v) press(v);
    };
    if (!v.currentSrc && !v.src && !v.querySelector('source')) pressPlay();
    else { const p = v.play(); if (p && p.catch) p.catch(pressPlay); }
    out.started = pb.tries === 1;
  }
  if (pb.ended && !pb.endReported) { pb.endReported = true; out.ended = true; }
  return out;
})()`;

module.exports = { playbackScript, PLAY_SELECTORS };
