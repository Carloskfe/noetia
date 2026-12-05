#!/usr/bin/env python3
"""NEM-027 C/D-3 — per-engine evaluation with validated calibration and uncertainty (PA-CD-15).

Known-answer controls: single-file inputs whose header covers the whole stream (P-1 'consistent').
  latency(sr)      = median delta of control A's LOCATED, continuity-clean seeks at that sample rate
  uncertainty u(sr)= max(|delta - latency|) over ALL control seeks at that rate (A and B; repeated, both directions)
  validation       = |median(control B) - latency| <= 0.01 s (two controls at 22.05/44.1 kHz; one control at
                     24/8 kHz -> validated only by its own repeats: flagged 'single-control')
Seek landing error = delta - latency. Q-10 per target (all repeats): FAIL only on positive evidence (a LOCATED repeat
with error > 0.05 s, or with continuity > 0.01 s); UNVERIFIED when any repeat could not be located with confidence or
the calibration is unvalidated / u > 0.01; PASS iff every repeat LOCATED, continuity <= 0.01, |landing - target| <= 0.05
and |error| <= 0.05, with u <= 0.01.
Targets with < 1.6 s of media after them: NOT APPLICABLE.
Q-11: boundary PASS iff both snippets located and |shift| <= one frame; 1x content via the boundary capture;
2x PASS iff content located at both points (NCC >= 0.6), crossed the boundary by content and the content
advance is 2.4 s +/- 0.1. Absolute boundary drift = deltaAfter - latency.
Rev c (after Firefox/WebKit rev-b runs; applied to every engine and both Chromium runs): FAIL requires positive
evidence for boundary and 2x too ('content not located' -> UNVERIFIED); end PASS may come from an 'ended' event in the
recorded event log (listener race). BLOCKED rows carry Q10/Q11 = BLOCKED.
Aggregation: any FAIL -> FAIL; else any UNVERIFIED/NOT RUN/BLOCKED -> UNVERIFIED; PASS only if every
applicable item PASS. Timing-only observations never produce PASS.
usage: engine_report.py <engine.json> <out.json>
"""
import json, statistics, sys

d = json.load(open(sys.argv[1]))
for _f in d['files']:                      # source name = file name without '.<kind>.mp3' (not carried by the engine output)
    _f.setdefault('source', _f['file'].rsplit('.', 2)[0])
FRAME = {22050: 576 / 22050, 24000: 576 / 24000, 8000: 576 / 8000, 44100: 1152 / 44100, 11025: 576 / 11025}
CTRL = {22050: ('I-single-file', 'S22b-mpeg2-22k-single'), 44100: ('K-mpeg1-44k-stereo-single', 'S44b-mpeg1-44k-single'),
        24000: ('S24-mpeg2-24k-single', None), 8000: ('S08-mpeg25-8k-single', None)}


def good(s):
    return s.get('content') == 'LOCATED' and abs(s.get('continuityErrS', 1)) <= 0.01


cal = {}
for sr, (a, b) in CTRL.items():
    da = [s['delta'] for f in d['files'] if f.get('source') == a for s in f.get('seeks', []) if good(s)]
    db = [s['delta'] for f in d['files'] if b and f.get('source') == b for s in f.get('seeks', []) if good(s)]
    if not da:
        continue
    lat = statistics.median(da)
    u = max(abs(x - lat) for x in da + db)
    cal[sr] = dict(latencyS=round(lat, 4), uncertaintyS=round(u, 4), controlA=len(da), controlB=len(db),
                   validation=('single-control' if not b else ('PASS' if db and abs(statistics.median(db) - lat) <= 0.01 else 'FAIL')),
                   controlBMedianOffsetS=round(statistics.median(db) - lat, 4) if db else None)


def agg(states):
    if any(s.startswith('FAIL') for s in states):
        return 'FAIL'
    if any(s.startswith(('UNVERIFIED', 'NOT RUN', 'BLOCKED')) for s in states):
        return 'UNVERIFIED'
    return 'PASS' if states else 'UNVERIFIED'


rows = []
for f in d['files']:
    sr, D = f['sr'], f['refDuration']
    r = dict(file=f['file'], kind=f.get('kind'), loaded=f.get('loaded'), reportedDuration=f.get('reportedDuration'), refDuration=D,
             durationDiffS=round(f['reportedDuration'] - D, 4) if f.get('reportedDuration') else None, targets=[], boundaries=[])
    if f.get('instrumentationError') or not f.get('loaded'):
        r['state'] = 'BLOCKED'; r['Q10'] = r['Q11'] = 'BLOCKED'; r['why'] = f.get('instrumentationError') or f.get('mediaError'); rows.append(r); continue
    c = cal.get(sr)
    by = {}
    for s in f['seeks']:
        by.setdefault(s['target'], []).append(s)
    for t, ss in sorted(by.items()):
        if D - t < 1.6:
            r['targets'].append(dict(target=t, state='NOT APPLICABLE')); continue
        errs = [round(s['delta'] - c['latencyS'], 4) for s in ss if good(s)] if c else []
        located = [s for s in ss if s.get('content') == 'LOCATED']
        broken = [s for s in located if abs(s.get('continuityErrS', 0)) > 0.01]
        if broken:
            st = 'FAIL (content located but continuity broken)'           # positive evidence of a defect
        elif c and any(abs(s['delta'] - c['latencyS']) > 0.05 for s in located) and c['validation'] != 'FAIL' and c['uncertaintyS'] <= 0.01:
            st = 'FAIL'                                                       # located content lands > 50 ms off
        elif len(located) < len(ss):
            st = 'UNVERIFIED (content not located with confidence on every repeat)'   # missing evidence, not a defect
        elif not c or c['validation'] == 'FAIL':
            st = 'UNVERIFIED (no validated same-rate calibration)'
        elif c['uncertaintyS'] > 0.01:
            st = 'UNVERIFIED (instrumentation uncertainty > 10 ms)'
        elif all(abs(s['landing'] - s['target']) <= 0.05 for s in ss) and all(abs(e) <= 0.05 for e in errs):
            st = 'PASS'
        else:
            st = 'FAIL'
        r['targets'].append(dict(target=t, state=st, repeats=len(ss), errorsS=errs, maxAbsErrS=max((abs(e) for e in errs), default=None),
                                 dispersionS=round(max(errs) - min(errs), 4) if len(errs) > 1 else None,
                                 cold=[e for e, s in zip(errs, ss) if s.get('state') == 'cold'],
                                 directions={k: [round(s['delta'] - c['latencyS'], 4) for s in ss if s.get('direction') == k and good(s)] for k in ('forward', 'backward', 'forward2')} if c else None))
    for b in f.get('boundaries', []):
        sh = b.get('shiftAcrossBoundaryS')
        ok = sh is not None and b['before']['ncc'] >= 0.6 and b['after']['ncc'] >= 0.6
        st = ('PASS' if abs(sh) <= FRAME.get(sr, 0.026) + 1e-9 else 'FAIL') if ok else 'UNVERIFIED (content not located across boundary)'
        r['boundaries'].append(dict(boundary=b['boundary'], shiftS=sh, state=st,
                                    absoluteDriftAfterS=round(b['deltaAfter'] - c['latencyS'], 4) if c and b.get('deltaAfter') is not None else None))
    x = f.get('rate2x')
    if x is not None:
        if x.get('nccA') is None:
            st2 = 'UNVERIFIED (2x content not located)'
        elif min(x['nccA'], x['nccB']) >= 0.6 and abs(x['rateErrS']) <= 0.1 and x['crossedByContent']:
            st2 = 'PASS'
        elif min(x['nccA'], x['nccB']) >= 0.6 and abs(x['rateErrS']) <= 0.1:
            # content and 2x rate verified, but snippet B is placed ~at the boundary by the test design, so crossing
            # was not demonstrated (absolute snippet times not recorded in this round): not FAIL, not PASS
            st2 = 'UNVERIFIED (2x rate/content verified; boundary crossing not demonstrated by instrumentation placement)'
        elif min(x['nccA'], x['nccB']) >= 0.6:
            st2 = 'FAIL'                                                      # content located, 2x advance wrong
        else:
            st2 = 'UNVERIFIED (2x content not located with confidence, NCC < 0.6)'
        r['rate2x'] = dict(state=st2, **{k: x.get(k) for k in ('nccA', 'nccB', 'contentAdvanceS', 'rateErrS')})
    e = f['end']
    # rev c: an 'ended' event recorded in eventsSince counts (WebKit race: play() bound expired before the listener was attached)
    ev_end = [x['t'] for x in e.get('eventsSince', []) if x['ev'] == 'ended']
    ended = e['ended'] or bool(ev_end)
    at = e['endedAt'] if e['ended'] else (min(ev_end) if ev_end else e['endedAt'])
    premature = ended and at < D - 0.5
    r['end'] = dict(state='PASS' if ended and not premature and not e['restartDetected'] else 'FAIL', endedFromEventLog=(not e['ended'] and bool(ev_end)),
                    ended=ended, endedAt=at, prematureEnded=premature, restartDetected=e['restartDetected'])
    q10 = [t['state'] for t in r['targets'] if t['state'] != 'NOT APPLICABLE']
    q11 = [b['state'] for b in r['boundaries']] + ([r['rate2x']['state']] if 'rate2x' in r else []) + [r['end']['state']]
    r['Q10'] = agg(q10); r['Q11'] = agg(q11) if q11 else 'NOT APPLICABLE'
    r['state'] = agg([r['Q10']] + ([r['Q11']] if r['Q11'] != 'NOT APPLICABLE' else []))
    drifts = [b['absoluteDriftAfterS'] for b in r['boundaries'] if b['absoluteDriftAfterS'] is not None]
    r['cumulativeBoundaryDriftS'] = drifts
    rows.append(r)
json.dump(dict(engine=d['engine'], version=d['version'], calibration=cal, files=rows), open(sys.argv[2], 'w'), indent=1)
print(d['engine'], d['version'])
for sr, c in cal.items():
    print('  calibration', sr, c)
for r in rows:
    mx = [t['maxAbsErrS'] for t in r['targets'] if t.get('maxAbsErrS') is not None]
    print(f"{r['file']:44s} {r['state']:10s} Q10={r.get('Q10'):10s} Q11={r.get('Q11', '-'):10s} dur={r['durationDiffS']} maxErr={max(mx) if mx else None} "
          f"bnd={[b['shiftS'] for b in r['boundaries']]} drift={r.get('cumulativeBoundaryDriftS')} 2x={r.get('rate2x', {}).get('state')}")
