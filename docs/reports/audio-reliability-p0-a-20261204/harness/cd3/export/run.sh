#!/usr/bin/env bash
# NEM-027 C/D-3 — export v3 local qualification. All generated files stay in the supervised workspace (PA-CD-17).
# usage: run.sh <small.mp3> <alt-same-size.mp3> <large.mp3> <api-image> <evidence-out-dir>
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; SMALL="$1"; ALT="$2"; LARGE="$3"; IMG="$4"; EV="$(mkdir -p "$5" && cd "$5" && pwd)"
WS=/home/carloskfe/nem027-cd/work/export-cd3; FX="$WS/fx"; FXRW="$WS/fxrw"; WORK="$WS/out"; OUTC="$WS/logs"
mkdir -p "$FX" "$FXRW" "$WORK" "$OUTC"; chmod 700 "$WS" "$FX" "$FXRW" "$WORK" "$OUTC"
test "$(stat -c %s "$SMALL")" = "$(stat -c %s "$ALT")" || { echo "alt fixture must have the same size"; exit 3; }
cp "$SMALL" "$FX/ok-small.mp3"; cp "$ALT" "$FX/alt-same-size.mp3"; for p in 07 09 12 13 14; do cp "$SMALL" "$FX/$p-case.mp3"; done
cp "$SMALL" "$FXRW/replace-me.mp3"; cp "$SMALL" "$FXRW/14-change-during.mp3"; chmod 600 "$FXRW"/*.mp3
LDIR="$(dirname "$LARGE")"; LNAME="$(basename "$LARGE")"
NET=nem027-cd3-exq; PG=nem027-cd3-exq-pg; ND=nem027-cd3-exq-node
docker rm -f "$PG" "$ND" >/dev/null 2>&1; docker network rm "$NET" >/dev/null 2>&1
trap 'docker rm -f "$PG" "$ND" >/dev/null 2>&1; docker network rm "$NET" >/dev/null 2>&1' EXIT
docker network create --internal "$NET" >/dev/null
docker run -d --name "$PG" --network "$NET" --network-alias pg --memory 256m -e POSTGRES_PASSWORD=pw-SENTINEL-ex -e POSTGRES_DB=exq postgres:16-alpine >/dev/null
until docker exec "$PG" pg_isready -U postgres -d exq -q; do sleep 1; done; sleep 2
docker exec -i "$PG" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d exq <<SQL
CREATE TABLE books (id uuid PRIMARY KEY, title varchar NOT NULL, language varchar NOT NULL, "audioStreamKey" varchar);
INSERT INTO books VALUES
 ('70000000-0000-0000-0000-000000000001','Ephesians','en','books/ok-small.mp3'),
 ('70000000-0000-0000-0000-000000000002','Marianela','es','books/$LNAME'),
 ('70000000-0000-0000-0000-000000000003','James','en','books/ok-small.mp3'),
 ('70000000-0000-0000-0000-000000000004','James','en','books/replace-me.mp3'),
 ('70000000-0000-0000-0000-000000000005','James','en','books/13-case.mp3'),
 ('70000000-0000-0000-0000-000000000006','James','en','books/14-case.mp3'),
 ('70000000-0000-0000-0000-000000000007','James','en','books/14-change-during.mp3'),
 ('70000000-0000-0000-0000-000000000008','James','en','books/12-case.mp3'),
 ('70000000-0000-0000-0000-000000000009','Genesis','en','books/ok-small.mp3');
SQL
docker run --rm --name "$ND" --network "$NET" --memory 256m --cpus 1 --user "$(id -u):$(id -g)" \
  -v "$HERE":/x:ro -v "$FX":/fx:ro -v "$FXRW":/fxrw -v "$LDIR":/lg:ro -v "$OUTC":/out -v "$WORK":/work \
  -e SMALL="$(stat -c %s "$SMALL")" -e LARGE="$(stat -c %s "$LARGE")" -w /app --entrypoint sh "$IMG" /x/in-container.sh
python3 -I "$HERE/check.py" "$OUTC" "$WORK" "$SMALL" "$LARGE" "$ALT" | tee "$OUTC/check.txt"
if grep -l -E 'SENTINEL|books/|X-Amz|127\.0\.0\.1|9920|qual-secret|pw-' "$OUTC"/*.stderr; then echo "LEAK SCAN: FAIL" | tee "$OUTC/leak-scan.txt"; else echo "LEAK SCAN: PASS — no credential, key, endpoint or URL string in any output" | tee "$OUTC/leak-scan.txt"; fi
# sanitized evidence only (logs/JSON), then enumerated cleanup through safe_cleanup.py
cp "$OUTC"/*.stderr "$OUTC"/runs.log "$OUTC"/check.txt "$OUTC"/leak-scan.txt "$OUTC"/fake-s3-requests.jsonl "$EV"/
LIST=""; for n in Y01-plan-unknown-size-james Y02-plan-small Y03-export-small Y04-plan-large Y05-export-large-636MB Y06-export-without-plan-token \
  Y07-export-star-entry-refused Y08-wrong-plan-token Y09-absent-etag Y10-plan-before-replacement Y11-export-after-same-size-replacement \
  Y12-plan-change-during Y13-object-changes-during-transfer Y15-plan-slow Y16-expired-deadline Y17-plan-interrupt Y18-interrupted-body \
  Y19-title-not-allowlisted Y20-not-allowlisted Y21-digest-mismatch; do [ -f "$WORK/$n.part" ] && LIST="$LIST $WORK/$n.part"; done
for f in ok-small alt-same-size 07-case 09-case 12-case 13-case 14-case; do LIST="$LIST $FX/$f.mp3"; done
LIST="$LIST $FXRW/replace-me.mp3 $FXRW/14-change-during.mp3"
python3 -I "$HERE/../safe_cleanup.py" $LIST > "$EV/cleanup.txt"; echo "cleanup rc=$?" >> "$EV/cleanup.txt"
echo "remaining generated files: $(find "$WORK" "$FX" "$FXRW" -type f | wc -l)" | tee -a "$EV/cleanup.txt"
