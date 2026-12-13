// Is a site reachable, and does it still live on its own domains? Shared by the in-app site
// health check (Electron's fetch) and scripts (Node's fetch).
//   -> { s: 'ok', ms } | { s: 'down', code? } | { s: 'moved', host, ms }
// ms: how long the site took to answer, redirects included
const MAX_REDIRECTS = 6;

const onSite = (site, host) => site.domains.some((d) => host === d || host.endsWith('.' + d));

// Follows redirects by hand (Electron's fetch does not report the final URL)
async function probeSite(site, fetchFn, { timeoutMs = 15000, headers } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const t0 = Date.now();
  try {
    let url = site.url;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const r = await fetchFn(url, { signal: ctrl.signal, redirect: 'manual', headers });
      try { if (r.body) r.body.cancel(); } catch { /* ignore */ }
      const host = new URL(url).hostname;
      if (!onSite(site, host)) return { s: 'moved', host, ms: Date.now() - t0 };
      const loc = r.status >= 300 && r.status < 400 && r.headers.get('location');
      if (loc) { url = new URL(loc, url).toString(); continue; }
      // Cloudflare challenge pages (403/503 with cf-ray) mean the site is up
      const behindCf = !!r.headers.get('cf-ray');
      if (r.status === 404 || r.status === 410 || (r.status >= 500 && !behindCf)) return { s: 'down', code: r.status };
      return { s: 'ok', ms: Date.now() - t0 };
    }
    return { s: 'down', code: 'redirects' };
  } catch {
    return { s: 'down' };
  } finally { clearTimeout(timer); }
}

module.exports = { probeSite, onSite };
