#!/usr/bin/env python3
"""NEM-027 C/D-4 — PA-CD-19 follow-up: do decoders accept a 'LAME' layout marker that claims no LAME version?
Builds A2 v2 candidates (headers lame-marker-blank, lame-marker-a2) in work/candidates-cd4/A2v2-hdr-cd4 and measures
ffmpeg samples / start offset and GStreamer samples / duration vs the source, with qualify_cd4.py's own functions
(loaded with no inputs, output /dev/null). usage: header_markers.py <harness-dir> <out.json> <input-abs-path>..."""
import importlib.util, json, os, sys
H, out, paths = sys.argv[1], sys.argv[2], sys.argv[3:]
sys.argv = ['qualify_cd4.py', '/home/carloskfe/nem027-cd', H, '/dev/null']
s = importlib.util.spec_from_file_location('q', os.path.join(H, 'cd4', 'qualify_cd4.py')); q = importlib.util.module_from_spec(s); s.loader.exec_module(q)
res = []
for sp in paths:
    name = os.path.splitext(os.path.basename(sp))[0]; src = q.ms.parse(sp)
    ch = 2 if any('stereo' in p for p in src['params']) else 1
    son = q.nsamples(sp, ch)
    row = dict(input=name, source_ffmpeg_samples=son, variants={})
    for hd in ('lame-marker-blank', 'lame-marker-a2'):
        cp = os.path.join('/home/carloskfe/nem027-cd/work/candidates-cd4/A2v2-hdr-cd4', f'{name}.{hd}.mp3')
        q.a2.repack(sp, cp, header=hd)
        row['variants'][hd] = q.header_row(sp, cp, ch, son)
        v = row['variants'][hd]
        print(name, hd, v['independent'].get('encoder'), v['ffmpeg_samples_minus_source'], (v['ffmpeg_start_offset'] or {}).get('offset_samples'), v['gst_samples'], v['gst_duration_s'])
    res.append(row)
json.dump(res, open(out, 'w'), indent=1)
