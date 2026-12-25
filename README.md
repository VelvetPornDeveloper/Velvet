# Velvet

A desktop browser for adult video sites that **searches hundreds of sites at once** (830+ tube sites, full-length videos, JAV, hentai, gay & trans, VR and live cams) and blocks popups, redirects and ads. Built with Electron for Linux, Windows and macOS.

Adults only (18+). Every site in the list is a third-party site; Velvet does not host any content.

- **Search hundreds of sites at once**: one query goes to all 830+ sites in parallel and the results stream into one screen, with saved searches, duration / HD filters and a way back to the results from any video
- **Hands-free sites**: age checks, cookie banners (essential only), site pop-ups and video ads ("Skip ad") are answered automatically
- **Playback**: autoplay, the same volume on every video, the highest quality, playlists that go on to the next video, picture-in-picture, mini player, media keys, sleep timer
- **Proxy and Tor**: send everything through an HTTP, HTTPS or SOCKS5 proxy or Tor, with a connection test, plus DNS-over-HTTPS
- **Privacy**: private mode (no history, cookies cleared on quit), boss key (`Ctrl+Shift+H`), neutral window title, profiles with a PIN and an idle lock
- Continue watching, library and playlists, watch statistics, command palette (`Ctrl+P`), sync between computers through a cloud folder, daily site health check, in-app updates and dark / light themes

The interface is in English.

## Privacy

Velvet has no analytics, telemetry or error reporting. History, statistics and settings stay on your computer. The app itself only goes online to check for a new version, load the site list and block lists, check whether sites work and, when you press the button, test your connection.

## Install

Download the package for your system from the [latest release](https://github.com/VelvetPornDeveloper/Velvet/releases/latest).

The app checks for new versions and shows what changed; the Windows installer and the Linux AppImage update themselves. The site list (`src/data/sites.js`) updates on every platform without a new version.

## Quick start

```bash
npm install
npm start
npm test             # unit tests
npm run test:e2e     # end-to-end test
```

## Buy me a coffee ☕

Velvet is free. If you like it, a small tip keeps it going:

| Coin | Address |
|---|---|
| Ethereum (ETH) | `0x3004EAae92228F5aa64DbCaCba2dAC150a1dD328` |
| Bitcoin (BTC) | `3QcjBcSeupxHy31U7e6nvpFWscgdrtNjNF` |

License: [MIT](LICENSE)
