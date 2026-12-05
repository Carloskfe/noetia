#!/usr/bin/env python3
"""NEM-027 C/D-1 step 4 — parser/walker qualification on L-3 (PA-CD-01).
Expected values come from ffprobe on each chapter FILE (independent of both parsers);
samples per frame from the actual version. Compares: Python parser (mpeg_frames.py), JS identity
walker (library mode), and the A.1/B P-1 header parser classification.
usage: qualify_parsers.py <cd-root> <harness-dir> <out.json>"""
import json, os, subprocess, sys, importlib.util
root, H, out = sys.argv[1:4]
spec = importlib.util.spec_from_file_location('m', os.path.join(H, 'cd/c/mpeg_frames.py')); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
work = os.path.join(root, 'work/fixtures-c'); L3 = os.path.join(root, 'inputs/L3')
def probe(p):
    o = json.loads(subprocess.run(['ffprobe', '-v', 'error', '-count_packets', '-select_streams', 'a:0', '-show_entries',
        'stream=nb_read_packets,sample_rate', '-of', 'json', p], capture_output=True, text=True, check=True).stdout)['streams'][0]
    return int(o['nb_read_packets']), int(o['sample_rate'])
js = r"""
process.env.NEM027_B1_LIBRARY_MODE='1'; process.env.NEM027_A1_LIBRARY_MODE='1';
const { Walker } = require(process.argv[1]); const p1 = require(process.argv[2]); const fs = require('fs');
const b = fs.readFileSync(process.argv[3]); const w = new Walker(b.length, 0); w.feed(b, 0, true);
const a = p1.analyzeLeadingBytes(b.subarray(0, Math.min(b.length, 65536)), 0, b.length);
const c = p1.classify(a, b.length, null);
console.log(JSON.stringify({ walker: w.result(), p1: c.classification }));
"""
results, fails = [], 0
for line in open(os.path.join(work, 'chapters.txt')):
    name, parts = line.strip().split(':')
    f = os.path.join(L3, name + '.mp3')
    exp, off = [], 0
    for part in parts.split(','):
        cf = os.path.join(work, part + '.mp3'); frames, sr = probe(cf); spf = 1152 if sr >= 32000 else 576
        exp.append(dict(start=off, frames=frames, spf=spf, seconds=round(frames * spf / sr, 3))); off += os.path.getsize(cf)
    py = m.parse(f)
    r = json.loads(subprocess.run(['node', '-e', js, os.path.join(H, 'b1/prod-readonly-audio-identity.js'),
        os.path.join(H, 'prod-readonly-audio-header-check.js'), f], capture_output=True, text=True, check=True).stdout)
    pys = [dict(start=s['start'], frames=s['audio_frames'], spf=s['spf'], seconds=round(s['seconds'], 3)) for s in py['segments']]
    jss = [dict(start=c['startByte'], frames=c['audioFrames'], seconds=c['durationSeconds']) for c in r['walker']['chapters']]
    ok_py = pys == exp
    ok_js = [dict(start=e['start'], frames=e['frames'], seconds=e['seconds']) for e in exp] == jss
    mixed = len(py['params']) > 1
    single = ',' not in parts
    p1_expected = 'consistent' if single else 'suspect_packaging_anomaly'
    ok_p1 = r['p1'] == p1_expected
    st = 'PASS' if ok_py and ok_js and ok_p1 else 'FAIL'; fails += st == 'FAIL'
    results.append(dict(fixture=name, state=st, expected=exp, python=pys, js_walker=jss, params=py['params'], mixed_params=mixed,
                        p1=dict(expected=p1_expected, actual=r['p1']), python_ok=ok_py, js_ok=ok_js))
for name in ['P-reservoir-dependency-at-boundary', 'Q-free-format-patched', 'R-corrupt-region-filipenses']:
    py = m.parse(os.path.join(L3, name + '.mp3'))
    results.append(dict(fixture=name, state='INFO', totals=py['totals'], params=py['params'],
                        segment_main_data_begin=[s['main_data_begin'] for s in py['segments']]))
json.dump(results, open(out, 'w'), indent=1)
for r in results: print(r['fixture'], r['state'], r.get('p1', ''), r.get('params'))
sys.exit(1 if fails else 0)
