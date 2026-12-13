// Turns an error into short anonymous text for error reports: no file paths, addresses,
// e-mail addresses or long numbers (ids), and within Google Analytics' 100 character limit.
// Pure, so it is tested without Electron.

const MAX = 100;

function clean(text) {
  return String(text || '')
    .split('\n')[0]
    .replace(/[a-z][a-z0-9+.-]*:\/\/\S+/gi, '<url>')          // URLs (http, file, ...)
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '<email>')
    .replace(/(?:[A-Za-z]:)?(?:[\\/][^\\/\s'"`:)]+){2,}/g, '<path>') // /home/x/y, C:\Users\x
    .replace(/\d{5,}/g, '<n>')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX);
}

// Where the error was raised: the first stack frame inside the app's own code, as
// "src/main/x.js:12", or '' when the stack does not show one
function where(stack) {
  for (const line of String(stack || '').split('\n').slice(1)) {
    const m = /[\\/](src[\\/][^\s():]+\.js):(\d+)/.exec(line);
    if (m && !/node_modules/.test(line)) return (m[1].replace(/\\/g, '/') + ':' + m[2]).slice(0, MAX);
  }
  return '';
}

// Error | string | anything -> { name, message, where }
function describe(err) {
  if (err instanceof Error) {
    return { name: clean(err.name || 'Error'), message: clean(err.message), where: where(err.stack) };
  }
  return { name: 'NonError', message: clean(typeof err === 'string' ? err : (() => { try { return JSON.stringify(err); } catch { return String(err); } })()), where: '' };
}

module.exports = { clean, where, describe };
