// In-app updates for the packages electron-updater cannot replace (features/updates.js): the
// unsigned macOS app, the portable Windows .exe and the Linux .deb. The new package is downloaded
// from the GitHub release; the macOS app and the portable .exe are swapped by a small script
// once the app has quit (with the system's administrator prompt when the app folder is not
// writable), the .deb is installed with pkexec (the system's password prompt).
// Pure helpers: which package this is, which release file it needs, the swap scripts.
const path = require('path');

const REPO = 'VelvetPornDeveloper/Velvet';

// 'mac' | 'portable' | 'deb' | null (null: electron-updater's job, or not updatable in place)
function packageKind({ platform, env = {}, execPath = '', packaged, signedMac }) {
  if (!packaged) return null;
  if (platform === 'darwin') return signedMac ? null : (appBundle(execPath) ? 'mac' : null);
  if (platform === 'win32') return env.PORTABLE_EXECUTABLE_FILE ? 'portable' : null;
  if (platform === 'linux') return !env.APPIMAGE && execPath.startsWith('/opt/') ? 'deb' : null;
  return null;
}

// Release file for a package kind, or null when the release has none for this machine
function assetName(kind, version, arch) {
  if (kind === 'mac') return ['arm64', 'x64'].includes(arch) ? `Velvet-${version}-mac-${arch}.zip` : null;
  if (kind === 'portable') return `Velvet-${version}-win-portable.exe`;
  if (kind === 'deb') return arch === 'x64' ? `Velvet-${version}-linux-amd64.deb` : null;
  return null;
}

const assetUrl = (version, name) => `https://github.com/${REPO}/releases/download/v${version}/${encodeURIComponent(name)}`;

// /Applications/Velvet.app/Contents/MacOS/Velvet -> /Applications/Velvet.app
function appBundle(execPath) {
  const m = /^(.*?\.app)\/Contents\/MacOS\/[^/]+$/.exec(String(execPath));
  return m ? m[1] : null;
}

// macOS runs a downloaded app that was never moved from a read-only, random place
// ("App Translocation"): it cannot be replaced there
const translocated = (bundle) => /\/AppTranslocation\//.test(String(bundle));

const sh = (s) => "'" + String(s).replace(/'/g, "'\\''") + "'";

// Puts the new bundle in place of the old one (or where there was none); the old one comes back
// if that fails. Drops the download quarantine. Runs as the user or, through macScript, as admin.
function macSwapScript({ oldApp, newApp }) {
  const o = sh(oldApp), n = sh(newApp), b = sh(oldApp + '.old');
  return [
    '#!/bin/sh',
    `rm -rf ${b}`,
    `if [ -e ${o} ]; then mv ${o} ${b} || exit 1; fi`,
    `if ditto ${n} ${o}; then rm -rf ${b}; else rm -rf ${o}; if [ -e ${b} ]; then mv ${b} ${o}; fi; exit 1; fi`,
    `xattr -dr com.apple.quarantine ${o} 2>/dev/null`,
    `rm -rf ${n}`,
    '',
  ].join('\n');
}

// Waits for the app to quit, runs the swap script (admin: behind macOS's administrator password
// prompt, for an app folder the user cannot write to), then opens the app: the new version, or
// the old one when the swap was cancelled or failed
function macScript({ pid, oldApp, swapFile, admin }) {
  const run = admin
    ? `osascript -e 'on run argv' -e 'do shell script "/bin/sh " & quoted form of (item 1 of argv) with administrator privileges' -e 'end run' ${sh(swapFile)}`
    : `/bin/sh ${sh(swapFile)}`;
  return [
    '#!/bin/sh',
    `while kill -0 ${Number(pid)} 2>/dev/null; do sleep 0.5; done`,
    run,
    `rm -f ${sh(swapFile)}`,
    `open ${sh(oldApp)}`,
    'rm -f "$0"',
    '',
  ].join('\n');
}

// Where the update goes when the running app cannot be replaced in place: macOS runs an app that
// was never moved out of Downloads from a read-only copy, so the new one goes to Applications
const macTarget = (bundle) => (translocated(bundle) ? '/Applications/' + path.posix.basename(bundle) : bundle);

// Waits until the running .exe can be replaced (it is locked while the app runs), then starts
// the new one; gives up after about two minutes and keeps the old one. For a folder the user
// cannot write to it runs elevated (portableElevateArgs).
function portableScript({ target, newExe }) {
  const q = (s) => '"' + String(s).replace(/"/g, '') + '"';
  return [
    '@echo off',
    'set n=0',
    ':wait',
    'timeout /t 1 /nobreak >nul',
    `move /y ${q(newExe)} ${q(target)} >nul 2>&1 && goto done`,
    'set /a n+=1',
    'if %n% lss 120 goto wait',
    `del ${q(newExe)}`,
    'goto end',
    ':done',
    `start "" ${q(target)}`,
    ':end',
    '(goto) 2>nul & del "%~f0"',
    '',
  ].join('\r\n');
}

// PowerShell arguments that run the swap script behind Windows' administrator prompt (UAC)
const portableElevateArgs = (script) => ['-NoProfile', '-NonInteractive', '-Command',
  `Start-Process -FilePath cmd.exe -ArgumentList '/c "${String(script).replace(/["']/g, '')}"' -Verb RunAs -WindowStyle Hidden`];

// Runs the installer in its own session (setsid), not as a plain child of the app: if the app
// quits, crashes or its terminal is closed while dpkg is unpacking, dpkg still finishes instead
// of leaving the package half-installed. Resolves on exit code 0. pkexec exits with 126 / 127
// when the password prompt is cancelled or refused.
function runInOwnSession(cmd, args, spawn = require('child_process').spawn) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { detached: true, stdio: 'ignore' });
    p.on('error', reject);
    p.on('exit', (code, signal) => {
      if (code === 0) return resolve();
      const why = code === 126 || code === 127 ? 'the password prompt was cancelled' : signal ? 'stopped by ' + signal : 'exit code ' + code;
      reject(new Error(cmd + ': ' + why));
    });
  });
}

// pkexec arguments that install a downloaded .deb (Linux only: always a POSIX path)
const debInstallArgs = (file) => ['dpkg', '-i', path.posix.resolve(file)];

module.exports = { packageKind, assetName, assetUrl, appBundle, translocated, macTarget, macSwapScript, macScript, portableScript, portableElevateArgs, debInstallArgs, runInOwnSession };
