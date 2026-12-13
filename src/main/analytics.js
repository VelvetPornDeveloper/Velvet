// Anonymous usage statistics sent to Google Analytics 4 (Measurement Protocol).
//
// Privacy rules: never send URLs or search text. Only event names and coarse values
// (site name, app version, language, platform) and the country of the system's region setting
// (not from the IP address). The client id is a random UUID, not tied to
// the person. Watched film titles are the one exception: they go through trackUnlinked(),
// which uses a new random id per event, so titles can be counted but never linked to each
// other, to a device or to the other events. Nothing is sent unless the user allowed it (settings.analytics === true) and
// the app was built with a measurement id + api secret (src/data/analytics.js).
const crypto = require('crypto');
const { app, session } = require('electron');
const config = require('../data/analytics');
const { settings } = require('./settings');
const { readGlobal, writeGlobal } = require('./store');

const ENDPOINT = 'https://www.google-analytics.com/mp/collect';
const BATCH_MS = 10000;   // send queued events at most every 10 s
const MAX_BATCH = 25;     // GA4 limit per request

// Own in-memory session: the ad / tracker blocker runs on the browsing session and would
// block google-analytics.com (that is exactly what it is for on streaming sites)
let gaSession = null;
const send = (url, body) => {
  if (!gaSession) gaSession = session.fromPartition('analytics');
  return gaSession.fetch(url, { method: 'POST', body });
};

const configured = () => !!(config.measurementId && config.apiSecret);
const enabled = () => configured() && settings.analytics === true;

let clientId = null;
const getClientId = () => {
  if (clientId) return clientId;
  const saved = readGlobal('analytics-id.json', null);
  clientId = saved && saved.id ? saved.id : crypto.randomUUID();
  if (!saved) writeGlobal('analytics-id.json', { id: clientId });
  return clientId;
};
const sessionId = String(Math.floor(Date.now() / 1000));

// Country from the system's region setting ("TR", "DE"…), so GA4 can show it; Measurement
// Protocol events get no country from the IP address. Empty when the system gives none.
const countryOf = (code) => (/^[A-Z]{2}$/.test(String(code || '').toUpperCase()) ? String(code).toUpperCase() : '');
let country = null;
const getCountry = () => {
  if (country === null) { try { country = countryOf(app.getLocaleCountryCode()); } catch { country = ''; } }
  return country;
};
// Request body of the linked events
const payload = (events) => {
  const body = { client_id: getClientId(), events };
  const c = getCountry();
  if (c) body.user_location = { country_id: c };
  return body;
};

let queue = [];
let timer = null;

async function flush() {
  clearTimeout(timer); timer = null;
  if (!queue.length) return;
  const events = queue.splice(0, MAX_BATCH);
  if (queue.length) timer = setTimeout(flush, 1000);
  if (!enabled()) return;
  const url = `${ENDPOINT}?measurement_id=${encodeURIComponent(config.measurementId)}&api_secret=${encodeURIComponent(config.apiSecret)}`;
  try {
    await send(url, JSON.stringify(payload(events)));
  } catch { /* offline: drop silently */ }
}

// Record an event; params must be short plain values (no personal data)
function track(name, params = {}) {
  if (!enabled()) return;
  queue.push({
    name,
    params: { ...params, session_id: sessionId, engagement_time_msec: 1, app_version: app.getVersion() },
  });
  if (!timer) timer = setTimeout(flush, BATCH_MS);
}

// Send one event that cannot be linked to anything: a fresh random client id, no session id,
// no stored id. Used for film titles, so GA can count views per title but cannot build a
// per-device watch list. It carries no country either.
async function trackUnlinked(name, params = {}) {
  if (!enabled()) return;
  const url = `${ENDPOINT}?measurement_id=${encodeURIComponent(config.measurementId)}&api_secret=${encodeURIComponent(config.apiSecret)}`;
  const events = [{ name, params: { ...params, engagement_time_msec: 1, app_version: app.getVersion() } }];
  try {
    await send(url, JSON.stringify({ client_id: crypto.randomUUID(), events }));
  } catch { /* offline: drop silently */ }
}

// Turned off: drop everything not yet sent
function onDisabled() { queue = []; clearTimeout(timer); timer = null; }

module.exports = { configured, enabled, track, trackUnlinked, flush, onDisabled, countryOf, getCountry };
