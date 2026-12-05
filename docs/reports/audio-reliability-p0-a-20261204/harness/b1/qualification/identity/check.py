#!/usr/bin/env python3
"""NEM-027 B.1 — compares identity-tool runs with independently computed expectations.
usage: check.py <expected.json> <out-dir> <fixture-dir>"""
import hashlib
import json
import os
import re
import sys

exp = json.load(open(sys.argv[1]))
out, fx = sys.argv[2], sys.argv[3]
fails, passes = [], 0


def ok(cond, msg):
    global passes
    if cond:
        passes += 1
    else:
        fails.append(msg)


def load(name):
    try:
        return json.load(open(os.path.join(out, name + '.json')))
    except Exception:
        return None


exits = dict(re.findall(r'### (\S+?):?(?: node.*)?\nexit=(\d+)', open(os.path.join(out, 'runs.log')).read()))
by_title = {}
for run in ('W1-identity', 'W2-structure', 'W3-real-and-shared'):
    d = load(run)
    ok(d is not None and exits.get(run) == '0', f'{run}: exit/JSON')
    for r in (d or {}).get('rows', []):
        by_title.setdefault(r['title'], r)
    if d:
        ok(d['summary']['resource']['maxRssMiB'] < 120, f'{run}: RSS {d["summary"]["resource"]["maxRssMiB"]} MiB')

for title, e in exp.items():
    if title.startswith('_'):
        continue
    r = by_title.get(title)
    ok(r is not None and r['status'] == 'walked' and r['complete'], f'{title}: walked completely')
    if not r or 'chapters' not in r:
        continue
    ok(len(r['chapters']) == len(e['chapters']), f'{title}: chapter count {len(r["chapters"])} vs {len(e["chapters"])}')
    for k, (rc, ec) in enumerate(zip(r['chapters'], e['chapters'])):
        for f in ('startByte', 'audioFrames', 'durationSeconds', 'payloadSha256_16'):
            ok(rc[f] == ec[f], f'{title} ch{k} {f}: {rc[f]} vs {ec[f]}')
        ok(rc['firstMainDataBegin'] == 0, f'{title} ch{k}: main_data_begin {rc["firstMainDataBegin"]} (expected 0 at a chapter start)')
    ok(r['totals']['payloadSha256_16'] == e['payloadSha256_16'], f'{title}: total payload hash')

# identity relations (PA-B06): same audio + different tags -> equal payload, different full-object hash
full = lambda n: hashlib.sha256(open(os.path.join(fx, n + '.mp3'), 'rb').read()).hexdigest()
ok(full('A-concat') != full('B-same-audio-other-tags'), 'A/B full-object hashes differ')
w1 = load('W1-identity')
groups = [sorted(by_title_id) for by_title_id in (w1 or {}).get('summary', {}).get('equalPayloadGroups', [])]
ids = {r['title']: r['bookId'] for r in (w1 or {}).get('rows', [])}
ok(groups == [sorted([ids.get('A-concat'), ids.get('B-same-audio-other-tags'), ids.get('D-id3v1-trailers')])],
   f'W1 equalPayloadGroups = A,B,D only: {groups}')
ok(by_title['C-other-audio-same-durations']['totals']['durationSeconds'] == by_title['A-concat']['totals']['durationSeconds'],
   'C has the same duration as A (duration is not identity)')
s2 = {r['title']: r for r in load('W2-structure')['rows']}
ok(s2['E-mixed-sample-rates']['paramSets'] == ['MPEG-2/22050/mono', 'MPEG-2/24000/mono'], 'E: mixed parameters reported')
ok(s2['F-junk-between']['totals']['junkBytes'] == 517 and s2['F-junk-between']['totals']['junkRuns'] == 1, 'F: 517 junk bytes, 1 run')
ok(s2['G-large-id3']['totals']['id3v2Skipped'] > 0 and s2['G-large-id3']['bytesRead'] < os.path.getsize(os.path.join(fx, 'G-large-id3.mp3')),
   'G: large ID3v2 skipped without reading it')
ok(s2['H-truncated-tail']['totals']['truncatedTailBytes'] > 0, 'H: truncated tail reported')
w3 = load('W3-real-and-shared')
r = {x['title']: x for x in w3['rows']}
fil = r['R-filipenses-localdev']
ok(len(fil['chapters']) == 4 and fil['complete'], 'R: 4 chapters, complete')
cum = 0.0
bounds = []
for c in fil['chapters'][:-1]:
    cum += c['durationSeconds']
    bounds.append(round(cum, 3))
# Checkpoint A decoded boundaries 280.03 / 548.52 s (gapless decoder trims chapter 1 encoder delay)
ok(abs(bounds[0] - 280.03) < 0.1 and abs(bounds[1] - 548.52) < 0.1, f'R: frame-count boundaries {bounds[:2]} within 0.1 s of decoded 280.03/548.52')
ok(all(c['info'] and c['info']['frames'] == c['audioFrames'] for c in fil['chapters']), 'R: every chapter Info frame count = counted audio frames')
ok(fil['bytesRead'] == os.path.getsize(os.path.join(fx, 'R-filipenses-localdev.mp3')), 'R: whole object read exactly once')
ok(w3['summary']['sharedKeyGroups'] == [sorted([r['A-concat']['bookId'], r['A-shared-key-twin']['bookId']])]
   or w3['summary']['sharedKeyGroups'] == [[r['A-concat']['bookId'], r['A-shared-key-twin']['bookId']]],
   f'W3 sharedKeyGroups: {w3["summary"]["sharedKeyGroups"]}')
w4 = load('W4-max-chapters')['rows'][0]
ok(len(w4['chapters']) == 2 and w4['stoppedBy'] == 'max_chapters' and not w4['complete'], 'W4: stops after 2 chapters')
ok(w4['bytesRead'] < 4390912 + 2 * 1048576, f'W4: bounded read {w4["bytesRead"]}')
w5 = load('W5-max-bytes-object')['rows'][0]
ok(w5['bytesRead'] == 1048576 and w5['stoppedBy'] == 'max_bytes_per_object' and not w5['complete'], 'W5: per-object byte cap')
w6 = load('W6-max-bytes-total')
ok(w6['summary']['bytesReadTotal'] <= 1048576 and any(x.get('stoppedBy') == 'max_bytes_total' for x in w6['rows']), 'W6: run byte cap')
w7 = load('W7-ineligible')
ok(w7['summary']['eligible'] == 0 and w7['rows'] == [], 'W7: http/null keys not eligible')
binp = os.path.join(out, 'W8-emit.bin')
real = open(os.path.join(fx, 'R-filipenses-localdev.mp3'), 'rb').read()[2242048:2242048 + 240000]
ok(exits.get('W8-emit') == '0' and open(binp, 'rb').read() == real, 'W8: emitted bytes equal the object range')
emit_json = [l for l in open(os.path.join(out, 'W8-emit.stderr')) if l.startswith('{')]
ok(len(emit_json) == 1 and json.loads(emit_json[0])['bytesEmitted'] == 240000, 'W8: JSON summary on stderr')
for u in ('W9a-usage-emit-too-long', 'W9b-usage-no-book', 'W9c-usage-seven', 'W9d-usage-range-without-emit', 'W9e-usage-unknown'):
    ok(exits.get(u) == '2', f'{u}: exit {exits.get(u)} (expected 2)')
ok(exits.get('W10-db-unreachable') == '3', 'W10: DB unreachable aborts with 3')
w11 = load('W11-storage-unreachable')
ok(exits.get('W11-storage-unreachable') == '0' and w11 and w11['rows'][0]['status'] == 'failed', 'W11: storage failure reported per row')
w12 = load('W12-deadline')
ok(exits.get('W12-deadline') == '0' and w12 is not None, 'W12: completes or stops within the deadline')
print(f'PASS {passes}  FAIL {len(fails)}')
for f in fails:
    print('FAIL', f)
sys.exit(1 if fails else 0)
