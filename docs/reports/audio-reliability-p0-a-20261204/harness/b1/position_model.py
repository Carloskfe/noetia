#!/usr/bin/env python3
"""NEM-027 Checkpoint B.1 — reference model of position ordering (PA-B02, D-3, D-4).

NOT application code and NOT an approved schema. An executable specification of the
recommended mechanism in b1/04-persistence-architecture.md:

  * server-issued SESSION GENERATIONS (claimed by the first explicit user interaction),
  * a per-session monotonic SEQUENCE assigned by the client at the moment of the user action
    (retries reuse it) -> per-device ordering + idempotency without a dedup table,
  * a server REVISION used as the causal base for OFFLINE reconciliation (compare-and-set),
  * CONFLICT CANDIDATES (latest per device) instead of silent overwrite when order is unknown,
  * device clocks carried for display only and NEVER read by the ordering rules.

One record per (user, book). Positions: reading = {phrase}; audio = {phrase, seconds, bundle}.
"""
from dataclasses import dataclass, field
from typing import Optional


@dataclass
class Record:
    rev: int = 0
    gen: int = 0
    owner: Optional[tuple] = None          # (device, instance) of the current session
    owner_seq: int = 0
    owner_last_op: Optional[str] = None
    owner_last_rev: int = 0
    legacy_only: bool = True               # True until the first protocol-2 claim/write (BP-5 backfill)
    reading: Optional[int] = None
    audio: Optional[dict] = None
    candidates: dict = field(default_factory=dict)   # device -> {source, reading?, audio?, device_time}
    reconciled: dict = field(default_factory=dict)   # (device, offline_session) -> result

    def snapshot(self):
        return dict(rev=self.rev, gen=self.gen, owner=self.owner, reading=self.reading,
                    audio=dict(self.audio) if self.audio else None,
                    candidates={k: dict(v) for k, v in sorted(self.candidates.items())})


class FaultInjected(Exception):
    pass


class Server:
    """Single-record state machine. Every method is one atomic transaction (SELECT ... FOR UPDATE)."""

    def __init__(self, map_len=10_000):
        self.r = Record()
        self.map_len = map_len
        self.applied_ops = []              # audit: op ids applied, in order
        self.fault_after_reading = False   # test hook: fail between the two halves of a hybrid write

    # ── helpers ───────────────────────────────────────────────────────────────
    def _validate(self, kind, reading, audio):
        if kind not in ('reading', 'audio', 'hybrid'):
            raise ValueError('kind')
        if kind in ('reading', 'hybrid') and not (0 <= reading < self.map_len):
            raise ValueError('phrase out of range')
        if kind in ('audio', 'hybrid'):
            if not (0 <= audio['phrase'] < self.map_len) or audio['seconds'] < 0 or not audio.get('bundle'):
                raise ValueError('audio position invalid')
        if kind == 'hybrid' and audio['phrase'] != reading:
            raise ValueError('hybrid positions must agree')

    def _apply(self, kind, reading, audio):
        """Atomic: build the new state, then commit it in one assignment (models one UPDATE)."""
        new_reading, new_audio = self.r.reading, self.r.audio
        if kind in ('reading', 'hybrid'):
            new_reading = reading
            if self.fault_after_reading and kind == 'hybrid':
                raise FaultInjected()      # nothing committed: transaction rolls back
        if kind in ('audio', 'hybrid'):
            new_audio = dict(audio)
        self.r.reading, self.r.audio = new_reading, new_audio
        self.r.rev += 1

    def _candidate(self, device, source, kind, reading, audio, device_time):
        c = dict(source=source, device_time=device_time)
        if kind in ('reading', 'hybrid'):
            c['reading'] = reading
        if kind in ('audio', 'hybrid'):
            c['audio'] = dict(audio)
        self.r.candidates[device] = c       # bounded: latest per device

    # ── API ───────────────────────────────────────────────────────────────────
    def get(self):
        return self.r.snapshot()

    def claim(self, device, instance, observed_gen, force=False):
        """First explicit interaction after load/foreground. CONTENDED when another session was
        claimed after the client's knowledge (stale tab, delayed claim). force = explicit user choice
        made after seeing the current state (observed_gen must then equal the current gen)."""
        r = self.r
        if observed_gen < r.gen and not (force and observed_gen == r.gen):
            return dict(status='CONTENDED', state=r.snapshot())
        if observed_gen > r.gen:
            return dict(status='REJECTED', reason='unknown generation')
        r.gen += 1
        r.owner, r.owner_seq, r.owner_last_op, r.legacy_only = (device, instance), 0, None, False
        return dict(status='CLAIMED', gen=r.gen, state=r.snapshot())

    def write(self, device, instance, gen, seq, op_id, kind, reading=None, audio=None, device_time=None):
        r = self.r
        self._validate(kind, reading, audio)
        if gen > r.gen:
            return dict(status='REJECTED', reason='unknown generation')
        if gen < r.gen or r.owner != (device, instance):
            self._candidate(device, 'superseded_session', kind, reading, audio, device_time)
            return dict(status='SESSION_SUPERSEDED', state=r.snapshot())
        if seq <= r.owner_seq:
            if op_id == r.owner_last_op:
                return dict(status='DUPLICATE', rev=r.owner_last_rev)
            return dict(status='STALE_SEQUENCE', rev=r.rev)   # a later action of this session already applied
        self._apply(kind, reading, audio)
        r.owner_seq, r.owner_last_op, r.owner_last_rev = seq, op_id, r.rev
        r.candidates.pop(device, None)                       # the device has moved on
        self.applied_ops.append(op_id)
        return dict(status='APPLIED', rev=r.rev)

    def reconcile(self, device, offline_session, base_rev, ops):
        """Offline replay. ops = [(seq, op_id, kind, reading, audio, device_time)] in local order.
        Applied only when nothing was written since base_rev; otherwise the final offline position
        is preserved as a conflict candidate (order vs. other devices cannot be established)."""
        r = self.r
        key = (device, offline_session)
        if key in r.reconciled:
            return dict(r.reconciled[key], status='DUPLICATE')
        ops = sorted(ops, key=lambda o: o[0])
        for (_, _, kind, reading, audio, _) in ops:
            self._validate(kind, reading, audio)
        last_reading = next((o for o in reversed(ops) if o[2] in ('reading', 'hybrid')), None)
        last_audio = next((o for o in reversed(ops) if o[2] in ('audio', 'hybrid')), None)
        if not ops:
            res = dict(status='NOOP', rev=r.rev)
        elif r.rev == base_rev:
            reading = last_reading[3] if last_reading else None
            audio = last_audio[4] if last_audio else None
            kind = 'hybrid' if (last_reading and last_audio and last_reading is last_audio) else \
                   'reading' if last_reading and not last_audio else \
                   'audio' if last_audio and not last_reading else 'split'
            if kind == 'split':                 # different final ops for each kind: one atomic update
                new_reading, new_audio = reading, dict(audio)
                r.reading, r.audio = new_reading, new_audio
                r.rev += 1
            else:
                self._apply(kind, reading, audio)
            r.candidates.pop(device, None)
            self.applied_ops.extend(o[1] for o in ops)
            res = dict(status='APPLIED', rev=r.rev)
        else:
            c = dict(source='offline_conflict', device_time=ops[-1][5], base_rev=base_rev)
            if last_reading:
                c['reading'] = last_reading[3]
            if last_audio:
                c['audio'] = dict(last_audio[4])
            r.candidates[device] = c
            res = dict(status='CONFLICT', rev=r.rev)
        r.reconciled[key] = {k: v for k, v in res.items() if k != 'state'}
        return dict(res, state=r.snapshot())

    def legacy_write(self, device, phrase):
        """Old clients: POST /books/:id/progress {phraseIndex} with no envelope."""
        r = self.r
        if not (0 <= phrase < self.map_len):
            raise ValueError('phrase out of range')
        if r.legacy_only:
            r.reading = phrase
            r.rev += 1
            return dict(status='APPLIED_LEGACY', rev=r.rev)
        self._candidate(device, 'legacy_client', 'reading', phrase, None, None)
        return dict(status='LEGACY_NOT_APPLIED', rev=r.rev)

    def resolve(self, device, choice, observed_rev):
        r = self.r
        if observed_rev != r.rev:
            return dict(status='STALE_VIEW', state=r.snapshot())
        c = r.candidates.pop(device, None)
        if c is None:
            return dict(status='NO_CANDIDATE')
        if choice == 'adopt':
            if 'reading' in c:
                r.reading = c['reading']
            if 'audio' in c:
                r.audio = dict(c['audio'])
            r.rev += 1
        return dict(status='RESOLVED', rev=r.rev)


def skew_corrected_order_b(events):
    """Checkpoint B proposal (superseded): order by eventTime + (serverReceivedAt - clientSentAt).
    events = [dict(name, event_time, client_sent_at, server_received_at)] -> winner name."""
    def corrected(e):
        return e['event_time'] + (e['server_received_at'] - e['client_sent_at'])
    return max(events, key=corrected)['name']
