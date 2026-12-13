// Main window: toolbar page on top, the site view below it, and panels (search, library)
// that are shown in place of the site view while open.
const { BrowserWindow, WebContentsView, ipcMain, screen } = require('electron');
const paths = require('./paths');
const bus = require('./bus');
const { ownWindows, lockLocalPage } = require('./security');

const BAR = 44; // toolbar height
const PANELS = ['search', 'library'];

const webPrefs = (withPreload) => ({
  contextIsolation: true, sandbox: true, nodeIntegration: false,
  ...(withPreload ? { preload: paths.preload } : {}),
});

function createMainWindow({ partition } = {}) {
  // Size from the screen: 90% of the work area, capped, so the toolbar fits on one line
  const area = screen.getPrimaryDisplay().workAreaSize;
  const win = new BrowserWindow({
    width: Math.min(1680, Math.round(area.width * 0.9)),
    height: Math.min(1000, Math.round(area.height * 0.9)),
    minWidth: 900,
    minHeight: 500,
    center: true,
    title: 'Velvet',
    autoHideMenuBar: true,
    backgroundColor: require('./i18n').resolvedTheme() === 'light' ? '#f5f6f8' : '#15161a',
    webPreferences: webPrefs(true),
  });
  ownWindows.add(win);
  win.loadFile(paths.page('toolbar'));

  // Site content (no preload: streaming sites never get access to the app API). No alert /
  // confirm / prompt boxes: ad scripts use them ("Verify you are not a bot" → OK opens an ad) and
  // reach the native ones through a fresh about:blank frame, past any page-level override;
  // confirm() answers Cancel.
  const view = new WebContentsView({ webPreferences: { ...webPrefs(false), disableDialogs: true, ...(partition ? { partition } : {}) } });
  win.contentView.addChildView(view);
  const wc = view.webContents;

  const panels = {};
  for (const name of PANELS) {
    const p = new WebContentsView({ webPreferences: webPrefs(true) });
    p.setVisible(false);
    win.contentView.addChildView(p);
    p.webContents.loadFile(paths.page(name));
    lockLocalPage(p.webContents);
    panels[name] = p;
  }

  // Command palette: floats above the site view, hidden until Ctrl+P
  const palette = new WebContentsView({ webPreferences: webPrefs(true) });
  palette.setVisible(false);
  palette.setBackgroundColor('#00000000');
  win.contentView.addChildView(palette);
  palette.webContents.loadFile(paths.page('palette'));
  lockLocalPage(palette.webContents);
  let paletteOpen = false;

  let htmlFullscreen = false;
  // Closing the main window ends the app. The views' pages are not destroyed with the window
  // by Electron, so a playing video would go on without any window: silence and close them.
  win.on('close', () => { if (!view.webContents.isDestroyed()) view.webContents.setAudioMuted(true); });
  win.on('closed', () => {
    for (const v of [view, ...Object.values(panels), palette]) {
      if (!v.webContents.isDestroyed()) v.webContents.close();
    }
    bus.emit('main-closed');
  });

  let activePanel = null; // null = site view
  let mini = null;        // { bounds } while the mini player is on

  const layout = () => {
    const [w, h] = win.getContentSize();
    const top = htmlFullscreen ? 0 : BAR;
    view.setBounds({ x: 0, y: top, width: w, height: h - top });
    for (const p of Object.values(panels)) p.setBounds({ x: 0, y: BAR, width: w, height: h - BAR });
    const pw = Math.min(680, w - 40), ph = Math.min(460, h - BAR - 60);
    palette.setBounds({ x: Math.round((w - pw) / 2), y: BAR + 24, width: pw, height: Math.max(120, ph) });
  };

  function setPalette(open) {
    if (open === paletteOpen) return;
    paletteOpen = open;
    palette.setVisible(open);
    if (open) {
      layout();
      palette.webContents.focus();
      palette.webContents.send('palette-open');
    } else if (activePanel) panels[activePanel].webContents.focus();
    else wc.focus();
  }
  // Clicking anywhere else closes it
  palette.webContents.on('blur', () => setPalette(false));
  win.on('resize', () => layout());
  layout();

  // When a video goes fullscreen, let the site view cover the whole window
  wc.on('enter-html-full-screen', () => { htmlFullscreen = true; win.setFullScreen(true); layout(); });
  wc.on('leave-html-full-screen', () => { htmlFullscreen = false; win.setFullScreen(false); layout(); });

  // Show a panel by name, or the site view when name is null
  function showPanel(name) {
    if (name && !panels[name]) return;
    if (name === activePanel) return;
    const fromSite = !activePanel;
    activePanel = name;
    // Leaving the site view for a panel: the video behind it should not keep playing
    if (name && fromSite) bus.emit('site-hidden');
    view.setVisible(!name);
    for (const [n, p] of Object.entries(panels)) p.setVisible(n === name);
    layout();
    if (name) { panels[name].webContents.focus(); panels[name].webContents.send('panel-shown'); }
    else wc.focus();
    bus.emit('panel-shown', name);
    bus.emit('state');
  }
  const togglePanel = (name) => showPanel(activePanel === name ? null : name);

  ipcMain.on('toggle-panel', (_e, name, open) => {
    if (!panels[name]) return;
    if (open === undefined) togglePanel(name); else showPanel(open ? name : null);
  });

  // Mini player: small always-on-top window in the bottom corner, toolbar reduced to one button
  function toggleMini() {
    if (mini) {
      win.setAlwaysOnTop(false);
      win.setBounds(mini.bounds);
      mini = null;
    } else {
      showPanel(null);
      if (win.isFullScreen()) win.setFullScreen(false);
      if (win.isMaximized()) win.unmaximize();
      mini = { bounds: win.getBounds() };
      const area = screen.getDisplayMatching(mini.bounds).workArea;
      const w = 480, h = 270 + BAR;
      win.setAlwaysOnTop(true, 'floating');
      win.setBounds({ x: area.x + area.width - w - 16, y: area.y + area.height - h - 16, width: w, height: h });
    }
    layout();
    bus.emit('state');
  }

  const send = (contents, ch, payload) => { if (!contents.isDestroyed()) contents.send(ch, payload); };

  return {
    win, view, wc, panels,
    get activePanel() { return activePanel; },
    get mini() { return !!mini; },
    togglePalette: () => setPalette(!paletteOpen),
    closePalette: () => setPalette(false),
    toggleMini,
    showPanel,
    togglePanel,
    focusToolbarSearch: () => { win.webContents.focus(); send(win.webContents, 'focus-toolbar-search'); },
    toToolbar: (ch, payload) => send(win.webContents, ch, payload),
    toPanel: (name, ch, payload) => send(panels[name].webContents, ch, payload),
    toPanels: (ch, payload) => { for (const p of Object.values(panels)) send(p.webContents, ch, payload); },
  };
}

module.exports = { createMainWindow };
