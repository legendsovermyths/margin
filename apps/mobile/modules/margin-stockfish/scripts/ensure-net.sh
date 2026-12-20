#!/bin/sh
# Makes sure ios/stockfish/nets/ holds the default NNUE net named in
# ios/stockfish/src/evaluate.h (EvalFileDefaultName), verified by its SHA-256
# (Stockfish net names are nn-<first 12 hex digits of sha256>.nnue). Downloads it
# from the official sources if it is missing or invalid (e.g. a Git LFS pointer).
# Runs as a CocoaPods script phase before compiling, and can be run by hand.
set -eu

MODULE_DIR="${PODS_TARGET_SRCROOT:-$(cd "$(dirname "$0")/../ios" && pwd)}"
SRC="$MODULE_DIR/stockfish/src/evaluate.h"
NETS="$MODULE_DIR/stockfish/nets"

name=$(grep '#define EvalFileDefaultName' "$SRC" | sed 's/.*\(nn-[a-z0-9]\{12\}\.nnue\).*/\1/')
[ -n "$name" ] || { echo "error: no EvalFileDefaultName in $SRC" >&2; exit 1; }
file="$NETS/$name"

valid() {
  [ -f "$1" ] && [ "nn-$(shasum -a 256 "$1" | cut -c 1-12).nnue" = "$name" ]
}

if valid "$file"; then
  exit 0
fi

mkdir -p "$NETS"
tmp="$file.download"
for url in "https://tests.stockfishchess.org/api/nn/$name" \
           "https://github.com/official-stockfish/networks/raw/master/$name"; do
  echo "note: downloading $name from $url"
  if curl -fsSL --max-time 600 -o "$tmp" "$url" && valid "$tmp"; then
    mv "$tmp" "$file"
    echo "note: $name downloaded and verified"
    exit 0
  fi
  rm -f "$tmp"
done
echo "error: could not obtain a valid $name (see modules/margin-stockfish/README.md)" >&2
exit 1
