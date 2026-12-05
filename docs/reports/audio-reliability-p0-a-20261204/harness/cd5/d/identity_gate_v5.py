#!/usr/bin/env python3
"""NEM-027 C/D-5 — recording-identity gate v5 (PA-CD-24: internally inconsistent trusted provenance; PA-CD-25: the
gate reports the complete OBSERVED identity it evaluated, so a validator can bind a reviewed manifest to it).

C/D-4 v4 (harness/cd4/d/identity_gate_v4.py) is unchanged and kept as evidence. Listening rules (PA-CD-12, C/D-3 v3)
are reused unchanged through v4 called WITHOUT a record.

Trusted provenance record v5 (pinned by issuer -> record_digest):
  {issuer, asset_payload_sha256, entries: [{segment_index, segment_payload_sha256, transcript_source_sha256,
   transcript_canonical_sha256, parser_version, canonical_rules_sha256}]}

Record classification (before any comparison with the observed asset):
  absent        no record
  untrusted     issuer not trusted, or record digest not pinned            -> ignored  (state UNVERIFIED)
  invalid       malformed / missing fields / bad digest format / entries
                incomplete or duplicated with identical content            -> ignored  (state UNVERIFIED, flagged)
  inconsistent  the record's OWN bindings cannot all be true:
                  - two entries for one segment with different bindings;
                  - one transcript source digest bound to two different canonical digests under the same parser
                    version and canonicalization rules;
                  - (needs the observed bytes) the record's exact source digest matches the observed transcript
                    bytes but its canonical digest differs from the canonical digest of THOSE bytes under the same
                    parser version and rules (canonicalization is deterministic, so no byte string satisfies both)
                                                                            -> CONTRADICTED (integrity finding)
  consistent    otherwise; compared with the observed asset per segment.

Per segment with a consistent record:
  payload, exact transcript and canonical transcript (same parser + rules) all equal  -> provenance basis
  segment payload differs                                                             -> CONTRADICTED
  exact AND canonical differ under the same parser + rules                            -> CONTRADICTED
  exact differs, canonical equal (same parser + rules)                                -> UNVERIFIED (canonical_only)
  parser version or canonicalization rules differ                                     -> UNVERIFIED (binding not
                                                                                         verifiable; v4 let the exact
                                                                                         digest decide; v5 does not)
  transcript bytes or observed payload digest missing                                 -> UNVERIFIED
  record asset payload differs from the observed asset                                -> CONTRADICTED
VERIFIED_PROVENANCE only when the record is consistent and EVERY segment has the provenance basis.

CONTRADICTED means positive evidence that something bound by a trusted record is not what the record says, or that a
trusted record is self-contradictory. UNVERIFIED means the evidence is absent, ignored or insufficient; it is never
upgraded to verified.
"""
import hashlib, importlib.util, json, os, re

HERE = os.path.dirname(os.path.abspath(__file__))
_g = importlib.util.spec_from_file_location('g4', os.path.join(HERE, '..', '..', 'cd4', 'd', 'identity_gate_v4.py'))
g4 = importlib.util.module_from_spec(_g); _g.loader.exec_module(g4)
ti = g4.ti
HEX64 = re.compile(r'^[0-9a-f]{64}$')
RULES_SHA256 = hashlib.sha256(ti.CANONICAL_RULES.encode()).hexdigest()
FIELDS = ('segment_index', 'segment_payload_sha256', 'transcript_source_sha256', 'transcript_canonical_sha256', 'parser_version',
          'canonical_rules_sha256')
HEXF = ('segment_payload_sha256', 'transcript_source_sha256', 'transcript_canonical_sha256', 'canonical_rules_sha256')


def is_hex(x):
    return isinstance(x, str) and bool(HEX64.match(x))


def record_digest(record):
    canon = dict(issuer=record.get('issuer'), asset_payload_sha256=record.get('asset_payload_sha256'),
                 entries=sorted([[e.get(k) for k in FIELDS] for e in record.get('entries') or [] if isinstance(e, dict)],
                                key=lambda x: json.dumps(x, sort_keys=True, default=str)))
    return hashlib.sha256(json.dumps(canon, sort_keys=True, default=str).encode()).hexdigest()


def transcript_identity(raw):
    t = ti.identity(raw)
    return dict(t, canonical_rules_sha256=RULES_SHA256)


def classify_record(record, trusted, n):
    """-> (status, findings, entries_by_segment)."""
    if record is None:
        return 'absent', [], {}
    if not isinstance(record, dict) or record.get('issuer') not in (trusted or {}) or record_digest(record) != (trusted or {}).get(record.get('issuer')):
        return 'untrusted', ['record_ignored: untrusted, self-asserted or unpinned'], {}
    entries = record.get('entries')
    if not is_hex(record.get('asset_payload_sha256')) or not isinstance(entries, list) or not entries:
        return 'invalid', ['record_invalid: asset digest or entries missing/malformed'], {}
    for e in entries:
        if not isinstance(e, dict) or set(e) != set(FIELDS) or not isinstance(e['segment_index'], int) or isinstance(e['segment_index'], bool) \
                or not all(is_hex(e[k]) for k in HEXF) or not (isinstance(e['parser_version'], str) and e['parser_version']):
            return 'invalid', ['record_invalid: entry fields missing, extra or malformed'], {}
    by = {}
    for e in entries:
        by.setdefault(e['segment_index'], []).append(e)
    for k, es in by.items():
        if len({json.dumps(x, sort_keys=True) for x in es}) > 1:
            return 'inconsistent', [f'record_inconsistent: segment {k} has contradictory entries'], {}
    canon_of = {}
    for e in entries:
        key = (e['transcript_source_sha256'], e['parser_version'], e['canonical_rules_sha256'])
        if canon_of.setdefault(key, e['transcript_canonical_sha256']) != e['transcript_canonical_sha256']:
            return 'inconsistent', ['record_inconsistent: one transcript source digest bound to two canonical digests under the same parser/rules'], {}
    if sorted(by) != list(range(n)) or any(len(v) != 1 for v in by.values()):
        return 'invalid', ['record_invalid: entries incomplete, duplicated or not matching the segment count'], {}
    return 'consistent', [], {k: v[0] for k, v in by.items()}


def gate(asset_payload_sha256, segments, transcript_files, record=None, trusted=None, listening=None, listening_origin=None):
    n = len(segments)
    base = g4.gate(asset_payload_sha256, segments, transcript_files, record=None, trusted=None, listening=listening, listening_origin=listening_origin)
    out = dict(state='UNVERIFIED', gate_version='nem027-identity-gate/5', record_status=None, asset=dict(payload_sha256=asset_payload_sha256),
               segments=[], evidence=[e for e in base['evidence'] if e['kind'] == 'listening'], contradictions=list(base['contradictions']),
               notes=list(base['notes']), whole_book_identity=False, timestamp_accuracy_established=False)
    tids = []
    for k in range(n):
        raw = transcript_files[k] if k < len(transcript_files) else None
        try:
            tids.append(transcript_identity(raw) if raw is not None else None)
        except ti.TranscriptError:
            tids.append(None)
        b = base['segments'][k]
        out['segments'].append(dict(index=k, payload_sha256=segments[k].get('payload_sha'), transcript=tids[k], basis=b['basis'],
                                    sampled_ranges=b['sampled_ranges'], uncertainty_s=b['uncertainty_s'], origin=b['origin']))
    status, findings, ent = classify_record(record, trusted, n)
    out['record_status'] = status
    out['notes'] += findings
    if status == 'inconsistent':
        out['contradictions'] += findings
    prov = set()
    if status == 'consistent':
        if record['asset_payload_sha256'] != asset_payload_sha256:
            out['contradictions'].append('asset_payload_differs_from_trusted_record')
        for k in range(n):
            e, tid, seg = ent[k], tids[k], out['segments'][k]
            sp = segments[k].get('payload_sha')
            if not is_hex(sp):
                out['notes'].append(f'segment_{k}_observed_payload_digest_missing'); continue
            if sp != e['segment_payload_sha256']:
                out['contradictions'].append(f'segment_{k}_recording_differs_from_trusted_record'); continue
            if tid is None:
                out['notes'].append(f'segment_{k}_no_transcript_bytes'); continue
            exact = tid['source_sha256'] == e['transcript_source_sha256']
            comparable = e['parser_version'] == tid['parser_version'] and e['canonical_rules_sha256'] == tid['canonical_rules_sha256']
            canon = tid['canonical_sha256'] == e['transcript_canonical_sha256']
            if not comparable:
                out['notes'].append(f'segment_{k}_parser_or_rules_differ: canonical binding not verifiable (UNVERIFIED; re-issue the record under '
                                    f'{tid["parser_version"]})'); continue
            if exact and canon:
                prov.add(k); seg.update(basis='provenance', origin=record['issuer'])
            elif exact:
                out['record_status'] = 'inconsistent'
                out['contradictions'].append(f'record_inconsistent: segment {k} exact transcript digest matches but its canonical digest differs '
                                             f'under the same parser and rules')
            elif canon:
                out['notes'].append(f'segment_{k}_canonical_only: bytes differ from the trusted source, canonical cues equal (UNVERIFIED)')
            else:
                out['contradictions'].append(f'segment_{k}_transcript_differs_from_trusted_record')
        out['evidence'].append(dict(kind='provenance', origin=record['issuer'], segments=sorted(prov)))
    sampled_ok = any(s['basis'] == 'sampled' for s in base['segments'])
    if out['contradictions']:
        out['state'] = 'CONTRADICTED'
        for s in out['segments']:
            s['basis'] = None
    elif n > 0 and prov == set(range(n)):
        out['state'] = 'VERIFIED_PROVENANCE'; out['whole_book_identity'] = True
    elif sampled_ok:
        out['state'] = 'VERIFIED_SAMPLED_REGIONS'
        for s in out['segments']:
            if s['basis'] == 'provenance' and not s['sampled_ranges']:
                s['basis'] = None                       # partial provenance never widens a sampled scope
        if prov:
            out['notes'].append(f'provenance covers segments {sorted(prov)} only: not used for scope')
    else:
        for s in out['segments']:
            s['basis'] = None
        if prov:
            out['notes'].append(f'provenance covers segments {sorted(prov)} only')
    out['origin'] = record['issuer'] if out['state'] == 'VERIFIED_PROVENANCE' else (listening_origin or 'unattributed listening') \
        if out['state'] == 'VERIFIED_SAMPLED_REGIONS' else None
    out['observed'] = dict(asset_payload_sha256=asset_payload_sha256,
                           segments=[dict(index=k, payload_sha256=segments[k].get('payload_sha')) for k in range(n)],
                           transcripts=[None if t is None else dict(source_sha256=t['source_sha256'], canonical_sha256=t['canonical_sha256'],
                                                                     parser_version=t['parser_version'], canonical_rules_sha256=t['canonical_rules_sha256'])
                                        for t in tids])
    return out


def scope_covers(scope, t0, t1):
    if scope['state'] == 'VERIFIED_PROVENANCE':
        return True
    if scope['state'] != 'VERIFIED_SAMPLED_REGIONS':
        return False
    return any(a <= t0 and t1 <= b for s in scope['segments'] for a, b in s['sampled_ranges'])
