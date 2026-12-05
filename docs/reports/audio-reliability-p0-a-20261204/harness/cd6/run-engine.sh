#!/usr/bin/env bash
# NEM-027 C/D-6 (copy of harness/cd4/engines/run-engine.sh; image and container names changed only) — one engine against a disposable local MinIO on an internal network (no internet).
# Firefox/WebKit run in the TEST-ONLY sink image (PulseAudio null sink started inside the container, unprivileged);
# Chromium runs in the unmodified Playwright image (PulseAudio slowed its AudioContext clock to 0.61x: probe evidence).
# usage: run-engine.sh <chromium|firefox|webkit|range> <staging-dir> <out-dir> <playwright-core-dir> [only-prefixes]
set -uo pipefail
E="$1"; ST="$2"; OUT="$3"; PWC="$4"; ONLY="${5:-}"; HERE="$(cd "$(dirname "$0")/../cd4/engines" && pwd)"
NET=nem027-cd6-net; MN=nem027-cd6-minio; PWN=nem027-cd6-pw
USER_="q$(head -c 8 /dev/urandom | od -An -tx1 | tr -d ' \n')"; PASS_="$(head -c 18 /dev/urandom | od -An -tx1 | tr -d ' \n')"
cleanup() { docker rm -f "$MN" "$PWN" >/dev/null 2>&1; docker network rm "$NET" >/dev/null 2>&1; }
cleanup; trap cleanup EXIT
docker network create --internal "$NET" >/dev/null
docker run -d --name "$MN" --network "$NET" --memory 256m -e MINIO_ROOT_USER="$USER_" -e MINIO_ROOT_PASSWORD="$PASS_" -v "$ST":/fx:ro minio/minio:latest server /data >/dev/null
for i in $(seq 1 30); do docker exec "$MN" mc alias set q http://127.0.0.1:9000 "$USER_" "$PASS_" >/dev/null 2>&1 && break; sleep 1; done
docker exec "$MN" sh -c "mc mb -q q/qual && mc anonymous set download q/qual >/dev/null && \
  for f in /fx/*; do case \$f in *.mp3) t=audio/mpeg;; *.wav) t=audio/wav;; *.html) t=text/html;; *.json) t=application/json;; *.js) t=text/javascript;; *) t=application/octet-stream;; esac; \
  mc cp -q --attr \"Content-Type=\$t\" \"\$f\" q/qual/ >/dev/null || exit 1; done" || { echo "upload failed"; exit 3; }
mkdir -p "$OUT"
case "$E" in
  range) docker run --rm --name "$PWN" --network "$NET" -v "$HERE":/h:ro -v "$ST":/st:ro -v "$OUT":/out --user "$(id -u):$(id -g)" \
           mcr.microsoft.com/playwright:v1.59.1-noble node /h/range.mjs "http://$MN:9000/qual/" /st /out/range.json \
           filipenses-localdev.A2v2.mp3 J-mpeg1-44k-stereo-concat.A2v2.mp3 N-mpeg2-24k-mono-concat.A2v2.mp3 L-mpeg25-8k-mono-concat.A2v2.mp3 I-single-file.A2v2.mp3 ;;
  chromium) docker run --rm --name "$PWN" --network "$NET" --ipc=host --user "$(id -u):$(id -g)" -e HOME=/tmp -e NEM027_ONLY="$ONLY" \
           -v "$HERE":/h:ro -v "$PWC":/pwc:ro -v "$OUT":/out mcr.microsoft.com/playwright:v1.59.1-noble node /h/engines.mjs /pwc chromium "http://$MN:9000/qual/" "/out/chromium.json" ;;
  firefox|webkit) docker run --rm --name "$PWN" --network "$NET" --ipc=host --user "$(id -u):$(id -g)" -e HOME=/tmp -e NEM027_ONLY="$ONLY" \
           -v "$HERE":/h:ro -v "$PWC":/pwc:ro -v "$OUT":/out nem027-cd6-pw-sink:test start-sink.sh node /h/engines.mjs /pwc "$E" "http://$MN:9000/qual/" "/out/$E.json" ;;
esac
