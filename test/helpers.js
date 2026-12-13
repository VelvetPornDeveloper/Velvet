// Shared test helpers
const fs = require('fs');
const os = require('os');
const path = require('path');

// Fresh temporary folder, removed after the test
function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'velvet-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

module.exports = { tempDir };
