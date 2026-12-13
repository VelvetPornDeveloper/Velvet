const test = require('node:test');
const assert = require('node:assert/strict');
const { answerOf, ageGateScript } = require('../src/main/services/age-gate');

test('age check: "I am an adult" buttons are pressed', () => {
  for (const t of ['I am 18 or older - Enter', "I'm 18 or older", 'I am over 18', '18+', 'Yes, I am 18', 'I am 18 years or older - Enter', 'I AM 21 OR OLDER'])
    assert.equal(answerOf(t), 'adult', t);
});

test('age check: plain confirm buttons count only inside an age check', () => {
  for (const t of ['Enter', 'I agree', 'Continue', 'Enter the site']) assert.equal(answerOf(t), 'confirm', t);
});

test('age check: under-18 and exit buttons are never pressed', () => {
  for (const t of ['I am under 18 - Exit', 'Exit', 'Leave', 'No', "I'm not 18", 'Take me back', 'Under 18', '', null])
    assert.equal(answerOf(t), null, String(t));
});

test('age check script is valid JavaScript', () => {
  assert.doesNotThrow(() => new Function('return ' + ageGateScript));
});

test('straight / gay / trans questions are recognised (left for the user)', () => {
  const pc = require('../src/main/services/popup-close');
  const { orientationChoice } = require('../src/main/services/age-gate');
  for (const f of [orientationChoice, pc.orientationChoice]) {
    assert.ok(f('What are you looking for? Straight Gay Trans'));
    assert.ok(f('I am 18 or older. Choose: STRAIGHT / GAY / SHEMALE'));
    assert.ok(!f('Gay couple on vacation - 12:34'));
    assert.ok(!f('Welcome! Join our Discord'));
    assert.ok(!f('Transfer complete'));
  }
});

test('the pop-up closer never presses under-18 / exit buttons', () => {
  const { NEVER } = require('../src/main/services/popup-close');
  for (const t of ['I am under 18 - Exit', 'Exit', 'Leave', "I'm not 18"]) assert.ok(NEVER.test(t), t);
  assert.ok(!NEVER.test('Close'));
});

test('the pop-up closer leaves age checks alone, but not every "18+" pop-up', () => {
  const { ageGate } = require('../src/main/services/popup-close');
  assert.ok(ageGate('This is an adult website. You must be 18 or older. I am 18 or older - Enter. I am under 18 - Exit'));
  assert.ok(!ageGate('Hot singles 18+ near you! Close'));
});
