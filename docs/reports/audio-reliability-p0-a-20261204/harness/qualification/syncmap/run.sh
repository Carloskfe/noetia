#!/usr/bin/env bash
# NEM-027 A.1 — local qualification of prod-readonly-syncmap-stats.sql.
# Uses ONE disposable postgres:16-alpine container with --network none and a 512 MiB
# memory cap (same limit as the production db service). Nothing here can reach any
# other database. usage: run.sh <output-dir>
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; H="$HERE/../.."; OUT="${1:?output dir}"; mkdir -p "$OUT"
C=nem027-a1-sqlq
docker rm -f "$C" >/dev/null 2>&1 || true
docker run -d --name "$C" --network none --memory 512m --cpus 1 -e POSTGRES_PASSWORD=unused \
  -v "$HERE":/q:ro -v "$H":/h:ro postgres:16-alpine >/dev/null
trap 'docker rm -f "$C" >/dev/null 2>&1 || true' EXIT
until docker exec "$C" pg_isready -U postgres -q; do sleep 1; done; sleep 1
P() { docker exec -i "$C" psql -X -v ON_ERROR_STOP=1 -U postgres "$@"; }

echo "## 1. production-shaped schema + fixtures F01–F11" | tee "$OUT/sql-qualification.log"
P -qc 'CREATE DATABASE prod_shape' ; P -q -d prod_shape -f /q/schema.sql -f /q/fixtures.sql -f /q/fixture-b-f12-numeric-range.sql
echo "## F11 second map under production schema (must be rejected by uq_sync_maps_book):" | tee -a "$OUT/sql-qualification.log"
if P -q -d prod_shape -f /q/fixture-f11-second-map.sql >>"$OUT/sql-qualification.log" 2>&1; then
  echo "FAIL: second map accepted" | tee -a "$OUT/sql-qualification.log"; exit 1
else echo "PASS: rejected (see error above)" | tee -a "$OUT/sql-qualification.log"; fi
BEFORE=$(P -qAt -d prod_shape -c "SELECT md5(string_agg(id::text||phrases::text, ',' ORDER BY id)) FROM sync_maps")

echo "## 2. corrected diagnostic on prod_shape" | tee -a "$OUT/sql-qualification.log"
P -q --csv -d prod_shape -f /h/prod-readonly-syncmap-stats.sql > "$OUT/sql-actual-prod-schema.csv"
python3 -I "$HERE/check.py" "$HERE/expected.json" "$OUT/sql-actual-prod-schema.csv" prod_schema | tee -a "$OUT/sql-qualification.log"
AFTER=$(P -qAt -d prod_shape -c "SELECT md5(string_agg(id::text||phrases::text, ',' ORDER BY id)) FROM sync_maps")
[ "$BEFORE" = "$AFTER" ] && echo "PASS: table content unchanged by the diagnostic (md5 $AFTER)" | tee -a "$OUT/sql-qualification.log"

echo "## 2a. PA-A1-01: the A.1-qualified SQL (checkpoint-a1-qualified/) on F12 alone must ABORT; the corrected SQL above classified it" | tee -a "$OUT/sql-qualification.log"
P -qc 'CREATE DATABASE f12only'; P -q -d f12only -f /q/schema.sql -f /q/fixture-b-f12-numeric-range.sql
if P -q --csv -d f12only -f /h/checkpoint-a1-qualified/prod-readonly-syncmap-stats.sql >/dev/null 2>>"$OUT/sql-qualification.log"; then
  echo "UNEXPECTED: A.1 SQL completed on F12" | tee -a "$OUT/sql-qualification.log"; exit 1
else echo "CONFIRMED: A.1 SQL aborted on F12 (error above); corrected SQL did not" | tee -a "$OUT/sql-qualification.log"; fi

echo "## 2b. bounded sample: -v map_limit=3 must return exactly the 3 smallest maps" | tee -a "$OUT/sql-qualification.log"
P -q --csv -v map_limit=3 -d prod_shape -f /h/prod-readonly-syncmap-stats.sql > "$OUT/sql-actual-map-limit-3.csv"
python3 -I -c "import csv,sys;r=list(csv.DictReader(open(sys.argv[1])));print('  rows:',len(r),'|',', '.join(x['title'] for x in r));sys.exit(0 if len(r)==3 else 1)" "$OUT/sql-actual-map-limit-3.csv" | tee -a "$OUT/sql-qualification.log"
P -qAt -d prod_shape -c "SELECT '  3 smallest by pg_column_size: '||string_agg(t,', ') FROM (SELECT b.title t FROM sync_maps s JOIN books b ON b.id=s.\"bookId\" ORDER BY pg_column_size(s.phrases), s.id LIMIT 3) x" | tee -a "$OUT/sql-qualification.log"

echo "## 3. read-only guarantee: a write inside the diagnostic's transaction mode must fail" | tee -a "$OUT/sql-qualification.log"
if P -q -d prod_shape -c "BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY; DELETE FROM sync_maps; COMMIT;" >>"$OUT/sql-qualification.log" 2>&1; then
  echo "FAIL: write succeeded" | tee -a "$OUT/sql-qualification.log"; exit 1
else echo "PASS: write rejected in READ ONLY transaction" | tee -a "$OUT/sql-qualification.log"; fi

echo "## 4. non-production VARIANT (constraint dropped) + second map — per-map grouping" | tee -a "$OUT/sql-qualification.log"
P -qc 'CREATE DATABASE variant'
P -q -d variant -f /q/schema.sql -c 'ALTER TABLE sync_maps DROP CONSTRAINT uq_sync_maps_book' -f /q/fixtures.sql -f /q/fixture-b-f12-numeric-range.sql -f /q/fixture-f11-second-map.sql
P -q --csv -d variant -f /h/prod-readonly-syncmap-stats.sql > "$OUT/sql-actual-variant.csv"
python3 -I "$HERE/check.py" "$HERE/expected.json" "$OUT/sql-actual-variant.csv" variant | tee -a "$OUT/sql-qualification.log"

echo "## 5. ORIGINAL Checkpoint A SQL on the same fixtures (before/after evidence)" | tee -a "$OUT/sql-qualification.log"
if P -q --csv -d prod_shape -f /h/checkpoint-a-original/prod-readonly-syncmap-stats.sql > "$OUT/sql-original-on-fixtures.csv" 2>>"$OUT/sql-qualification.log"; then
  echo "original SQL completed on full fixture set" | tee -a "$OUT/sql-qualification.log"
else echo "original SQL ABORTED on the full fixture set (malformed values; error above)" | tee -a "$OUT/sql-qualification.log"; fi
P -qc 'CREATE DATABASE subset'
P -q -d subset -f /q/schema.sql -f /q/fixtures.sql -c "DELETE FROM sync_maps WHERE \"bookId\" NOT IN (SELECT id FROM books WHERE title ~ '^F0[1-4] ')"
P -q --csv -d subset -f /h/checkpoint-a-original/prod-readonly-syncmap-stats.sql > "$OUT/sql-original-on-F01-F04.csv"
echo "original SQL on F01–F04 only (missing_index, dup_index columns):" | tee -a "$OUT/sql-qualification.log"
python3 -I -c "import csv,sys;[print(f\"  {r['title']}: missing_index={r['missing_index']} dup_index={r['dup_index']} index_equals_position={r['index_equals_position']!r}\") for r in csv.DictReader(open(sys.argv[1]))]" "$OUT/sql-original-on-F01-F04.csv" | tee -a "$OUT/sql-qualification.log"

echo "## 6. scale/resource probe: 70 maps x 20,000 phrases (1.4 M elements, synthetic)" | tee -a "$OUT/sql-qualification.log"
P -qc 'CREATE DATABASE scale'
P -q -d scale -f /q/schema.sql -c "
INSERT INTO books SELECT gen_random_uuid(), 'S'||g FROM generate_series(1,70) g;
INSERT INTO sync_maps(\"bookId\", phrases, \"syncSource\")
SELECT b.id, (SELECT jsonb_agg(jsonb_build_object('index',i,'type','text','text',repeat('x',80),
        'startTime', i*2.0 - CASE WHEN i%97=0 THEN 30 ELSE 0 END, 'endTime', i*2.0+1.9) ORDER BY i)
        FROM generate_series(0,19999) i), 'whisper' FROM books b;
ANALYZE;"
P -d scale -c "SELECT pg_size_pretty(pg_total_relation_size('sync_maps')) AS sync_maps_size" | tee -a "$OUT/sql-qualification.log"
( while docker exec "$C" true 2>/dev/null; do docker stats --no-stream --format '{{.MemUsage}}' "$C"; sleep 1; done ) > "$OUT/.mem" 2>/dev/null &
MP=$!
S=$(date +%s.%N); P -q --csv -d scale -f /h/prod-readonly-syncmap-stats.sql > "$OUT/.scale.csv"; E=$(date +%s.%N)
kill $MP 2>/dev/null || true
echo "rows=$(($(wc -l < "$OUT/.scale.csv")-1)) wall_seconds=$(python3 -c "print(round($E-$S,2))") container_mem_samples=$(sort -h "$OUT/.mem" | tail -1)" | tee -a "$OUT/sql-qualification.log"
python3 -I -c "import csv,sys;r=next(csv.DictReader(open(sys.argv[1])));print('  sample row: phrases',r['phrases'],'timed',r['timed'],'start_regressions',r['start_regressions'],'(expected 206 = i%97==0 for i in 1..19999)')" "$OUT/.scale.csv" | tee -a "$OUT/sql-qualification.log"
rm -f "$OUT/.mem" "$OUT/.scale.csv"
docker exec "$C" psql -V | tee -a "$OUT/sql-qualification.log"
