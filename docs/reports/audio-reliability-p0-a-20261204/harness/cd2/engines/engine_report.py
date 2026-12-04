#!/usr/bin/env python3
"""NEM-027 C/D-2 — per-engine evaluation of engines.mjs output (Q-4 per engine, Q-10, Q-11, begin/end).

Calibration: the engine's constant output latency is the median `delta` of LOCATED seeks on the
single-file controls (I: 22.05 kHz, K: 44.1 kHz). Seek content error = delta - calibration(sample rate).
Files whose sample rate has no control get UNVERIFIED for absolute landing (spread is reported).
Criteria (c/README §6, Q-10/Q-11):
  seek PASS: content LOCATED (NCC >= 0.6), continuity |err| <= 0.01 s, |landing - target| <= 0.05 s and
             |content error| <= 0.05 s. Targets with < 1.6 s of media after them: NOT APPLICABLE
             (capture window would run past the end).
  boundary PASS: both snippets LOCATED and |shift across boundary| <= one MPEG frame duration.
  2x PASS (timing only): media advanced 4 s +/- 0.5 in 2 s and crossed the boundary; content UNVERIFIED.
  end PASS: ended fired, not premature, no restart.
usage: engine_report.py <engine.json> <out.json>
"""
import json, statistics, sys

d = json.load(open(sys.argv[1]))
CONTROL = {22050: 'I-single-file', 44100: 'K-mpeg1-44k-stereo-single'}
FRAME = {22050: 576 / 22050, 24000: 576 / 24000, 8000: 576 / 8000, 44100: 1152 / 44100}
calib = {}
for sr, prefix in CONTROL.items():
    ds = [s['delta'] for f in d['files'] if f['file'].startswith(prefix) for s in f.get('seeks', [])
          if s.get('content') == 'LOCATED' and abs(s.get('continuityErrS', 1)) <= 0.01]
    if ds:
        calib[sr] = statistics.median(ds)
rows = []
for f in d['files']:
    sr, D = f['sr'], f['refDuration']
    r = dict(file=f['file'], loaded=f.get('loaded'), reportedDuration=f.get('reportedDuration'), refDuration=D,
             durationDiffS=round(f['reportedDuration'] - D, 4) if f.get('reportedDuration') else None, seeks=[], boundaries=[])
    if f.get('instrumentationError') or not f.get('loaded'):
        r['state'] = 'BLOCKED (instrumentation/media load)'; rows.append(r); continue
    for s in f['seeks']:
        if D - s['target'] < 1.6:
            st, err = 'NOT APPLICABLE', None
        elif s.get('content') != 'LOCATED' or abs(s.get('continuityErrS', 1)) > 0.01:
            st, err = 'FAIL (content not at landing)', None
        elif sr not in calib:
            st, err = 'UNVERIFIED (no same-rate control)', None
        else:
            err = round(s['delta'] - calib[sr], 4)
            st = 'PASS' if abs(s['landing'] - s['target']) <= 0.05 and abs(err) <= 0.05 else 'FAIL'
        r['seeks'].append(dict(target=s['target'], landing=round(s['landing'], 4), state=st, contentErrorS=err, ncc=s.get('ncc')))
    for b in f.get('boundaries', []):
        sh = b.get('shiftAcrossBoundaryS')
        ok = sh is not None and b['before']['ncc'] >= 0.6 and b['after']['ncc'] >= 0.6
        st = ('PASS' if abs(sh) <= FRAME.get(sr, 0.026) + 1e-9 else 'FAIL') if ok else 'FAIL (content not located across boundary)'
        r['boundaries'].append(dict(boundary=b['boundary'], shiftS=sh, state=st, zeroRunMaxS=b.get('zeroRunMaxS')))
    if f.get('rate2x'):
        x = f['rate2x']; r['rate2x'] = dict(state='PASS (timing); content UNVERIFIED' if abs(x['advancedS'] - 4) <= 0.5 and x['crossedBoundary'] else 'FAIL', advancedS=round(x['advancedS'], 3))
    e = f['end']; r['end'] = dict(state='PASS' if e['ended'] and not e['prematureEnded'] and not e['restartDetected'] else 'FAIL', **{k: e[k] for k in ('ended', 'endedAt', 'prematureEnded', 'restartDetected')})
    bg = f.get('beginning', {}); r['beginning'] = dict(content=bg.get('content'), contentErrorS=round(bg['delta'] - calib[sr], 4) if bg.get('delta') is not None and sr in calib else None)
    states = [x['state'] for x in r['seeks'] + r['boundaries']] + [r['end']['state']] + ([r['rate2x']['state']] if 'rate2x' in r else [])
    r['state'] = 'FAIL' if any(s.startswith('FAIL') for s in states) else ('UNVERIFIED' if any(s.startswith('UNVERIFIED') for s in states) else 'PASS')
    rows.append(r)
json.dump(dict(engine=d['engine'], version=d['version'], calibrationS=calib, files=rows), open(sys.argv[2], 'w'), indent=1)
print(d['engine'], d['version'], 'calibration', {k: round(v, 4) for k, v in calib.items()})
for r in rows:
    fails = [x for x in r['seeks'] if x['state'].startswith('FAIL')]
    print(f"{r['file']:45s} {r['state']:10s} dur {r['durationDiffS']} seeks {sum(x['state']=='PASS' for x in r['seeks'])}/{len(r['seeks'])} "
          f"bnd {[x['shiftS'] for x in r['boundaries']]} end {r['end']['state'] if 'end' in r else '-'} maxErr {max([abs(x['contentErrorS']) for x in r['seeks'] if x['contentErrorS'] is not None] or [None]) if any(x['contentErrorS'] is not None for x in r['seeks']) else None}")
