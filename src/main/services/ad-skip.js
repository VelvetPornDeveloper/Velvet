// Presses the player's own "Skip ad" button as soon as it can be pressed (in one frame).
// Only a button that says skip ad / skip, inside or next to a player, and not while it still
// counts down ("Skip in 5", "You can skip this ad in 3"). Each button is pressed once.

// Text of a skip button that can be pressed now
const SKIP_TEXT = /^(skip( the)?( ad| ads| advert| advertisement| this ad| commercial)?|reklamı (geç|atla)|werbung überspringen|passer (la )?pub(licité)?|saltar (anuncio|publicidad)|salta (annuncio|pubblicità)|pular (anúncio|propaganda))\s*[›>»▶⏭→]*$/i;
// Its markup in common ad players (IMA, VAST / VPAID, JW, video.js, Fluid…)
const SKIP_ATTR = /(^|[\s_-])(skip-?(ad|button|btn)|ad-?skip|videoAdUiSkip|ytp-ad-skip|vast-?skip|jw-skip|fluid_.*skip|skipAd|skip_ad|skip-ad|preroll-?skip)/i;
// Still counting down
const WAIT_TEXT = /\d|in\s*\d|seconds?|sec\b|sn\b|saniye/i;

const adSkipScript = `(() => {
  const SKIP_TEXT = ${SKIP_TEXT}, SKIP_ATTR = ${SKIP_ATTR}, WAIT_TEXT = ${WAIT_TEXT};
  const vis = (e) => { const r = e.getBoundingClientRect(), cs = getComputedStyle(e); return r.width >= 8 && r.height >= 8 && r.bottom > 0 && r.top < innerHeight && cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) >= 0.1 && cs.pointerEvents !== 'none'; };
  const txt = (e) => (e.innerText || e.textContent || e.getAttribute('aria-label') || '').replace(/\\s+/g, ' ').trim();
  const attrs = (e) => [e.id, typeof e.className === 'string' ? e.className : '', e.getAttribute('aria-label'), e.getAttribute('data-testid')].filter(Boolean).join(' ');
  // A player on the page (or this frame is the player)
  if (!document.querySelector('video') && !/player|embed|vast|ima|ad/i.test(location.pathname + location.hostname)) return null;
  const cands = [...document.querySelectorAll('button, [role="button"], a, div, span')].filter((e) => {
    if (e.dataset.asAdSkipped || e.disabled || e.getAttribute('aria-disabled') === 'true') return false;
    const t = txt(e);
    if (t.length > 40) return false;
    const byText = SKIP_TEXT.test(t);
    const byAttr = SKIP_ATTR.test(attrs(e)) && (!t || !WAIT_TEXT.test(t));
    if (!byText && !byAttr) return false;
    // The innermost match only (a wrapper div around the button has the same text)
    if ([...e.children].some((c) => SKIP_TEXT.test(txt(c)) || SKIP_ATTR.test(attrs(c)))) return false;
    // Links away ("Visit advertiser") are never pressed
    const a = e.closest('a[href]');
    if (a && !/^(#|javascript:)/i.test(a.getAttribute('href') || '') && a.host !== location.host) return false;
    return vis(e);
  });
  const hit = cands[0];
  if (!hit) return null;
  hit.dataset.asAdSkipped = '1';
  const r = hit.getBoundingClientRect();
  const o = { bubbles: true, cancelable: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0 };
  for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) { try { hit.dispatchEvent(new (t.startsWith('pointer') ? PointerEvent : MouseEvent)(t, o)); } catch { /* old page */ } }
  hit.click();
  return txt(hit).slice(0, 30) || 'skip';
})()`;

// Would this button text be pressed? (tests)
const isSkipText = (t) => SKIP_TEXT.test(String(t || '').trim());

module.exports = { adSkipScript, isSkipText, SKIP_TEXT, SKIP_ATTR };
