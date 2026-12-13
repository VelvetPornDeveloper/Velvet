# Velvet

A desktop browser for adult video sites that **searches hundreds of sites at once** (790+ tube sites, full-length videos, JAV, hentai, gay & trans, VR and live cams) and blocks popups, redirects and ads. Built with Electron for Linux, Windows and macOS.

Adults only (18+). Every site in the list is a third-party site; Velvet does not host any content.

- **Search hundreds of sites at once**: one query goes to all 790+ sites in parallel and the results stream into one screen, with saved searches, duration / HD filters and a way back to the results from any video
- **Hands-free sites**: age checks, cookie banners (essential only), site pop-ups and video ads ("Skip ad") are answered automatically
- **Playback**: autoplay, the same volume on every video, the highest quality, playlists that go on to the next video, picture-in-picture, mini player, media keys, sleep timer
- **Privacy**: private mode (no history, cookies cleared on quit), boss key (`Ctrl+Shift+H`), neutral window title, profiles with a PIN and an idle lock
- Continue watching, library and playlists, watch statistics, command palette (`Ctrl+P`), sync between computers through a cloud folder, daily site health check, in-app updates and dark / light themes

The interface is in English.

## Privacy

Anonymous usage statistics use **Google Analytics 4** and are **optional**: on by default, can be turned off at any time in settings. Analytics stays off unless the build is given the Measurement Protocol API secret (`VELVET_GA_SECRET` or `src/data/analytics.local.json`). URLs and search text are never sent.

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
