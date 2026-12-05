#!/usr/bin/env python3
"""NEM-027 C/D-2 — independent sync-map validator (PA-CD-05; d/README §8).

Independent of every aligner: own tokenizer, own D-1/D-2 implementation, reachability through the shared
reference resolver only (harness/b1/seek_model.py), ground truth only from the fixture generator.
Hard gates (all must pass -> ACCEPT; else REJECT):
  identity      phrase-set hash and per-element identity fields unchanged (zero identity changes)
  chronology    zero start-time regressions among timed narratable phrases (canonical order)
  semantic      with ground truth: p95 |start error| <= 0.5 s and max <= 2.0 s over timed phrases, and no
                timed phrase that the recording does not narrate (proposal thresholds)
                without ground truth: containment S3 median >= 0.8 at 0.25 s tolerance, <= 2 % below 0.5 (calibrated proposal)
  reachability  M-7: every timed narratable phrase REACHABLE (L_min 0.10 s, proposal) -> reported; gate
                status configurable (policy PO-B1-06): default 'hard'
  D-1 / D-2     approved navigation vectors well-formed (resolution to an earlier timed narratable phrase;
                +/-2 over the narratable set in canonical order)
  provenance    stored candidate == aligner output (no post-processing), when the aligner output is given
Directional metrics (reported, never compensating): S1 text coverage, S2 transcript coverage (higher is
better), S3 containment, start error (lower is better), ambiguous/unmatched counts.
"""
import hashlib, importlib.util, json, os, re, statistics, unicodedata

_spec = importlib.util.spec_from_file_location('seek_model', os.path.join(os.path.dirname(__file__), '..', '..', 'b1', 'seek_model.py'))
seek = importlib.util.module_from_spec(_spec); _spec.loader.exec_module(seek)


# Containment proxy used only when no ground truth exists (proposal, calibrated on 8 synthetic seeds with
# cue-level ASR timing: correct maps >= 0.889, shift-by-one <= 0.222, +1.5 s shift <= 0.652 at 0.25 s tolerance).
# It cannot detect errors much below ~0.5 s: semantic qualification still requires a VERIFIED recording.
S3_TOL = 0.25
S3_MEDIAN_MIN = 0.8


def tok(s):
    s = unicodedata.normalize('NFD', s.lower())
    s = ''.join(c for c in s if unicodedata.category(c) != 'Mn')
    return [w for w in re.split(r'[^a-z0-9ñ]+', s) if w]


def phrase_set_hash(phrases):
    return hashlib.sha256(json.dumps([[p['index'], p.get('type', 'text'), p['text']] for p in phrases], ensure_ascii=False).encode()).hexdigest()


def timed(p):
    s, e = p.get('startTime'), p.get('endTime')
    return p.get('type', 'text') == 'text' and not p.get('exception') and isinstance(s, (int, float)) and isinstance(e, (int, float)) and 0 <= s < e


def validate(frozen, cand, transcript_words=None, gt=None, aligner_output=None, reach_gate='hard'):
    rep = dict(gates={}, metrics={})
    # identity
    ident = len(frozen) == len(cand) and all(
        f['index'] == c['index'] and f.get('type', 'text') == c.get('type', 'text') and f['text'] == c['text'] and i == c['index']
        for i, (f, c) in enumerate(zip(frozen, cand)))
    rep['gates']['identity'] = ident and phrase_set_hash(frozen) == phrase_set_hash(cand)
    T = [p for p in cand if timed(p)]
    # chronology
    regress = sum(1 for a, b in zip(T, T[1:]) if b['startTime'] < a['startTime'])
    rep['metrics']['regressions'] = regress
    rep['gates']['chronology'] = regress == 0
    # semantic
    if gt is not None:
        errs, false_timed = [], 0
        for p in T:
            g = gt.get(p['index'], gt.get(str(p['index'])))
            if g is None:
                false_timed += 1
            else:
                errs.append(abs(p['startTime'] - g[0]))
        p95 = sorted(errs)[int(0.95 * (len(errs) - 1))] if errs else None
        rep['metrics'].update(start_err_p50=round(statistics.median(errs), 4) if errs else None, start_err_p95=round(p95, 4) if errs else None,
                              start_err_max=round(max(errs), 4) if errs else None, false_timed=false_timed,
                              gt_narrated=len(gt), timed=len(T))
        rep['gates']['semantic'] = bool(errs) and p95 <= 0.5 and max(errs) <= 2.0 and false_timed == 0
    else:
        rep['gates']['semantic'] = None
    # containment S3 and coverage (directional)
    if transcript_words is not None:
        W = sorted(((w['start'] + w['end']) / 2, tok(w['word'])[0] if tok(w['word']) else '') for w in transcript_words)
        cont = []
        for p in T:
            pt = tok(p['text'])
            if len(pt) < 3:
                continue
            inside = {w for (t, w) in W if p['startTime'] - S3_TOL <= t <= p['endTime'] + S3_TOL}
            cont.append(sum(1 for x in pt if x in inside) / len(pt))
        rep['metrics']['S3_median'] = round(statistics.median(cont), 3) if cont else None
        rep['metrics']['S3_below_0_5'] = round(sum(1 for c in cont if c < 0.5) / len(cont), 4) if cont else None
        covered = sum(1 for (t, _) in W if any(p['startTime'] <= t <= p['endTime'] for p in T)) if len(T) < 3000 else None
        rep['metrics']['S2_transcript_coverage'] = round(covered / len(W), 3) if covered is not None and W else None
        if gt is None:
            rep['gates']['semantic'] = bool(cont) and statistics.median(cont) >= S3_MEDIAN_MIN and sum(1 for c in cont if c < 0.5) / len(cont) <= 0.02
    narr = [p for p in cand if p.get('type', 'text') == 'text']
    ntok = sum(len(tok(p['text'])) for p in narr)
    rep['metrics']['S1_text_coverage'] = round(sum(len(tok(p['text'])) for p in T) / ntok, 3) if ntok else None
    rep['metrics']['unmatched'] = len(narr) - len(T)
    # reachability (M-7) via the shared reference resolver
    els = [dict(pos=i, type=p.get('type', 'text'), s=p.get('startTime'), e=p.get('endTime'), x=bool(p.get('exception'))) for i, p in enumerate(cand)]
    m = seek.measure(els)
    rep['metrics']['M7'] = m['classes']
    reach_ok = m['classes']['OBSCURED'] == 0 and m['classes']['SUB_RESOLUTION'] == 0
    rep['gates']['reachability'] = reach_ok if reach_gate == 'hard' else None
    rep['metrics']['M7_pass'] = reach_ok
    # D-1 (approved): an untimed narratable phrase resolves to the nearest EARLIER timed narratable phrase
    # (canonical order, across chapters); first-phrase case = BP-1 proposal (first timed phrase).
    # A narratable phrase must be either a valid interval or a proper unmatched marker (exception or 0/0);
    # anything else makes resolution undefined.
    pos_timed = [i for i, p in enumerate(cand) if timed(p)]
    malformed = [i for i, p in enumerate(cand) if p.get('type', 'text') == 'text' and not timed(p)
                 and not (p.get('exception') or (p.get('startTime') == 0 and p.get('endTime') == 0))]
    d1 = {}
    for i, p in enumerate(cand):
        if p.get('type', 'text') == 'text' and not timed(p):
            prev = [j for j in pos_timed if j < i]
            d1[i] = prev[-1] if prev else ('BP-1:' + str(pos_timed[0]) if pos_timed else None)
    # D-2 (approved): +/-2 narrated phrases over the timed narratable set in canonical order
    d2 = {i: (pos_timed[max(0, k - 2)], pos_timed[min(len(pos_timed) - 1, k + 2)]) for k, i in enumerate(pos_timed)}
    d2_ok = all(cand[a].get('type', 'text') == 'text' and cand[b].get('type', 'text') == 'text' and a <= i <= b for i, (a, b) in d2.items())
    rep['metrics']['d1_vector_sample'] = dict(list(d1.items())[:5])
    rep['metrics']['malformed_narratable'] = malformed[:10]
    rep['gates']['d1_d2'] = not malformed and d2_ok and bool(pos_timed) and all(v is not None for v in d1.values())
    if aligner_output is not None:
        rep['gates']['no_post_processing'] = [(p.get('startTime'), p.get('endTime'), bool(p.get('exception'))) for p in cand] == \
                                             [(p.get('startTime'), p.get('endTime'), bool(p.get('exception'))) for p in aligner_output]
    hard = [v for v in rep['gates'].values() if v is not None]
    rep['verdict'] = 'ACCEPT' if all(hard) else 'REJECT'
    rep['failed_gates'] = [k for k, v in rep['gates'].items() if v is False]
    return rep
