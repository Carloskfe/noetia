#!/usr/bin/env python3
"""NEM-027 C/D-5 C5-1 — staging for the targeted Q-10P experiment (packaging-induced seek error vs MATCHED controls).

Candidates: A2 v2 (header 'lame-marker-a2', harness/cd4/a2_repack.py unchanged) of the four concatenated sources
(Filipenses MPEG-2 22.05 kHz; J MPEG-1 44.1 kHz; N MPEG-2 24 kHz; L MPEG-2.5 8 kHz). Reference = the SOURCE's
continuous decode (source-as-served timeline), as in C/D-4.
Matched control for segment k of a source: the segment's exact byte range of the immutable source (the published track:
its own ID3 + Info frame + the same audio frames), repacked by the SAME A2 v2 code. The control therefore has
  - the same MPEG version, sample rate, channel mode and audio frames (payload digest checked),
  - the same header and gapless semantics as the candidate ('LAME-A2v2' marker, encoder delay 576),
  - its own end padding (only the end region differs; no seek target is placed there),
and its own reference decode. The content offset of the control inside the candidate's timeline is found from the two
reference decodes by exact sample comparison (independent ground truth), never assumed.
Matched targets: candidate target T in segment k  <->  control target tau = T - offset_k; same engine, version, page,
calibration and playback conditions (same run). WAV calibration controls (inputs/L7) as in C/D-4.
usage: prepare_staging_q10p.py <staging-dir>"""
import array, hashlib, importlib.util, json, os, shutil, subprocess, sys
ROOT = '/home/carloskfe/nem027-cd'; H = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
st = sys.argv[1]
assert os.path.realpath(st).startswith(ROOT + '/work/'), 'staging must be inside the workspace'
def load(n, p):
    s = importlib.util.spec_from_file_location(n, p); m = importlib.util.module_from_spec(s); s.loader.exec_module(m); return m
ms = load('ms', os.path.join(H, 'cd2', 'mpeg_stream.py')); a2 = load('a2', os.path.join(H, 'cd4', 'a2_repack.py'))
os.makedirs(st, exist_ok=False); tmp = os.path.join(st, '.tmp'); os.makedirs(tmp)
sha = lambda p: hashlib.sha256(open(p, 'rb').read()).hexdigest()
SOURCES = ['L1/filipenses-localdev.mp3', 'L3/J-mpeg1-44k-stereo-concat.mp3', 'L3/N-mpeg2-24k-mono-concat.mp3', 'L3/L-mpeg25-8k-mono-concat.mp3']


def pcm(p, manual=False):
    r = subprocess.run(['ffmpeg', '-nostdin', '-loglevel', 'error'] + (['-flags2', '+skip_manual'] if manual else []) + ['-i', p, '-ac', '1', '-f', 's16le', '-'],
                       capture_output=True, check=True)
    return r.stdout


def offset(big, small, guess, skip):
    """Sample offset s such that big[s + skip : ...] == small[skip : ...] exactly (search +-4000 around guess)."""
    B, S = array.array('h', big), array.array('h', small)
    probe = S[skip:skip + 8192]
    for d in sorted(range(-4000, 4001), key=abs):
        s = guess + d
        if s >= 0 and B[s + skip:s + skip + 8192] == probe:
            n = min(len(S) - skip, len(B) - s - skip) - 4096           # verify a long stretch, excluding the end region
            same = sum(1 for i in range(skip, skip + n, 97) if B[s + i] == S[i])
            return s, round(same / len(range(skip, skip + n, 97)), 6)
    return None, None


files, staged, match, created_tmp = [], [], [], []
for rel in SOURCES:
    src = os.path.join(ROOT, 'inputs', rel); name = os.path.splitext(os.path.basename(src))[0]
    d = ms.parse(src); sr = d['segments'][0]['sr']; raw = open(src, 'rb').read()
    ref = pcm(src); trim = len(pcm(src, True)) // 2 - len(ref) // 2
    refname = name + '.served.ref.pcm'; open(os.path.join(st, refname), 'wb').write(ref); staged.append(refname)
    D = len(ref) / 2 / sr
    acc, bstarts = 0, []
    for s in d['segments']:
        bstarts.append(max(0, acc - trim)); acc += s['samples']
    cand = os.path.join(tmp, f'{name}.A2v2.mp3')
    a2.repack(src, cand, header='lame-marker-a2', workspace=ROOT + '/work'); created_tmp.append(cand)
    cname = f'{name}.A2v2.mp3'; shutil.copyfile(cand, os.path.join(st, cname)); staged.append(cname)
    segs = d['segments']; ctargets = []
    for k, s in enumerate(segs):
        seg_len = s['samples'] / sr
        b = bstarts[k] / sr
        for frac in ((2.0 / seg_len) if seg_len > 8 else 0.25, 0.5, 0.8):
            T = round(b + frac * seg_len, 3)
            if 1.0 <= T <= D - 3.0 and T - b >= 0.6:
                ctargets.append((k, T))
        # matched control: byte slice of segment k, repacked by A2 v2
        end = segs[k + 1]['start'] if k + 1 < len(segs) else len(raw)
        sl = os.path.join(tmp, f'{name}.seg{k}.slice.mp3'); open(sl, 'wb').write(raw[s['start']:end]); created_tmp.append(sl)
        ctl = os.path.join(tmp, f'{name}.seg{k}.ctrlA2v2.mp3')
        a2.repack(sl, ctl, header='lame-marker-a2', workspace=ROOT + '/work'); created_tmp.append(ctl)
        pc, pk = ms.parse(ctl), ms.parse(sl)
        assert pc['payload_sha256'] == pk['payload_sha256'] == s['payload_sha256'], 'control audio frames differ from the segment'
        ctlname = f'{name}.seg{k}.ctrlA2v2.mp3'; shutil.copyfile(ctl, os.path.join(st, ctlname)); staged.append(ctlname)
        cref = pcm(ctl); crefname = f'{name}.seg{k}.ctrlA2v2.ref.pcm'; open(os.path.join(st, crefname), 'wb').write(cref); staged.append(crefname)
        guess = bstarts[k] + (s['info'] or {}).get('delay', 576) + 529 if k else 0   # control sample 0 = segment decoded sample delay+529
        off, agree = offset(ref, cref, max(0, guess), 2 * 1152)
        assert off is not None and agree == 1.0, f'{name} seg{k}: no exact content offset ({off}, {agree})'
        cd = len(cref) / 2 / sr
        tg = [(T, round(T - off / sr, 4)) for kk, T in ctargets if kk == k]
        tg = [(T, tau) for T, tau in tg if 0.6 <= tau <= cd - 1.5]
        ctargets = [x for x in ctargets if x[0] != k] + [(k, T) for T, _ in tg]
        files.append(dict(name=ctlname, source=name, kind='matchedcontrol', sr=sr, refDuration=round(cd, 6), boundaries=[], seekTargets=sorted(t for _, t in tg),
                          ref=crefname, repeat=True, params=d['params']))
        match.append(dict(source=name, segment=k, control=ctlname, content_offset_samples=off, content_offset_s=round(off / sr, 6),
                          exact_sample_agreement=agree, pairs=[dict(candidate_target=T, control_target=tau) for T, tau in tg],
                          segment_payload_sha256=s['payload_sha256']))
    acc, bounds = 0, []
    for s in [s for s in segs if s['audio_frames']][:-1]:
        acc += s['samples']; bounds.append(round((acc - trim) / sr, 4))
    files.append(dict(name=cname, source=name, kind='A2v2', sr=sr, refDuration=round(D, 6), boundaries=bounds,
                      seekTargets=sorted(T for _, T in ctargets), ref=refname, repeat=True, params=d['params']))
for w in sorted(os.listdir(os.path.join(ROOT, 'inputs', 'L7'))):
    src = os.path.join(ROOT, 'inputs', 'L7', w); name = os.path.splitext(w)[0]
    sr = int(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'stream=sample_rate', '-of', 'csv=p=0', src], capture_output=True, text=True).stdout.strip())
    ref = pcm(src); refname = name + '.ref.pcm'; open(os.path.join(st, refname), 'wb').write(ref); staged.append(refname)
    D = len(ref) / 2 / sr
    shutil.copyfile(src, os.path.join(st, w)); staged.append(w)
    files.append(dict(name=w, source=name, kind='wavcontrol', sr=sr, refDuration=round(D, 6), boundaries=[], seekTargets=sorted({1.0, round(0.25 * D, 3), round(0.5 * D, 3), round(max(0, D - 3), 3)}),
                      ref=refname, repeat=True, params=['PCM']))
for f in created_tmp:                                                   # enumerated intermediate files created by this run
    assert os.path.dirname(f) == tmp and os.path.isfile(f) and not os.path.islink(f)
    os.remove(f)
os.rmdir(tmp)                                                           # fails if anything unexpected remains
shutil.copyfile(os.path.join(H, 'cd4', 'engines', 'capture-worklet.js'), os.path.join(st, 'capture-worklet.js')); staged.append('capture-worklet.js')
json.dump(dict(files=files), open(os.path.join(st, 'manifest.json'), 'w'), indent=1); staged.append('manifest.json')
open(os.path.join(st, 'index.html'), 'w').write('<!doctype html><html><body>NEM-027 C/D-5 Q-10P</body></html>'); staged.append('index.html')
json.dump(match, open(os.path.join(st, 'q10p-match.json'), 'w'), indent=1); staged.append('q10p-match.json')
staged.append('staged-media-hashes.json')                                   # listed before it is written (C/D-5 cleanup gap fixed)
json.dump(sorted(staged + ['staged-files.json']), open(os.path.join(st, 'staged-files.json'), 'w'))
json.dump(dict(files=[dict(file=n, sha256=sha(os.path.join(st, n))) for n in sorted(staged) if n.endswith('.mp3')]), open(os.path.join(st, 'staged-media-hashes.json'), 'w'), indent=1)
print(len(files), 'media files;', sum(len(m['pairs']) for m in match), 'matched target pairs;', len(staged) + 1, 'files')
for m in match:
    print(m['source'], 'seg', m['segment'], 'offset', m['content_offset_s'], 's agreement', m['exact_sample_agreement'], 'pairs', len(m['pairs']))
