#!/usr/bin/env python3
"""NEM-027 E-1A-R1 — position persistence reference model v3 (PA-E1A-01 … PA-E1A-04). Successor of
../../harness/position_model_v2.py (unchanged, historical).

Contract summary (versioned: position-contract/3):
  Record per (authenticated user, book). Server-issued generation `gen` (claims), owner (device, instance).
  Streams 'reading' and 'audio': each has an applied sequence and a stream revision.
  INTEGERS (PA-E1A-03): gen, seq, base revisions, offline ordinals are Python int (not bool), 0 <= x <= INT_MAX
  (2**53 - 1: JSON-safe and within PostgreSQL bigint). seq >= 1. Anything else -> INVALID. No implicit coercion.
  SEQUENCE EXHAUSTION: a write with seq == INT_MAX is accepted; the next write of that stream requires a new claim
  (CLAIM_REQUIRED). Client restart = new instance -> must claim -> sequences restart at 1. Renewal = claim.
  CURRENT-OWNER WRITES require gen == record.gen exactly AND owner == (device, instance). gen > record.gen -> REJECTED
  (forged future). gen < record.gen or other owner -> superseded: candidate (if valid), never applied.
CANDIDATES (PA-E1A-01, PA-E1A-04):
  slot per (device, stream). Logical order key of a write = (gen, ordinal, seq) where ordinal = 0 for online writes and
  the offline-session ordinal (>= 1, device-monotonic) for offline writes. ASSUMPTION (stated, not proven): within one
  generation a device's offline session starts after its online writes of that generation stopped; device clocks and arrival order are NEVER used. A slot is replaced only
  by a strictly greater key (a delayed older-session or duplicate write cannot replace a newer candidate). Unresolved
  candidates of the OTHER stream are untouched. A slot is cleared only when that same stream receives an APPLIED write
  whose key is greater than the candidate's (the device moved on in that stream); intentional backward positions are
  ordinary values (keys order events, never positions).
  Candidate identity: record-wide, never-reset counter `next_candidate_id`; a new slot occupant gets a new id; a
  replacement keeps the id and increments that candidate's `rev`. resolve() must name (candidate_id, candidate_rev)
  and the viewed record revision; choice must be exactly 'adopt' or 'dismiss' (else INVALID, nothing happens).
  Legacy writes have no logical order; their single 'legacy' slot is replaced by arrival (documented limitation).
OFFLINE RECONCILIATION (PA-E1A-02): request {device, instance, offline_session (non-empty str <= 64), ordinal (int),
  base_gen, base: {reading?, audio?} (ints), final: {reading?, audio?}}. Validation of every field BEFORE any state
  change; idempotency: (device, offline_session) -> payload digest; same id + same digest -> DUPLICATE (stored result);
  same id + different digest -> REJECTED_PAYLOAD_MISMATCH. Outcome per stream:
    APPLY    iff base_gen == record.gen AND record.owner == (device, instance) AND stream revision == base AND
             compatible (phrase set current, bundle allowed, seconds within the bundle's qualified duration);
    CANDIDATE (offline_conflict) iff valid but any of the above ownership/revision conditions fails (incl. base_gen <
             gen), or phrase_set_mismatch;
    REJECT   iff malformed, base_gen > gen (forged future), unknown bundle, index or seconds out of range.
"""
import hashlib, json, math

INT_MAX = 2 ** 53 - 1
STREAMS = ('reading', 'audio')
POS_KEYS = {'reading': {'phraseIndex', 'phraseSet'}, 'audio': {'phraseIndex', 'phraseSet', 'seconds', 'bundle'}}
NEED = {'reading': ('reading',), 'audio': ('audio',), 'hybrid': ('reading', 'audio')}


def is_int(x, lo=0):
    return type(x) is int and lo <= x <= INT_MAX


def is_id(x):
    return type(x) is str and 0 < len(x) <= 64


class Record:
    def __init__(self, user, book, phrase_set, map_length, bundles, legacy_reading=None):
        """bundles: {bundle_id: qualified_duration_s} allowed for the current phrase set."""
        self.user, self.book = user, book
        self.phrase_set, self.map_length, self.bundles = phrase_set, map_length, dict(bundles)
        self.gen = 0; self.owner = None
        self.seq = {s: 0 for s in STREAMS}; self.last_op = {s: None for s in STREAMS}; self.rev = {s: 0 for s in STREAMS}
        self.exhausted = {s: False for s in STREAMS}
        self.pos = {'reading': legacy_reading, 'audio': None}
        self.legacy_only = True
        self.cands = {}                 # (device, stream) -> {id, rev, key, source, position}
        self.next_candidate_id = 1      # never reset
        self.offline = {}               # (device, offline_session) -> (digest, result)

    # ── validation ──
    def _pos_ok(self, s, p, compat=True):
        if not isinstance(p, dict) or set(p) != POS_KEYS[s]:
            return 'malformed'
        if not is_int(p['phraseIndex']) or not is_id(p['phraseSet']):
            return 'malformed'
        if s == 'audio':
            if type(p['seconds']) not in (int, float) or isinstance(p['seconds'], bool) or not math.isfinite(p['seconds']) or p['seconds'] < 0 or not is_id(p['bundle']):
                return 'malformed'
        if not compat:
            return None
        if p['phraseSet'] != self.phrase_set:
            return 'phrase_set_mismatch'
        if p['phraseIndex'] >= self.map_length:
            return 'index_out_of_range'
        if s == 'audio':
            if p['bundle'] not in self.bundles:
                return 'unknown_bundle'
            if p['seconds'] > self.bundles[p['bundle']]:
                return 'seconds_out_of_range'
        return None

    def total_rev(self):
        return self.rev['reading'] + self.rev['audio']

    # ── candidates ──
    def _offer(self, device, s, key, source, position):
        c = self.cands.get((device, s))
        if c is None:
            self.cands[(device, s)] = dict(id=self.next_candidate_id, rev=1, key=key, source=source, position=dict(position))
            self.next_candidate_id += 1
            return 'CANDIDATE_CREATED'
        if key is not None and c['key'] is not None and key <= c['key']:
            return 'CANDIDATE_NOT_REPLACED_OLDER'          # delayed / duplicate older event cannot replace a newer one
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
        if self.gen == INT_MAX:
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
        if kind == 'hybrid' and positions['reading']['phraseIndex'] != positions['audio']['phraseIndex']:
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
        outcome = {}
        for s in need:
            if self.exhausted[s]:
                outcome[s] = 'CLAIM_REQUIRED'
            elif seqs[s] <= self.seq[s]:
                outcome[s] = 'DUPLICATE' if self.last_op[s] == op_id else 'STALE_SEQUENCE'
            else:
                outcome[s] = 'APPLIED'
        for s in need:
            if outcome[s] == 'APPLIED':
                self.pos[s] = dict(positions[s]); self.seq[s] = seqs[s]; self.last_op[s] = op_id; self.rev[s] += 1
                self.exhausted[s] = seqs[s] == INT_MAX
                c = self.cands.get((device, s))
                if c and c['key'] is not None and (gen, 0, seqs[s]) > c['key'] and c['source'] != 'phrase_set_mismatch':
                    del self.cands[(device, s)]          # same stream moved on; other stream's candidate untouched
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
        digest = hashlib.sha256(json.dumps(req, sort_keys=True).encode()).hexdigest()
        key = (d, sess)
        if key in self.offline:
            prev_digest, prev = self.offline[key]
            return ('DUPLICATE', prev) if prev_digest == digest else ('REJECTED_PAYLOAD_MISMATCH', {'reason': 'offline_session reused with a different payload'})
        if req['base_gen'] > self.gen:
            return 'REJECTED', {'reason': 'future_generation'}
        checks = {s: self._pos_ok(s, final[s]) for s in final}
        hard = {s: v for s, v in checks.items() if v and v != 'phrase_set_mismatch'}
        if hard:
            return 'REJECTED', {'reason': hard}                           # nothing applied, nothing stored
        owned = req['base_gen'] == self.gen and self.owner == (d, inst)
        res = {}
        for s, p in final.items():
            k = (req['base_gen'], req['ordinal'], 0)
            if checks[s] == 'phrase_set_mismatch':
                res[s] = 'PHRASE_SET_MISMATCH:' + self._offer(d, s, k, 'phrase_set_mismatch', p)
            elif owned and self.rev[s] == base[s]:
                self.pos[s] = dict(p); self.rev[s] += 1; res[s] = 'APPLIED'
            else:
                res[s] = 'CONFLICT:' + self._offer(d, s, k, 'offline_conflict', p)
        self.offline[key] = (digest, res)
        return 'DONE', res

    def legacy_write(self, user, phrase_index):
        if user != self.user or not is_int(phrase_index) or phrase_index >= self.map_length:
            return 'INVALID'
        p = dict(phraseIndex=phrase_index, phraseSet=self.phrase_set)
        if self.legacy_only:
            self.pos['reading'] = p; self.rev['reading'] += 1; return 'APPLIED'
        return 'CANDIDATE:' + self._offer('legacy', 'reading', None, 'legacy_after_protocol2', p)

    def resolve(self, user, device, stream, choice, candidate_id, candidate_rev, observed_total_rev):
        if user != self.user or choice not in ('adopt', 'dismiss') or stream not in STREAMS or not is_int(candidate_id, 1) \
                or not is_int(candidate_rev, 1) or not is_int(observed_total_rev):
            return 'INVALID'
        c = self.cands.get((device, stream))
        if c is None or c['id'] != candidate_id:
            return 'CANDIDATE_GONE'                     # deleted or superseded identity: no effect on any other candidate
        if c['rev'] != candidate_rev:
            return 'STALE_CANDIDATE'
        if observed_total_rev != self.total_rev():
            return 'STALE_VIEW'
        if choice == 'adopt':
            if self._pos_ok(stream, c['position']):
                return 'INCOMPATIBLE_REQUIRES_MAPPING'
            self.pos[stream] = dict(c['position']); self.rev[stream] += 1
        del self.cands[(device, stream)]
        return 'RESOLVED'

    def invariants(self):
        """Database invariants (also published in contracts-v3.md)."""
        ids = [c['id'] for c in self.cands.values()]
        assert len(ids) == len(set(ids)) and all(i < self.next_candidate_id for i in ids)
        assert all(0 <= self.seq[s] <= INT_MAX and self.rev[s] >= 0 for s in STREAMS)
        assert self.gen >= 0 and (self.owner is not None or self.gen == 0)
        return True
