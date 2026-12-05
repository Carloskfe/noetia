#!/usr/bin/env python3
"""NEM-027 C/D-5 §7 — listening package v2 (supersedes only the DELIVERY of the C/D-4 package; nobody listens here).

Why v2: the C/D-4 form plays each excerpt by seeking an <audio> element inside the ORIGINAL concatenated source. C/D-4
measured that file's browser seeks as unusable (Chromium boundary shifts -0.39/+6.57/-1.45 s; Firefox reports a
duration 713.8 s short), so most excerpts would play the wrong audio (finding C5-F4).
v2 keeps EXACTLY the C/D-4 excerpt definitions (12 x 4.0 s; same ranges), the same sealed expected reference
(sha256 6a183a2f...bd97f, unchanged and still not shown) and the same identity rules. Each excerpt is delivered as a
sample-exact WAV cut from ONE full decode of the immutable source on the source-as-served timeline (gapless trim
honoured), with the same 0.75 s lead-in and a 0.25 s tail. The browser never seeks inside an MP3:
  asset time of a mark = excerpt start_s - 0.75 + time in the excerpt file (exact).
Timeline mapping source <-> A2 v2 candidate: identical decoded samples (C/D-4 Q-3 PASS, K0-provisional), so the same
asset times apply to both (offset 0) under the reference decoder; browser engine offsets (C4-F1/F2) do not affect WAV
excerpts played from their start.
usage: make_listening_package_v2.py <cd4-excerpts.json> <asset.mp3> <pkg-dir> <manifest-out.json> <form-template.html>"""
import hashlib, json, os, subprocess, sys, wave
exj, asset, pkg, man_out, tpl = sys.argv[1:6]
assert os.path.realpath(pkg).startswith('/home/carloskfe/nem027-cd/work/'), 'package must be inside the workspace'
LEAD, TAIL = 0.75, 0.25
sha = lambda p: hashlib.sha256(open(p, 'rb').read()).hexdigest()
ex = json.load(open(exj))
assert sha(asset) == ex['asset']['sha256'], 'asset hash differs from the C/D-4 package'
os.makedirs(pkg, exist_ok=False)
pcm = subprocess.run(['ffmpeg', '-nostdin', '-loglevel', 'error', '-i', asset, '-ac', '1', '-f', 's16le', '-'], capture_output=True, check=True).stdout
SR = 22050
files = []
for x in ex['excerpts']:
    a0, a1 = round((x['start_s'] - LEAD) * SR), round((x['end_s'] + TAIL) * SR)
    seg = next(s for s in ex['asset']['segments'] if s['index'] == x['segment_index'])
    assert seg['start_s'] <= x['start_s'] and x['end_s'] <= seg['end_s'], f'{x["id"]} outside its segment'
    name = f'listen-{x["id"]}.wav'
    with wave.open(os.path.join(pkg, name), 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm[2 * a0:2 * a1])
    files.append(dict(id=x['id'], file=name, segment_index=x['segment_index'], third=x['third'], excerpt_s=[x['start_s'], x['end_s']],
                      file_starts_at_asset_s=round(a0 / SR, 6), asset_samples=[a0, a1], sha256=sha(os.path.join(pkg, name))))
pk = dict(ex, delivery='v2: sample-exact excerpt WAVs (no MP3 seeking)', lead_in_s=LEAD, tail_s=TAIL, excerpt_files=files)
open(os.path.join(pkg, 'listening-form-v2.html'), 'w', encoding='utf-8').write(open(tpl, encoding='utf-8').read().replace('/*PKG*/', json.dumps(pk, ensure_ascii=False)))
man = dict(note='Listening package v2. Audio is local only (never in GitHub). Verify every hash before use.', asset=ex['asset'],
           transcript_identity_under_test=ex['transcript_identity_under_test'], sealed_expected_reference_sha256=ex['sealed_expected_reference_sha256'],
           cd4_excerpts_json_sha256=sha(exj), excerpt_files=files, generated=[dict(file='listening-form-v2.html', sha256=sha(os.path.join(pkg, 'listening-form-v2.html')))],
           timeline_mapping='source-as-served == A2 v2 candidate (identical decoded samples; offset 0)')
json.dump(man, open(man_out, 'w'), ensure_ascii=False, indent=1)
json.dump(sorted([f['file'] for f in files] + ['listening-form-v2.html']), open(os.path.join(pkg, '.package-files.json'), 'w'))
print(len(files), 'excerpt files')
