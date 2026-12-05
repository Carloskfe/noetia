#!/usr/bin/env bash
# NEM-027 B.1 — end-to-end qualification of prod-readonly-audio-identity.js (local only).
# usage: run.sh <fixture-dir> <api-image> <output-dir> <expected.json>
# INTERNAL docker network (no outside access), disposable postgres:16-alpine, one container from
# <api-image> running the A.1 fake S3 + this tool. Everything is removed afterwards.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; B1="$HERE/../.."; H="$B1/.."
FX="$(cd "$1" && pwd)"; IMG="$2"; OUT="$(mkdir -p "$3" && cd "$3" && pwd)"; EXP="$(cd "$(dirname "$4")" && pwd)/$(basename "$4")"
rm -f "$OUT"/*
NET=nem027-b1-idq; PG=nem027-b1-idq-pg; ND=nem027-b1-idq-node
cleanup() { docker rm -f "$PG" "$ND" >/dev/null 2>&1 || true; docker network rm "$NET" >/dev/null 2>&1 || true; }
cleanup; trap cleanup EXIT
docker network create --internal "$NET" >/dev/null
docker run -d --name "$PG" --network "$NET" --network-alias pg --memory 256m -e POSTGRES_PASSWORD=db-password-SENTINEL-b1 -e POSTGRES_DB=idq postgres:16-alpine >/dev/null
until docker exec "$PG" pg_isready -U postgres -d idq -q; do sleep 1; done; sleep 2
python3 -I - "$FX" <<'PY' | docker exec -i "$PG" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d idq
import os, sys
fx = sys.argv[1]
print('CREATE TABLE books (id uuid PRIMARY KEY, title varchar NOT NULL, language varchar NOT NULL DEFAULT \'es\', "audioStreamKey" varchar);')
for i, f in enumerate(sorted(x for x in os.listdir(fx) if x.endswith('.mp3')), 1):
    print(f"INSERT INTO books VALUES ('30000000-0000-0000-0000-{i:012d}', '{os.path.splitext(f)[0]}', 'es', 'books/{f}');")
# shared key (Genesis/Génesis pattern): a second book pointing at A's object
print("INSERT INTO books VALUES ('30000000-0000-0000-0000-000000000901', 'A-shared-key-twin', 'en', 'books/A-concat.mp3');")
print("INSERT INTO books VALUES ('30000000-0000-0000-0000-000000000902', 'zz http key', 'en', 'https://example.invalid/a.mp3');")
print("INSERT INTO books VALUES ('30000000-0000-0000-0000-000000000903', 'zz no key', 'en', NULL);")
PY
docker exec "$PG" psql -X -qAt -U postgres -d idq -c "SELECT id, title FROM books ORDER BY title" > "$OUT/book-ids.txt"
docker run --rm --name "$ND" --network "$NET" --memory 256m --cpus 1 --user "$(id -u):$(id -g)" \
  -v "$B1":/b1:ro -v "$H/qualification/audio":/q:ro -v "$HERE":/iq:ro -v "$FX":/fx:ro -v "$OUT":/out \
  -w /app --entrypoint sh "$IMG" /iq/in-container.sh
docker run --rm --network none --entrypoint sh "$IMG" -c 'cd /app && echo "node $(node -v) alpine $(cat /etc/alpine-release) client-s3 $(node -p "require(\"@aws-sdk/client-s3/package.json\").version") pg $(node -p "require(\"pg/package.json\").version")"' > "$OUT/versions.txt"
set +e; python3 -I "$HERE/check.py" "$EXP" "$OUT" "$FX" | tee "$OUT/check.txt"; set -e
(cd "$OUT" && sha256sum W8-emit.bin > W8-emit.sha256 && rm -f W8-emit.bin)
if grep -l -E 'SENTINEL|qual-access-key|books/|X-Amz|example\.invalid|127\.0\.0\.1|9900|password' "$OUT"/W*.json "$OUT"/W*.stderr; then echo "LEAK SCAN: FAIL" | tee "$OUT/leak-scan.txt"; else echo "LEAK SCAN: PASS — no credential, key, endpoint or URL string in any output" | tee "$OUT/leak-scan.txt"; fi
