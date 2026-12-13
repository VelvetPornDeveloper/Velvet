// Answers the site's cookie banner with the smallest choice: "Accept only essential cookies" /
// "Necessary cookies only" first, otherwise "Reject all". "Accept all" is never clicked.
//
// A button is only pressed when one of its parents (a few levels up, not the whole page) talks
// about cookies or consent, so a "Reject" or "Required" button elsewhere on the page is left alone.
// Each page is answered once.

// Cookie banner text or markup (OneTrust, Cookiebot, Didomi, Usercentrics, Quantcast, Sourcepoint…)
const COOKIE_TEXT = /cookie|çerez|consent|gdpr|rgpd|dsgvo|куки|файлы cookie/i;
const COOKIE_ATTR = /cookie|consent|gdpr|onetrust|cookiebot|didomi|usercentrics|qc-cmp|sp_message|cmp/i;
// "Essential / necessary only" in the languages of the app
const ESSENTIAL = /\b(essential|necessary|required)\b|zorunlu|gerekli|notwendig|essenziell|erforderlich|nécessaires?|essentiels?|necesarias|esenciales|necessari|essenziali|necessários|essenciais|niezbędne|noodzakelijke|nödvändiga|необходим/i;
// Buttons that open the settings instead of answering
const SETTINGS = /customi[sz]e|settings|preferences|manage|options|more info|learn more|details|ayarla|tercih|yönet|einstellungen|anpassen|paramètres|personnaliser|configurar|personalizar|impostazioni|personalizza/i;
const REJECT = /^(reject|decline|refuse|deny|disagree)( all)?( cookies)?( and close)?$|^continue without (accepting|agreeing)$|^(tümünü )?reddet$|^kabul etmeden devam( et)?$|^(alle )?ablehnen$|^(tout )?refuser$|^continuer sans accepter$|^rechazar( todo| todas)?$|^rifiuta( tutto| tutti)?$|^rejeitar( tudo| todos)?$|^(отклонить|отказаться)( все)?$/i;

// Which answer a button gives: 'essential', 'reject' or null
function answerOf(text) {
  const t = String(text || '').replace(/\s+/g, ' ').replace(/[.!→›>]+$/, '').trim();
  if (!t || t.length > 60) return null;
  if (ESSENTIAL.test(t) && !SETTINGS.test(t)) return 'essential';
  if (REJECT.test(t)) return 'reject';
  return null;
}

const cookieScript = `(() => {
  if (window.__asCookieDone) return null;
  const COOKIE_TEXT = ${COOKIE_TEXT}, COOKIE_ATTR = ${COOKIE_ATTR};
  const answerOf = ${answerOf.toString()};
  const ESSENTIAL = ${ESSENTIAL}, SETTINGS = ${SETTINGS}, REJECT = ${REJECT};
  const visible = (el) => {
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
    return r.width >= 8 && r.height >= 8 && cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) >= 0.1;
  };
  const textOf = (el) => (el.innerText || el.textContent || el.value || el.getAttribute('aria-label') || '').replace(/\\s+/g, ' ').trim();
  const attrs = (el) => [el.id, typeof el.className === 'string' ? el.className : '', el.getAttribute('aria-label'),
    el.getAttribute('data-testid'), el.getAttribute('data-label')].filter(Boolean).join(' ');
  // A parent close by is the cookie banner
  const inBanner = (el) => {
    let n = el.parentElement;
    for (let i = 0; n && n !== document.body && n !== document.documentElement && i < 10; i++, n = n.parentElement) {
      if (COOKIE_ATTR.test(attrs(n))) return true;
      const t = textOf(n);
      if (t.length <= 4000 && COOKIE_TEXT.test(t)) return true;
    }
    // A consent frame of its own (Sourcepoint, TrustArc…)
    return window !== window.top && COOKIE_ATTR.test(location.hostname + location.pathname);
  };
  const buttons = [...document.querySelectorAll('button, [role="button"], a, input[type="button"], input[type="submit"]')]
    .filter((el) => visible(el) && !el.disabled);
  const safe = (el) => { const a = el.closest('a[href]'); return !a || /^(#|javascript:)/i.test(a.getAttribute('href') || '') || a.host === location.host; };
  for (const want of ['essential', 'reject']) {
    const hit = buttons.find((el) => answerOf(textOf(el)) === want && safe(el) && inBanner(el));
    if (hit) {
      window.__asCookieDone = true;
      hit.click();
      return want + ': ' + textOf(hit).slice(0, 40);
    }
  }
  return null;
})()`;

module.exports = { cookieScript, answerOf };
