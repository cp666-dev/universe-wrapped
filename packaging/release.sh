#!/bin/bash
# Publishes a release that Universe can list: the .lunaaddon and the notarised helper app, on a
# GitHub release tagged v<version> (the version in universe-wrapped/manifest.json).
#
#   NOTARY_PROFILE=<notarytool profile> packaging/release.sh
#
# Needs: a clean checkout of main, Node 22.13+, the LUNA Builder SDK (LUNA_BUILDER_SDK, default
# ~/Library/Application Support/LUNA Builder SDK), the Developer ID certificate, a notarytool
# keychain profile, and gh signed in as the repository's owner.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SDK="${LUNA_BUILDER_SDK:-$HOME/Library/Application Support/LUNA Builder SDK}"
DIST="$ROOT/dist"
fail() { echo "release: $*" >&2; exit 1; }
cd "$ROOT"

[ -n "${NOTARY_PROFILE:-}" ] || fail "set NOTARY_PROFILE (xcrun notarytool store-credentials) so the helper is notarised."
[ "$(git branch --show-current)" = main ] || fail "release from main."
[ -z "$(git status --porcelain)" ] || fail "commit or stash your changes first: a release is the last commit."
[ -f "$SDK/dist/cli.js" ] || fail "no LUNA Builder SDK at $SDK."

VERSION="$(node -p "require('./universe-wrapped/manifest.json').version")"
TAG="v$VERSION"
[ "$(node -p "require('./helper/package.json').version")" = "$VERSION" ] || fail "helper/package.json isn't $VERSION."
grep -q "VERSION = '$VERSION'" helper/server.mjs || fail "helper/server.mjs VERSION isn't $VERSION."
gh release view "$TAG" >/dev/null 2>&1 && fail "$TAG is already released: raise the version first."

echo "== Tests"
(cd universe-wrapped && npm ci --no-audit --no-fund --loglevel=error && npm test)
(cd helper && npm test)

echo "== The Add On"
rm -rf "$DIST" && mkdir -p "$DIST"
(cd universe-wrapped && node "$SDK/dist/cli.js" pack)
# pack refreshes vendor/luna.global.js to the installed SDK; a release must be what's committed.
[ -z "$(git status --porcelain -- universe-wrapped ':!universe-wrapped/*.lunaaddon')" ] || fail "pack changed universe-wrapped/ (a newer SDK?). Test, commit the change, run again."
mv universe-wrapped/universe-wrapped.lunaaddon "$DIST/Universe-Wrapped.lunaaddon"

echo "== Universe's own check"
CHECK="$(mktemp -d)"
gh repo clone uaudio-labs/marketplace "$CHECK" -- --depth 1 -q
python3 -I - "$CHECK/scripts" "$DIST/Universe-Wrapped.lunaaddon" <<'PY'
import sys
sys.path.insert(0, sys.argv[1])
import check_add_on as c
problems, findings = [], []
c.check_file(sys.argv[2], "Universe-Wrapped.lunaaddon", problems, findings)
for p in problems: print("problem:", p)
for f in findings: print("for review:", f)
sys.exit(1 if problems else 0)
PY
rm -rf "$CHECK"

echo "== The helper"
NOTARY_PROFILE="$NOTARY_PROFILE" "$ROOT/packaging/build-helper.sh"

echo "== Release $TAG"
NOTES="$ROOT/packaging/notes/$TAG.md"
[ -f "$NOTES" ] || fail "write the release notes in $NOTES."
gh release create "$TAG" "$DIST/Universe-Wrapped.lunaaddon" "$DIST/Universe-Wrapped-Helper.zip" \
  --title "Universe Wrapped $VERSION" --notes-file "$NOTES" --target main
echo "Released $TAG: $(gh release view "$TAG" --json url --jq .url)"
echo "Submit it in LUNA: Settings > ADD ONS > MARKETPLACE > SUBMIT, with this repository's address."
