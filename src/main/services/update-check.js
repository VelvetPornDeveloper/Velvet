// New version check: compares the running version with the latest GitHub release.
// Pure helpers plus one request; the fetch function is passed in so tests run without Electron.

const REPO = 'VelvetPornDeveloper/Velvet';
const LATEST_URL = `https://api.github.com/repos/${REPO}/releases/latest`;
const RELEASES_PAGE = `https://github.com/${REPO}/releases/latest`;

// "v1.2.3", "1.2.3-beta.1" -> [1, 2, 3]; null when it is not a version
function parseVersion(v) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)/.exec(String(v || '').trim());
  return m ? m.slice(1, 4).map(Number) : null;
}

// > 0 when a is newer than b, < 0 when older, 0 when equal or not comparable
function compareVersions(a, b) {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa || !pb) return 0;
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] - pb[i];
  return 0;
}

// GitHub "latest release" JSON -> { version, url, notes }; drafts and prereleases are ignored
function readRelease(json) {
  if (!json || json.draft || json.prerelease) return null;
  const version = parseVersion(json.tag_name);
  if (!version) return null;
  return {
    version: version.join('.'),
    url: typeof json.html_url === 'string' && json.html_url.startsWith('https://github.com/') ? json.html_url : RELEASES_PAGE,
    notes: typeof json.body === 'string' ? json.body.slice(0, 2000) : '',
  };
}

// { status: 'available', latest } | { status: 'latest', latest } | { status: 'failed' }
async function checkForUpdate(currentVersion, fetchFn, { timeoutMs = 15000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetchFn(LATEST_URL, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Velvet' },
      signal: ctrl.signal,
    });
    if (!r.ok) return { status: 'failed' };
    const latest = readRelease(await r.json());
    if (!latest) return { status: 'failed' };
    return { status: compareVersions(latest.version, currentVersion) > 0 ? 'available' : 'latest', latest };
  } catch {
    return { status: 'failed' };
  } finally {
    clearTimeout(timer);
  }
}

// Release notes (Markdown) -> short plain text for dialogs: no links, headings or emphasis,
// no "Full changelog" line, at most `max` characters (cut at a line end when possible)
function notesText(md, max = 900) {
  let s = String(md || '').replace(/\r/g, '')
    .split('\n').filter((l) => !/full changelog/i.test(l)).join('\n')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')    // [text](url) -> text
    .replace(/^#{1,6}\s*/gm, '')               // headings
    .replace(/(\*\*|__|`)/g, '')                // emphasis, code
    .replace(/^[ \t]*[-*][ \t]+/gm, '• ')            // list items
    .replace(/https?:\/\/\S+/g, '')             // bare URLs
    .replace(/\n{3,}/g, '\n\n').trim();
  if (s.length > max) {
    const cut = s.lastIndexOf('\n', max);
    s = s.slice(0, cut > max / 2 ? cut : max).trimEnd() + '\n…';
  }
  return s;
}

module.exports = { parseVersion, compareVersions, readRelease, checkForUpdate, notesText, RELEASES_PAGE };
