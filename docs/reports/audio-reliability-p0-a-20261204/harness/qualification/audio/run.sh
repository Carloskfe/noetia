#!/usr/bin/env bash
# NEM-027 A.1 — end-to-end qualification of prod-readonly-audio-header-check.js.
# usage: run.sh <fixture-dir> <api-image> <output-dir>
# <api-image>: a locally built Noetia api image (node:20-alpine + flat `npm install` of
# services/api/package.json, i.e. the same module layout as the production stage).
# Creates an INTERNAL docker network (no outside access), one disposable postgres:16-alpine
# and one container from <api-image> running only this harness. Removes all of them.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; H="$HERE/../.."
FX="$(cd "$1" && pwd)"; IMG="$2"; OUT="$(mkdir -p "$3" && cd "$3" && pwd)"
rm -f "$OUT"/fake-s3-requests.jsonl "$OUT"/runs.log
NET=nem027-a1-audioq; PG=nem027-a1-audioq-pg; ND=nem027-a1-audioq-node
cleanup() { docker rm -f "$PG" "$ND" >/dev/null 2>&1 || true; docker network rm "$NET" >/dev/null 2>&1 || true; }
cleanup; trap cleanup EXIT
docker network create --internal "$NET" >/dev/null
docker run -d --name "$PG" --network "$NET" --network-alias pg --memory 256m -e POSTGRES_PASSWORD=db-password-SENTINEL-91c2 -e POSTGRES_DB=audioq postgres:16-alpine >/dev/null
until docker exec "$PG" pg_isready -U postgres -d audioq -q; do sleep 1; done; sleep 2
python3 -I - "$FX" <<'PY' | docker exec -i "$PG" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d audioq
import os, sys, json
fx = sys.argv[1]
ends = {'01-valid-single': 29.9, '02-concat-stale-header': 60.0, '02b-existing-local-concat': 976.2,
        '03-remux-control': 60.0, '03b-existing-local-remux': 976.2, '04-no-xing': 30.0, '12-large-id3': 29.9}
names = sorted([f for f in os.listdir(fx)] + ['08-missing.mp3'])
print('CREATE TABLE books (id uuid PRIMARY KEY, title varchar NOT NULL, "audioStreamKey" varchar);')
print('CREATE TABLE sync_maps (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), "bookId" uuid NOT NULL REFERENCES books(id), phrases jsonb NOT NULL DEFAULT \'[]\', CONSTRAINT uq_sync_maps_book UNIQUE ("bookId"));')
for i, f in enumerate(names, 1):
    t = os.path.splitext(f)[0]; bid = f'20000000-0000-0000-0000-{i:012d}'
    print(f"INSERT INTO books VALUES ('{bid}', '{t}', 'books/{f}');")
    if t in ends:
        ph = [{"index": 0, "type": "heading", "startTime": 0, "endTime": 0}, {"index": 1, "startTime": 0, "endTime": ends[t]},
              {"index": 2, "startTime": "999999", "endTime": "999999"}]   # malformed strings must be ignored
        print(f"INSERT INTO sync_maps (\"bookId\", phrases) VALUES ('{bid}', '{json.dumps(ph)}');")
print("INSERT INTO books VALUES ('20000000-0000-0000-0000-000000000901', 'zz http key', 'https://example.invalid/a.mp3');")
print("INSERT INTO books VALUES ('20000000-0000-0000-0000-000000000902', 'zz no key', NULL);")
PY
docker exec "$PG" psql -X -qAt -U postgres -d audioq -c "SELECT id, title FROM books ORDER BY title" > "$OUT/book-ids.txt"
docker run --rm --name "$ND" --network "$NET" --memory 256m --cpus 1 --user "$(id -u):$(id -g)" \
  -v "$H":/h:ro -v "$HERE":/q:ro -v "$FX":/fx:ro -v "$OUT":/out \
  -w /app --entrypoint sh "$IMG" /q/in-container.sh
docker run --rm --network none --entrypoint sh "$IMG" -c 'cd /app && echo "node $(node -v) alpine $(cat /etc/alpine-release) client-s3 $(node -p "require(\"@aws-sdk/client-s3/package.json\").version") pg $(node -p "require(\"pg/package.json\").version")"' | tee "$OUT/versions.txt"
python3 -I "$HERE/check.py" "$HERE/expected.json" "$OUT/R1-full.json" | tee "$OUT/R1-check.txt"
python3 -I - "$OUT" <<'PY' | tee "$OUT/runs-summary.txt"
import json, os, sys
o = sys.argv[1]
for n in sorted(f for f in os.listdir(o) if f.startswith('R') and f.endswith('.json')):
    try: s = json.load(open(os.path.join(o, n)))['summary']
    except Exception: s = None
    err = [l.strip() for l in open(os.path.join(o, n[:-5] + '.stderr')) if l.strip() and not l.startswith('progress') and 'node >=22' not in l and 'AWS SDK' not in l and 'published after' not in l and 'To continue' not in l and 'More information' not in l and 'trace-warnings' not in l and l.strip()]
    keys = ['selected','inspected','consistent','suspect','indeterminateAfterAnalysis','indeterminateTransfer','unsupported','failed','skipped','requestsTotal','bytesReadTotal','durationMs','resource']
    print(n[:-5], {k: s[k] for k in keys} if s else 'NO JSON OUTPUT', err[:2])
PY
grep -E '"key":"0(7|9)-' "$OUT/fake-s3-requests.jsonl" > "$OUT/fake-s3-07-09-requests.jsonl" || true
if grep -l -E 'SENTINEL|qual-access-key|books/|X-Amz|example\.invalid|127\.0\.0\.1|9900|password' "$OUT"/R*.json "$OUT"/R*.stderr; then echo "LEAK SCAN: FAIL" | tee "$OUT/leak-scan.txt"; else echo "LEAK SCAN: PASS — no credential, key, endpoint or URL string in any output" | tee "$OUT/leak-scan.txt"; fi
