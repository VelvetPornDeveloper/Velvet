# Contributing to Velvet

Thanks for helping. Bug reports, site list fixes, translations and code are all welcome.
Open an issue first for anything bigger than a small fix, so we can agree on the approach.

## Running the app

Requirements: Node.js 20+ and npm.

```bash
npm install          # install dependencies
npm start            # run the app in development mode
npm test             # unit tests (node --test test/*.test.js)
npm run test:e2e     # end-to-end smoke test in Electron (network blocked, temporary data folder)
```

On Linux without a display, run the end-to-end test under a virtual one:

```bash
xvfb-run -a npm run test:e2e
```

On Ubuntu 24.04 Chromium's sandbox may also need
`sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0` (CI does the same).
Packaging scripts are in `package.json` (`npm run dist:linux`, `dist:win`, `dist:mac`).

## Project rules

- **English in the code.** Code, comments, identifiers, log messages and commit messages are written in English.
- **English only.** Text shown in the app comes from `src/locales/en.json`, never hard-coded. The app has
  no other languages.
- **Privacy.** No telemetry beyond the anonymous statistics described in
  [README.md](README.md#privacy) (optional, Google Analytics 4, same consent for error
  reports). Never send URLs or search text, never write search history to disk, and keep file paths,
  addresses and ids out of error reports.
- Keep pull requests focused: one fix or feature per pull request.

## Adding or fixing a site

The site list is `src/data/sites.js`, one entry per site:

```js
{ group: "adultTubes", name: "ExampleSite", url: "https://example.site/", domains: ["example.site", "example-mirror.to"] },
```

- `group`: one of the existing group ids (`adultTubes`, `adultFull`, `jav`, `hentai`, `adultLgbt`, `adultVr`, `liveCams`, `other`). Its display name is the `group_<id>` key
  in `src/locales/en.json`, so a new group needs that key there.
- `name`: the name shown in the app.
- `url`: the address the site opens at.
- `domains`: the site itself plus its mirror domains; navigation is allowed only to these.
- Keep it a plain list of `{ group, name, url, domains }` with string values: installed apps download this
  file as data and skip it if the format is wrong.

Every site must be a legal adult site with adult performers only.

Once a change to `sites.js` is merged into `main`, installed apps pick it up within six hours, without a
release. If you are not sure about a site, open a "Site list" issue instead.

## Pull request checklist

- [ ] `npm test` passes.
- [ ] `npm run test:e2e` passes (`xvfb-run -a npm run test:e2e` on Linux without a display).
- [ ] New or changed strings are in `src/locales/en.json`.
- [ ] `README.md` is updated if behavior changed.
- [ ] Code, comments and commit messages are in English.
- [ ] Nothing new is sent off the computer (no URLs, no search text, no new telemetry).

## Releases

Releases are made by the maintainer. GitHub Actions (`.github/workflows/build.yml`) builds and publishes a
release when the version in `package.json` changes on `main` (there is no `v<version>` tag yet). Do not
bump the version in your pull request.

## License

By contributing you agree that your contribution is licensed under the [MIT License](LICENSE).
