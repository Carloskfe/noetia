#!/usr/bin/env python3
"""NEM-027 C/D-2 — staging for browser + Range qualification: selected original fixtures and their A1-cd2
candidates, independent ffmpeg reference PCM (mono s16le, native rate, continuous decode), reference-timeline
chapter boundaries and seek targets, manifest.json and index.html.
usage: prepare_staging.py <cd-root> <harness-dir> <staging-dir>"""
import importlib.util, json, os, shutil, subprocess, sys
root, H, st = sys.argv[1:4]
spec = importlib.util.spec_from_file_location('ms', os.path.join(H, 'cd2', 'mpeg_stream.py')); ms = importlib.util.module_from_spec(spec); spec.loader.exec_module(ms)
SEL = [('L1/filipenses-localdev.mp3', 'Filipenses original (local dev object, F01)'),
       ('L3/J-mpeg1-44k-stereo-concat.mp3', 'MPEG-1 44.1 kHz stereo concatenation'),
       ('L3/N-mpeg2-24k-mono-concat.mp3', 'MPEG-2 24 kHz concatenation'),
       ('L3/L-mpeg25-8k-mono-concat.mp3', 'MPEG-2.5 8 kHz concatenation'),
       ('L2/I-single-file.mp3', 'MPEG-2 22.05 kHz single file (control)'),
       ('L3/K-mpeg1-44k-stereo-single.mp3', 'MPEG-1 single file (control)')]
os.makedirs(st, exist_ok=True)
def samples(p, manual=False):
    cmd = ['ffmpeg', '-nostdin', '-loglevel', 'error'] + (['-flags2', '+skip_manual'] if manual else []) + ['-i', p, '-ac', '1', '-f', 's16le', '-']
    r = subprocess.run(cmd, capture_output=True); assert r.returncode == 0, r.stderr[:200]
    return r.stdout
files = []
for rel, desc in SEL:
    name = os.path.splitext(os.path.basename(rel))[0]
    for kind, src in (('original', os.path.join(root, 'inputs', rel)), ('A1', os.path.join(root, 'candidates', 'A1-cd2', name + '.a1.mp3'))):
        if not os.path.exists(src):
            continue
        fn = f'{name}.{kind}.mp3'; shutil.copyfile(src, os.path.join(st, fn))
        d = ms.parse(src); sr = d['segments'][0]['sr']
        pcm = samples(src); trim = len(samples(src, True)) // 2 - len(pcm) // 2
        open(os.path.join(st, fn + '.ref.pcm'), 'wb').write(pcm)
        D = len(pcm) / 2 / sr
        acc, bounds = 0, []
        segs = [s for s in d['segments'] if s['audio_frames']]
        for s in segs[:-1]:
            acc += s['samples']; bounds.append(round((acc - trim) / sr, 4))
        targets = sorted({1.0, round(0.25 * D, 3), round(0.5 * D, 3), round(0.75 * D, 3), round(max(0, D - 3), 3)} | {round(b + 0.5, 3) for b in bounds})
        files.append(dict(name=fn, kind=kind, description=desc, sr=sr, refDuration=round(D, 6), startTrimSamples=trim,
                          boundaries=bounds, seekTargets=targets, ref=fn + '.ref.pcm', params=d['params']))
json.dump(dict(files=files), open(os.path.join(st, 'manifest.json'), 'w'), indent=1)
open(os.path.join(st, 'index.html'), 'w').write('<!doctype html><html><body>NEM-027 C/D-2 engine qualification</body></html>')
print(len(files), 'files staged')
