#!/usr/bin/env python3
"""NEM-027 C/D-3 — v1 / v2 / v2.1 on the 5 local real books: STRUCTURAL comparison only (identity UNVERIFIED).
usage: run_local_d3.py <v1-build-dir> <phrases-dir> <transcriptions-dir> <work-dir> <out.json> <title>=<vtt>..."""
import copy, json, os, resource, subprocess, sys, time
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE); sys.path.insert(0, os.path.join(HERE, '..', '..', 'cd2', 'd'))
import aligner_v2 as a2, aligner_v21 as a21, validator_v3 as v3
v1dir, pdir, tdir, work, out = sys.argv[1:6]
os.makedirs(work, exist_ok=True)
rows = []
for title, vtt in (a.split('=', 1) for a in sys.argv[6:]):
    frozen = json.load(open(os.path.join(pdir, title + '.json')))
    inp, o1 = os.path.join(work, title + '.in.json'), os.path.join(work, title + '.v1.json')
    json.dump(dict(phrases=frozen, vtt=open(os.path.join(tdir, vtt), encoding='utf-8').read()), open(inp, 'w'))
    t0 = time.time(); subprocess.run(['node', '--max-old-space-size=1536', os.path.join(HERE, '..', '..', 'cd2', 'd', 'run_v1.js'), v1dir, inp, o1], check=True); t1 = time.time() - t0
    r1 = json.load(open(o1)); words = r1['words']
    D = max(w['end'] for w in words) + 5.0
    res = dict(book=title, phrases=len(frozen), transcript_words=len(words), identity_gate='UNVERIFIED', semantic='NOT ELIGIBLE')
    t0 = time.time(); m2, s2 = a2.align(copy.deepcopy(frozen), words); t2 = time.time() - t0
    t0 = time.time(); m21, s21 = a21.align(copy.deepcopy(frozen), words); t21 = time.time() - t0
    for tag, m, secs, st in (('v1', r1['phrases'], t1, None), ('v2', m2, t2, s2), ('v21', m21, t21, s21)):
        r = v3.validate(frozen, m, D, 'UNVERIFIED', None, transcript_words=words)
        res[tag] = dict(seconds=round(secs, 2), structural=r['structural_verdict'], failed=r['failed_structural'], semantic=r['semantic_verdict'],
                        timed_fraction=r['metrics']['timed_fraction'], regressions=r['metrics']['regressions'], M7=r['metrics'].get('M7'),
                        containment_reported_only=r['metrics'].get('containment_median_reported_only'),
                        unmatched_classes=({c: list(st['unmatched'].values()).count(c) for c in set(st['unmatched'].values())} if st else None))
    rows.append(res)
    print(title, {t: (res[t]['structural'], res[t]['timed_fraction'], res[t]['regressions'], res[t]['seconds']) for t in ('v1', 'v2', 'v21')}, flush=True)
json.dump(dict(results=rows, peak_rss_mib_self=resource.getrusage(resource.RUSAGE_SELF).ru_maxrss // 1024), open(out, 'w'), indent=1)
