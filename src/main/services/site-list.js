// Site list updates without a new app version: src/data/sites.js on GitHub's main branch is
// downloaded, read as data (never run as code: a JS file from the network must not execute)
// and checked entry by entry. The result is used at once (catalog.updateSites) and cached for the next start.

const SOURCE_URL = 'https://raw.githubusercontent.com/VelvetPornDeveloper/Velvet/main/src/data/sites.js';
const CACHE_FILE = 'site-list.json';
const MIN_SITES = 10;           // a shorter list means something went wrong: keep the current one
const MAX_SOURCE_BYTES = 2e6;

// ---------- Reading sites.js as data ----------
// Accepts `module.exports = <literal>;` where the literal uses arrays, objects (identifier or
// string keys), strings, numbers, true / false / null, comments and trailing commas.
function parseSitesSource(text) {
  let i = 0;
  const fail = (msg) => { throw new Error(`sites.js: ${msg} at ${i}`); };
  const skip = () => {
    for (;;) {
      if (/\s/.test(text[i] || '')) i++;
      else if (text.startsWith('//', i)) { const n = text.indexOf('\n', i); i = n < 0 ? text.length : n + 1; }
      else if (text.startsWith('/*', i)) { const n = text.indexOf('*/', i + 2); if (n < 0) fail('open comment'); i = n + 2; }
      else return;
    }
  };
  const string = () => {
    const q = text[i++];
    let out = '';
    while (i < text.length && text[i] !== q) {
      if (text[i] === '\n') fail('line break in string');
      if (text[i] === '\\') {
        const c = text[i + 1];
        const map = { n: '\n', t: '\t', r: '\r', '\\': '\\', '"': '"', "'": "'", '/': '/' };
        if (c === 'u') { out += String.fromCharCode(parseInt(text.slice(i + 2, i + 6), 16)); i += 6; continue; }
        if (!(c in map)) fail('unknown escape');
        out += map[c]; i += 2; continue;
      }
      out += text[i++];
    }
    if (text[i] !== q) fail('open string');
    i++;
    return out;
  };
  const word = () => {
    const m = /^[A-Za-z_$][\w$]*/.exec(text.slice(i, i + 100));
    if (!m) fail('unexpected character');
    i += m[0].length;
    return m[0];
  };
  const value = (depth) => {
    if (depth > 20) fail('nested too deep');
    skip();
    const c = text[i];
    if (c === '[') {
      i++;
      const arr = [];
      for (;;) {
        skip();
        if (text[i] === ']') { i++; return arr; }
        arr.push(value(depth + 1));
        skip();
        if (text[i] === ',') i++;
        else if (text[i] !== ']') fail('expected , or ]');
      }
    }
    if (c === '{') {
      i++;
      const obj = Object.create(null);
      for (;;) {
        skip();
        if (text[i] === '}') { i++; return { ...obj }; }
        const key = text[i] === '"' || text[i] === "'" ? string() : word();
        if (key === '__proto__' || key === 'constructor' || key === 'prototype') fail('bad key');
        skip();
        if (text[i++] !== ':') fail('expected :');
        obj[key] = value(depth + 1);
        skip();
        if (text[i] === ',') i++;
        else if (text[i] !== '}') fail('expected , or }');
      }
    }
    if (c === '"' || c === "'") return string();
    const num = /^-?\d+(\.\d+)?/.exec(text.slice(i, i + 40));
    if (num) { i += num[0].length; return Number(num[0]); }
    const w = word();
    if (w === 'true') return true;
    if (w === 'false') return false;
    if (w === 'null') return null;
    return fail('unexpected word ' + w);
  };

  skip();
  if (!text.startsWith('module.exports', i)) fail('expected module.exports');
  i += 'module.exports'.length;
  skip();
  if (text[i++] !== '=') fail('expected =');
  const result = value(0);
  skip();
  if (text[i] === ';') i++;
  skip();
  if (i !== text.length) fail('unexpected text after the list');
  return result;
}

// ---------- Checking the list ----------
const HOST = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

function cleanSite(s, knownGroups) {
  if (!s || typeof s !== 'object') return null;
  const { name, url, group, domains } = s;
  if (typeof name !== 'string' || !name.trim() || name.length > 80) return null;
  if (!Array.isArray(domains) || !domains.length || domains.length > 30) return null;
  if (!domains.every((d) => typeof d === 'string' && HOST.test(d))) return null;
  let u;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const host = u.hostname.toLowerCase();
  if (!domains.some((d) => host === d.toLowerCase() || host.endsWith('.' + d.toLowerCase()))) return null;
  // A group this version has no name for would show its raw id
  const g = typeof group === 'string' && knownGroups.includes(group) ? group : 'other';
  return { group: g, name: name.trim(), url, domains: domains.map((d) => d.toLowerCase()) };
}

// Valid entries only, without duplicate names; null when the list is not usable
function checkSites(list, knownGroups) {
  if (!Array.isArray(list)) return null;
  const seen = new Set();
  const out = [];
  for (const s of list) {
    const c = cleanSite(s, knownGroups);
    if (!c || seen.has(c.name)) continue;
    seen.add(c.name);
    out.push(c);
  }
  return out.length >= MIN_SITES ? out : null;
}

// Same sites in the same order with the same addresses
const sameSites = (a, b) => a.length === b.length && a.every((s, k) =>
  s.name === b[k].name && s.url === b[k].url && (s.group || 'other') === (b[k].group || 'other') && s.domains.join() === b[k].domains.join());

// Names in `next` that `current` does not have
const newNames = (current, next) => {
  const have = new Set(current.map((s) => s.name));
  return next.filter((s) => !have.has(s.name)).map((s) => s.name);
};

// Download and check; null on any failure
async function fetchSites(fetchFn, knownGroups, { timeoutMs = 20000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetchFn(SOURCE_URL, { signal: ctrl.signal, headers: { 'Cache-Control': 'no-cache' } });
    if (!r.ok) return null;
    const text = await r.text();
    if (text.length > MAX_SOURCE_BYTES) return null;
    return checkSites(parseSitesSource(text), knownGroups);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { SOURCE_URL, CACHE_FILE, parseSitesSource, checkSites, sameSites, newNames, fetchSites };
