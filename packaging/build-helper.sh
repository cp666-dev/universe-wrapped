#!/bin/bash
# Builds "Universe Wrapped Helper.app": the helper and Node in one signed, universal binary
# (a Node single executable application), so users install nothing else. Opened from Finder it
# installs itself; launchd starts it with --serve.
#
#   packaging/build-helper.sh                  # build and sign
#   NOTARY_PROFILE=<profile> packaging/build-helper.sh   # also notarise and staple
#
# Needs: Node 22.13+ (the one it embeds), the "Developer ID Application" certificate in the
# keychain (SIGN_ID to choose another), and for notarising a notarytool keychain profile
# (xcrun notarytool store-credentials).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/dist"
WORK="$OUT/helper-build"
APP="$OUT/Universe Wrapped Helper.app"
ZIP="$OUT/Universe-Wrapped-Helper.zip"
NODE="${NODE:-$(command -v node)}"
NODE_VERSION="$("$NODE" -p process.version)"
SIGN_ID="${SIGN_ID:-$(security find-identity -v -p codesigning | sed -n 's/.*"\(Developer ID Application:[^"]*\)".*/\1/p' | head -1)}"
FUSE=NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2
VERSION="$("$NODE" -p "require('$ROOT/helper/package.json').version")"

[ -n "$SIGN_ID" ] || { echo "No Developer ID Application certificate in the keychain." >&2; exit 1; }
echo "Node $NODE_VERSION, signing as $SIGN_ID"
rm -rf "$WORK" "$APP" "$ZIP"
mkdir -p "$WORK"

# 1. The helper as one CommonJS file (a single executable runs one script).
npx --yes esbuild@0.25 "$ROOT/helper/sea-main.mjs" --bundle --platform=node --format=cjs --target=node22 \
  --outfile="$WORK/helper.cjs" --log-level=warning

# 2. The blob Node injects. No code cache, so one blob serves both architectures. Paths are
#    relative and it's made from inside $WORK: the blob records "main" as the script's name, and
#    an absolute one would put this Mac's home folder in every copy of the app.
cat > "$WORK/sea-config.json" <<JSON
{ "main": "helper.cjs", "output": "helper.blob", "disableExperimentalSEAWarning": true, "useCodeCache": false }
JSON
(cd "$WORK" && "$NODE" --experimental-sea-config sea-config.json)

# 3. Node for Apple silicon (this one, if it's arm64) and for Intel (from nodejs.org), each with the blob.
fetch_node() { # arch -> path of that arch's node binary
  local arch="$1" dir="$WORK/node-$1"
  if [ "$(uname -m)" = "$arch" ] || { [ "$arch" = arm64 ] && file "$NODE" | grep -q arm64; }; then cp "$NODE" "$WORK/node-$arch.bin"; echo "$WORK/node-$arch.bin"; return; fi
  mkdir -p "$dir"
  curl -fsSL "https://nodejs.org/dist/$NODE_VERSION/node-$NODE_VERSION-darwin-${arch/x86_64/x64}.tar.gz" | tar -xz -C "$dir" --strip-components=2 "node-$NODE_VERSION-darwin-${arch/x86_64/x64}/bin/node"
  cp "$dir/node" "$WORK/node-$arch.bin"
  echo "$WORK/node-$arch.bin"
}
for arch in arm64 x86_64; do
  bin="$(fetch_node $arch)"
  codesign --remove-signature "$bin"
  npx --yes postject@1.0.0-alpha.6 "$bin" NODE_SEA_BLOB "$WORK/helper.blob" --sentinel-fuse "$FUSE" --macho-segment-name NODE_SEA >/dev/null
done
lipo -create "$WORK/node-arm64.bin" "$WORK/node-x86_64.bin" -output "$WORK/universe-wrapped-helper"

# 4. The app.
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cp "$WORK/universe-wrapped-helper" "$APP/Contents/MacOS/universe-wrapped-helper"
ICONSET="$WORK/AppIcon.iconset"
mkdir -p "$ICONSET"
for s in 16 32 128 256 512; do
  sips -z $s $s "$ROOT/art/icon-1024.png" --out "$ICONSET/icon_${s}x${s}.png" >/dev/null
  sips -z $((s * 2)) $((s * 2)) "$ROOT/art/icon-1024.png" --out "$ICONSET/icon_${s}x${s}@2x.png" >/dev/null
done
iconutil -c icns "$ICONSET" -o "$APP/Contents/Resources/AppIcon.icns"
cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>Universe Wrapped Helper</string>
  <key>CFBundleDisplayName</key><string>Universe Wrapped Helper</string>
  <key>CFBundleIdentifier</key><string>com.cp.universewrapped.helper</string>
  <key>CFBundleExecutable</key><string>universe-wrapped-helper</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$VERSION</string>
  <key>CFBundleVersion</key><string>$VERSION</string>
  <key>LSMinimumSystemVersion</key><string>12.0</string>
  <key>LSUIElement</key><true/>
  <key>NSHumanReadableCopyright</key><string>MIT licence. github.com/cp666-dev/universe-wrapped</string>
</dict>
</plist>
PLIST

# 5. Signed with the hardened runtime, as notarisation requires.
codesign --force --options runtime --timestamp --entitlements "$ROOT/packaging/entitlements.plist" --sign "$SIGN_ID" "$APP/Contents/MacOS/universe-wrapped-helper"
codesign --force --options runtime --timestamp --entitlements "$ROOT/packaging/entitlements.plist" --sign "$SIGN_ID" "$APP"
codesign --verify --strict --deep "$APP"

# 6. Notarised and stapled, so it opens without a warning on any Mac.
ditto -c -k --keepParent "$APP" "$ZIP"
if [ -n "${NOTARY_PROFILE:-}" ]; then
  xcrun notarytool submit "$ZIP" --keychain-profile "$NOTARY_PROFILE" --wait
  xcrun stapler staple "$APP"
  rm "$ZIP"
  ditto -c -k --keepParent "$APP" "$ZIP"
  spctl --assess --type execute --verbose "$APP"
else
  echo "Not notarised (set NOTARY_PROFILE to notarise)."
fi
rm -rf "$WORK"
echo "Built $ZIP ($(du -h "$ZIP" | cut -f1))"
