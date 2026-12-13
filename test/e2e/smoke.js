// End-to-end smoke test: starts the real app with a temporary data folder and no network,
// then checks that every local page loads without script errors and the main UI works.
// Run: npm run test:e2e   (on Linux CI wrap it in xvfb-run)
const fs = require('fs');
const os = require('os');
const path = require('path');

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'velvet-e2e-'));
process.env.VELVET_USER_DATA = dataDir;
process.env.VELVET_GA_ID = '';     // never send statistics from tests
process.env.VELVET_GA_SECRET = '';
// Sync folder (Settings → Sync): "Sync now" must write the profile's file there
const syncDir = fs.mkdtempSync(path.join(os.tmpdir(), 'velvet-e2e-sync-'));
fs.writeFileSync(path.join(dataDir, 'sync.json'), JSON.stringify({ folder: syncDir }));
// A site check result with response times, shown next to the sites in settings
fs.writeFileSync(path.join(dataDir, 'site-health.json'), JSON.stringify({ checkedAt: Date.now(), sites: { Pornhub: { s: 'ok', ms: 420 }, XVideos: { s: 'ok', ms: 4800 },
  XNXX: { s: 'down' }, YouPorn: { s: 'moved', host: 'elsewhere.example', ms: 900 } } }));
fs.writeFileSync(path.join(dataDir, 'settings.json'), JSON.stringify({ language: 'en', startup: 'first', adblock: false }));
const { app, BrowserWindow, ipcMain, webContents, session, Menu } = require('electron');

const errors = [];
const checks = [];
// Each result is printed at once, so a run that hangs shows where it stopped
const line = (c) => `${c.ok ? 'ok    ' : 'FAIL  '} ${c.name}${c.info ? '  (' + c.info + ')' : ''}`;
const check = (name, ok, info = '') => { const c = { name, ok: !!ok, info }; checks.push(c); console.log(line(c)); };
// A step that never returns (a native dialog, a page that does not answer) fails the run
// instead of hanging the CI job
const WATCHDOG_MS = 6 * 60 * 1000;
setTimeout(() => {
  console.log(`FAIL   timed out after ${WATCHDOG_MS / 60000} min; last check: ${checks.length ? checks[checks.length - 1].name : 'none'}`);
  console.log('E2E FAILED');
  process.exit(1);
}, WATCHDOG_MS).unref();

app.on('web-contents-created', (_e, wc) => {
  wc.on('console-message', (ev) => {
    if (ev.level === 'error' && wc.getURL().includes('/src/renderer/')) errors.push(path.basename(wc.getURL().split(/[?#]/)[0], '.html') + ': ' + ev.message);
  });
});

require('../../src/main/index.js');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// Resolves true as soon as cond() is true, false after ms
const until = async (cond, ms) => { for (const end = Date.now() + ms; Date.now() < end; await wait(250)) if (cond()) return true; return !!cond(); };
const page = (name) => webContents.getAllWebContents().find((c) => c.getURL().includes(`/renderer/${name}.html`));

app.whenReady().then(async () => {
  // No network: sites and the ad blocker list fail fast, nothing leaves the machine
  // (the site check uses its own session: blocked too)
  for (const ses of [session.defaultSession, session.fromPartition('health-check')]) {
    ses.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (_d, cb) => cb({ cancel: true }));
  }
  let code = 1;
  try {
    await wait(5000);
    const win = BrowserWindow.getAllWindows()[0];
    check('main window', win && !win.isDestroyed());
    const tb = win.webContents;
    const optionCount = await tb.executeJavaScript("document.querySelectorAll('#sites option').length");
    check('site list filled', optionCount > 100, optionCount + ' options');
    const overflow = await tb.executeJavaScript("(() => { const b = document.querySelector('.bar'); return b.scrollWidth - b.clientWidth; })()");
    check('toolbar fits on one line', overflow <= 0, 'overflow ' + overflow);

    // Hidden panels can take longer than the 5 s above on slow machines (macOS CI): wait for them
    for (const p of ['search', 'library']) check(p + ' panel loaded', await until(() => page(p) && !page(p).isLoading(), 20000));
    await tb.executeJavaScript("api.togglePanel('library', true)");
    await wait(500);
    check('library opens on "continue watching"', await page('library').executeJavaScript("document.querySelector('.lib-nav.active').dataset.list === 'continue'"));

    ipcMain.emit('open-settings');
    // A new window can take a while on slow machines (macOS CI)
    await until(() => page('settings') && !page('settings').isLoading(), 20000);
    await wait(500);
    const settings = page('settings');
    check('settings window opens', !!settings);
    if (settings) {
      check('settings: site tree', await settings.executeJavaScript("document.querySelectorAll('.site-group-row').length > 5"));
      const speeds = await settings.executeJavaScript("[...document.querySelectorAll('.site-row .speed-tag')].map((x) => x.className.split(' ').pop() + ' ' + x.textContent).join('|')");
      check('settings: site check response times shown', /fast\s+0\.4 s/.test(speeds) && /slow\s+4\.8 s/.test(speeds) && (await settings.executeJavaScript("document.querySelectorAll('.site-row .speed-tag svg.icon-clock').length")) > 0, speeds);
      // One click turns off the sites the check found down or moved; "undo" turns them back on
      const { settings: st } = require('../../src/main/settings');
      const btnText = await settings.executeJavaScript("(() => { const b = document.getElementById('healthDisable'); return b.hidden ? '' : b.textContent; })()");
      await settings.executeJavaScript("document.getElementById('healthDisable').click()");
      await wait(500);
      const off = ['XNXX', 'YouPorn'].every((n) => st.disabledSites.includes(n));
      await settings.executeJavaScript("document.getElementById('healthDisable').click()");
      await wait(500);
      const back = !st.disabledSites.includes('XNXX') && !st.disabledSites.includes('YouPorn');
      check('settings: turn off problem sites, then undo', btnText === 'Turn off 2 problem sites' && off && back, `${btnText} | off ${off} | back ${back}`);
      // "↻ N" checks only the problem sites again (no network here, so they stay down); the
      // other results and the time of the full check are kept
      const healthSvc = require('../../src/main/services/site-health');
      const before = healthSvc.info().checkedAt;
      const again = await settings.executeJavaScript("(() => { const b = document.getElementById('healthRecheck'); return b.hidden ? '' : b.textContent; })()");
      await settings.executeJavaScript("document.getElementById('healthRecheck').click()");
      await until(() => !healthSvc.info().running, 30000);
      await wait(300);
      const kept = healthSvc.status('Pornhub').ms === 420 && healthSvc.info().checkedAt === before;
      const rechecked = healthSvc.status('XNXX').s === 'down' && healthSvc.status('YouPorn').s === 'down';
      check('settings: re-check only the problem sites', again.trim() === '2' && kept && rechecked, `${again} | kept ${kept} | rechecked ${rechecked}`);
      check('settings: profiles', await settings.executeJavaScript("document.querySelectorAll('.profile-row').length === 1"));
      // No network here, so a manual update check must end in "could not check"
      await settings.executeJavaScript("document.getElementById('checkUpdate').click()");
      await wait(3000);
      const status = await settings.executeJavaScript("document.getElementById('updateStatus').textContent");
      check('settings: manual update check answers', status === 'Could not check for updates.', JSON.stringify(status));
      await settings.executeJavaScript("document.getElementById('syncNow').click()");
      await wait(1500);
      let synced = null;
      try { synced = JSON.parse(fs.readFileSync(path.join(syncDir, 'Velvet-sync.json'), 'utf8')); } catch { /* missing */ }
      check('settings: sync writes the sync file', synced && synced.format === 'velvet-sync' && !!synced.files);
      check('settings: sync status shown', await settings.executeJavaScript("document.getElementById('syncStatus').textContent.includes('last synced')"));
    }
    // Player keys on a local page with a fake video
    const settingsWin = BrowserWindow.getAllWindows().find((w) => w.webContents === settings);
    if (settingsWin) settingsWin.close();
    await tb.executeJavaScript("api.togglePanel('library', false)");
    const site = win.contentView.children[0].webContents;
    await site.loadFile(path.join(__dirname, 'fixtures', 'video.html'));
    site.focus();
    site.sendInputEvent({ type: 'keyDown', keyCode: 'Right', modifiers: ['control'] });
    await wait(800);
    check('Ctrl+Right seeks 10 s', (await site.executeJavaScript('document.getElementById("v").currentTime')) === 60);
    site.sendInputEvent({ type: 'keyDown', keyCode: ']', modifiers: ['control'] });
    await wait(800);
    check('Ctrl+] speeds up', (await site.executeJavaScript('document.getElementById("v").playbackRate')) === 1.25);
    // Switching to another screen pauses the playing video
    await site.executeJavaScript('document.getElementById("v").play()');
    await tb.executeJavaScript("api.togglePanel('library', true)");
    await wait(800);
    check('opening a panel pauses the video', await site.executeJavaScript('document.getElementById("v").paused'));
    await tb.executeJavaScript("api.togglePanel('library', false)");
    await wait(300);
    await site.executeJavaScript('document.getElementById("v").play()');
    tb.focus();
    await tb.executeJavaScript("document.getElementById('searchInput').focus()");
    await wait(500);
    check('focusing the search box does not pause the video', !(await site.executeJavaScript('document.getElementById("v").paused')));
    await tb.executeJavaScript("document.getElementById('searchInput').value = 'dune'; document.getElementById('searchForm').requestSubmit()");
    await wait(1000);
    check('running a search pauses the video', await site.executeJavaScript('document.getElementById("v").paused'));
    await tb.executeJavaScript("api.searchStop(); api.togglePanel('search', false)");
    await wait(300);

    // Site pop-ups that open by themselves are closed; a search dialog is left open
    await site.loadFile(path.join(__dirname, 'fixtures', 'popup.html'));
    await wait(6000);
    const pops = await site.executeJavaScript("['welcome', 'notice', 'search'].map((id) => !!document.getElementById(id)).join() + '|' + (document.body.dataset.discord || '')");
    check('site pop-ups closed, search dialog kept, Discord link not clicked', pops === 'false,false,true|', pops);
    // A layer on top of the video is closed with its own ×; the player's controls are not touched
    await site.loadFile(path.join(__dirname, 'fixtures', 'overlay.html'));
    await wait(6000);
    const over = await site.executeJavaScript("[!!document.getElementById('ad'), document.body.dataset.cc || '', !!document.getElementById('note')].join()");
    check('pop-up on the video closed, player controls and plain layers kept', over === 'false,,true', over);
    // The "Download" arrow ad inside a player frame (no video yet): its plain × is clicked, the
    // Download link is not
    const pf = site.mainFrame.framesInSubtree.find((f) => f.url.endsWith('overlay-frame.html'));
    const frameAd = pf ? await pf.executeJavaScript("[!!document.getElementById('ad'), document.body.dataset.dl || ''].join()") : 'no frame';
    check('ad over the player frame closed with its ×, Download not clicked', frameAd === 'false,', frameAd);
    // Native alert / confirm boxes ("Verify you are not a bot.") never open, even from a fresh frame
    await site.loadFile(path.join(__dirname, 'fixtures', 'dialog.html'));
    await wait(1500);
    const dlg = await site.executeJavaScript('document.title');
    check('site dialogs never open; confirm() answers Cancel', dlg === 'confirm:false', dlg);

    // Theme
    ipcMain.emit('set-setting', {}, 'theme', 'light');
    await wait(800);
    check('light theme applied', (await tb.executeJavaScript('document.documentElement.dataset.theme')) === 'light');
    ipcMain.emit('set-setting', {}, 'theme', 'dark');

    // Command palette: Ctrl+P, type, Enter
    const findItem = (items, acc) => {
      for (const it of items) {
        if (it.accelerator === acc) return it;
        const sub = it.submenu && findItem(it.submenu.items, acc);
        if (sub) return sub;
      }
      return null;
    };
    const flat = (items) => items.flatMap((it) => [it, ...(it.submenu ? flat(it.submenu.items) : [])]);
    check('menu: check for updates', flat(Menu.getApplicationMenu().items).some((it) => it.label === 'Check for updates…'));
    // Ctrl+Shift+X closes the pop-up the automatic check left open (its × does nothing: hidden)
    findItem(Menu.getApplicationMenu().items, 'CmdOrCtrl+Shift+X').click();
    await wait(1500);
    const forced = await site.executeJavaScript("(() => { const el = document.getElementById('search'); return !el || getComputedStyle(el).display === 'none'; })()");
    check('Ctrl+Shift+X closes the remaining pop-up', forced === true);
    // …but a fixed player layer (an iframe, no close button) is not a pop-up
    await site.loadFile(path.join(__dirname, 'fixtures', 'player.html'));
    await wait(500);
    findItem(Menu.getApplicationMenu().items, 'CmdOrCtrl+Shift+X').click();
    await wait(1500);
    const player = await site.executeJavaScript("getComputedStyle(document.getElementById('theater')).display");
    check('Ctrl+Shift+X leaves a fixed player layer alone', player === 'block', player);
    findItem(Menu.getApplicationMenu().items, 'CmdOrCtrl+P').click();
    await wait(800);
    const pal = page('palette');
    await pal.executeJavaScript("document.getElementById('q').value = 'pornhub'; document.getElementById('q').dispatchEvent(new Event('input'))");
    await wait(200);
    const firstHit = await pal.executeJavaScript("document.querySelectorAll('.palette-item')[1].textContent");
    check('palette finds a site', /Pornhub/.test(firstHit), firstHit);
    await pal.executeJavaScript("document.querySelectorAll('.palette-item')[1].click()");
    await wait(800);
    const selected = await tb.executeJavaScript("document.getElementById('sites').selectedOptions[0].textContent");
    check('palette opens the site', /Pornhub/.test(selected), selected);

    // Sleep timer started from the palette shows its badge in the toolbar
    findItem(Menu.getApplicationMenu().items, 'CmdOrCtrl+P').click();
    await wait(800);
    await page('palette').executeJavaScript("api.paletteRun('act:sleep-15')");
    await wait(500);
    const badge = await tb.executeJavaScript("document.getElementById('sleep').classList.contains('on') && document.getElementById('sleepLeft').textContent");
    check('sleep timer badge shows 15 min', badge === "15'", String(badge));

    // Multi-site search: results of several sites become one card per site; the year filter hides results
    await tb.executeJavaScript("api.togglePanel('search', true)");
    await wait(500);
    const multi = await page('search').executeJavaScript(`(() => {
      run = { id: 'e2e', q: 'Dune', total: 4, done: 4, found: 3, favs: new Set(), favOrder: [], ms: { 0: 1500, 1: 12000 }, results: [] };
      const add = (site, items) => { addSiteCard(site, items); for (const it of items) run.results.push({ site, it }); };
      add(0, [{ title: 'Dune (2021) 1080p', url: 'https://a.example/1', dur: 1500, hd: true }]);
      add(1, [{ title: 'Dune (1984)', url: 'https://b.example/1', dur: 300 }]);
      add(2, [{ title: 'Dune: Part Two', url: 'https://c.example/1', dur: 2400, hd: true }]);
      renderFilters();
      const cards = document.querySelectorAll('.site-card').length;
      const h = document.getElementById('hdOnly'); h.checked = true; h.dispatchEvent(new Event('change'));
      const shown = document.querySelectorAll('.site-card:not([hidden])').length;
      return { cards, shown };
    })()`);
    check('multi-site search: one card per site, HD filter hides non-HD results', multi.cards === 3 && multi.shown === 2, JSON.stringify(multi));
    // "By title" view: each site chip shows how fast that site answered
    const chips = await page('search').executeJavaScript(`(async () => {
      const h = document.getElementById('hdOnly'); h.checked = false; h.dispatchEvent(new Event('change'));
      run.found = 4;
      setView('titles');
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const out = [...document.querySelectorAll('#titleGrid .site-chip')].map((c) => c.textContent).sort();
      setView('sites');
      return out;
    })()`);
    check('by-title view: response time next to the site', chips.some((c) => /1\.5 s/.test(c)) && chips.some((c) => /12 s/.test(c)), JSON.stringify(chips));

    await tb.executeJavaScript("api.togglePanel('search', false)");

    // Library: playlists
    await tb.executeJavaScript("api.togglePanel('library', true)");
    await wait(500);
    // Playlist shared by a friend: known-site items imported, the rest skipped
    const plFile = path.join(dataDir, 'friend.velvet-playlist.json');
    fs.writeFileSync(plFile, JSON.stringify({ type: 'velvet-playlist', version: 1, name: 'Friday night', items: [
      { title: 'Dune', url: 'https://www.pornhub.com/view_video.php?viewkey=e2e', site: 'Pornhub' },
      { title: 'Elsewhere', url: 'https://unknown.example/x', site: '' }] }));
    const imp = await page('library').executeJavaScript('api.playlistImport(' + JSON.stringify(plFile) + ')');
    await wait(500);
    const plShown = await page('library').executeJavaScript("[...document.querySelectorAll('#playlistNav .lib-nav')].map((b) => b.textContent).join('|')");
    check('playlist file imported; unknown-site item kept as pending', imp.ok && imp.count === 1 && imp.pending === 1 && imp.skipped === 0 && /Friday night/.test(plShown), JSON.stringify(imp) + ' ' + plShown);
    await page('library').executeJavaScript('view = ' + JSON.stringify(imp.id) + '; render()');
    const pend = await page('library').executeJavaScript("document.querySelectorAll('.result-cell.pending').length + '|' + !document.getElementById('retryPending').hidden");
    check('pending item shown with a retry button', pend === '1|true', pend);
    await tb.executeJavaScript("api.togglePanel('library', false)");

    // Statistics view
    await tb.executeJavaScript("api.togglePanel('library', true)");
    await page('library').executeJavaScript("document.querySelector('[data-list=stats]').click()");
    await wait(800);
    check('statistics view renders', await page('library').executeJavaScript("document.querySelectorAll('.stat-tile').length === 4 && document.querySelectorAll('.stat-col').length === 7"));
    await tb.executeJavaScript("api.togglePanel('library', false)");

    // Parental lock: hidden group, then the PIN unlocks settings
    const lock = require('../../src/main/lock');
    const bus = require('../../src/main/bus');
    lock.setPin('4821');
    lock.setLockedGroups(['hentai']);
    lock.lockNow();
    bus.emit('sites-changed');
    await wait(800);
    const hentaiShown = await tb.executeJavaScript("[...document.querySelectorAll('#sites optgroup')].some((g) => /hentai/i.test(g.label))");
    check('locked group hidden from the site list', !hentaiShown);
    ipcMain.emit('open-settings');
    await until(() => page('pin') && !page('pin').isLoading(), 20000);
    await wait(300);
    const pin = page('pin');
    check('settings ask for the PIN', !!pin && !page('settings'));
    if (pin) {
      const wrong = await pin.executeJavaScript("api.pinSubmit('0000')");
      check('wrong PIN rejected', wrong.ok === false);
      // The PIN window closes on success, so its pending call may never return
      await pin.executeJavaScript("api.pinSubmit('4821')").catch(() => {});
      await until(() => page('settings') && lock.isUnlocked(), 20000);
      check('right PIN opens settings', !!page('settings') && lock.isUnlocked());
    }

    // Statistics carry the country of the system's region setting, never a made-up value
    const { countryOf } = require('../../src/main/analytics');
    const sysCountry = countryOf(app.getLocaleCountryCode());
    check('analytics country from the region setting', countryOf('tr') === 'TR' && countryOf('419') === '' && countryOf('') === '' && /^([A-Z]{2})?$/.test(sysCountry), JSON.stringify(sysCountry));
    // A newer site list is used at once, without a restart: a new site shows up, a dropped one
    // goes, and every other site keeps its place (the toolbar's value is still the same site)
    {
      const catalog = require('../../src/main/catalog');
      const bus = require('../../src/main/bus');
      const curBefore = await tb.executeJavaScript("document.getElementById('sites').selectedOptions[0] && document.getElementById('sites').selectedOptions[0].textContent");
      const dropped = catalog.sites.find((s) => s.name !== 'Pornhub' && !s.removed && catalog.isEnabled(s));
      const next = catalog.sites.filter((s) => !s.removed && s !== dropped).map((s) => ({ group: s.group, name: s.name, url: s.url, domains: [...s.domains] }));
      next.push({ group: 'movies', name: 'Live Added Site', url: 'https://live-added.example/', domains: ['live-added.example'] });
      const r = catalog.updateSites(next);
      bus.emit('sites-changed');
      await wait(1500);
      const names = await tb.executeJavaScript("[...document.querySelectorAll('#sites option')].map((o) => o.textContent)");
      const curAfter = await tb.executeJavaScript("document.getElementById('sites').selectedOptions[0] && document.getElementById('sites').selectedOptions[0].textContent");
      const shown = names.some((n) => n.includes('Live Added Site'));
      const gone = !names.some((n) => n.trim() === dropped.name);
      check('site list update applied without a restart', r.added === 1 && r.removed === 1 && shown && gone && curAfter === curBefore,
        `${JSON.stringify(r)} | new shown ${shown} | ${dropped.name} gone ${gone} | current ${curBefore} -> ${curAfter}`);
    }
    check('no script errors on local pages', errors.length === 0, errors.join(' | '));
    code = checks.every((c) => c.ok) ? 0 : 1;
  } catch (e) {
    check('test run', false, e.stack);
  }
  const failed = checks.filter((c) => !c.ok);
  if (failed.length) console.log('\nFailed:\n' + failed.map(line).join('\n'));
  console.log(`${checks.length - failed.length}/${checks.length} passed`);
  console.log(code === 0 ? 'E2E PASSED' : 'E2E FAILED');
  // Windows keeps the open data files locked: a folder that cannot be removed must not stop
  // the exit
  for (const dir of [dataDir, syncDir]) { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* still in use */ } }
  app.exit(code);
});
