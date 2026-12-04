#!/usr/bin/env python3
"""NEM-027 C/D-3 — browser staging INSIDE the supervised workspace (PA-CD-17).
Every variant of a source is referenced to the SOURCE's continuous ffmpeg decode (source-as-served timeline).
Candidates and controls get repeated seeks; originals one pass (known broken; evidence only).
usage: prepare_staging.py <cd-root> <harness-dir> <staging-dir>"""
import importlib.util, json, os, shutil, subprocess, sys
root, H, st = sys.argv[1:4]
assert os.path.realpath(st).startswith(os.path.realpath(root) + os.sep), 'staging must be inside the workspace'
spec = importlib.util.spec_from_file_location('ms', os.path.join(H, 'cd2', 'mpeg_stream.py')); ms = importlib.util.module_from_spec(spec); spec.loader.exec_module(ms)
A1, A2 = os.path.join(root, 'candidates', 'A1-cd3'), os.path.join(root, 'candidates', 'A2-cd3')
SOURCES = [('L1/filipenses-localdev.mp3', ['original', 'A1', 'A2', 'A2-id3only', 'A2-infoonly']),
           ('L3/J-mpeg1-44k-stereo-concat.mp3', ['original', 'A1', 'A2']), ('L3/N-mpeg2-24k-mono-concat.mp3', ['original', 'A1', 'A2']),
           ('L3/L-mpeg25-8k-mono-concat.mp3', ['original', 'A1', 'A2']),
           ('L2/I-single-file.mp3', ['control']), ('L5/S22b-mpeg2-22k-single.mp3', ['control']), ('L3/K-mpeg1-44k-stereo-single.mp3', ['control']),
           ('L5/S44b-mpeg1-44k-single.mp3', ['control']), ('L5/S24-mpeg2-24k-single.mp3', ['control']), ('L5/S08-mpeg25-8k-single.mp3', ['control'])]
os.makedirs(st, exist_ok=True)
def pcm(p, manual=False):
    r = subprocess.run(['ffmpeg', '-nostdin', '-loglevel', 'error'] + (['-flags2', '+skip_manual'] if manual else []) + ['-i', p, '-ac', '1', '-f', 's16le', '-'], capture_output=True)
    assert r.returncode == 0 and r.stdout, r.stderr[:200]; return r.stdout
files = []
for rel, kinds in SOURCES:
    src = os.path.join(root, 'inputs', rel); name = os.path.splitext(os.path.basename(src))[0]
    d = ms.parse(src); sr = d['segments'][0]['sr']
    ref = pcm(src); trim = len(pcm(src, True)) // 2 - len(ref) // 2
    refname = name + '.served.ref.pcm'; open(os.path.join(st, refname), 'wb').write(ref)
    D = len(ref) / 2 / sr
    acc, bounds = 0, []
    for s in [s for s in d['segments'] if s['audio_frames']][:-1]:
        acc += s['samples']; bounds.append(round((acc - trim) / sr, 4))
    targets = sorted({1.0, round(0.25 * D, 3), round(0.5 * D, 3), round(0.75 * D, 3), round(max(0, D - 3), 3)} | {round(b + 0.5, 3) for b in bounds})
    for k in kinds:
        path = {'original': src, 'control': src, 'A1': os.path.join(A1, f'{name}.full.mp3'), 'A2': os.path.join(A2, f'{name}.full.mp3'),
                'A2-id3only': os.path.join(A2, f'{name}.id3only.mp3'), 'A2-infoonly': os.path.join(A2, f'{name}.infoonly.mp3')}[k]
        fn = f'{name}.{k}.mp3'; shutil.copyfile(path, os.path.join(st, fn))
        files.append(dict(name=fn, source=name, kind=k, sr=sr, refDuration=round(D, 6), boundaries=bounds, seekTargets=targets, ref=refname,
                          repeat=k != 'original', params=d['params']))
json.dump(dict(files=files), open(os.path.join(st, 'manifest.json'), 'w'), indent=1)
open(os.path.join(st, 'index.html'), 'w').write('<!doctype html><html><body>NEM-027 C/D-3 engine qualification</body></html>')
print(len(files), 'files staged')
