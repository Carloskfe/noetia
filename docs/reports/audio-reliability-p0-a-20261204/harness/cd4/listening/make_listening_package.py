#!/usr/bin/env python3
"""NEM-027 C/D-4 §9 — bounded human-listening package for the local Filipenses asset (preparation only; nobody listens here).

12 excerpts of 4.0 s: 3 per asset segment (4 segments), one in each third of the segment. Each excerpt starts at the
start of the first committed-transcript cue that begins inside the middle 60 % of that third (so the excerpt is narrated,
not a pause); the transcript is used ONLY to place excerpts and to build the sealed expected reference.
Outputs:
  <pkg>/excerpts.json        asset sha256, per-segment payload sha256 and asset time range, excerpt ranges. NO transcript words.
  <pkg>/listening-form.html  offline page: the listener opens the LOCAL audio file; the page checks its SHA-256, plays each
                             excerpt, records the first-word time (key press -> element currentTime) and what was heard;
                             exports a JSON response. It never displays expected words.
  <sealed>                   expected-reference.json (cue text overlapping each excerpt) - kept OUT of the package; only
                             its SHA-256 is published in excerpts.json (commitment), so it can be checked after listening.
usage: make_listening_package.py <harness-dir> <asset.mp3> <transcript.vtt> <pkg-dir> <sealed-reference.json>
"""
import hashlib, importlib.util, json, os, sys
H, asset, vtt, pkg, sealed = sys.argv[1:6]


def load(n, p):
    s = importlib.util.spec_from_file_location(n, p); m = importlib.util.module_from_spec(s); s.loader.exec_module(m); return m


ms = load('ms', os.path.join(H, 'cd2', 'mpeg_stream.py'))
ti = load('ti', os.path.join(H, 'cd4', 'd', 'transcript_identity.py'))
fsha = lambda p: hashlib.sha256(open(p, 'rb').read()).hexdigest()
d = ms.parse(asset)
raw = open(vtt, 'rb').read()
cues = ti.cues_seconds(raw)
# asset segment ranges on the served timeline (ffmpeg gapless trim of the leading delay applies once at the start)
import subprocess
n_on = len(subprocess.run(['ffmpeg', '-nostdin', '-loglevel', 'quiet', '-i', asset, '-ac', '1', '-f', 's16le', '-'], capture_output=True).stdout) // 2
n_off = len(subprocess.run(['ffmpeg', '-nostdin', '-loglevel', 'quiet', '-flags2', '+skip_manual', '-i', asset, '-ac', '1', '-f', 's16le', '-'], capture_output=True).stdout) // 2
sr = d['segments'][0]['sr']; trim = n_off - n_on
segs, acc = [], 0
audio_segs = [s for s in d['segments'] if s['audio_frames']]
for k, s in enumerate(audio_segs):
    a = max(0.0, (acc - trim) / sr); acc += s['samples']; b = (acc - trim) / sr if k < len(audio_segs) - 1 else n_on / sr
    segs.append(dict(index=k, payload_sha256=s['payload_sha256'], start_s=round(a, 3), end_s=round(b, 3)))
excerpts, expected = [], []
for s in segs:
    L = s['end_s'] - s['start_s']
    for j in range(3):
        lo, hi = s['start_s'] + (j + 0.2) * L / 3, s['start_s'] + (j + 0.8) * L / 3
        c = next((c for c in cues if lo <= c['start'] <= hi and c['end'] - c['start'] >= 3.0), None)
        if c is None:
            raise SystemExit(f'no suitable cue in segment {s["index"]} third {j}')
        t0 = round(c['start'], 3); t1 = round(t0 + 4.0, 3)
        eid = f'E{len(excerpts) + 1:02d}'
        excerpts.append(dict(id=eid, segment_index=s['index'], third=j + 1, start_s=t0, end_s=t1))
        expected.append(dict(id=eid, cue_text_overlapping=[x['text'] for x in cues if x['end'] > t0 and x['start'] < t1],
                             first_cue_start_s=c['start']))
os.makedirs(os.path.dirname(sealed), exist_ok=True)
json.dump(dict(note='SEALED expected reference: do not show to the listener before responses are recorded', asset_sha256=fsha(asset),
               transcript=ti.identity(raw), excerpts=expected), open(sealed, 'w'), ensure_ascii=False, indent=1)
os.makedirs(pkg, exist_ok=True)
pkg_json = dict(asset=dict(file=os.path.basename(asset), sha256=fsha(asset), payload_sha256=d['payload_sha256'], params=d['params'], segments=segs),
                transcript_identity_under_test=ti.identity(raw), sealed_expected_reference_sha256=fsha(sealed),
                excerpt_duration_s=4.0, excerpts=excerpts,
                scope_note='A passed listening session supports VERIFIED_SAMPLED_REGIONS for these 12 ranges only (C/D-4 PA-CD-21); '
                           'it never establishes whole-book identity or timestamp accuracy.')
json.dump(pkg_json, open(os.path.join(pkg, 'excerpts.json'), 'w'), indent=1)
html = open(os.path.join(H, 'cd4', 'listening', 'listening-form.template.html')).read().replace('/*EXCERPTS_JSON*/', json.dumps(pkg_json))
open(os.path.join(pkg, 'listening-form.html'), 'w').write(html)
print(len(excerpts), 'excerpts;', 'segments', [(s['start_s'], s['end_s']) for s in segs])
