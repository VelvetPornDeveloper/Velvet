const test = require('node:test');
const assert = require('node:assert/strict');
const { answerOf, cookieScript } = require('../src/main/services/cookie-consent');

test('cookie banner: essential-only buttons are chosen', () => {
  for (const t of ['Accept only essential cookies', 'Essential Cookies', 'Necessary cookies only', 'Use necessary cookies only',
    'Only required', 'Sadece zorunlu çerezler', 'Nur notwendige Cookies']) assert.equal(answerOf(t), 'essential', t);
});

test('cookie banner: reject buttons are the fallback', () => {
  for (const t of ['Reject all', 'Decline', 'Reject All Cookies', 'Tümünü reddet', 'Alle ablehnen', 'Continue without accepting'])
    assert.equal(answerOf(t), 'reject', t);
});

test('cookie banner: accept-all and settings buttons are never pressed', () => {
  for (const t of ['Accept all cookies', 'Accept', 'Allow all', 'Customize Cookies', 'Manage necessary cookies settings', 'OK', '', null])
    assert.equal(answerOf(t), null, String(t));
});

test('cookie banner script is valid JavaScript', () => {
  assert.doesNotThrow(() => new Function('return ' + cookieScript));
});
