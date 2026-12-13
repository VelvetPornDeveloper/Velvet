// Confirms the site's "Are you 18?" age check by pressing its "I am 18 or older" button.
//
// A button is pressed only when it says the visitor is an adult ("I am 18 or older - Enter",
// "I'm over 18", "Yes, I am 18+"), or, inside an age check, a plain "Enter" / "I agree" /
// "Continue". "Under 18", "Exit", "Leave" and "No" are never pressed. A page is tried at most 4 times.

// Text of an age check (the button's parents, a few levels up)
const GATE_TEXT = /\b(18|21)\s*(\+|years?|or older|and over|or over)|\b(over|older than|at least)\s*(18|21)\b|\b(adult|age) (verification|check|warning)|adults only|sexually explicit|adult (content|website|site|material)|age-restricted|of legal age|age of majority/i;
// "I am an adult"
const ADULT = /\b(i'?m|i am|yes,? i'?m|yes,? i am)\s*(over\s*)?(18|21|an adult)|\b(18|21)\s*(\+|years( old)?)?\s*(or|and)\s*(older|over)\b|\bover\s*(18|21)\b|^(yes,? )?(18|21)\+$/i;
// Plain confirm buttons, pressed only inside an age check
const CONFIRM = /^(enter|enter (the )?(site|website)|i agree|agree|agree and (enter|continue)|continue|yes|i understand|confirm|enter now)$/i;
// A question about what the visitor wants to see (straight / gay / trans…): left for the user
const ORIENTATION = /\b(straight|gay|trans|transgender|tranny|shemale|lesbian|bisexual|bi)\b/gi;
const orientationChoice = (text) => new Set((String(text || '').match(ORIENTATION) || []).map((w) => w.toLowerCase())).size >= 2;
// Never press
const NEVER = /under\s*(18|21)|\bexit\b|\bleave\b|^no\b|not 18|i'?m not|i am not|take me (out|back)|cancel/i;

// What a button does: 'adult', 'confirm' or null
function answerOf(text) {
  const t = String(text || '').replace(/\s+/g, ' ').replace(/[.!→›>]+$/, '').trim();
  if (!t || t.length > 80 || NEVER.test(t)) return null;
  if (ADULT.test(t)) return 'adult';
  if (CONFIRM.test(t)) return 'confirm';
  return null;
}

const ageGateScript = `(() => {
  if (window.__asAgeDone) return null;
  const GATE_TEXT = ${GATE_TEXT}, ADULT = ${ADULT}, CONFIRM = ${CONFIRM}, NEVER = ${NEVER}, ORIENTATION = ${ORIENTATION};
  const orientationChoice = ${orientationChoice.toString()};
  const answerOf = ${answerOf.toString()};
  const visible = (el) => {
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
    return r.width >= 8 && r.height >= 8 && cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) >= 0.1;
  };
  const textOf = (el) => (el.innerText || el.textContent || el.value || el.getAttribute('aria-label') || '').replace(/\\s+/g, ' ').trim();
  const inGate = (el) => {
    let n = el.parentElement;
    for (let i = 0; n && n !== document.documentElement && i < 10; i++, n = n.parentElement) {
      const t = textOf(n);
      // An age check that also asks "straight / gay / trans?" is left for the user
      if (t.length <= 5000 && GATE_TEXT.test(t)) return !orientationChoice(t);
    }
    return false;
  };
  // Stay on the site: no links to other hosts (an "Exit" often leads to google.com)
  const safe = (el) => { const a = el.closest('a[href]'); return !a || /^(#|javascript:)/i.test(a.getAttribute('href') || '') || a.host === location.host; };
  const buttons = [...document.querySelectorAll('button, [role="button"], a, input[type="button"], input[type="submit"]')]
    .filter((el) => visible(el) && !el.disabled);
  const hit = buttons.find((el) => answerOf(textOf(el)) === 'adult' && safe(el) && inGate(el))
    || buttons.find((el) => answerOf(textOf(el)) === 'confirm' && safe(el) && inGate(el));
  if (!hit) return null;
  // Some gates ignore a bare click(): send the whole pointer / mouse sequence first. While the
  // gate is still there, try again (a few times); only the first press is reported
  const tries = (window.__asAgeTries || 0) + 1;
  window.__asAgeTries = tries;
  if (tries >= 4) window.__asAgeDone = true;
  const r = hit.getBoundingClientRect();
  const o = { bubbles: true, cancelable: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0 };
  for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) {
    try { hit.dispatchEvent(new (t.startsWith('pointer') ? PointerEvent : MouseEvent)(t, o)); } catch { /* old page */ }
  }
  hit.click();
  return tries === 1 ? textOf(hit).slice(0, 40) : '';
})()`;

module.exports = { ageGateScript, answerOf, orientationChoice, GATE_TEXT };
