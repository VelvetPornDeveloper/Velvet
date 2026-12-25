// Unexpected errors are written to the console. Nothing is sent anywhere.
const { app } = require('electron');

let installed = false;
function installErrorLog() {
  if (installed) return;
  installed = true;
  // A listener replaces Electron's default error dialog: log it instead and keep running
  process.on('uncaughtException', (err) => console.error('Uncaught exception:', err));
  process.on('unhandledRejection', (reason) => console.error('Unhandled rejection:', reason));
  app.on('render-process-gone', (_e, _wc, details) => {
    if (details.reason !== 'clean-exit') console.error('Page process gone:', details.reason, details.exitCode);
  });
  app.on('child-process-gone', (_e, details) => {
    if (details.reason !== 'clean-exit') console.error('Helper process gone:', details.type, details.reason, details.exitCode);
  });
}

module.exports = { installErrorLog };
