const test = require('node:test');
const assert = require('node:assert/strict');
const { isSkipText, adSkipScript } = require('../src/main/services/ad-skip');

test('skip-ad buttons that can be pressed now', () => {
  for (const t of ['Skip Ad', 'Skip ad ›', 'Skip', 'SKIP ADS ⏭', 'Skip this ad', 'Reklamı geç']) assert.ok(isSkipText(t), t);
});

test('countdowns and other buttons are not pressed', () => {
  for (const t of ['Skip in 5', 'You can skip this ad in 3', 'Skip ad in 4 seconds', 'Visit advertiser', 'Skip intro', '']) assert.ok(!isSkipText(t), t);
});

test('ad skip script is valid JavaScript', () => {
  assert.doesNotThrow(() => new Function('return ' + adSkipScript));
});
