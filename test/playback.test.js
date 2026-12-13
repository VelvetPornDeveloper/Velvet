const test = require('node:test');
const assert = require('node:assert/strict');
const { playbackScript } = require('../src/main/services/playback');

test('playback script is valid JavaScript for every option', () => {
  for (const o of [{ autoplay: true, volume: 0.4 }, { autoplay: false, volume: null }]) {
    assert.doesNotThrow(() => new Function('return ' + playbackScript(o)));
  }
});
