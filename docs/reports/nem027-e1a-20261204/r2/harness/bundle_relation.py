#!/usr/bin/env python3
"""NEM-027 E-1A-R2: relation-specific compatibility evidence (PA-E1A-11). Successor of
SeekControllerV2._relation_target in ../../r1/harness/seek_controller_v2.py, which stays unchanged as a historical file.

Problem (PA-E1A-11). In R1, a restore across bundles was accepted when the relation's `evidence_sha256` was in
the reviewed set, plus a timeline check or a mapping table. Nothing bound the evidence to the specific source and
destination bundle, to the direction, or to the mapping actually used. One approved hash could therefore
authorize any bundle pair or an altered mapping.

Contract `bundle-relation/1`
  BundleDescriptor (exact keys): bundle_id, asset_id, asset_sha256, map_version, phrase_set, timeline_id,
    qualified_duration_s. descriptor_digest = sha256(canonical descriptor).
  RelationRecord (exact keys):
    from (descriptor), to (descriptor)          the DIRECTED pair; from != to
    kind                                        'same_timeline' | 'phrase_mapping'
    impl_id, impl_version, source_sha256        translation implementation identity
    params, params_sha256                       translation parameters
    mapping, mapping_sha256                     phrase_mapping: {from phrase id (str) -> to phrase id (str)};
                                                same_timeline: null
    scope                                       reviewed qualification scope: {"stream": ["audio" | "reading", ...]}
    evidence_id, evidence_sha256                qualification evidence
  relation_digest = sha256(canonical record). PA review approves relation digests.

  Restoration boundary (resolve_restore). The saved reference carries the full descriptor it was saved against,
  the stream, and either canonical seconds (audio) or a phrase id (reading/audio).
    1. If the saved descriptor equals the current descriptor exactly -> 'same' (no relation needed).
    2. Otherwise exactly one approved relation must have from == saved descriptor AND to == current descriptor
       (direction-sensitive). Its stored digests must equal digests recomputed from its content. The
       translation implementation must hash to source_sha256. The stream must be in scope.
    3. same_timeline additionally requires from.timeline_id == to.timeline_id, a non-null timeline,
       from.phrase_set == to.phrase_set and an empty mapping. Seconds carry over unchanged and must lie in
       [0, to.qualified_duration_s].
       phrase_mapping translates the phrase id through the verified table. The target phrase must exist in
       the destination phrase list, and its startTime must be a real finite number in
       [0, to.qualified_duration_s].
    4. Anything else -> RECONCILIATION_REQUIRED with the saved reference preserved verbatim. No seek, no
       guessed target, no reuse of the old index or seconds.
"""
import hashlib, json, math

DESC_KEYS = ('bundle_id', 'asset_id', 'asset_sha256', 'map_version', 'phrase_set', 'timeline_id', 'qualified_duration_s')
REL_KEYS = ('from', 'to', 'kind', 'impl_id', 'impl_version', 'source_sha256', 'params', 'params_sha256', 'mapping',
            'mapping_sha256', 'scope', 'evidence_id', 'evidence_sha256')


def sha(s):
    return hashlib.sha256(s.encode('utf-8')).hexdigest()


def canonical(o):
    return json.dumps(o, sort_keys=True, separators=(',', ':'), allow_nan=False)


def _real(x):
    return type(x) in (int, float) and math.isfinite(x)


def narrated(p):
    """Same rule as the approved navigation definition (E-1A-N requirements §5)."""
    s, e = p.get('startTime'), p.get('endTime')
    return p.get('type', 'text') == 'text' and p.get('exception') is not True and _real(s) and _real(e) and 0 <= s < e


def descriptor_ok(d):
    return (isinstance(d, dict) and set(d) == set(DESC_KEYS) and all(type(d[k]) is str and d[k] for k in DESC_KEYS
            if k not in ('timeline_id', 'qualified_duration_s'))
            and (d['timeline_id'] is None or (type(d['timeline_id']) is str and d['timeline_id']))
            and _real(d['qualified_duration_s']) and d['qualified_duration_s'] > 0)


def make_relation(frm, to, kind, impl_source, params, mapping, scope, evidence_id, evidence_sha256,
                  impl_id='translate', impl_version='1'):
    return {'from': dict(frm), 'to': dict(to), 'kind': kind, 'impl_id': impl_id, 'impl_version': impl_version,
            'source_sha256': sha(impl_source), 'params': params, 'params_sha256': sha(canonical(params)),
            'mapping': mapping, 'mapping_sha256': sha(canonical(mapping)), 'scope': scope,
            'evidence_id': evidence_id, 'evidence_sha256': evidence_sha256}


def relation_digest(rel):
    if not isinstance(rel, dict) or set(rel) != set(REL_KEYS):
        raise ValueError('relation fields')
    return sha(canonical({k: rel[k] for k in REL_KEYS}))


class RelationRegistry:
    def __init__(self, approved_relation_digests=(), implementations=None):
        self.approved = frozenset(approved_relation_digests)
        self.relations = []
        self.impls = dict(implementations or {})      # (impl_id, impl_version) -> source text actually deployed

    def add(self, rel):
        self.relations.append(rel)

    def _verify(self, rel):
        try:
            if relation_digest(rel) not in self.approved:
                return 'relation_not_approved'
            if sha(canonical(rel['mapping'])) != rel['mapping_sha256']:
                return 'mapping_digest'
            if sha(canonical(rel['params'])) != rel['params_sha256']:
                return 'params_digest'
        except (ValueError, TypeError):
            return 'relation_malformed'
        src = self.impls.get((rel['impl_id'], rel['impl_version']))
        if src is None or sha(src) != rel['source_sha256']:
            return 'translation_implementation'
        if not (descriptor_ok(rel['from']) and descriptor_ok(rel['to'])) or rel['from'] == rel['to']:
            return 'descriptors'
        return None


def reconciliation(saved, why):
    return dict(outcome='RECONCILIATION_REQUIRED', reason=why, historical_reference=saved, target=None)


def resolve_restore(registry, saved, current, phrases):
    """saved = {descriptor, stream, seconds?, phrase_id?}; current = descriptor; phrases = destination phrase list
    (each with 'id' and 'startTime'). Returns {'outcome': 'RESTORE', 'relation', 'seconds', 'phrase_id'} or a
    reconciliation (never a guessed target)."""
    if not isinstance(saved, dict) or not descriptor_ok(saved.get('descriptor')) or not descriptor_ok(current):
        return reconciliation(saved, 'missing_or_malformed_descriptor')
    stream = saved.get('stream')
    if stream not in ('audio', 'reading'):
        return reconciliation(saved, 'stream')
    src = saved['descriptor']
    if src == current:
        secs = saved.get('seconds')
        if secs is not None and not (_real(secs) and 0 <= secs <= current['qualified_duration_s']):
            return reconciliation(saved, 'invalid_saved_seconds')
        return dict(outcome='RESTORE', relation='same', seconds=secs, phrase_id=saved.get('phrase_id'))
    matches = [r for r in registry.relations if isinstance(r, dict) and r.get('from') == src and r.get('to') == current]
    if not matches:
        return reconciliation(saved, 'missing_compatibility_evidence')
    if len(matches) > 1:
        return reconciliation(saved, 'ambiguous_relations')
    rel = matches[0]
    why = registry._verify(rel)
    if why:
        return reconciliation(saved, why)
    if stream not in (rel['scope'] or {}).get('stream', ()):
        return reconciliation(saved, 'out_of_scope')
    dur = current['qualified_duration_s']
    if rel['kind'] == 'same_timeline':
        if (src['timeline_id'] is None or src['timeline_id'] != current['timeline_id'] or src['phrase_set'] != current['phrase_set']
                or rel['mapping'] is not None):
            return reconciliation(saved, 'timeline_mismatch')
        secs = saved.get('seconds')
        if secs is not None and not (_real(secs) and 0 <= secs <= dur):
            return reconciliation(saved, 'invalid_translation')
        return dict(outcome='RESTORE', relation='same_timeline', seconds=secs, phrase_id=saved.get('phrase_id'))
    if rel['kind'] == 'phrase_mapping':
        m = rel['mapping']
        pid = saved.get('phrase_id')
        if not isinstance(m, dict) or type(pid) is not str or pid not in m:
            return reconciliation(saved, 'phrase_not_mapped')
        tgt = m[pid]
        hit = [p for p in phrases if isinstance(p, dict) and p.get('id') == tgt]
        if len(hit) != 1 or not narrated(hit[0]) or not (hit[0]['startTime'] <= dur):
            return reconciliation(saved, 'invalid_translation')   # incl. a target that is unmatched/structural (no 0 s guess)
        return dict(outcome='RESTORE', relation='phrase_mapping', seconds=hit[0]['startTime'], phrase_id=tgt)
    return reconciliation(saved, 'unknown_kind')
