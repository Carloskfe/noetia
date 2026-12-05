#!/usr/bin/env python3
"""NEM-027 C/D-6 (D5-7) — separately labelled CANONICAL-TEXT reference for listening excerpt E11.

E11 (861.863-865.863 s, segment 4) was placed on a committed-transcript cue that is a known hallucination (C5-F2), so
the C/D-4 sealed TRANSCRIPT reference for E11 is kept unchanged as a negative-control diagnostic. This file adds a
second, independent reference built from the CANONICAL BOOK TEXT (frozen local phrase set, sha 6619f4c8...):
  candidates = canonical text phrases of chapter 4 whose expected interval (interpolated between the nearest phrases
               timed by method A within the chapter's own segment, as in FA-0; NOT an aligner result) overlaps
               [E11 start - 30 s, E11 end + 30 s];
  fallback   = every canonical text phrase of chapter 4 (coarse: position unknown).
The interpolation is a coarse locator only: a canonical match supports "the recording carries canonical chapter-4
text near E11", never a timestamp. The output is SEALED (not shown to the listener); only its SHA-256 is published.
usage: make_e11_canonical_reference.py <sealed-fa0-spec.json> <phrases.json> <out.json>"""
import hashlib, json, sys
spec, frozen = json.load(open(sys.argv[1])), json.load(open(sys.argv[2]))
E11 = (861.863, 865.863); W = 30.0
assert spec['phrase_set_sha256'] == '6619f4c893acfecdd90b153b21b19ed39591cb1e51339e41d362c161249896ac'
chap = {int(k): v for k, v in spec['chapter_of_phrase'].items()}
text = {p['index']: p['text'] for p in frozen}
ch4 = sorted(i for i, c in chap.items() if c == 4 and i not in spec['mismatch_candidates'])
exp = {int(k): v for k, v in spec['expected'].items()}
cand = [i for i in ch4 if exp[i]['start'] < E11[1] + W and exp[i]['end'] > E11[0] - W]
out = dict(label='CANONICAL-TEXT reference for E11 (D5-7); separate from the C/D-4 transcript reference', excerpt='E11', excerpt_s=list(E11),
           phrase_set_sha256=spec['phrase_set_sha256'], window_s=W, method='chapter-anchored interpolation (coarse locator; not an aligner result)',
           candidates=[dict(phrase=i, text=text[i], expected_basis=exp[i]['basis']) for i in cand],
           chapter4_fallback=[dict(phrase=i, text=text[i]) for i in ch4])
json.dump(out, open(sys.argv[3], 'w'), ensure_ascii=False, indent=1)
print('candidates', cand, 'chapter-4 phrases', len(ch4), 'sha256', hashlib.sha256(open(sys.argv[3], 'rb').read()).hexdigest())
