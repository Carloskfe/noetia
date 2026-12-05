#!/usr/bin/env python3
"""NEM-027 C/D-2 — v1 vs v2 on synthetic known-answer fixtures (D-4, D-5).
For each fixture: identity gate state, then v1 (unchanged, via node) and v2 aligned on the SAME word list
(v1's own VTT parser output), each validated against the independent ground truth.
usage: run_synthetic.py <v1-build-dir> <work-dir> <out.json>"""
import copy, hashlib, json, os, subprocess, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import synth, identity_gate as ig, validator as v, aligner_v2 as a2

v1dir, work, out = sys.argv[1:4]
os.makedirs(work, exist_ok=True)
HERE = os.path.dirname(os.path.abspath(__file__))
rows = []
for name in ['normal', 'refrain', 'short', 'editorial', 'missing_chapter', 'swapped_files', 'wrong_recording']:
    for seed in (1, 2, 3):
        fx = synth.fixture(name, seed=seed)
        frozen = copy.deepcopy(fx['phrases'])
        h0 = v.phrase_set_hash(frozen)
        transcripts = [fx['transcripts'][k] if k is not None else None for k in fx['order']]
        state, ev = ig.gate(fx['segments'], transcripts, fx['provenance'], fx['listening'], fx['phrases'])
        vt = synth.merged_vtt(fx['transcripts'], fx['segments'], fx['order'])
        inp = os.path.join(work, f'{name}-{seed}.in.json'); o1 = os.path.join(work, f'{name}-{seed}.v1.json')
        json.dump(dict(phrases=frozen, vtt=vt), open(inp, 'w'))
        subprocess.run(['node', os.path.join(HERE, 'run_v1.js'), v1dir, inp, o1], check=True)
        r1 = json.load(open(o1)); words = r1['words']
        m1 = r1['phrases']
        m2, st2 = a2.align(copy.deepcopy(frozen), words)
        row = dict(fixture=name, seed=seed, identity_gate=state, contradictions=ev['contradictions'][:2],
                   phrase_set_hash_before=h0[:16], v1_hash_after=v.phrase_set_hash(m1)[:16], v2_hash_after=v.phrase_set_hash(m2)[:16])
        for tag, m in (('v1', m1), ('v2', m2)):
            r = v.validate(frozen, m, words, fx['gt'])
            row[tag] = dict(verdict=r['verdict'], failed=r['failed_gates'], **{k: r['metrics'].get(k) for k in
                            ('regressions', 'start_err_p50', 'start_err_p95', 'start_err_max', 'false_timed', 'S1_text_coverage', 'S3_median', 'unmatched', 'M7')})
        row['v2_unmatched_classes'] = {c: list(st2['unmatched'].values()).count(c) for c in set(st2['unmatched'].values())}
        row['semantic_qualification'] = 'ELIGIBLE (gate VERIFIED)' if state == 'VERIFIED' else f'NOT ELIGIBLE (gate {state})'
        rows.append(row)
        print(f"{name:16s} s{seed} gate={state:12s} v1={row['v1']['verdict']:6s} {row['v1']['failed']} reg={row['v1']['regressions']} p95={row['v1']['start_err_p95']} "
              f"| v2={row['v2']['verdict']:6s} {row['v2']['failed']} reg={row['v2']['regressions']} p95={row['v2']['start_err_p95']} cov={row['v2']['S1_text_coverage']} {row['v2_unmatched_classes']}")
json.dump(rows, open(out, 'w'), indent=1)
