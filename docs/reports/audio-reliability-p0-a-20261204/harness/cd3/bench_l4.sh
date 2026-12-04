#!/usr/bin/env bash
# NEM-027 C/D-3 C3-5 — synthetic large-object benchmark (L-4, 636,436,480 B) for A1 and A2.
# Every component is a separate supervised step (lock, limits, measurements). Synthetic scale only.
set -uo pipefail
H=/home/carloskfe/Noetia-arp0/docs/reports/audio-reliability-p0-a-20261204/harness; E=$H/../evidence/cd3; R=/home/carloskfe/nem027-cd
IN=$R/inputs/L4/L4-filipenses-x80.mp3; B=$R/work/bench-l4; mkdir -p $B
SV="python3 -I $H/cd2/supervise.py --log $E/resources.jsonl --workset 1400000000 --max-proc-rss-mib 256 --max-elapsed-s 1200"
export CD_ROOT=$R
$SV --label L4-A1-remux -- ffmpeg -nostdin -hide_banner -loglevel error -y -i $IN -map 0:a:0 -c:a copy -map_metadata -1 -id3v2_version 0 -write_xing 1 $B/a1.mp3; echo "A1 remux rc=$?"
$SV --label L4-A2-repack -- sh -c "python3 -I $H/cd3/a2_repack.py $IN $B/a2.mp3 > $B/a2.json"; echo "A2 repack rc=$?"
for m in a1 a2; do $SV --label L4-$m-parse -- sh -c "python3 -I $H/cd2/mpeg_stream.py $B/$m.mp3 > $B/$m.parse.json"; echo "$m parse rc=$?"; done
$SV --label L4-pcm-compare-A1-A2-vs-source --max-tree-rss-mib 512 -- python3 -I -c "
import importlib.util, json
s=importlib.util.spec_from_file_location('pc','$H/cd2/pcm_compare.py'); pc=importlib.util.module_from_spec(s); s.loader.exec_module(pc)
out={}
for m in ('a1','a2'):
    r=pc.compare('$IN','$B/'+m+'.mp3',22050,1,2*319,2*319)
    out[m]={k:r[k] for k in ('state','reason','first_differing_second')}; out[m]['samples']=(r['source']['samples'], r['candidate']['samples'])
json.dump(out, open('$B/pcm.json','w')); print(out)"; echo "pcm rc=$?"
$SV --label L4-A1-determinism -- ffmpeg -nostdin -hide_banner -loglevel error -y -i $IN -map 0:a:0 -c:a copy -map_metadata -1 -id3v2_version 0 -write_xing 1 $B/a1.run2.mp3
$SV --label L4-A2-determinism -- sh -c "python3 -I $H/cd3/a2_repack.py $IN $B/a2.run2.mp3 > /dev/null"
sha256sum $B/a1.mp3 $B/a1.run2.mp3 $B/a2.mp3 $B/a2.run2.mp3 > $B/sha.txt
# failure cleanup: kill A2 mid-write (2 s timeout) -> no .tmp or output may survive
$SV --label L4-A2-killed-midway --max-elapsed-s 2 -- python3 -I $H/cd3/a2_repack.py $IN $B/a2.killed.mp3 > /dev/null; echo "killed rc=$?"
ls $B > $B/listing-after-kill.txt
python3 -I - <<PY > $E/bench-l4-summary.json
import json, os
B='$B'
sha=dict((l.split()[1].rsplit('/',1)[-1], l.split()[0]) for l in open(B+'/sha.txt'))
pa=json.load(open(B+'/a1.parse.json')); pb=json.load(open(B+'/a2.parse.json'))
print(json.dumps(dict(input_bytes=os.path.getsize('$IN'),
  a1=dict(bytes=os.path.getsize(B+'/a1.mp3'), sha256=sha['a1.mp3'], deterministic=sha['a1.mp3']==sha['a1.run2.mp3'], totals=pa['totals'], errors=pa['error_count']),
  a2=dict(bytes=os.path.getsize(B+'/a2.mp3'), sha256=sha['a2.mp3'], deterministic=sha['a2.mp3']==sha['a2.run2.mp3'], totals=pb['totals'], errors=pb['error_count'], repack=json.load(open(B+'/a2.json'))),
  pcm=json.load(open(B+'/pcm.json')), after_kill_listing=open(B+'/listing-after-kill.txt').read().split()), indent=1))
PY
python3 -I $H/cd3/safe_cleanup.py $B/a1.mp3 $B/a1.run2.mp3 $B/a2.mp3 $B/a2.run2.mp3 $B/a1.parse.json $B/a2.parse.json $B/a2.json $B/pcm.json $B/sha.txt $B/listing-after-kill.txt > $E/bench-l4-cleanup.txt; echo "cleanup rc=$?" >> $E/bench-l4-cleanup.txt
