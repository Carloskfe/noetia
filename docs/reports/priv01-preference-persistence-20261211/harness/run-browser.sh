#!/usr/bin/env bash
# The production build, in the Playwright image already on this computer, without a network. One engine at a time.
# Build first: (cd services/web && NEXT_PUBLIC_API_URL=http://localhost:3000/api NEXT_TELEMETRY_DISABLED=1 ./node_modules/.bin/next build)
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../../../.." && pwd)"; OUT="$(mkdir -p "$2" && cd "$2" && pwd)"; WEB="$ROOT/services/web"; PNPM="$(readlink -f "$ROOT/node_modules")/.pnpm"
SA="$WEB/.next/standalone/services/web"; mkdir -p "$SA/.next/static" "$SA/public"
# Dependencies that are links to another checkout are mounted read-only where the links point.
LINKS=(); for l in $(find "$WEB/.next/standalone" -maxdepth 4 -type l -name node_modules); do T="$(readlink -f "$l")"; LINKS+=(-v "$T:$T:ro"); done
timeout 600 docker run "${LINKS[@]}" --rm --network none --ipc=host --memory 2g --user "$(id -u):$(id -g)" -e HOME=/tmp -v "$HERE":/h:ro -v "$PNPM/playwright-core@1.59.1/node_modules/playwright-core":/pw:ro \
  -v "$WEB":/web:ro -v "$WEB/.next/static":/web/.next/standalone/services/web/.next/static:ro -v "$WEB/public":/web/.next/standalone/services/web/public:ro -v "$OUT":/out \
  mcr.microsoft.com/playwright:v1.59.1-noble node /h/privacy-browser.mjs /pw /web "$1" "/out/browser-$1.json"
