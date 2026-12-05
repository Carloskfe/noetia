#!/usr/bin/env bash
# NEM-027 Checkpoint B — PA-A1-03: show that the A.1 runbook pipeline forms hide an upstream
# failure, and that the corrected forms (set -o pipefail + printed PIPESTATUS) expose it.
# Local only: uses a nonexistent git directory and a nonexistent container id as the failing
# upstream. No docker container is started or modified; nothing is written outside $1.
OUT="${1:?scratch dir}"; mkdir -p "$OUT"
echo "== A.1 form 3.3 (no pipefail): failing git | tee | wc -l"
bash -c "git -C /nonexistent-nem027 --no-optional-locks status --porcelain=v1 2>/dev/null | tee '$OUT/s.txt' | wc -l; echo \"exit=\$?\""
echo "   -> prints 0 and exit=0: indistinguishable from a clean checkout"
echo "== corrected form: set -o pipefail; ...; echo rc=PIPESTATUS"
bash -c "set -o pipefail; git -C /nonexistent-nem027 --no-optional-locks status --porcelain=v1 2>/dev/null | tee '$OUT/s.txt' | wc -l; echo \"rc=\${PIPESTATUS[*]} exit=\$?\"" 
echo "   -> rc shows git's non-zero status; STOP rule: any non-zero rc"
echo "== A.1 form 3.6: failing docker inspect | grep -c"
bash -c "docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' nem027-no-such-container 2>/dev/null | grep -c '^MINIO_ENDPOINT=noetia-storage.internal\$'; echo \"exit=\$?\""
echo "   -> prints 0: reads as 'marker absent' although the inspect itself failed"
echo "== corrected form 3.6"
bash -c "set -o pipefail; docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' nem027-no-such-container 2>/dev/null | grep -c '^MINIO_ENDPOINT=noetia-storage.internal\$'; echo \"rc=\${PIPESTATUS[*]}\""
echo "== A.1 form 3.7: grep -c ... || true on a missing file"
bash -c "grep -c 'x' /nonexistent-nem027/causes.service.js 2>/dev/null || true; echo \"exit=\$?\""
echo "   -> prints nothing and exit=0"
echo "== corrected form 3.7: test -f first, report rc"
bash -c "f=/nonexistent-nem027/causes.service.js; if test -f \"\$f\"; then grep -c 'x' \"\$f\"; echo rc=\$?; else echo 'MARKER_FILE_MISSING rc=2'; fi"
