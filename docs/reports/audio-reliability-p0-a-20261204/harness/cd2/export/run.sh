#!/usr/bin/env bash
# NEM-027 C/D-2 — local qualification of prod-readonly-object-export.js (internal network; disposable PG).
# usage: run.sh <small-fixture.mp3> <large-fixture.mp3> <api-image> <out-dir>
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; SMALL="$1"; LARGE="$2"; IMG="$3"; OUT="$(mkdir -p "$4" && cd "$4" && pwd)"
: "${OUT:?}"; find "${OUT:?}" -maxdepth 1 -type f -delete
FX="$(mktemp -d /home/carloskfe/nem027-cd/work/export-fx.XXXX)"; : "${FX:?}"; chmod 700 "$FX"
cp "$SMALL" "$FX/ok-small.mp3"; for p in 07 09 10 11 12; do cp "$SMALL" "$FX/$p-case.mp3"; done
LDIR="$(dirname "$LARGE")"; LNAME="$(basename "$LARGE")"
NET=nem027-cd2-exq; PG=nem027-cd2-exq-pg; ND=nem027-cd2-exq-node
cleanup() { docker rm -f "$PG" "$ND" >/dev/null 2>&1; docker network rm "$NET" >/dev/null 2>&1; rm -rf -- "${FX:?}"; }
docker rm -f "$PG" "$ND" >/dev/null 2>&1; docker network rm "$NET" >/dev/null 2>&1; trap cleanup EXIT
docker network create --internal "$NET" >/dev/null
docker run -d --name "$PG" --network "$NET" --network-alias pg --memory 256m -e POSTGRES_PASSWORD=pw-SENTINEL-ex -e POSTGRES_DB=exq postgres:16-alpine >/dev/null
until docker exec "$PG" pg_isready -U postgres -d exq -q; do sleep 1; done; sleep 2
docker exec -i "$PG" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d exq <<SQL
CREATE TABLE books (id uuid PRIMARY KEY, title varchar NOT NULL, language varchar NOT NULL, "audioStreamKey" varchar);
INSERT INTO books VALUES
 ('60000000-0000-0000-0000-000000000001','Ephesians','en','books/ok-small.mp3'),
 ('60000000-0000-0000-0000-000000000002','Marianela','es','books/$LNAME'),
 ('60000000-0000-0000-0000-000000000003','James','en','books/10-case.mp3'),
 ('60000000-0000-0000-0000-000000000004','James','en','books/11-case.mp3'),
 ('60000000-0000-0000-0000-000000000005','James','en','books/12-case.mp3'),
 ('60000000-0000-0000-0000-000000000006','James','en','books/09-case.mp3'),
 ('60000000-0000-0000-0000-000000000007','James','en','books/07-case.mp3'),
 ('60000000-0000-0000-0000-000000000008','Genesis','en','books/ok-small.mp3'),
 ('60000000-0000-0000-0000-000000000009','James','en','https://example.invalid/x.mp3'),
 ('60000000-0000-0000-0000-000000000010','James','en','books/does-not-exist.mp3');
SQL
docker run --rm --name "$ND" --network "$NET" --memory 256m --cpus 1 --user "$(id -u):$(id -g)" \
  -v "$HERE":/x:ro -v "$FX":/fx:ro -v "$LDIR":/lg:ro -v "$OUT":/out -e SMALL_BYTES="$(stat -c %s "$SMALL")" -e LARGE_BYTES="$(stat -c %s "$LARGE")" \
  -w /app --entrypoint sh "$IMG" /x/in-container.sh
docker run --rm --network none --entrypoint sh "$IMG" -c 'cd /app && echo "node $(node -v) client-s3 $(node -p "require(\"@aws-sdk/client-s3/package.json\").version") pg $(node -p "require(\"pg/package.json\").version")"' > "$OUT/versions.txt"
python3 -I "$HERE/check.py" "$OUT" "$SMALL" "$LARGE" | tee "$OUT/check.txt"
# explicit named cleanup of each output file, as the operator procedure requires
for n in X01-plan X02-export-small X03-export-large-636MB X04-not-allowlisted X05-digest-mismatch X06-expect-bytes-mismatch X07-title-not-allowlisted \
         X08-etag-changes X09-size-changes X10-short-read X11-hang-timeout X12-range-ignored X13-max-requests-too-low X14-http-key X15-missing-object \
         X16-db-unreachable X17-storage-unreachable; do rm -f -- "${OUT:?}/$n.part"; done
echo "remaining .part files: $(find "$OUT" -name '*.part' | wc -l)" | tee -a "$OUT/check.txt"
if grep -l -E 'SENTINEL|books/|X-Amz|example\.invalid|127\.0\.0\.1|9910|qual-secret|pw-' "$OUT"/*.stderr; then echo "LEAK SCAN: FAIL" | tee "$OUT/leak-scan.txt"; else echo "LEAK SCAN: PASS — no credential, key, endpoint or URL string in any output" | tee "$OUT/leak-scan.txt"; fi
