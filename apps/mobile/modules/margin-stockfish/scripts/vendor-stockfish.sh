#!/bin/sh
# Re-creates ios/stockfish/ from an official Stockfish tag plus Margin's patch.
# Usage: scripts/vendor-stockfish.sh [tag]   (default: sf_19)
# Upgrading: change the tag, re-apply/refresh patches/stockfish-<tag>-margin.patch,
# then run the parity checks described in README.md.
set -eu

TAG="${1:-sf_19}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEST="$ROOT/ios/stockfish"
PATCH="$ROOT/patches/stockfish-$TAG-margin.patch"
WORK="$ROOT/.vendor-work"

rm -rf "$WORK"
git clone --quiet --depth 1 --branch "$TAG" https://github.com/official-stockfish/Stockfish.git "$WORK"
echo "Stockfish $TAG at commit $(git -C "$WORK" rev-parse HEAD)"

# Keep the committed net if it is still the default one.
mkdir -p "$WORK/nets"
[ -d "$DEST/nets" ] && cp "$DEST"/nets/*.nnue "$WORK/nets/" 2>/dev/null || true

rm -rf "$DEST"
mkdir -p "$DEST"
cp -R "$WORK/src" "$DEST/src"
cp "$WORK/Copying.txt" "$WORK/AUTHORS" "$WORK/README.md" "$DEST/"
cp -R "$WORK/nets" "$DEST/nets"
(cd "$DEST" && patch -p1 --forward < "$PATCH")
rm -rf "$WORK"

# Drop nets that are no longer the default, then fetch/verify the default one.
name=$(grep '#define EvalFileDefaultName' "$DEST/src/evaluate.h" | sed 's/.*\(nn-[a-z0-9]\{12\}\.nnue\).*/\1/')
find "$DEST/nets" -name '*.nnue' ! -name "$name" -delete
PODS_TARGET_SRCROOT="$ROOT/ios" "$ROOT/scripts/ensure-net.sh"
echo "Vendored Stockfish $TAG into $DEST"
