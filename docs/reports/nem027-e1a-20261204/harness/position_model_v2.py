#!/usr/bin/env python3
"""NEM-027 E-1A — position persistence reference model v2 (resolves PA-B1-01 against the B.1 model,
docs/reports/audio-reliability-p0-a-20261204/b1/04-persistence-architecture.md, which is unchanged on PR #98).

Corrections relative to B.1 (each has a regression test in test_e1a.py):
  C-1 independent ordering: reading and audio are separate STREAMS, each with its own client sequence (seqR, seqA),
      its own applied sequence (ownerSeqR, ownerSeqA) and its own stream revision (revR, revA). B.1 used one sequence
      per session for both kinds, so a delayed but valid audio write was dropped as STALE_SEQUENCE when a newer READING
      write had arrived first.
  C-2 hybrid writes update both streams in ONE transaction; each part obeys its own stream order. If one part is stale
      (the stream already moved on in this session) only the other part is applied; the reading == audio phrase
      equality holds whenever both parts apply.
  C-3 candidates carry identity: (device, candidateId, candidateRev). resolve() must name candidateRev (and the record
      revision it viewed); a candidate replaced after the user's view -> STALE_CANDIDATE. B.1 checked only the record
      revision, so a newer candidate from the same device could be adopted under an old view.
  C-4 phrase-set binding: every position carries phraseSetId (and audio: bundleId). A write whose phraseSetId differs
      from the book's current phrase set is never applied; it is preserved as a candidate (reason phrase_set_mismatch).
      Stored positions whose phrase set is no longer current are preserved and flagged (PA-CD-31), never reinterpreted.
  C-5 delayed valid writes: a write from the CURRENT owner session with a higher stream sequence is applied even if it
      arrives after writes of the OTHER stream; a write from a superseded session becomes a candidate (not lost).
  C-6 offline replay per stream: reconcile carries baseRevR / baseRevA; each stream applies iff its revision equals its
      base; otherwise that stream's final offline position becomes a candidate (offline_conflict). Streams untouched
      offline are unaffected.
  C-7 ownership claims: unchanged semantics (observedGen must equal gen; stale -> CONTENDED; future -> REJECTED); a claim
      grants nothing beyond being the writer for the new generation; passive loads never claim.
Unchanged guarantees: no rule reads a clock; no rule compares positions (intentional backward movement is valid);
idempotency by (seq, opId) and (device, offlineSession); legacy writes apply only while legacyOnly, else candidate.
Schema note: this model needs additive persistence fields -> see migration-proposal.md (implementation path STOPPED).
"""
STREAMS = ('reading', 'audio')


class Record:
    def __init__(self, phrase_set, legacy_reading=None):
        self.phrase_set = phrase_set                      # the book's CURRENT published phrase-set identity
        self.gen = 0; self.owner = None
        self.seq = {s: 0 for s in STREAMS}; self.last_op = {s: None for s in STREAMS}
        self.rev = {s: 0 for s in STREAMS}
        self.pos = {'reading': legacy_reading, 'audio': None}   # legacy phraseIndex preserved as reading (no loss)
        self.legacy_only = True
        self.candidates = {}                              # device -> {id, rev, source, positions}
        self._cand_ids = 0
        self.reconciled = {}

    # helpers
    def total_rev(self):
        return self.rev['reading'] + self.rev['audio']

    def _candidate(self, device, source, positions):
        self._cand_ids += 1
        c = self.candidates.get(device)
        self.candidates[device] = dict(id=self._cand_ids, rev=(c['rev'] + 1 if c else 1), source=source, positions=positions)

    def _valid(self, kind, positions):
        need = {'reading': ('reading',), 'audio': ('audio',), 'hybrid': ('reading', 'audio')}.get(kind)
        if not need or set(positions) != set(need):
            return False
        for s in need:
            p = positions[s]
            if not isinstance(p, dict) or not isinstance(p.get('phraseIndex'), int) or p['phraseIndex'] < 0 or not p.get('phraseSet'):
                return False
            if s == 'audio' and (not isinstance(p.get('seconds'), (int, float)) or p['seconds'] < 0 or not p.get('bundle')):
                return False
        if kind == 'hybrid' and positions['reading']['phraseIndex'] != positions['audio']['phraseIndex']:
            return False
        return True

    # operations
    def claim(self, device, instance, observed_gen):
        if observed_gen > self.gen:
            return 'REJECTED'
        if observed_gen < self.gen:
            return 'CONTENDED'
        self.gen += 1; self.owner = (device, instance); self.seq = {s: 0 for s in STREAMS}
        self.last_op = {s: None for s in STREAMS}; self.legacy_only = False
        return 'CLAIMED'

    def write(self, device, instance, gen, kind, positions, seqs, op_id):
        """seqs: {'reading': n} / {'audio': n} / both for hybrid (client stream sequences)."""
        if not self._valid(kind, positions) or set(seqs) != set(positions):
            return 'INVALID'
        if gen < self.gen or self.owner != (device, instance):
            self._candidate(device, 'superseded_session', positions); return 'SESSION_SUPERSEDED'
        if any(p['phraseSet'] != self.phrase_set for p in positions.values()):
            self._candidate(device, 'phrase_set_mismatch', positions); return 'PHRASE_SET_MISMATCH'
        applied, outcome = [], {}
        for s in positions:                               # one transaction; each stream obeys its own order
            if seqs[s] <= self.seq[s]:
                outcome[s] = 'DUPLICATE' if self.last_op[s] == op_id else 'STALE_SEQUENCE'
            else:
                applied.append(s); outcome[s] = 'APPLIED'
        for s in applied:
            self.pos[s] = dict(positions[s]); self.seq[s] = seqs[s]; self.last_op[s] = op_id; self.rev[s] += 1
        if applied and device in self.candidates and self.candidates[device]['source'] != 'phrase_set_mismatch':
            del self.candidates[device]                   # the device has moved on
        if len(set(outcome.values())) == 1:
            return next(iter(outcome.values()))
        return 'PARTIAL:' + ','.join(f'{k}={v}' for k, v in sorted(outcome.items()))

    def reconcile(self, device, session, base, final_positions):
        """base: {'reading': revR, 'audio': revA} as last acknowledged; final_positions: last offline position per
        stream that changed offline."""
        key = (device, session)
        if key in self.reconciled:
            return 'DUPLICATE', self.reconciled[key]
        res = {}
        for s, p in final_positions.items():
            if p.get('phraseSet') != self.phrase_set:
                self._candidate(device, 'phrase_set_mismatch', {s: p}); res[s] = 'PHRASE_SET_MISMATCH'; continue
            if self.rev[s] == base.get(s):
                self.pos[s] = dict(p); self.rev[s] += 1; res[s] = 'APPLIED'
            else:
                self._candidate(device, 'offline_conflict', {s: p}); res[s] = 'CONFLICT'
        self.reconciled[key] = res
        return 'DONE', res

    def legacy_write(self, phrase_index):
        if self.legacy_only:
            self.pos['reading'] = dict(phraseIndex=phrase_index, phraseSet=self.phrase_set, legacy=True); self.rev['reading'] += 1
            return 'APPLIED'
        self._candidate('legacy', 'legacy_after_protocol2', {'reading': dict(phraseIndex=phrase_index, phraseSet=None, legacy=True)})
        return 'CANDIDATE'

    def resolve(self, device, choice, observed_total_rev, candidate_rev):
        c = self.candidates.get(device)
        if observed_total_rev != self.total_rev():
            return 'STALE_VIEW'
        if not c:
            return 'NO_CANDIDATE'
        if candidate_rev != c['rev']:
            return 'STALE_CANDIDATE'
        if choice == 'adopt':
            for s, p in c['positions'].items():
                if p.get('phraseSet') != self.phrase_set:
                    return 'INCOMPATIBLE_REQUIRES_MAPPING'      # never adopt across phrase sets (PA-CD-31)
            for s, p in c['positions'].items():
                self.pos[s] = dict(p); self.rev[s] += 1
        del self.candidates[device]
        return 'RESOLVED'

    def publish_phrase_set(self, new_phrase_set):
        """A new phrase set is published (K3, outside E-1A): stored positions are preserved and flagged, never
        reinterpreted; positions of the old set require a qualified mapping or explicit reconciliation."""
        flagged = {s: p for s, p in self.pos.items() if p and p.get('phraseSet') not in (None, new_phrase_set)}
        self.phrase_set = new_phrase_set
        return flagged
