#!/usr/bin/env python3
"""NEM-027 E-1A-R2: position persistence reference model v4. Successor of ../../r1/harness/position_model_v3.py,
which stays unchanged as a historical file.

Contract position-contract/4 (amends /3; see ../contracts-v4.md):

DEP-1 (PO-approved 2026-12-05)
  Every persistent counter is an integer in 0 … INT_MAX = 2,147,483,647 (nonnegative PostgreSQL integer).
  Lower bounds:
    - sequences, offline ordinals, candidate ids and candidate revisions: >= 1;
    - generations and revisions: >= 0.
  Strict typing: `type(x) is int`. Booleans, floats, strings, None and out-of-range values -> INVALID.
  There is no wraparound, reuse or silent truncation. Exhaustion is explicit and fail-closed:

    counter                last legal value              attempt beyond it          recovery
    gen                    INT_MAX (claim makes it so)   claim -> GENERATION_EXHAUSTED   none here: record-level
                                                                                        re-baseline (contracts-v4 §X-3, E-1B-P1 dep.)
    seq.<stream>           write at INT_MAX applies      next write -> CLAIM_REQUIRED    new claim (gen+1) resets
                                                                                        the server sequence; a client
                                                                                        reset alone does NOT
    rev.<stream>           INT_MAX                       apply -> REVISION_EXHAUSTED     none here (record re-baseline)
    next_candidate_id      INT_MAX (last issued INT_MAX-1) new candidate -> CANDIDATE_ID_EXHAUSTED   none here
    candidate rev          INT_MAX                       replacement -> CANDIDATE_REVISION_EXHAUSTED  resolve the candidate
    offline ordinal        INT_MAX (client value)        INT_MAX+1 -> REJECTED           new claim (gen+1 orders after)
  A fail-closed outcome never changes state. The client keeps its unsent position, because no candidate was
  created for it.

STRUCTURED REVISIONS
  resolve() takes observed_revs = {'reading': r, 'audio': a} and compares each stream for equality. No sum is
  ever formed, so the R1 total_rev() aggregate (up to 2·INT_MAX) is gone.

PAYLOAD-BOUND WRITE IDEMPOTENCY (R2 consistency finding R2-F2)
  last_op[stream] = (op_id, payload digest).
  - Same op_id, same digest -> DUPLICATE.
  - Same op_id, different digest -> REJECTED_PAYLOAD_MISMATCH (state unchanged).
  R1 reported DUPLICATE for a reused op_id even with a different payload.

AUDIO-ONLY REPRESENTATION (PA-E1A-12, PD-5)
  audio = {seconds, bundle, phraseIndex, phraseSet}. phraseIndex and phraseSet are BOTH null (sync unavailable,
  no fabricated association) or BOTH set. Reading positions always carry a phrase. A hybrid write requires a
  phrase-bearing audio position with an equal index. An audio-only write never touches the reading stream (PD-5).

PD-3 / PD-4
  - A candidate is kept, per (device, stream), until it is resolved. It is never removed by elapsed time;
    there is no TTL anywhere in this model.
  - Legacy-client updates after protocol 2 are kept as candidates (slot ('legacy', 'reading')).

Everything else (ownership, logical keys, offline reconciliation, candidate identity) is unchanged from v3.
"""
import hashlib, json, math

INT_MAX = 2 ** 31 - 1
STREAMS = ('reading', 'audio')
NEED = {'reading': ('reading',), 'audio': ('audio',), 'hybrid': ('reading', 'audio')}
READ_KEYS = {'phraseIndex', 'phraseSet'}
AUDIO_KEYS = {'phraseIndex', 'phraseSet', 'seconds', 'bundle'}


def is_int(x, lo=0, hi=INT_MAX):
    return type(x) is int and lo <= x <= hi


def is_id(x):
    return type(x) is str and 0 < len(x) <= 64


def digest(obj):
    return hashlib.sha256(json.dumps(obj, sort_keys=True, allow_nan=False).encode()).hexdigest()


class Record:
    def __init__(self, user, book, phrase_set, map_length, bundles, legacy_reading=None):
        self.user, self.book = user, book
        self.phrase_set, self.map_length, self.bundles = phrase_set, map_length, dict(bundles)
        self.gen = 0; self.owner = None
        self.seq = {s: 0 for s in STREAMS}; self.last_op = {s: None for s in STREAMS}; self.rev = {s: 0 for s in STREAMS}
        self.exhausted = {s: False for s in STREAMS}
        self.pos = {'reading': legacy_reading, 'audio': None}
        self.legacy_only = True
        self.cands = {}
        self.next_candidate_id = 1
        self.offline = {}

    # ── validation ──
    def _pos_ok(self, s, p, compat=True):
        keys = READ_KEYS if s == 'reading' else AUDIO_KEYS
        if not isinstance(p, dict) or set(p) != keys:
            return 'malformed'
        idx, ps = p['phraseIndex'], p['phraseSet']
        if s == 'reading' or idx is not None or ps is not None:
            if not is_int(idx) or not is_id(ps):
                return 'malformed'                  # both set and valid, or (audio only) both null
        if s == 'audio':
            sec = p['seconds']
            if type(sec) not in (int, float) or not math.isfinite(sec) or sec < 0 or not is_id(p['bundle']):
                return 'malformed'
        if not compat:
            return None
        if ps is not None and ps != self.phrase_set:
            return 'phrase_set_mismatch'
        if idx is not None and idx >= self.map_length:
            return 'index_out_of_range'
        if s == 'audio':
            if p['bundle'] not in self.bundles:
                return 'unknown_bundle'
            if p['seconds'] > self.bundles[p['bundle']]:
                return 'seconds_out_of_range'
        return None

    def revs(self):
        return {s: self.rev[s] for s in STREAMS}

    # ── candidates ──
    def _offer(self, device, s, key, source, position):
        c = self.cands.get((device, s))
        if c is None:
            if self.next_candidate_id >= INT_MAX:
                return 'CANDIDATE_ID_EXHAUSTED'
            self.cands[(device, s)] = dict(id=self.next_candidate_id, rev=1, key=key, source=source, position=dict(position))
            self.next_candidate_id += 1
            return 'CANDIDATE_CREATED'
        if key is not None and c['key'] is not None and key <= c['key']:
            return 'CANDIDATE_NOT_REPLACED_OLDER'
        if c['rev'] >= INT_MAX:
            return 'CANDIDATE_REVISION_EXHAUSTED'
        c.update(rev=c['rev'] + 1, key=key, source=source, position=dict(position))
        return 'CANDIDATE_REPLACED'

    # ── operations ──
    def claim(self, user, device, instance, observed_gen):
        if user != self.user or not is_id(device) or not is_id(instance) or not is_int(observed_gen):
            return 'INVALID'
        if observed_gen > self.gen:
            return 'REJECTED'
        if observed_gen < self.gen:
            return 'CONTENDED'
        if self.gen >= INT_MAX:
            return 'GENERATION_EXHAUSTED'
        self.gen += 1; self.owner = (device, instance)
        self.seq = {s: 0 for s in STREAMS}; self.last_op = {s: None for s in STREAMS}; self.exhausted = {s: False for s in STREAMS}
        self.legacy_only = False
        return 'CLAIMED'

    def write(self, user, device, instance, gen, kind, positions, seqs, op_id):
        if user != self.user or kind not in NEED or not isinstance(positions, dict) or not isinstance(seqs, dict):
            return 'INVALID'
        need = NEED[kind]
        if set(positions) != set(need) or set(seqs) != set(need) or not is_id(device) or not is_id(instance) or not is_id(op_id):
            return 'INVALID'
        if not is_int(gen) or any(not is_int(seqs[s], 1) for s in need):
            return 'INVALID'
        for s in need:
            if self._pos_ok(s, positions[s], compat=False):
                return 'INVALID'
        if kind == 'hybrid' and (positions['audio']['phraseIndex'] is None
                                 or positions['reading']['phraseIndex'] != positions['audio']['phraseIndex']):
            return 'INVALID'
        if gen > self.gen:
            return 'REJECTED'
        superseded = gen < self.gen or self.owner != (device, instance)
        if superseded:
            out = [self._offer(device, s, (gen, 0, seqs[s]), 'superseded_session', positions[s]) for s in need]
            return 'SESSION_SUPERSEDED:' + ','.join(out)
        bad = {s: self._pos_ok(s, positions[s]) for s in need}
        if any(v == 'phrase_set_mismatch' for v in bad.values()):
            return 'PHRASE_SET_MISMATCH:' + ','.join(self._offer(device, s, (gen, 0, seqs[s]), 'phrase_set_mismatch', positions[s]) for s in need)
        if any(bad.values()):
            return 'INVALID:' + ','.join(sorted(v for v in bad.values() if v))
        dg = {s: digest(dict(kind=kind, position=positions[s], seq=seqs[s])) for s in need}
        outcome = {}
        for s in need:
            lo = self.last_op[s]
            if lo is not None and lo[0] == op_id:
                outcome[s] = 'DUPLICATE' if lo[1] == dg[s] else 'REJECTED_PAYLOAD_MISMATCH'
            elif self.exhausted[s]:
                outcome[s] = 'CLAIM_REQUIRED'
            elif seqs[s] <= self.seq[s]:
                outcome[s] = 'STALE_SEQUENCE'
            elif self.rev[s] >= INT_MAX:
                outcome[s] = 'REVISION_EXHAUSTED'
            else:
                outcome[s] = 'APPLIED'
        for s in need:
            if outcome[s] == 'APPLIED':
                self.pos[s] = dict(positions[s]); self.seq[s] = seqs[s]; self.last_op[s] = (op_id, dg[s]); self.rev[s] += 1
                self.exhausted[s] = seqs[s] == INT_MAX
                c = self.cands.get((device, s))
                if c and c['key'] is not None and (gen, 0, seqs[s]) > c['key'] and c['source'] != 'phrase_set_mismatch':
                    del self.cands[(device, s)]
        vals = set(outcome.values())
        return vals.pop() if len(vals) == 1 else 'PARTIAL:' + ','.join(f'{k}={v}' for k, v in sorted(outcome.items()))

    def reconcile(self, user, req):
        if user != self.user or not isinstance(req, dict):
            return 'REJECTED', {'reason': 'identity'}
        need = {'device', 'instance', 'offline_session', 'ordinal', 'base_gen', 'base', 'final'}
        if set(req) != need:
            return 'REJECTED', {'reason': 'fields'}
        d, inst, sess = req['device'], req['instance'], req['offline_session']
        if not (is_id(d) and is_id(inst) and is_id(sess) and is_int(req['ordinal'], 1) and is_int(req['base_gen'])):
            return 'REJECTED', {'reason': 'identity_or_integer'}
        base, final = req['base'], req['final']
        if not isinstance(base, dict) or not isinstance(final, dict) or not final or not set(final) <= set(STREAMS) or set(base) != set(final):
            return 'REJECTED', {'reason': 'streams'}
        if any(not is_int(base[s]) for s in base):
            return 'REJECTED', {'reason': 'base_revision'}
        try:
            dgst = digest(req)
        except ValueError:
            return 'REJECTED', {'reason': 'non_finite'}
        key = (d, sess)
        if key in self.offline:
            prev_digest, prev = self.offline[key]
            return ('DUPLICATE', prev) if prev_digest == dgst else ('REJECTED_PAYLOAD_MISMATCH', {'reason': 'offline_session reused with a different payload'})
        if req['base_gen'] > self.gen:
            return 'REJECTED', {'reason': 'future_generation'}
        checks = {s: self._pos_ok(s, final[s]) for s in final}
        hard = {s: v for s, v in checks.items() if v and v != 'phrase_set_mismatch'}
        if hard:
            return 'REJECTED', {'reason': hard}
        owned = req['base_gen'] == self.gen and self.owner == (d, inst)
        res = {}
        for s, p in final.items():
            k = (req['base_gen'], req['ordinal'], 0)
            if checks[s] == 'phrase_set_mismatch':
                res[s] = 'PHRASE_SET_MISMATCH:' + self._offer(d, s, k, 'phrase_set_mismatch', p)
            elif owned and self.rev[s] == base[s]:
                if self.rev[s] >= INT_MAX:
                    res[s] = 'REVISION_EXHAUSTED'
                else:
                    self.pos[s] = dict(p); self.rev[s] += 1; res[s] = 'APPLIED'
            else:
                res[s] = 'CONFLICT:' + self._offer(d, s, k, 'offline_conflict', p)
        self.offline[key] = (dgst, res)
        return 'DONE', res

    def legacy_write(self, user, phrase_index):
        if user != self.user or not is_int(phrase_index) or phrase_index >= self.map_length:
            return 'INVALID'
        p = dict(phraseIndex=phrase_index, phraseSet=self.phrase_set)
        if self.legacy_only:
            if self.rev['reading'] >= INT_MAX:
                return 'REVISION_EXHAUSTED'
            self.pos['reading'] = p; self.rev['reading'] += 1; return 'APPLIED'
        return 'CANDIDATE:' + self._offer('legacy', 'reading', None, 'legacy_after_protocol2', p)

    def resolve(self, user, device, stream, choice, candidate_id, candidate_rev, observed_revs):
        if (user != self.user or choice not in ('adopt', 'dismiss') or stream not in STREAMS or not is_int(candidate_id, 1)
                or not is_int(candidate_rev, 1) or not isinstance(observed_revs, dict) or set(observed_revs) != set(STREAMS)
                or any(not is_int(observed_revs[s]) for s in STREAMS)):
            return 'INVALID'
        c = self.cands.get((device, stream))
        if c is None or c['id'] != candidate_id:
            return 'CANDIDATE_GONE'
        if c['rev'] != candidate_rev:
            return 'STALE_CANDIDATE'
        if any(observed_revs[s] != self.rev[s] for s in STREAMS):     # structured comparison; no sum
            return 'STALE_VIEW'
        if choice == 'adopt':
            if self._pos_ok(stream, c['position']):
                return 'INCOMPATIBLE_REQUIRES_MAPPING'
            if self.rev[stream] >= INT_MAX:
                return 'REVISION_EXHAUSTED'
            self.pos[stream] = dict(c['position']); self.rev[stream] += 1
        del self.cands[(device, stream)]
        return 'RESOLVED'

    def invariants(self):
        ids = [c['id'] for c in self.cands.values()]
        assert len(ids) == len(set(ids)) and all(1 <= i < self.next_candidate_id for i in ids)
        assert 1 <= self.next_candidate_id <= INT_MAX
        assert all(0 <= self.seq[s] <= INT_MAX and 0 <= self.rev[s] <= INT_MAX for s in STREAMS)
        assert 0 <= self.gen <= INT_MAX and (self.owner is not None or self.gen == 0)
        assert all(1 <= c['rev'] <= INT_MAX for c in self.cands.values())
        for c in self.cands.values():
            if c['key'] is not None:
                assert all(is_int(x) for x in c['key'])
        return True
