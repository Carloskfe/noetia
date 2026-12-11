#!/usr/bin/env bash
# The mobile reader screen in Chromium with stand-ins for the native components. Existing Playwright image, no network.
# usage: run-render.sh <out dir>
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../../../../.." && pwd)"; OUT="$(mkdir -p "$1/screens" && cd "$1" && pwd)"; real() { readlink -f "$1"; }
docker run --rm --network none --ipc=host --memory 2g --user "$(id -u):$(id -g)" -e HOME=/tmp -v "$HERE":/h:ro -v "$ROOT/services/mobile":/mobile:ro \
  -v "$(real "$ROOT/services/mobile/node_modules/expo-av")":/av:ro -v "$(real "$ROOT/services/web/node_modules/react")":/react:ro -v "$(real "$ROOT/services/web/node_modules/react-dom")":/react-dom:ro \
  -v "$(real "$ROOT/services/mobile/node_modules/typescript")":/ts:ro -v "$(ls -d "$ROOT"/node_modules/.pnpm/playwright-core@1.59.1/node_modules/playwright-core)":/pw:ro -v "$OUT":/out \
  mcr.microsoft.com/playwright:v1.59.1-noble node /h/render.mjs /pw /ts /mobile /av /react/umd/react.development.js /react-dom/umd/react-dom.development.js /out
