// Finding the main <video> of a page. Players usually live in cross-origin iframes,
// but the main process can run scripts in every frame.

// Longest video over one minute in a frame; returns its position, or seeks it first.
const videoScript = (seekTo) => `(() => {
    let best = null;
    for (const v of document.querySelectorAll('video')) {
      if (isFinite(v.duration) && v.duration > 60 && (!best || v.duration > best.duration)) best = v;
    }
    if (!best) return null;
    ${seekTo === undefined ? '' : `best.currentTime = ${Number(seekTo)};`}
    return { t: best.currentTime, d: best.duration, paused: best.paused };
  })()`;

// Toggle picture-in-picture for the main video of a frame: 'none' | 'ok' | 'exit' | 'fail'
const pipScript = `(async () => {
    let best = null;
    for (const v of document.querySelectorAll('video')) {
      if (isFinite(v.duration) && v.duration > 60 && (!best || v.duration > best.duration)) best = v;
    }
    if (!best) return 'none';
    try {
      if (document.pictureInPictureElement) { await document.exitPictureInPicture(); return 'exit'; }
      best.disablePictureInPicture = false;
      await best.requestPictureInPicture();
      return 'ok';
    } catch { return 'fail'; }
  })()`;

// Keyboard player controls for the main video: seek, volume, rate, play
// Returns { t, d, volume, rate, paused } after the change, or null when there is no video.
const controlScript = (action, value) => `(() => {
    let best = null;
    for (const v of document.querySelectorAll('video')) {
      if (isFinite(v.duration) && v.duration > 60 && (!best || v.duration > best.duration)) best = v;
    }
    if (!best) return null;
    const v = best, n = ${Number(value) || 0};
    switch (${JSON.stringify(String(action))}) {
      case 'seek': v.currentTime = Math.max(0, Math.min(v.duration - 1, v.currentTime + n)); break;
      case 'volume': window.__asInputAt = Date.now(); v.muted = false; v.volume = Math.max(0, Math.min(1, Math.round((v.volume + n) * 10) / 10)); break;
      case 'rate': v.playbackRate = Math.max(0.25, Math.min(3, Math.round((v.playbackRate + n) * 100) / 100)); break;
      case 'rateReset': v.playbackRate = 1; break;
      case 'toggle': if (v.paused) v.play().catch(() => {}); else v.pause(); break;
      case 'pause': v.pause(); if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); break;
    }
    return { t: v.currentTime, d: v.duration, volume: v.volume, rate: v.playbackRate, paused: v.paused };
  })()`;

// Run code in each frame until one returns a value accepted by isHit; frames can vanish at any time.
// Timers (ad skip, best quality, sleep timer) can still fire while the app closes, after the
// page is destroyed: then there is nothing to look in.
async function inFrames(wc, code, isHit, userGesture = false) {
  let frames;
  try {
    if (!wc || wc.isDestroyed()) return null;
    frames = wc.mainFrame.framesInSubtree;
  } catch { return null; }
  for (const frame of frames) {
    let r = null;
    try { r = await frame.executeJavaScript(code, userGesture); } catch { /* frame gone */ }
    if (isHit(r)) return { frame, result: r };
  }
  return null;
}

async function findVideo(wc) {
  const hit = await inFrames(wc, videoScript(), (r) => !!r);
  return hit && { frame: hit.frame, ...hit.result };
}

const controlVideo = async (wc, action, value) => {
  const hit = await inFrames(wc, controlScript(action, value), (r) => !!r, true);
  return hit ? hit.result : null;
};

const togglePip = async (wc) => {
  const hit = await inFrames(wc, pipScript, (r) => r && r !== 'none', true);
  return hit ? hit.result : 'none';
};

module.exports = { videoScript, findVideo, togglePip, controlVideo, inFrames };
