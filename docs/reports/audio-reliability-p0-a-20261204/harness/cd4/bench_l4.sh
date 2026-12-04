#!/usr/bin/env bash
# NEM-027 C/D-4 — L-4 (636,436,480 B, synthetic scale) benchmark for A2 v2 (A1 unchanged since C/D-3; not repeated).
# A2 v2 adds PA-CD-18 work: source identity (full SHA-256) before, between and after passes, and re-parse/verification of
# the candidate before publication. Every step supervised (lock, 256 MiB packaging RSS, timeouts).
set -uo pipefail
H=/home/carloskfe/Noetia-arp0/docs/reports/audio-reliability-p0-a-20261204/harness; E=$H/../evidence/cd4; R=/home/carloskfe/nem027-cd
IN=$R/inputs/L4/L4-filipenses-x80.mp3; B=$R/work/bench-l4-cd4; mkdir -p $B
SV="python3 -I $H/cd2/supervise.py --log $E/resources.jsonl --workset 1400000000 --max-proc-rss-mib 256 --max-elapsed-s 1500"
export CD_ROOT=$R
$SV --label L4-A2v2-repack -- sh -c "python3 -I $H/cd4/a2_repack.py $IN $B/a2v2.mp3 > $B/a2v2.json"; echo "A2v2 repack rc=$?"
$SV --label L4-A2v2-parse -- sh -c "python3 -I $H/cd2/mpeg_stream.py $B/a2v2.mp3 > $B/a2v2.parse.json"; echo "parse rc=$?"
$SV --label L4-A2v2-pcm-compare --max-tree-rss-mib 512 -- python3 -I -c "
import importlib.util, json
s=importlib.util.spec_from_file_location('pc','$H/cd2/pcm_compare.py'); pc=importlib.util.module_from_spec(s); s.loader.exec_module(pc)
r=pc.compare('$IN','$B/a2v2.mp3',22050,1,2*319,0)
out={k:r[k] for k in ('state','reason','first_differing_second')}; out['samples']=(r['source']['samples'], r['candidate']['samples'])
json.dump(out, open('$B/pcm.json','w')); print(out)"; echo "pcm rc=$?"
$SV --label L4-A2v2-determinism -- sh -c "python3 -I $H/cd4/a2_repack.py $IN $B/a2v2.run2.mp3 > /dev/null"; echo "det rc=$?"
$SV --label L4-A2v2-noclobber -- sh -c "python3 -I $H/cd4/a2_repack.py $IN $B/a2v2.mp3 > $B/noclobber.json"; echo "noclobber rc=$? (3 expected)"
sha256sum $B/a2v2.mp3 $B/a2v2.run2.mp3 > $B/sha.txt
# SIGTERM while <dst>.tmp exists (write phase): nothing may survive
python3 -I $H/cd4/a2_repack.py $IN $B/a2v2.killed.mp3 > /dev/null & PID=$!
for i in $(seq 1 1200); do [ -f "$B/a2v2.killed.mp3.tmp" ] && break; sleep 0.1; done
sleep 3; SZ=$(stat -c %s "$B/a2v2.killed.mp3.tmp" 2>/dev/null || echo 0); kill -TERM $PID; wait $PID; KRC=$?
python3 -I - <<PY > $E/bench-l4-a2v2-summary.json
import json, os
B='$B'
sha=dict((l.split()[1].rsplit('/',1)[-1], l.split()[0]) for l in open(B+'/sha.txt'))
p=json.load(open(B+'/a2v2.parse.json'))
print(json.dumps(dict(input_bytes=os.path.getsize('$IN'), a2v2=dict(bytes=os.path.getsize(B+'/a2v2.mp3'), sha256=sha['a2v2.mp3'],
  deterministic=sha['a2v2.mp3']==sha['a2v2.run2.mp3'], totals=p['totals'], errors=p['error_count'], repack=json.load(open(B+'/a2v2.json'))),
  pcm=json.load(open(B+'/pcm.json')), noclobber=json.load(open(B+'/noclobber.json')),
  kill_write_phase=dict(tmp_bytes_at_kill=int('$SZ'), exit_code=int('$KRC'), tmp_survived=os.path.exists(B+'/a2v2.killed.mp3.tmp'), output_survived=os.path.exists(B+'/a2v2.killed.mp3')),
  listing_after=sorted(os.listdir(B))), indent=1))
PY
python3 -I $H/cd4/safe_cleanup.py $B/a2v2.mp3 $B/a2v2.run2.mp3 $B/a2v2.json $B/a2v2.parse.json $B/pcm.json $B/noclobber.json $B/sha.txt dir:$B > $E/bench-l4-a2v2-cleanup.txt; echo "cleanup rc=$?" >> $E/bench-l4-a2v2-cleanup.txt
