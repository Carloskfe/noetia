#!/usr/bin/env python3
"""NEM-027 C/D-4 §6 — builds the LOCAL operator bundle for supervised Safari / iOS / native-player checks.

The bundle (audio + reference PCM) stays on local disk and is handed to the operator; it is NEVER committed. Committed:
this generator, the probe template and the hash list (device-test-package/bundle-manifest.json).
Contents of <bundle-dir>:
  probe.html            instrumented decoded-content measurement: the SAME in-page code as harness/cd4/engines/engines.mjs
                        (v5b clock-fit + AudioWorklet capture), driven by a Start button; results downloaded as JSON
  capture-worklet.js    unchanged copy
  manifest.json         subset of the C/D-4 staging manifest
  <fixtures>.mp3 / .served.ref.pcm   copies of the C/D-4 staged files (hash-listed)
  manual-observation.html  manual seek / speed / end checks with expected phrase text (manual = coarse, never ms)
usage: make_device_package.py <harness-dir> <staging-dir> <bundle-dir> <manifest-out.json> <vtt-for-filipenses>
"""
import hashlib, importlib.util, json, os, re, shutil, sys
H, st, out, man_out, vtt = sys.argv[1:6]
assert os.path.realpath(out).startswith('/home/carloskfe/nem027-cd/work/'), 'bundle must be inside the workspace'
os.makedirs(out, exist_ok=False)
s = importlib.util.spec_from_file_location('ti', os.path.join(H, 'cd4', 'd', 'transcript_identity.py')); ti = importlib.util.module_from_spec(s); s.loader.exec_module(ti)
PICK = ['filipenses-localdev.A2v2.mp3', 'filipenses-localdev.A1.mp3', 'N-mpeg2-24k-mono-concat.A2v2.mp3', 'J-mpeg1-44k-stereo-concat.A2v2.mp3',
        'I-single-file.control.mp3', 'S22b-mpeg2-22k-single.control.mp3', 'S24-mpeg2-24k-single.control.mp3', 'S24c-mpeg2-24k-single.control.mp3',
        'K-mpeg1-44k-stereo-single.control.mp3', 'S44b-mpeg1-44k-single.control.mp3',
        'W22a-pcm-control.wav', 'W22b-pcm-control.wav', 'W24a-pcm-control.wav', 'W44a-pcm-control.wav']
m = json.load(open(os.path.join(st, 'manifest.json')))
files = [f for f in m['files'] if f['name'] in PICK]
sha = lambda p: hashlib.sha256(open(p, 'rb').read()).hexdigest()
listing = []
for f in files:
    for n in (f['name'], f['ref']):
        if not os.path.exists(os.path.join(out, n)):
            shutil.copyfile(os.path.join(st, n), os.path.join(out, n)); listing.append(dict(file=n, bytes=os.path.getsize(os.path.join(out, n)), sha256=sha(os.path.join(out, n))))
json.dump(dict(files=files), open(os.path.join(out, 'manifest.json'), 'w'), indent=1)
shutil.copyfile(os.path.join(H, 'cd4', 'engines', 'capture-worklet.js'), os.path.join(out, 'capture-worklet.js'))
eng = open(os.path.join(H, 'cd4', 'engines', 'engines.mjs')).read()
run_file = eng[eng.index('async function runFile('):]
tpl = open(os.path.join(H, 'cd4', 'device', 'probe.template.html')).read()
open(os.path.join(out, 'probe.html'), 'w').write(tpl.replace('/*RUNFILE*/', run_file))
# manual observation: targets + expected phrase text at each target (Filipenses A2v2), from the committed transcript
cues = ti.cues_seconds(open(vtt, 'rb').read())
fil = next(f for f in files if f['name'] == 'filipenses-localdev.A2v2.mp3')
rows = []
for t in fil['seekTargets']:
    c = next((c for c in cues if c['start'] >= t), None)
    cur = next((c for c in cues if c['start'] <= t < c['end']), None)
    rows.append(dict(target_s=t, cue_containing_target=(cur or {}).get('text', '(pause)')[:120], next_cue_start_s=(c or {}).get('start'), next_cue_text=(c or {}).get('text', '')[:120]))
mtpl = open(os.path.join(H, 'cd4', 'device', 'manual-observation.template.html')).read()
open(os.path.join(out, 'manual-observation.html'), 'w').write(mtpl.replace('/*ROWS*/', json.dumps(rows, ensure_ascii=False)).replace('/*FILE*/', json.dumps(fil['name'])))
generated = ['manifest.json', 'capture-worklet.js', 'probe.html', 'manual-observation.html']
json.dump(dict(note='Local operator bundle; audio files are NOT in GitHub. Verify these hashes before use.', files=listing,
               generated=[dict(file=n, sha256=sha(os.path.join(out, n))) for n in generated], filipenses_targets=rows), open(man_out, 'w'), ensure_ascii=False, indent=1)
json.dump(sorted([x['file'] for x in listing] + generated), open(os.path.join(out, '.bundle-files.json'), 'w'))
print(len(listing), 'media/ref files;', sum(x['bytes'] for x in listing) // 1_000_000, 'MB')
