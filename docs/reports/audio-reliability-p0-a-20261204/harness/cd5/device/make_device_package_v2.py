#!/usr/bin/env python3
"""NEM-027 C/D-5 C5-3 — operator bundle v2 for supervised Safari (macOS/iOS) and native-player checks.

Differences from the C/D-4 bundle (harness/cd4/device/make_device_package.py, unchanged):
  - fixtures = the C/D-5 Q-10P staging: the four A2 v2 candidates, their header-matched segment controls (same frames,
    same 'LAME-A2v2' header semantics), and the 8 PCM WAV calibration controls, so an instrumented Safari run yields
    Q-10E (absolute, WAV-calibrated), Q-10P (candidate minus matched control) and Q-10U (absolute candidate) with the
    SAME analysis as Chromium (engine_report.py + q10_layers.py);
  - q10p-match.json is included (content offsets and matched target pairs).
The probe page and the manual-observation page are generated from the unchanged C/D-4 templates (same in-page
measurement code as the Playwright harness). Audio stays local; only the hash manifest is committed.
usage: make_device_package_v2.py <harness-dir> <cd5-staging-dir> <bundle-dir> <manifest-out.json> <vtt>"""
import hashlib, importlib.util, json, os, shutil, sys
H, st, out, man_out, vtt = sys.argv[1:6]
assert os.path.realpath(out).startswith('/home/carloskfe/nem027-cd/work/'), 'bundle must be inside the workspace'
os.makedirs(out, exist_ok=False)
s = importlib.util.spec_from_file_location('ti', os.path.join(H, 'cd4', 'd', 'transcript_identity.py')); ti = importlib.util.module_from_spec(s); s.loader.exec_module(ti)
sha = lambda p: hashlib.sha256(open(p, 'rb').read()).hexdigest()
m = json.load(open(os.path.join(st, 'manifest.json')))
listing = []
for f in m['files']:
    for n in (f['name'], f['ref']):
        if not os.path.exists(os.path.join(out, n)):
            shutil.copyfile(os.path.join(st, n), os.path.join(out, n))
            listing.append(dict(file=n, bytes=os.path.getsize(os.path.join(out, n)), sha256=sha(os.path.join(out, n))))
for n in ('manifest.json', 'q10p-match.json', 'capture-worklet.js'):
    shutil.copyfile(os.path.join(st, n), os.path.join(out, n))
eng = open(os.path.join(H, 'cd4', 'engines', 'engines.mjs')).read()
open(os.path.join(out, 'probe.html'), 'w').write(open(os.path.join(H, 'cd4', 'device', 'probe.template.html')).read()
                                                 .replace('/*RUNFILE*/', eng[eng.index('async function runFile('):]))
cues = ti.cues_seconds(open(vtt, 'rb').read())
fil = next(f for f in m['files'] if f['name'] == 'filipenses-localdev.A2v2.mp3')
rows = []
for t in fil['seekTargets']:
    c = next((c for c in cues if c['start'] >= t), None)
    cur = next((c for c in cues if c['start'] <= t < c['end']), None)
    rows.append(dict(target_s=t, cue_containing_target=(cur or {}).get('text', '(pause)')[:120], next_cue_start_s=(c or {}).get('start'),
                     next_cue_text=(c or {}).get('text', '')[:120]))
open(os.path.join(out, 'manual-observation.html'), 'w').write(open(os.path.join(H, 'cd4', 'device', 'manual-observation.template.html')).read()
                                                             .replace('/*ROWS*/', json.dumps(rows, ensure_ascii=False)).replace('/*FILE*/', json.dumps(fil['name'])))
gen = ['manifest.json', 'q10p-match.json', 'capture-worklet.js', 'probe.html', 'manual-observation.html']
json.dump(dict(note='Local operator bundle v2; audio is NOT in GitHub. Verify these hashes before use.', files=listing,
               generated=[dict(file=n, sha256=sha(os.path.join(out, n))) for n in gen], filipenses_targets=rows,
               transcript_warning='cue texts in segment 4 between ~780 s and ~958 s are known transcript hallucinations (C/D-5 FA-0); '
                                  'expect narration that differs from the listed cue text there'), open(man_out, 'w'), ensure_ascii=False, indent=1)
json.dump(sorted([x['file'] for x in listing] + gen), open(os.path.join(out, '.bundle-files.json'), 'w'))
print(len(listing), 'media/ref files;', sum(x['bytes'] for x in listing) // 1_000_000, 'MB')
