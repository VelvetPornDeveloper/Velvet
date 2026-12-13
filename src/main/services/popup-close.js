// Closes the site's own pop-up windows ("Welcome", "Join our Discord", "New domain",
// "Disable your ad blocker"…) that open by themselves, in one frame.
//
// A pop-up is only touched when:
//   - the user did not click or press a key in the page in the last few seconds (then it is
//     probably something they opened: search, login, server list…);
//   - it holds no video, no password field and no search box.
// It is closed with its own close button (×, "Close"…); an announcement-like pop-up may also be
// dismissed with "Start exploring" / "Got it" / "Not now"…, then with Esc, and last by hiding it.
// Links that lead away ("Join Discord", "Instagram") and sign-up / download buttons are never clicked.
//
// Layers on top of a playing video (an ad or notice placed over the player) are closed too, but
// only with their own close button: the player's own controls are never touched.

// Announcement-like text
const NOTICE_TEXT = /\b(welcome|discord|telegram|instagram|twitter|reddit|whatsapp|announcement|notice|new (domain|address|url|link|site)|bookmark|mirror|ad\s*-?block(er)?|ads?\s*blocker|disable (your )?(ad|ads)|whitelist|donat(e|ion)|support us|subscribe|newsletter|vpn|install (our|the) app|download (our|the) app|join (us|our))\b|hoş geldin|duyuru|willkommen|bienvenue|bienvenido|benvenuto|bem-vindo|добро пожаловать/i;
// Close control: aria-label / title / class / id, or its whole text
const CLOSE_ATTR = /(^|[\s_-])(close|dismiss)([\s_-]|$)|btn-?close|close-?(btn|button|icon|modal|popup)|modal-?close|popup-?close|kapat|schließen|fermer|cerrar|chiudi|fechar|закрыть/i;
const CLOSE_TEXT = /^(×|✕|✖|✗|x|close|dismiss|kapat|schließen|fermer|cerrar|chiudi|fechar|закрыть)$/i;
// Dismiss buttons of an announcement
const DISMISS_TEXT = /^(start exploring|explore|continue( to (the )?(site|website))?|got it!?|ok(ay)?!?|no,? thanks|maybe later|not now|later|i understand|understood|enter( (the )?site)?|go to (the )?site|let'?s go|skip|tamam|anladım|daha sonra|devam( et)?|weiter|später|plus tard|compris|más tarde|entendido|più tardi|capito|mais tarde|entendi|понятно|позже)$/i;
// The player's own controls and layers (captions, quality, full screen…): never closed
const PLAYER_UI = /caption|subtitle|(^|[\s_-])cc([\s_-]|$)|quality|setting|fullscreen|full-screen|volume|mute|pip|picture-in-picture|playback|speed|chapter|scrubber|progress|seek|control-?bar|controls?([\s_-]|$)|vjs-|jw-|plyr|shaka|spinner|loading|poster/i;
// Never click these
const NEVER = /under\s*(18|21)|\bexit\b|\bleave\b|not (18|21)|i'?m not|i am not|discord|telegram|instagram|twitter|reddit|whatsapp|facebook|youtube|join|subscribe|sign\s*(in|up)|log\s*in|register|download|install|donate|allow|accept all|premium|buy|upgrade/i;

// A question about what the visitor wants to see (straight / gay / trans…): left for the user.
// Two different words at least, so one word in a video title does not count.
const ORIENTATION = /\b(straight|gay|trans|transgender|tranny|shemale|lesbian|bisexual|bi)\b/gi;
const orientationChoice = (text) => new Set((String(text || '').match(ORIENTATION) || []).map((w) => w.toLowerCase())).size >= 2;

// The site's "Are you 18?" check: answered by services/age-gate.js, never closed here (its
// close-like button is often "I am under 18 - Exit", which locks the site)
const { GATE_TEXT } = require('./age-gate');
const AGE_CHOICE = /under\s*(18|21)|(18|21)\s*(years( old)?\s*)?(or|and)\s*(older|over)|\bi'?m (over )?(18|21)|\bi am (over )?(18|21)|\benter\b/i;
const ageGate = (text) => GATE_TEXT.test(text) && AGE_CHOICE.test(text);

const INPUT_QUIET_MS = 4000;

// force: the user asked (Ctrl+Shift+X): no quiet time or announcement check, the pop-up in the
// middle of the screen first, hidden at once when it has no close button
const popupScript = (force = false) => `(() => {
  const FORCE = ${force ? 'true' : 'false'};
  const NOTICE = ${NOTICE_TEXT}, CLOSE_ATTR = ${CLOSE_ATTR}, CLOSE_TEXT = ${CLOSE_TEXT};
  const DISMISS = ${DISMISS_TEXT}, NEVER = ${NEVER}, PLAYER_UI = ${PLAYER_UI};
  const ORIENTATION = ${ORIENTATION}, GATE_TEXT = ${GATE_TEXT}, AGE_CHOICE = ${AGE_CHOICE};
  const ageGate = ${ageGate.toString()};
  const orientationChoice = ${orientationChoice.toString()};
  // Remember the user's last click / key press in this frame
  if (!window.__asInputWatch) {
    window.__asInputWatch = true;
    window.__asLastInput = 0;
    const mark = (e) => { if (e.isTrusted) window.__asLastInput = Date.now(); };
    for (const ev of ['pointerdown', 'mousedown', 'keydown', 'touchstart']) addEventListener(ev, mark, true);
  }
  if (!FORCE && Date.now() - window.__asLastInput < ${INPUT_QUIET_MS}) return null;

  const vw = innerWidth, vh = innerHeight;
  const visible = (el) => {
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
    return r.width >= 8 && r.height >= 8 && r.bottom > 0 && r.right > 0 && r.top < vh && r.left < vw &&
      cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) >= 0.1;
  };
  const attrs = (el) => [el.id, typeof el.className === 'string' ? el.className : (el.className && el.className.baseVal) || '',
    el.getAttribute('aria-label'), el.getAttribute('title'), el.getAttribute('data-testid'), el.getAttribute('data-dismiss'),
    el.getAttribute('data-bs-dismiss')].filter(Boolean).join(' ');
  const textOf = (el) => (el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim();

  // Safe to click: no link away, no sign-up / download / social button
  const safe = (el) => {
    const t = textOf(el).slice(0, 60), a = attrs(el);
    if (NEVER.test(t) || (NEVER.test(a) && !CLOSE_ATTR.test(a))) return false;
    const link = el.closest('a[href]');
    if (link && !/^(#|javascript:)/i.test(link.getAttribute('href') || '') && link.target !== '' && link.target !== '_self') return false;
    if (link && link.host && link.host !== location.host) return false;
    return true;
  };

  // Candidates: dialogs by role / name, and the fixed layer in the middle of the screen
  const center = [];
  for (const el of document.elementsFromPoint(vw / 2, vh / 2)) {
    for (let n = el; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
      if (getComputedStyle(n).position === 'fixed') { center.push(n); break; }
    }
  }
  const named = document.querySelectorAll('[role="dialog"], [role="alertdialog"], [aria-modal="true"], dialog[open], ' +
    '[class*="modal" i], [class*="popup" i], [id*="modal" i], [id*="popup" i]');
  // The top-most layer in the middle of the screen comes first when the user asked
  const set = new Set(FORCE ? [...center, ...named] : [...named, ...center]);
  const namedSet = new Set(named);
  // A pop-up floats above the page: it, or a parent, is position: fixed
  const floating = (el) => {
    for (let n = el; n && n !== document.body; n = n.parentElement) if (getComputedStyle(n).position === 'fixed') return true;
    return false;
  };
  for (const box of set) {
    if (box === document.body || box === document.documentElement) continue;
    if ((!FORCE && box.dataset.asPopupDone === '3') || !visible(box) || !floating(box)) continue;
    const r = box.getBoundingClientRect();
    if (r.width < 160 || r.height < 80) continue;
    // Not a pop-up: a page-wide layout element, the player, a form the user is filling in
    if (box.querySelector('video') || box.matches('video')) continue;
    if (!FORCE && box.querySelector('input[type="password"], input[type="search"], [role="combobox"], [role="searchbox"]')) continue;
    if (r.width >= vw * 0.98 && r.height >= vh * 0.98 && box.children.length > 3 && textOf(box).length > 1500) continue;
    const text = textOf(box).slice(0, 1500);
    if (!text) continue;
    // "Straight / Gay / Trans?": the user answers it (Ctrl+Shift+X still closes it)
    if (!FORCE && orientationChoice(text)) continue;
    if (ageGate(text)) continue;
    const notice = FORCE || NOTICE.test(text);
    const controls = [...box.querySelectorAll('button, a, [role="button"], [class*="close" i], [aria-label]')].filter(visible);
    let target = controls.find((el) => safe(el) && (CLOSE_ATTR.test(attrs(el)) || CLOSE_TEXT.test(textOf(el))));
    if (!target && notice) target = controls.find((el) => safe(el) && DISMISS.test(textOf(el)));
    // Asked by the user, but still only real pop-ups: a close / dismiss control, a dialog or
    // modal mark, or announcement text. A layer holding a frame (often the player) without a
    // close control is left alone.
    if (FORCE && !target && (box.querySelector('iframe') || (!namedSet.has(box) && !NOTICE.test(text)))) continue;
    const esc = () => {
      (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
    };
    // Asked by the user: close button and Esc, and if it is still there a moment later, hide it
    if (FORCE) {
      if (target) target.click();
      esc();
      return new Promise((done) => setTimeout(() => {
        if (box.isConnected && visible(box)) hide(box);
        done(text.slice(0, 40) || '✕');
      }, 400));
    }
    const step = Number(box.dataset.asPopupDone || 0);
    box.dataset.asPopupDone = String(step + 1);
    if (target && step === 0) { target.click(); return text.slice(0, 40); }
    if (!notice) continue;
    if (step <= 1) {
      // Esc closes most dialog libraries
      esc();
      if (step === 1) return text.slice(0, 40);
      continue;
    }
    hide(box);
    return text.slice(0, 40);
  }

  // A layer on top of the video (or of the player frame, seen from the page around it, or —
  // inside a player frame that has no video yet — of the frame itself): closed with its own
  // close button (×, an icon in its corner…); the player's own controls are never touched, and
  // links that lead away ("Download") are never clicked
  const surfaces = [...document.querySelectorAll('video, iframe')].filter((v) => {
    if (!visible(v)) return false;
    const b = v.getBoundingClientRect();
    return b.width >= 280 && b.height >= 158;
  }).map((v) => ({ v, b: v.getBoundingClientRect() }));
  if (window !== window.top && !surfaces.length && vw >= 280 && vh >= 158) surfaces.push({ v: null, b: { left: 0, top: 0, width: vw, height: vh } });
  const area = (r) => r.width * r.height;
  // A close control of a layer: a close mark by name or text (any tag), or a small clickable
  // icon in the layer's top corner
  const closeOf = (layer) => {
    const lr = layer.getBoundingClientRect();
    const all = [...layer.querySelectorAll('*')].filter((el) => visible(el) && safe(el) && !PLAYER_UI.test(attrs(el)));
    const small = (el) => { const r = el.getBoundingClientRect(); return r.width <= 64 && r.height <= 64; };
    return all.find((el) => CLOSE_ATTR.test(attrs(el)) && small(el))
      || all.find((el) => small(el) && CLOSE_TEXT.test(textOf(el)) && ![...el.children].some((c) => CLOSE_TEXT.test(textOf(c))))
      || all.find((el) => {
        const r = el.getBoundingClientRect();
        return r.width <= 40 && r.height <= 40 && !textOf(el).replace(/[×✕✖✗xX]/g, '') &&
          r.right >= lr.right - 48 && r.top <= lr.top + 48 && getComputedStyle(el).cursor === 'pointer';
      });
  };
  const press = (el) => {
    const r = el.getBoundingClientRect(), o = { bubbles: true, cancelable: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
    for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) el.dispatchEvent(new (t.startsWith('pointer') ? PointerEvent : MouseEvent)(t, o));
    el.click();
  };
  for (const { v, b } of surfaces) {
    for (const [fx, fy] of [[0.5, 0.5], [0.3, 0.35], [0.7, 0.35], [0.3, 0.65], [0.7, 0.65]]) {
      const x = b.left + b.width * fx, y = b.top + b.height * fy;
      if (x < 0 || y < 0 || x >= vw || y >= vh) continue;
      const top = document.elementFromPoint(x, y);
      if (!top || top === v || (v && top.contains(v)) || top === document.body || top === document.documentElement) continue;
      // The whole covering layer: up to the last parent that does not hold the video (in a frame
      // without one: that still covers less than most of it)
      let layer = top;
      const up = (p) => p && p !== document.body && p !== document.documentElement && (v ? !p.contains(v) : area(p.getBoundingClientRect()) < area(b) * 0.8);
      while (up(layer.parentElement)) layer = layer.parentElement;
      if ((v && layer.contains(v)) || layer.querySelector('video')) continue;
      const lr = layer.getBoundingClientRect();
      if (lr.width < 120 || lr.height < 60 || PLAYER_UI.test(attrs(layer))) continue;
      if (!v && area(lr) >= area(b) * 0.8) continue;
      // Tried twice already (a few seconds apart): leave it, unless the user asked
      const tries = Number(layer.dataset.asOverlayDone || 0);
      if (!FORCE && tries >= 2) continue;
      const ltext = textOf(layer).slice(0, 600);
      if (!FORCE && orientationChoice(ltext)) continue;
      if (ageGate(ltext)) continue;
      let target = closeOf(layer);
      if (!target && NOTICE.test(ltext)) {
        target = [...layer.querySelectorAll('button, a, [role="button"]')].find((el) => visible(el) && safe(el) && DISMISS.test(textOf(el)));
      }
      if (!target) continue;
      layer.dataset.asOverlayDone = String(tries + 1);
      press(target);
      return ltext.slice(0, 40) || '✕';
    }
  }
  return null;

  // Still open: hide it, its dark backdrop and the scroll lock
  function hide(box) {
    let layer = box;
    for (let n = box; n && n !== document.body; n = n.parentElement) if (getComputedStyle(n).position === 'fixed') layer = n;
    layer.style.setProperty('display', 'none', 'important');
    for (const el of document.querySelectorAll('body *')) {
      const cs = getComputedStyle(el);
      if (cs.position !== 'fixed' || el.contains(layer)) continue;
      const b = el.getBoundingClientRect();
      if (b.width >= vw * 0.9 && b.height >= vh * 0.9 && !textOf(el) && !el.querySelector('video, iframe, img')) el.style.setProperty('display', 'none', 'important');
    }
    for (const el of [document.documentElement, document.body]) { el.style.overflow = ''; el.style.pointerEvents = ''; }
  }
})()`;

const closePopupScript = popupScript(false);

module.exports = { orientationChoice, ageGate, popupScript, closePopupScript, NOTICE_TEXT, CLOSE_ATTR, CLOSE_TEXT, DISMISS_TEXT, NEVER, PLAYER_UI };
