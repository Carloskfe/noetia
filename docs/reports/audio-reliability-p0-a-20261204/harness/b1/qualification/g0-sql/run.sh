#!/usr/bin/env bash
# NEM-027 B.1 — qualifies the G0 SQL files on a disposable postgres:16-alpine (no network).
# usage: run.sh <output-dir>
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; B1="$HERE/../.."; OUT="$(mkdir -p "$1" && cd "$1" && pwd)"
PG=nem027-b1-g0sql; docker rm -f $PG >/dev/null 2>&1 || true; trap 'docker rm -f $PG >/dev/null 2>&1 || true' EXIT
docker run -d --name $PG --network none --memory 256m -e POSTGRES_PASSWORD=x -e POSTGRES_DB=q postgres:16-alpine >/dev/null
until docker exec $PG pg_isready -U postgres -d q -q; do sleep 1; done; sleep 2
docker exec -i $PG psql -X -q -v ON_ERROR_STOP=1 -U postgres -d q < "$HERE/fixtures.sql"
md5before=$(docker exec $PG psql -X -qAt -U postgres -d q -c "SELECT md5(string_agg(t::text, '|' ORDER BY t::text)) FROM (SELECT * FROM books) t")
: > "$OUT/actual.txt"
for f in g0-1-null-audio-books g0-2-audio-assignment-inventory g0-5-phrase-dependants; do
  echo "== $f" >> "$OUT/actual.txt"
  docker exec -i $PG psql -X -q --csv -v ON_ERROR_STOP=1 -U postgres -d q < "$B1/$f.sql" >> "$OUT/actual.txt"; echo "rc=$? $f" >> "$OUT/rc.txt"
done
fp() { python3 -I -c "import hashlib,sys;print(hashlib.sha256(sys.argv[1].encode()).hexdigest()[:12])" "$1"; }
sed -e "s/KEYFP_GENESIS/$(fp books/genesis-audio.mp3)/" -e "s/KEYFP_ACTS/$(fp books/acts-audio.mp3)/" "$HERE/expected.txt" > "$OUT/expected-resolved.txt"
md5after=$(docker exec $PG psql -X -qAt -U postgres -d q -c "SELECT md5(string_agg(t::text, '|' ORDER BY t::text)) FROM (SELECT * FROM books) t")
ro=$(docker exec $PG psql -X -qAt -U postgres -d q -c "BEGIN READ ONLY; DELETE FROM books; ROLLBACK;" 2>&1 || true)
{ echo "books md5 before=$md5before after=$md5after"; echo "write inside READ ONLY: $ro"
  if diff -u "$OUT/expected-resolved.txt" "$OUT/actual.txt"; then echo "RESULT: PASS (actual == expected, written before running)"; else echo "RESULT: FAIL"; fi; } | tee "$OUT/result.txt"
