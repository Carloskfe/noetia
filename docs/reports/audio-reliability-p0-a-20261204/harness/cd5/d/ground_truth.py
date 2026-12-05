#!/usr/bin/env python3
"""NEM-027 C/D-5 — ground-truth inventory and layered evaluation (PA-CD-26).

Five layers are reported separately and never inferred from one another:
  L1 recording identity              from the identity gate (scope state)
  L2 sampled timing accuracy         estimates from independently marked phrases: n, selection, uncertainty, exclusions
  L3 whole-book structural validity  from the validator's structural verdict
  L4 whole-book legitimate coverage  ONLY from a COMPLETE inventory (every frozen text phrase labelled with evidence)
  L5 whole-book semantic qualification  requires L1 VERIFIED_PROVENANCE (bound), L3 ACCEPT, a COMPLETE inventory and
                                        metrics within the PROPOSED targets (p95 <= 0.5 s, max <= 2.0 s, coverage >= 0.90;
                                        proposals, not approved tolerances)
Trusted recording provenance (L1) never establishes timing ground truth (L2/L4/L5).

Inventory (independently established; never derived from any aligner or v2.1 output):
  {inventory_id, origin, independent: true, method, asset_payload_sha256, timeline_sha256, phrase_set_sha256,
   coverage: 'complete' | 'sampled',
   selection: {method: 'exhaustive' | 'stratified_random' | 'systematic', seed, strata: [...]}   (sampled)
   exclusions: [{index, reason}],
   entries: {phrase_index: {label: 'narrated' | 'non_narrated' | 'ambiguous',
                            start, end, uncertainty_s,            (narrated)
                            evidence: {kind, origin}}}}           (non_narrated: kind in NON_NARRATED_EVIDENCE)
Rules:
  - a phrase without an entry is UNANNOTATED; it is never treated as non-narrated (v4 treated every timed phrase
    absent from the reference as a false timing);
  - 'non_narrated' needs positive evidence of a permitted kind; 'absent from the sample' is not evidence;
  - coverage 'complete' is accepted only if every frozen text phrase has a valid label (or a declared exclusion);
    otherwise the inventory is downgraded to sampled and flagged 'claimed_complete_but_incomplete';
  - sampled inventories must declare a permitted selection method; every difficulty class present in the population
    must be represented; under-representation and omitted difficult passages are flagged;
  - p95 upper confidence bound: distribution-free (order statistic, binomial), 95 % confidence; with n < 59 it is
    NOT ESTIMABLE. A 60-phrase sample is a sample, never a complete inventory.
"""
import hashlib, json, math

NON_NARRATED_EVIDENCE = ('listened_no_narration', 'verified_text_absent_from_recording', 'verified_narrator_skip')
SELECTION_METHODS = ('exhaustive', 'stratified_random', 'systematic')
P95_MAX, MAX_MAX, COVERAGE_MIN = 0.5, 2.0, 0.90
TIMING_KEYS = ('startTime', 'endTime', 'exception')


def phrase_set_digest(frozen):
    """Frozen phrase-set identity: every field except timing (key order kept)."""
    body = [[[k, v] for k, v in p.items() if k not in TIMING_KEYS] for p in frozen]
    return hashlib.sha256(json.dumps(body, ensure_ascii=False, separators=(',', ':')).encode()).hexdigest()


def timeline_digest(asset_payload_sha256, segments):
    body = [asset_payload_sha256, [[k, round(s['start'], 6), round(s['duration'], 6), s.get('payload_sha')] for k, s in enumerate(segments)]]
    return hashlib.sha256(json.dumps(body, separators=(',', ':')).encode()).hexdigest()


def binom_cdf(k, n, p):
    return sum(math.comb(n, i) * p ** i * (1 - p) ** (n - i) for i in range(0, k + 1))


def quantile_upper_bound(values, q=0.95, conf=0.95):
    """Distribution-free upper confidence bound for the q-quantile: smallest order statistic x(k) with
    P(Bin(n, q) <= k-1) >= conf. None when not estimable (n too small)."""
    v = sorted(values); n = len(v)
    for k in range(1, n + 1):
        if binom_cdf(k - 1, n, q) >= conf:
            return v[k - 1], k
    return None, None


def pct(v, q):
    return sorted(v)[int(q * (len(v) - 1))] if v else None


def check_inventory(inv, frozen, binding):
    """-> (normalised view, findings). Never raises on malformed input; malformed entries become findings."""
    f, view = [], dict(valid=False, coverage=None, labels={}, narrated={}, excluded={}, unannotated=[], invalid_labels=[])
    if not isinstance(inv, dict):
        return view, ['inventory_missing']
    if inv.get('independent') is not True:
        f.append('inventory_not_independent')
    for key in ('asset_payload_sha256', 'timeline_sha256', 'phrase_set_sha256'):
        if inv.get(key) != binding.get(key):
            f.append(f'inventory_bound_to_other_{key.replace("_sha256", "")}')
    texts = [p['index'] for p in frozen if p.get('type', 'text') == 'text']
    tset = set(texts)
    entries = inv.get('entries') if isinstance(inv.get('entries'), dict) else {}
    for raw_i, e in entries.items():
        i = int(raw_i) if isinstance(raw_i, str) and raw_i.isdigit() else raw_i
        if i not in tset or not isinstance(e, dict):
            view['invalid_labels'].append((i, 'not a frozen text phrase / malformed')); continue
        lab = e.get('label')
        if lab == 'narrated':
            s, t, u = e.get('start'), e.get('end'), e.get('uncertainty_s')
            if all(isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x) for x in (s, t, u)) and 0 <= s < t and u >= 0:
                view['labels'][i] = 'narrated'; view['narrated'][i] = (s, t, u)
            else:
                view['invalid_labels'].append((i, 'narrated without valid start/end/uncertainty'))
        elif lab == 'non_narrated':
            ev = e.get('evidence') or {}
            if ev.get('kind') in NON_NARRATED_EVIDENCE and ev.get('origin'):
                view['labels'][i] = 'non_narrated'
            else:
                view['invalid_labels'].append((i, f'non_narrated without permitted evidence ({ev.get("kind")!r})'))
        elif lab == 'ambiguous':
            view['labels'][i] = 'ambiguous'
        else:
            view['invalid_labels'].append((i, f'unknown label {lab!r}'))
    for x in inv.get('exclusions') or []:
        if isinstance(x, dict) and x.get('index') in tset and x.get('reason'):
            view['excluded'][x['index']] = x['reason']
        else:
            f.append('exclusion_without_reason_or_phrase')
    view['unannotated'] = [i for i in texts if i not in view['labels'] and i not in view['excluded']]
    if view['invalid_labels']:
        f.append(f'invalid_labels:{len(view["invalid_labels"])}')
    claimed = inv.get('coverage')
    if claimed == 'complete':
        if view['unannotated'] or view['invalid_labels']:
            f.append('claimed_complete_but_incomplete'); view['coverage'] = 'sampled'
        else:
            view['coverage'] = 'complete'
    elif claimed == 'sampled':
        view['coverage'] = 'sampled'
    else:
        f.append('coverage_undeclared'); view['coverage'] = 'sampled'
    if view['coverage'] == 'sampled':
        sel = inv.get('selection') or {}
        if sel.get('method') not in SELECTION_METHODS:
            f.append('selection_method_undeclared_or_not_permitted')
        elif sel.get('method') == 'stratified_random' and sel.get('seed') is None:
            f.append('stratified_random_without_seed')
    view['valid'] = not any(x.startswith(('inventory_not_independent', 'inventory_bound_to_other', 'inventory_missing')) for x in f)
    return view, f


def representativeness(view, classes, frozen):
    """classes: {class_name: set(phrase indices)} for the population (e.g. segment_k, third_k, repeated_passage,
    previously_unmatched, chapter_start, segment_transition). Flags omitted and under-represented classes."""
    texts = [p['index'] for p in frozen if p.get('type', 'text') == 'text']
    sample = set(view['labels']) | set(view['excluded'])
    flags, table = [], {}
    for c, members in sorted(classes.items()):
        pop = [i for i in texts if i in members]
        if not pop:
            continue
        got = [i for i in pop if i in view['labels']]
        excl = [i for i in pop if i in view['excluded']]
        exp = len(sample) * len(pop) / len(texts)
        table[c] = dict(population=len(pop), sampled=len(got), excluded=len(excl), expected_proportional=round(exp, 2))
        if not got:
            flags.append(f'omitted_class:{c}' + (f' (all {len(excl)} excluded)' if excl else ''))
        elif exp >= 2 and len(got) < 0.5 * exp:
            flags.append(f'underrepresented_class:{c} ({len(got)} vs {exp:.1f} proportional)')
    return table, flags


def evaluate(cand, frozen, inventory, binding, scope_state, scope_bound, structural_ok, classes=None, in_scope=None):
    """Layered evaluation. in_scope(i, s, e) restricts L2 for sampled identity scopes."""
    view, findings = check_inventory(inventory, frozen, binding)
    table, rflags = representativeness(view, classes or {}, frozen) if view['valid'] else ({}, [])
    T = {p['index']: p for p in cand if p.get('type', 'text') == 'text' and p.get('exception') is not True
         and isinstance(p.get('startTime'), (int, float)) and isinstance(p.get('endTime'), (int, float)) and 0 <= p['startTime'] < p['endTime']}
    layers = dict(L1_recording_identity=dict(state=scope_state, bound=scope_bound))
    es, ee, unc, missed, false_timed, outside = [], [], [], [], [], 0
    if view['valid']:
        for i, (s, e, u) in view['narrated'].items():
            if in_scope and not in_scope(i, s, e):
                outside += 1; continue
            if i in T:
                es.append(abs(T[i]['startTime'] - s)); ee.append(abs(T[i]['endTime'] - e)); unc.append(u)
            else:
                missed.append(i)
        false_timed = [i for i, lab in view['labels'].items() if lab == 'non_narrated' and i in T]
    n = len(es)
    ub_s, k_s = quantile_upper_bound(es)
    ub_e, _ = quantile_upper_bound(ee)
    narrated_n = len(view['narrated']) - outside
    layers['L2_sampled_timing'] = dict(
        inventory_valid=view['valid'], inventory_findings=findings, representativeness=table, representativeness_flags=rflags,
        selection=(inventory or {}).get('selection'), n_evaluated=n, n_outside_identity_scope=outside, exclusions=len(view['excluded']),
        unannotated=len(view['unannotated']), reference_uncertainty_max_s=round(max(unc), 4) if unc else None,
        start_p50=pct(es, .5), start_p95=pct(es, .95), start_max=max(es) if es else None,
        start_p95_upper_95ci=ub_s, start_p95_upper_order_statistic=k_s,
        end_p50=pct(ee, .5), end_p95=pct(ee, .95), end_max=max(ee) if ee else None, end_p95_upper_95ci=ub_e,
        sampled_coverage=round((n) / narrated_n, 4) if narrated_n > 0 else None, untimed_narrated=missed[:10],
        timed_but_labelled_non_narrated=false_timed[:10],
        note='estimate over the inventory sample only' + ('' if view['coverage'] == 'complete' else '; NOT a whole-book measurement'))
    layers['L3_whole_book_structural'] = 'ACCEPT' if structural_ok else 'REJECT'
    complete = view['valid'] and view['coverage'] == 'complete'
    if complete:
        narr = [i for i, lab in view['labels'].items() if lab == 'narrated']
        cov = sum(1 for i in narr if i in T) / len(narr) if narr else None
        layers['L4_whole_book_coverage'] = dict(state='MEASURED', legitimate_coverage=round(cov, 4) if cov is not None else None,
                                                timed_non_narrated=len(false_timed), ambiguous=sum(1 for v in view['labels'].values() if v == 'ambiguous'))
    else:
        layers['L4_whole_book_coverage'] = dict(state='NOT ESTABLISHED', reason='no complete, independently labelled inventory')
    reasons = []
    if scope_state != 'VERIFIED_PROVENANCE' or not scope_bound:
        reasons.append(f'recording identity {scope_state}{"" if scope_bound else " / not bound"}')
    if not structural_ok:
        reasons.append('structural reject')
    if not complete:
        reasons.append('ground-truth inventory not complete')
    if rflags and not complete:
        reasons.append('sample not representative')
    if complete and not reasons:
        cov = layers['L4_whole_book_coverage']['legitimate_coverage']
        fails = []
        if not es or pct(es, .95) > P95_MAX or max(es) > MAX_MAX:
            fails.append('start accuracy')
        if not ee or pct(ee, .95) > P95_MAX or max(ee) > MAX_MAX:
            fails.append('end accuracy')
        if false_timed:
            fails.append('timed non-narrated phrases')
        if cov is None or cov < COVERAGE_MIN:
            fails.append('legitimate coverage below proposal')
        layers['L5_whole_book_semantic'] = 'QUALIFIED (against proposed targets)' if not fails else 'NOT QUALIFIED (' + ', '.join(fails) + ')'
    else:
        layers['L5_whole_book_semantic'] = 'NOT ELIGIBLE (' + '; '.join(reasons) + ')'
    return layers
