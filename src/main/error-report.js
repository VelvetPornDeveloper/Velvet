// Anonymous error reports, sent as "app_error" events with the usage statistics (only when the
// user allowed those, see analytics.js). Each report holds the error's type, a cleaned first
// line of its message (no paths, addresses or ids: services/error-text.js), where in the app's
// code it happened, the app version and the platform.
//
// Reported: uncaught exceptions and unhandled promise rejections in the main process, and
// page or helper processes that crash. The same error is sent once per run, at most 10 in all.
const { app } = require('electron');
const analytics = require('./analytics');
const { describe, clean } = require('./services/error-text');

const MAX_PER_RUN = 10;
const sent = new Set();

function report(kind, info) {
  const key = kind + '|' + info.name + '|' + info.message + '|' + info.where;
  if (sent.has(key) || sent.size >= MAX_PER_RUN) return;
  sent.add(key);
  analytics.track('app_error', {
    kind,
    error_name: info.name,
    error_message: info.message,
    error_where: info.where,
    platform: process.platform,
  });
}

const reportError = (kind, err) => {
  try { report(kind, describe(err)); } catch { /* never throw from the reporter */ }
};

let installed = false;
function installErrorReporting() {
  if (installed) return;
  installed = true;
  // A listener replaces Electron's default error dialog: log it instead and keep running
  process.on('uncaughtException', (err) => {
    console.error('Uncaught exception:', err);
    reportError('uncaught', err);
  });
  process.on('unhandledRejection', (reason) => {
    console.error('Unhandled rejection:', reason);
    reportError('rejection', reason);
  });
  app.on('render-process-gone', (_e, wc, details) => {
    if (details.reason === 'clean-exit') return;
    let page = 'site';
    try { if (wc.getURL().startsWith('file:')) page = 'app'; } catch { /* destroyed */ }
    report('renderer_gone', { name: clean(details.reason), message: 'exit ' + details.exitCode, where: page });
  });
  app.on('child-process-gone', (_e, details) => {
    if (details.reason === 'clean-exit') return;
    report('process_gone', { name: clean(details.reason), message: clean(details.type + ' exit ' + details.exitCode), where: clean(details.name || '') });
  });
}

module.exports = { installErrorReporting, reportError };
