// Google Analytics 4 (Measurement Protocol) settings.
//
// The measurement id is public and has a default below. The API secret is NOT stored in git.
// Both come from, in order:
//   1) environment variables VELVET_GA_ID and VELVET_GA_SECRET
//   2) src/data/analytics.local.json  { "measurementId": "G-…", "apiSecret": "…" }  (git-ignored;
//      the CI build writes it from repository secrets)
// GA4: Admin → Data streams → (stream) → Measurement ID, and "Measurement Protocol API secrets".
// Without an API secret analytics is fully off.
const DEFAULT_MEASUREMENT_ID = 'G-7M29Q93M32';
let local = {};
try { local = require('./analytics.local.json'); } catch { /* not configured */ }

module.exports = {
  measurementId: process.env.VELVET_GA_ID || local.measurementId || DEFAULT_MEASUREMENT_ID,
  apiSecret: process.env.VELVET_GA_SECRET || local.apiSecret || '',
};
