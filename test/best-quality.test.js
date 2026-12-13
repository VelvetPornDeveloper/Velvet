const test = require('node:test');
const assert = require('node:assert/strict');
const { qualityRank, pickHighest, bestQualityScript } = require('../src/main/services/best-quality');

test('picks the highest label', () => {
  assert.equal(pickHighest(['240p', '720p', '1080p', '4K', 'Auto']), 3);
  assert.equal(pickHighest(['Auto', '480p', '1080p HD', '720p']), 2);
  assert.equal(pickHighest(['360', '1440', '720']), 1);
  assert.equal(pickHighest(['Auto', 'Default']), -1);
  assert.equal(pickHighest([]), -1);
});

test('ranks labels', () => {
  assert.equal(qualityRank('4K'), 2160);
  assert.equal(qualityRank('UHD'), 2160);
  assert.equal(qualityRank('1080p60'), 1080);
  assert.equal(qualityRank('HD'), 720);
  assert.equal(qualityRank('Auto'), 0);
});

test('page script is valid JavaScript', () => {
  assert.doesNotThrow(() => new Function(bestQualityScript));
});
