#!/usr/bin/env python3
"""NEM-027 C/D-2 — local STRUCTURAL experiments on real dev maps (D-0, D-2, D-4).

D-0: freeze each local phrase list (read-only export done by the caller) -> phrase-set hash manifest.
Then v1 (unchanged) and v2 time the frozen list against the committed merged transcript, and the
independent validator reports STRUCTURAL results (identity, chronology, reachability, D-1/D-2, coverage,
containment). Identity gate: no provenance and no offset-locked evidence -> UNVERIFIED, so NO semantic
qualification is claimed for any real book.
usage: run_local.py <v1-build-dir> <phrases-dir> <transcriptions-dir> <work-dir> <out.json> <title>=<vtt>...
"""
import copy, json, os, resource, subprocess, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import validator as v, aligner_v2 as a2

v1dir, pdir, tdir, work, out = sys.argv[1:6]
books = [a.split('=', 1) for a in sys.argv[6:]]
HERE = os.path.dirname(os.path.abspath(__file__))
os.makedirs(work, exist_ok=True)
rows, manifest = [], {}
for title, vtt in books:
    frozen = json.load(open(os.path.join(pdir, title + '.json')))
    h0 = v.phrase_set_hash(frozen); manifest[title] = dict(phrases=len(frozen), phrase_set_sha256=h0)
    inp = os.path.join(work, title + '.in.json'); o1 = os.path.join(work, title + '.v1.json')
    json.dump(dict(phrases=frozen, vtt=open(os.path.join(tdir, vtt), encoding='utf-8').read()), open(inp, 'w'))
    t0 = time.time(); subprocess.run(['node', '--max-old-space-size=1536', os.path.join(HERE, 'run_v1.js'), v1dir, inp, o1], check=True); t1 = time.time() - t0
    r1 = json.load(open(o1)); words = r1['words']
    t0 = time.time(); m2, st2 = a2.align(copy.deepcopy(frozen), words); t2 = time.time() - t0
    row = dict(book=title, transcript=vtt, phrases=len(frozen), transcript_words=len(words), identity_gate='UNVERIFIED (no provenance, no offset-locked evidence)',
               semantic_qualification='NOT ELIGIBLE (structural experiment only)')
    for tag, m, secs in (('v1', r1['phrases'], t1), ('v2', m2, t2)):
        r = v.validate(frozen, m, words, None)
        row[tag] = dict(seconds=round(secs, 2), identity_preserved=r['gates']['identity'], phrase_set_sha256_after=v.phrase_set_hash(m)[:16],
                        structural_gates={k: r['gates'][k] for k in ('identity', 'chronology', 'reachability', 'd1_d2')},
                        containment_proxy_gate=r['gates']['semantic'],
                        **{k: r['metrics'].get(k) for k in ('regressions', 'M7', 'S1_text_coverage', 'S2_transcript_coverage', 'S3_median', 'S3_below_0_5', 'unmatched')})
    row['v2_anchors'] = st2['anchors']; row['v2_unmatched_classes'] = {c: list(st2['unmatched'].values()).count(c) for c in set(st2['unmatched'].values())}
    rows.append(row)
    print(f"{title:18s} n={len(frozen):5d} | v1 reg={row['v1']['regressions']:4d} M7={row['v1']['M7']} cov={row['v1']['S1_text_coverage']} S3={row['v1']['S3_median']} "
          f"| v2 reg={row['v2']['regressions']} M7={row['v2']['M7']} cov={row['v2']['S1_text_coverage']} S3={row['v2']['S3_median']} t={row['v2']['seconds']}s "
          f"id={row['v1']['identity_preserved']}/{row['v2']['identity_preserved']}", flush=True)
json.dump(dict(manifest=manifest, results=rows, peak_rss_mib_self=resource.getrusage(resource.RUSAGE_SELF).ru_maxrss // 1024), open(out, 'w'), indent=1)
