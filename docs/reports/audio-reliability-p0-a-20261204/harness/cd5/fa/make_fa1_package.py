#!/usr/bin/env python3
"""NEM-027 C/D-5 FA-1 — builds the BLIND human timing-reference package (local; audio never committed).

Phrases: the 16 frozen text phrases inside the four FA-0 excerpt regions (easy prose, previously unmatched narration,
segment transitions, repeated footer text, title/announcement mismatches). The operator sees the canonical phrase text
(needed to find the phrase) and the excerpt audio, NEVER any method's timing.
Excerpt audio: ONE full decode at the native 22.05 kHz (gapless trim honoured = source-as-served timeline), sliced by
sample index; asset time = excerpt region start + time in the excerpt file, exactly. Analysis copies only.
Uncertainty is MEASURED: every boundary is marked twice in two separate passes (pass 2 starts only after pass 1 is
locked and hidden); reference = mean of the passes, measured uncertainty = |pass 1 - pass 2| / 2 per boundary, and the
reported uncertainty is max(operator-stated, measured).
The FA-0 per-phrase results stay sealed: only their SHA-256 is written into the package manifest.
usage: make_fa1_package.py <fa0-spec.json> <fa0-results.json> <package-dir> <manifest-out.json> <form-template.html>"""
import hashlib, json, os, subprocess, sys, wave
spec_p, res_p, pkg, man_out, tpl = sys.argv[1:6]
assert os.path.realpath(pkg).startswith('/home/carloskfe/nem027-cd/work/'), 'package must be inside the workspace'
os.makedirs(pkg, exist_ok=False)
spec = json.load(open(spec_p))
frozen = {p['index']: p for p in json.load(open('/home/carloskfe/nem027-cd/work/d-phrases/Filipenses.json'))}
sha = lambda p: hashlib.sha256(open(p, 'rb').read()).hexdigest()
files, rows = [], []
# ONE full decode on the source-as-served timeline, sliced by SAMPLE INDEX (ffmpeg -ss on this concatenated source lands
# 576 samples early per preceding inner Info frame: finding C5-F3, evidence/cd5/fa/fa1-package-v1-defect.txt)
pcm = subprocess.run(['ffmpeg', '-nostdin', '-loglevel', 'error', '-i', spec['asset'], '-ac', '1', '-f', 's16le', '-'], capture_output=True, check=True).stdout
assert len(pcm) // 2 == spec['decoded_samples'], 'full decode length differs from FA-0'
SR = spec['sr']
for e in spec['excerpts']:
    r0, r1 = e['region']
    name = f'fa1-{e["id"]}.wav'
    a0, a1 = round(r0 * SR), round(r1 * SR)
    with wave.open(os.path.join(pkg, name), 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm[2 * a0:2 * a1])
    files.append(dict(file=name, excerpt=e['id'], asset_region_s=[r0, r1], asset_region_samples=[a0, a1], sample_rate=SR,
                      bytes=os.path.getsize(os.path.join(pkg, name)), sha256=sha(os.path.join(pkg, name))))
    for i in sorted(int(k) for k, v in spec['expected'].items() if r0 <= v['start'] and v['end'] <= r1):
        rows.append(dict(phrase=i, excerpt=e['id'], file=name, text=frozen[i]['text']))
guide = ('Mark where the narrator SAYS this phrase (the verse number is never read). Start = onset of the first spoken word '
         'of the phrase; end = offset of its last word. If the narrator says something different (an announcement or a '
         'different edition), or does not say it at all, tick the matching box instead of guessing times.')
open(os.path.join(pkg, 'fa1-form.html'), 'w', encoding='utf-8').write(open(tpl, encoding='utf-8').read()
    .replace('/*ROWS*/', json.dumps(rows, ensure_ascii=False)).replace('/*GUIDE*/', json.dumps(guide, ensure_ascii=False)))
gen = ['fa1-form.html']
manifest = dict(note='FA-1 blind timing-reference package. Audio is local only (never in GitHub). Verify every hash before use.',
                asset_sha256=spec['asset_sha256'], phrase_set_sha256=spec['phrase_set_sha256'], timeline='source-as-served (gapless trim honoured)',
                files=files, generated=[dict(file=n, sha256=sha(os.path.join(pkg, n))) for n in gen], phrases=rows,
                sealed_fa0_results_sha256=sha(res_p), sealed_note='Do not open evidence/cd5/fa/fa0/fa0-results.SEALED-until-FA1.json before submitting the form.')
json.dump(manifest, open(man_out, 'w'), ensure_ascii=False, indent=1)
json.dump(sorted([f['file'] for f in files] + gen), open(os.path.join(pkg, '.package-files.json'), 'w'))
print(len(files), 'excerpts;', len(rows), 'phrases')
