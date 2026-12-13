// Picks the highest video quality once per page, through the player's own JS API
// (JW Player, video.js, hls.js, Plyr) or a quality <select> inside the player.
// Never clicks links or navigates; a choice the user makes afterwards is left alone.

// "1080p" -> 1080, "4K" -> 2160, "Auto" -> 0
function qualityRank(label) {
  const s = String(label || '').toLowerCase();
  if (/\b8k\b/.test(s)) return 4320;
  if (/\b4k\b|uhd/.test(s)) return 2160;
  if (/\b2k\b/.test(s)) return 1440;
  const m = s.match(/(?<!\d)(\d{3,4})(?!\d)/);
  if (m) return Number(m[1]);
  if (/\bfhd\b|full ?hd/.test(s)) return 1080;
  if (/\bhd\b/.test(s)) return 720;
  return 0;
}

// Index of the highest quality label, or -1 when none can be ranked
function pickHighest(labels) {
  let best = -1, rank = 0;
  (labels || []).forEach((l, i) => { const r = qualityRank(l); if (r > rank) { rank = r; best = i; } });
  return best;
}

const bestQualityScript = `(() => {
  if (window.__asQuality === location.href) return '';
  const qualityRank = ${qualityRank.toString()};
  const pickHighest = ${pickHighest.toString()};
  const done = (label) => { window.__asQuality = location.href; return String(label); };
  const hasVideo = !!document.querySelector('video');
  try {
    // JW Player
    if (typeof window.jwplayer === 'function') {
      const p = window.jwplayer();
      const levels = p && p.getQualityLevels ? p.getQualityLevels() : [];
      if (levels && levels.length > 1) {
        const i = pickHighest(levels.map((l) => l.label || l.height));
        if (i >= 0 && p.getCurrentQuality() !== i) { p.setCurrentQuality(i); return done(levels[i].label || levels[i].height); }
        if (i >= 0) return done('');
      }
    }
    // video.js with the quality-levels plugin
    if (window.videojs && window.videojs.getPlayers) {
      for (const p of Object.values(window.videojs.getPlayers())) {
        if (!p || !p.qualityLevels) continue;
        const ql = p.qualityLevels();
        if (!ql || ql.length < 2) continue;
        const list = Array.from({ length: ql.length }, (_, n) => ql[n]);
        const i = pickHighest(list.map((l) => (l.height ? l.height + 'p' : l.label)));
        if (i < 0) continue;
        list.forEach((l, n) => { l.enabled = n === i; });
        return done(list[i].height ? list[i].height + 'p' : list[i].label);
      }
    }
    // hls.js instance kept on a global
    for (const h of [window.hls, window.Hls && window.player && window.player.hls].filter(Boolean)) {
      if (!h.levels || h.levels.length < 2) continue;
      const i = pickHighest(h.levels.map((l) => (l.height ? l.height + 'p' : l.name)));
      if (i >= 0) { if (h.currentLevel !== i) h.currentLevel = i; return done(h.levels[i].height + 'p'); }
    }
    // Plyr
    for (const p of [window.player, window.plyr].filter(Boolean)) {
      const opts = p.options && p.options.quality;
      if (!opts || typeof p.quality === 'undefined') continue;
      const values = Array.isArray(opts) ? opts : opts.options || [];
      if (values.length < 2) continue;
      const i = pickHighest(values.map(String));
      if (i >= 0) { if (String(p.quality) !== String(values[i])) p.quality = values[i]; return done(values[i]); }
    }
    // A quality <select> inside the player
    if (hasVideo) {
      for (const sel of document.querySelectorAll('select')) {
        if (!sel.closest('[class*=player i], [id*=player i], [class*=video i]')) continue;
        const labels = [...sel.options].map((o) => o.textContent);
        const i = pickHighest(labels);
        if (i < 0 || labels.filter((l) => qualityRank(l) > 0).length < 2) continue;
        if (sel.selectedIndex !== i) {
          sel.selectedIndex = i;
          sel.dispatchEvent(new Event('change', { bubbles: true }));
        }
        return done(labels[i].trim());
      }
    }
  } catch { /* player not ready */ }
  return '';
})()`;

module.exports = { qualityRank, pickHighest, bestQualityScript };
