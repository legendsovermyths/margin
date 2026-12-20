#!/bin/sh
# Build Margin.app and a DMG for Apple Silicon, with Stockfish bundled.
# electron-builder makes the .app; it is then signed ad hoc and put in a DMG,
# so the DMG contains the signed app.
#   npm run package            (output in dist/)
set -e
cd "$(dirname "$0")/.."

SF="${STOCKFISH_PATH:-$(command -v stockfish || echo /opt/homebrew/bin/stockfish)}"
SF_REAL="$(python3 -c 'import os,sys; print(os.path.realpath(sys.argv[1]))' "$SF")"
if [ ! -x "$SF_REAL" ]; then
  echo "Stockfish not found. Install it with: brew install stockfish (or set STOCKFISH_PATH)" >&2
  exit 1
fi
rm -rf build/engine && mkdir -p build/engine
cp "$SF_REAL" build/engine/stockfish
chmod 755 build/engine/stockfish
# Stockfish is GPLv3: ship its licence alongside the binary.
for f in Copying.txt AUTHORS; do
  [ -f "$(dirname "$SF_REAL")/../$f" ] && cp "$(dirname "$SF_REAL")/../$f" build/engine/
done

npm run build
# Electron is installed in the workspace root, where electron-builder doesn't look for its version.
ELECTRON_VERSION="$(node -p 'require("electron/package.json").version')"
npx electron-builder --mac --arm64 --publish never -c.electronVersion="$ELECTRON_VERSION"

# No Apple Developer ID here: sign ad hoc so the app runs on this Mac (Apple Silicon requires a signature).
APP="dist/mac-arm64/Margin.app"
codesign --force --deep --sign - "$APP"
codesign --verify --deep --strict "$APP" && echo "signed (ad hoc): $APP"

VERSION="$(node -p 'require("./package.json").version')"
DMG="dist/Margin-$VERSION-arm64.dmg"
STAGE="$(mktemp -d)"
cp -R "$APP" "$STAGE/"
ln -s /Applications "$STAGE/Applications"
rm -f "$DMG"
hdiutil create -volname Margin -srcfolder "$STAGE" -format UDZO -quiet "$DMG"
rm -rf "$STAGE"
echo "dmg: $DMG"
