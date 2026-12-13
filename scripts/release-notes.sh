#!/usr/bin/env bash
# Writes the release notes for <tag> (Markdown) to stdout: the body of the "Release x.y.z"
# commit, then the subjects of the other commits since the previous v* tag.
# Usage: scripts/release-notes.sh v1.2.3 [commit]   (commit defaults to HEAD; needs full history)
set -euo pipefail
tag="$1"
head="${2:-HEAD}"
repo="${GITHUB_REPOSITORY:-VelvetPornDeveloper/Velvet}"
prev="$(git describe --tags --abbrev=0 --match 'v*' "${head}^" 2>/dev/null || true)"
range="${prev:+$prev..}$head"

release_body=""
changes=""
while IFS= read -r sha; do
  subject="$(git log -1 --format=%s "$sha")"
  if [[ "$subject" =~ ^Release\ [0-9] && -z "$release_body" ]]; then
    release_body="$(git log -1 --format=%b "$sha" | grep -v '^Co-Authored-By:' | sed -e :a -e '/^\n*$/{$d;N;ba' -e '}')"
  elif [[ ! "$subject" =~ ^Release\ [0-9] ]]; then
    changes+="- ${subject}"$'\n'
  fi
done < <(git rev-list --no-merges "$range")

if [[ -n "$release_body" ]]; then printf '%s\n\n' "$release_body"; fi
if [[ -n "$changes" ]]; then printf '### Changes\n\n%s\n' "$changes"; fi
if [[ -n "$prev" ]]; then printf '**Full changelog**: https://github.com/%s/compare/%s...%s\n' "$repo" "$prev" "$tag"; fi
