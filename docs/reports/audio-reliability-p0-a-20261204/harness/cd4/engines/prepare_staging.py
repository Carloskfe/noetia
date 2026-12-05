#!/usr/bin/env python3
"""NEM-027 C/D-4 — browser staging inside the supervised workspace (PA-CD-17).
Every variant of a source is referenced to the SOURCE's continuous ffmpeg decode (source-as-served timeline).
A2v2 = A2 version 2 with header 'lame-marker-a2' (C/D-4 candidate); A2v2-lame-compat / A2v2-honest = PA-CD-19
header variants (same audio frames, different version string). A1 = FFmpeg stream copy (comparative reference).
MP3 controls (single files whose header covers the whole stream): 3 at 22.05 kHz, 3 at 44.1 kHz, 2 at 24 kHz, 2 at 8 kHz.
WAV calibration controls (kind 'wavcontrol', inputs/L7): PCM decodes of the synthetic MP3 controls, 2 per rate. No encoder
delay, no gapless logic, exact seeking: they measure INSTRUMENTATION latency only (the reference is the file itself).
usage: prepare_staging.py <cd-root> <harness-dir> <staging-dir>"""
import importlib.util, json, os, shutil, subprocess, sys
root, H, st = sys.argv[1:4]
assert os.path.realpath(st).startswith(os.path.realpath(root) + os.sep + 'work' + os.sep), 'staging must be inside the workspace'
spec = importlib.util.spec_from_file_location('ms', os.path.join(H, 'cd2', 'mpeg_stream.py')); ms = importlib.util.module_from_spec(spec); spec.loader.exec_module(ms)
C = os.path.join(root, 'work', 'candidates-cd4')
SOURCES = [('L1/filipenses-localdev.mp3', ['original', 'A1', 'A2v2', 'A2v2-lame-compat', 'A2v2-honest']),
           ('L3/J-mpeg1-44k-stereo-concat.mp3', ['A1', 'A2v2']), ('L3/N-mpeg2-24k-mono-concat.mp3', ['A1', 'A2v2']),
           ('L3/L-mpeg25-8k-mono-concat.mp3', ['A1', 'A2v2']),
           ('L2/I-single-file.mp3', ['control', 'A2v2', 'A2v2-honest']), ('L5/S22b-mpeg2-22k-single.mp3', ['control']), ('L6/S22c-mpeg2-22k-single.mp3', ['control']),
           ('L3/K-mpeg1-44k-stereo-single.mp3', ['control']), ('L5/S44b-mpeg1-44k-single.mp3', ['control']), ('L6/S44c-mpeg1-44k-single.mp3', ['control']),
           ('L5/S24-mpeg2-24k-single.mp3', ['control']), ('L6/S24c-mpeg2-24k-single.mp3', ['control']),
           ('L5/S08-mpeg25-8k-single.mp3', ['control']), ('L6/S08c-mpeg25-8k-single.mp3', ['control'])]
os.makedirs(st, exist_ok=False)


def pcm(p, manual=False):
    r = subprocess.run(['ffmpeg', '-nostdin', '-loglevel', 'error'] + (['-flags2', '+skip_manual'] if manual else []) + ['-i', p, '-ac', '1', '-f', 's16le', '-'], capture_output=True)
    assert r.returncode == 0 and r.stdout, r.stderr[:200]; return r.stdout


files, staged = [], []
for rel, kinds in SOURCES:
    src = os.path.join(root, 'inputs', rel); name = os.path.splitext(os.path.basename(src))[0]
    d = ms.parse(src); sr = d['segments'][0]['sr']
    ref = pcm(src); trim = len(pcm(src, True)) // 2 - len(ref) // 2
    refname = name + '.served.ref.pcm'; open(os.path.join(st, refname), 'wb').write(ref); staged.append(refname)
    D = len(ref) / 2 / sr
    acc, bounds = 0, []
    for s in [s for s in d['segments'] if s['audio_frames']][:-1]:
        acc += s['samples']; bounds.append(round((acc - trim) / sr, 4))
    targets = sorted({1.0, round(0.25 * D, 3), round(0.5 * D, 3), round(0.75 * D, 3), round(max(0, D - 3), 3)} | {round(b + 0.5, 3) for b in bounds})
    for k in kinds:
        path = {'original': src, 'control': src, 'A1': os.path.join(C, 'A1-cd4', f'{name}.mp3'),
                'A2v2': os.path.join(C, 'A2v2-hdr-cd4', f'{name}.lame-marker-a2.mp3'),
                'A2v2-lame-compat': os.path.join(C, 'A2v2-hdr-cd4', f'{name}.lame-compat.mp3'),
                'A2v2-honest': os.path.join(C, 'A2v2-hdr-cd4', f'{name}.honest.mp3')}[k]
        fn = f'{name}.{k}.mp3'; shutil.copyfile(path, os.path.join(st, fn)); staged.append(fn)
        files.append(dict(name=fn, source=name, kind=k, sr=sr, refDuration=round(D, 6), boundaries=bounds, seekTargets=targets, ref=refname,
                          repeat=k != 'original', params=d['params']))
for w in sorted(os.listdir(os.path.join(root, 'inputs', 'L7'))):
    src = os.path.join(root, 'inputs', 'L7', w); name = os.path.splitext(w)[0]
    sr = int(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'stream=sample_rate', '-of', 'csv=p=0', src], capture_output=True, text=True).stdout.strip())
    ref = pcm(src); refname = name + '.ref.pcm'; open(os.path.join(st, refname), 'wb').write(ref); staged.append(refname)
    D = len(ref) / 2 / sr
    targets = sorted({1.0, round(0.25 * D, 3), round(0.5 * D, 3), round(max(0, D - 3), 3)})
    shutil.copyfile(src, os.path.join(st, w)); staged.append(w)
    files.append(dict(name=w, source=name, kind='wavcontrol', sr=sr, refDuration=round(D, 6), boundaries=[], seekTargets=targets, ref=refname, repeat=True, params=['PCM']))
shutil.copyfile(os.path.join(H, 'cd4', 'engines', 'capture-worklet.js'), os.path.join(st, 'capture-worklet.js')); staged.append('capture-worklet.js')
json.dump(dict(files=files), open(os.path.join(st, 'manifest.json'), 'w'), indent=1); staged.append('manifest.json')
open(os.path.join(st, 'index.html'), 'w').write('<!doctype html><html><body>NEM-027 C/D-4 engine qualification</body></html>'); staged.append('index.html')
json.dump(sorted(staged), open(os.path.join(st, 'staged-files.json'), 'w'))      # enumerated list for cleanup
print(len(files), 'media files staged;', len(staged), 'files total')
