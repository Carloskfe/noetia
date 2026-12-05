#!/usr/bin/env python3
"""NEM-027 C/D-5 — validator v5 (PA-CD-25 complete identity binding; PA-CD-26 layered ground truth).

Structural checks, recursive identity (PA-CD-23), M-7 and the D-1/D-2 navigation reference are reused UNCHANGED from
validator v4 (harness/cd4/d/validator_v4.py, kept as evidence).

Semantic eligibility no longer accepts a caller-supplied scope. The validator:
  1. checks the REVIEWED IDENTITY MANIFEST for completeness and digest formats (MANIFEST_SCHEMA);
  2. recomputes the identity scope itself with gate v5 from the raw evidence
     (observed asset/segment digests, exact transcript bytes, trusted record + pins, listening observations);
  3. binds: manifest == observed asset payload, segment identities AND order, segment payloads, exact and canonical
     transcript digests, parser version, canonicalization rules; manifest timeline identity == the timeline digest
     of the observed segment table; manifest phrase-set identity == digest of the frozen phrase set; manifest asset
     version == the version under validation; manifest evidence state/origin == the recomputed scope;
  4. evaluates ground truth in five separate layers (ground_truth.evaluate).
Any binding failure -> NOT ELIGIBLE with the exact failing fields. A verification label never establishes eligibility.
The raw evidence must be measured by the harness from the bytes (e.g. mpeg_stream payload digests); the validator
cannot detect a caller that fabricates observations, which is why it never takes a precomputed scope.
"""
import importlib.util, os

HERE = os.path.dirname(os.path.abspath(__file__))


def _load(name, path):
    s = importlib.util.spec_from_file_location(name, path); m = importlib.util.module_from_spec(s); s.loader.exec_module(m); return m


v4 = _load('v4', os.path.join(HERE, '..', '..', 'cd4', 'd', 'validator_v4.py'))
g5 = _load('g5', os.path.join(HERE, 'identity_gate_v5.py'))
gt = _load('gt5', os.path.join(HERE, 'ground_truth.py'))
STATES = ('UNVERIFIED', 'CONTRADICTED', 'VERIFIED_SAMPLED_REGIONS', 'VERIFIED_PROVENANCE')


def manifest_problems(m):
    p = []
    if not isinstance(m, dict):
        return ['manifest_missing']
    for k in ('asset_payload_sha256', 'timeline_sha256', 'phrase_set_sha256'):
        if not g5.is_hex(m.get(k)):
            p.append(f'{k}_missing_or_malformed')
    if not (isinstance(m.get('asset_version'), str) and m['asset_version'].strip()):
        p.append('asset_version_missing')
    segs, trs = m.get('segments'), m.get('transcripts')
    if not isinstance(segs, list) or not segs:
        p.append('segments_missing')
    else:
        for k, s in enumerate(segs):
            if not isinstance(s, dict) or s.get('index') != k or isinstance(s.get('index'), bool) or not g5.is_hex(s.get('payload_sha256')):
                p.append(f'segment_{k}_identity_malformed_or_out_of_order')
    if not isinstance(trs, list) or not isinstance(segs, list) or len(trs) != len(segs):
        p.append('transcripts_missing_or_count_mismatch')
    else:
        for k, t in enumerate(trs):
            if not isinstance(t, dict) or not all(g5.is_hex(t.get(x)) for x in ('source_sha256', 'canonical_sha256', 'canonical_rules_sha256')) \
                    or not (isinstance(t.get('parser_version'), str) and t['parser_version']):
                p.append(f'transcript_{k}_identity_malformed')
    ev = m.get('evidence')
    if not isinstance(ev, dict) or ev.get('state') not in STATES or not (isinstance(ev.get('origin'), str) and ev['origin']):
        p.append('evidence_state_or_origin_missing')
    return p


def binding_problems(m, scope, frozen, evidence, asset_version):
    p = []
    o = scope['observed']
    if m['asset_payload_sha256'] != o['asset_payload_sha256']:
        p.append('asset_payload_differs')
    if m['asset_version'] != asset_version:
        p.append('asset_version_differs')
    if [(s['index'], s['payload_sha256']) for s in m['segments']] != [(s['index'], s['payload_sha256']) for s in o['segments']]:
        p.append('segment_identities_or_order_differ')
    if m['transcripts'] != o['transcripts']:
        diff = [k for k, (a, b) in enumerate(zip(m['transcripts'], o['transcripts'])) if a != b] if len(m['transcripts']) == len(o['transcripts']) else ['count']
        p.append(f'transcript_identities_differ:{diff}')
    if m['timeline_sha256'] != gt.timeline_digest(evidence['asset_payload_sha256'], evidence['segments']):
        p.append('timeline_differs')
    if m['phrase_set_sha256'] != gt.phrase_set_digest(frozen):
        p.append('phrase_set_differs')
    if m['evidence']['state'] != scope['state'] or m['evidence']['origin'] != (scope.get('origin') or 'none'):
        p.append(f'evidence_scope_differs (manifest {m["evidence"]["state"]}/{m["evidence"]["origin"]} vs recomputed {scope["state"]}/{scope.get("origin")})')
    return p


def validate(frozen, cand, asset_duration, manifest=None, evidence=None, inventory=None, asset_version=None, classes=None):
    """evidence = dict(asset_payload_sha256, segments, transcript_files, record=None, trusted=None, listening=None, listening_origin=None)."""
    rep = v4.validate(frozen, cand, asset_duration)          # structural only (no scope given to v4)
    rep.pop('semantic_verdict', None)
    structural_ok = rep['structural_verdict'] == 'ACCEPT'
    mp = manifest_problems(manifest)
    scope, bp = None, []
    if isinstance(evidence, dict) and {'asset_payload_sha256', 'segments', 'transcript_files'} <= set(evidence):
        scope = g5.gate(**{k: evidence.get(k) for k in ('asset_payload_sha256', 'segments', 'transcript_files', 'record', 'trusted', 'listening', 'listening_origin')})
        if not mp:
            bp = binding_problems(manifest, scope, frozen, evidence, asset_version)
    else:
        bp = ['raw_evidence_missing']
    rep['binding'] = dict(manifest_problems=mp, binding_problems=bp, recomputed_state=scope['state'] if scope else None,
                          record_status=scope['record_status'] if scope else None)
    bound = not mp and not bp
    state = scope['state'] if scope else 'UNVERIFIED'
    binding = dict(asset_payload_sha256=(evidence or {}).get('asset_payload_sha256'),
                   timeline_sha256=gt.timeline_digest(evidence['asset_payload_sha256'], evidence['segments']) if scope else None,
                   phrase_set_sha256=gt.phrase_set_digest(frozen))
    in_scope = None
    if state == 'VERIFIED_SAMPLED_REGIONS':
        in_scope = lambda i, s, e: g5.scope_covers(scope, s, e)
    elif state != 'VERIFIED_PROVENANCE':
        in_scope = lambda i, s, e: False
    rep['layers'] = gt.evaluate(cand, frozen, inventory, binding, state, bound, structural_ok, classes=classes, in_scope=in_scope)
    if not structural_ok:
        rep['semantic_verdict'] = 'NOT QUALIFIED (structural reject)'
    elif not bound:
        rep['semantic_verdict'] = 'NOT ELIGIBLE (identity binding: ' + ', '.join(mp + bp) + ')'
    elif state not in ('VERIFIED_PROVENANCE', 'VERIFIED_SAMPLED_REGIONS'):
        rep['semantic_verdict'] = f'NOT ELIGIBLE (recording identity {state})'
    elif state == 'VERIFIED_SAMPLED_REGIONS':
        rep['semantic_verdict'] = 'SAMPLED REGIONS ONLY (whole-book semantic qualification NOT ELIGIBLE)'
    else:
        rep['semantic_verdict'] = rep['layers']['L5_whole_book_semantic']
    return rep
