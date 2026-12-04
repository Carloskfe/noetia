#!/usr/bin/env python3
"""NEM-027 B.1 — deterministic adversarial tests of the position-ordering reference model.

Network delivery order is chosen explicitly by each test (or by a seeded scheduler), and every
device carries its own clock with arbitrary skew/jumps. The ordering rules never read clocks;
test_clock_independence_* proves results do not change when clocks change.
"""
import random
import unittest

from position_model import FaultInjected, Server, skew_corrected_order_b

B1 = 'asset:aa11/map:7'


class Client:
    """Minimal protocol-2 client: session claim, per-session seq, op ids, offline queue."""

    def __init__(self, server, device, instance='i1', clock_offset=0.0):
        self.s, self.device, self.instance, self.clock = server, device, instance, clock_offset
        self.gen, self.seq, self.n, self.base_rev = 0, 0, 0, 0
        self.offline_ops, self.offline_session = [], 0
        self.known_gen = 0

    def now(self, true_time):
        return true_time + self.clock                       # informational only

    def load(self):
        st = self.s.get()
        self.known_gen, self.base_rev = st['gen'], st['rev']
        return st

    def claim(self, force=False):
        res = self.s.claim(self.device, self.instance, self.known_gen, force=force)
        if res['status'] == 'CLAIMED':
            self.gen, self.seq, self.known_gen = res['gen'], 0, res['gen']
            self.base_rev = res['state']['rev']
        else:
            self.known_gen = res['state']['gen'] if 'state' in res else self.known_gen
        return res

    def make(self, kind, phrase, seconds=None, t=0.0):
        """Build (not send) a write for a user action at true time t."""
        self.seq += 1
        self.n += 1
        audio = dict(phrase=phrase, seconds=seconds, bundle=B1) if kind in ('audio', 'hybrid') else None
        reading = phrase if kind in ('reading', 'hybrid') else None
        return dict(device=self.device, instance=self.instance, gen=self.gen, seq=self.seq,
                    op_id=f'{self.device}-{self.instance}-{self.n}', kind=kind, reading=reading,
                    audio=audio, device_time=self.now(t))

    def send(self, w):
        res = self.s.write(**w)
        if res['status'] in ('APPLIED', 'DUPLICATE'):
            self.base_rev = max(self.base_rev, res['rev'])
        return res

    def offline(self, kind, phrase, seconds=None, t=0.0):
        self.n += 1
        audio = dict(phrase=phrase, seconds=seconds, bundle=B1) if kind in ('audio', 'hybrid') else None
        reading = phrase if kind in ('reading', 'hybrid') else None
        self.offline_ops.append((len(self.offline_ops) + 1, f'{self.device}-off-{self.n}', kind,
                                 reading, audio, self.now(t)))

    def reconnect(self):
        self.offline_session += 1
        res = self.s.reconcile(self.device, self.offline_session, self.base_rev, list(self.offline_ops))
        return res

    def retry_reconcile(self):
        return self.s.reconcile(self.device, self.offline_session, self.base_rev, list(self.offline_ops))


def fresh(*names, offsets=None):
    s = Server()
    offsets = offsets or {}
    return s, [Client(s, n, clock_offset=offsets.get(n, 0.0)) for n in names]


class SupersededSkewDesign(unittest.TestCase):
    def test_b_skew_formula_lets_a_delayed_older_write_win(self):
        # True order: A's action at t=100 (delayed 10 s in transit), B's action at t=105 (no delay).
        a = dict(name='A', event_time=100.0, client_sent_at=100.0, server_received_at=110.0)
        b = dict(name='B', event_time=105.0, client_sent_at=105.0, server_received_at=105.0)
        self.assertEqual(skew_corrected_order_b([a, b]), 'A')   # the older action wins: D-4 violated

    def test_same_scenario_under_b1_protocol(self):
        s, (A, B) = fresh('A', 'B')
        A.load(); A.claim()
        wa = A.make('reading', 40, t=100)             # A acts at 100 ...
        B.load(); B.claim()                           # ... B takes over at 104 (claim seen first)
        self.assertEqual(B.send(B.make('reading', 55, t=105))['status'], 'APPLIED')
        res = A.send(wa)                              # A's delayed write arrives at 110
        self.assertEqual(res['status'], 'SESSION_SUPERSEDED')
        st = s.get()
        self.assertEqual(st['reading'], 55)
        self.assertEqual(st['candidates']['A']['reading'], 40)   # preserved, not lost, not applied


class SingleDevice(unittest.TestCase):
    def test_delayed_online_request_same_device(self):
        s, (A,) = fresh('A')
        A.load(); A.claim()
        w1, w2 = A.make('reading', 10), A.make('reading', 12)
        self.assertEqual(A.send(w2)['status'], 'APPLIED')
        self.assertEqual(A.send(w1)['status'], 'STALE_SEQUENCE')   # older, delayed
        self.assertEqual(s.get()['reading'], 12)

    def test_duplicate_request_idempotent(self):
        s, (A,) = fresh('A')
        A.load(); A.claim()
        w = A.make('hybrid', 20, 61.5)
        r1, r2 = A.send(w), A.send(w)
        self.assertEqual((r1['status'], r2['status']), ('APPLIED', 'DUPLICATE'))
        self.assertEqual(r1['rev'], r2['rev'])
        self.assertEqual(s.applied_ops.count(w['op_id']), 1)

    def test_intentional_backward_movement(self):
        s, (A,) = fresh('A')
        A.load(); A.claim()
        A.send(A.make('hybrid', 900, 3600.0))
        self.assertEqual(A.send(A.make('hybrid', 850, 3400.0))['status'], 'APPLIED')
        st = s.get()
        self.assertEqual((st['reading'], st['audio']['phrase']), (850, 850))

    def test_text_only_never_touches_audio(self):
        s, (A,) = fresh('A')
        A.load(); A.claim()
        A.send(A.make('hybrid', 100, 400.0))
        A.send(A.make('reading', 300))
        st = s.get()
        self.assertEqual(st['reading'], 300)
        self.assertEqual(st['audio'], dict(phrase=100, seconds=400.0, bundle=B1))

    def test_hybrid_is_atomic(self):
        s, (A,) = fresh('A')
        A.load(); A.claim()
        A.send(A.make('hybrid', 5, 20.0))
        before = s.get()
        s.fault_after_reading = True
        with self.assertRaises(FaultInjected):
            A.send(A.make('hybrid', 6, 24.0))
        after = s.get()
        self.assertEqual((before['reading'], before['audio'], before['rev']),
                         (after['reading'], after['audio'], after['rev']))

    def test_hybrid_positions_must_agree(self):
        s, (A,) = fresh('A')
        A.load(); A.claim()
        w = A.make('hybrid', 5, 20.0)
        w['audio']['phrase'] = 6
        with self.assertRaises(ValueError):
            A.send(w)

    def test_session_replacement_same_device_new_tab(self):
        s = Server()
        tab1, tab2 = Client(s, 'A', 'tab1'), Client(s, 'A', 'tab2')
        tab1.load(); tab1.claim()
        tab2.load(); tab2.claim()
        self.assertEqual(tab1.send(tab1.make('reading', 7))['status'], 'SESSION_SUPERSEDED')
        self.assertEqual(tab2.send(tab2.make('reading', 9))['status'], 'APPLIED')
        self.assertNotIn('A', s.get()['candidates'])     # same device moved on


class MultiDevice(unittest.TestCase):
    def test_concurrent_devices_latest_claim_owns(self):
        s, (A, B) = fresh('A', 'B')
        A.load(); B.load()
        A.claim()
        A.send(A.make('reading', 10))
        res = B.claim()
        self.assertEqual(res['status'], 'CONTENDED')     # B's knowledge predates A's claim
        B.load(); B.claim(force=True)                    # explicit user choice after seeing state
        B.send(B.make('reading', 3))                     # backward by choice: legitimate
        self.assertEqual(A.send(A.make('reading', 11))['status'], 'SESSION_SUPERSEDED')
        st = s.get()
        self.assertEqual(st['reading'], 3)
        self.assertEqual(st['candidates']['A']['reading'], 11)

    def test_delayed_claim_is_contended(self):
        s, (A, B) = fresh('A', 'B')
        A.load(); B.load()                               # both know gen 0
        B.claim()                                        # B's claim arrives first
        res = s.claim('A', 'i1', 0)                      # A's delayed claim made at gen 0
        self.assertEqual(res['status'], 'CONTENDED')

    def test_offline_replay_no_intervening_write_applies(self):
        s, (A, B) = fresh('A', 'B')
        A.load(); A.claim(); A.send(A.make('hybrid', 10, 40.0))
        A.offline('reading', 50); A.offline('hybrid', 60, 240.0); A.offline('reading', 70)
        res = A.reconnect()
        self.assertEqual(res['status'], 'APPLIED')
        st = s.get()
        self.assertEqual(st['reading'], 70)
        self.assertEqual(st['audio']['phrase'], 60)      # D-3: last text-only op kept audio at 60

    def test_offline_replay_with_intervening_write_is_conflict(self):
        s, (A, B) = fresh('A', 'B')
        A.load(); A.claim(); A.send(A.make('reading', 10))
        A.offline('reading', 200)                        # stale offline progress (F11 class)
        B.load(); B.claim(); B.send(B.make('reading', 120))
        res = A.reconnect()
        self.assertEqual(res['status'], 'CONFLICT')
        st = s.get()
        self.assertEqual(st['reading'], 120)             # authoritative unchanged
        self.assertEqual(st['candidates']['A']['reading'], 200)   # preserved for reconciliation

    def test_offline_reconcile_retry_is_idempotent(self):
        s, (A,) = fresh('A')
        A.load(); A.claim()
        A.offline('reading', 5)
        r1 = A.reconnect()
        r2 = A.retry_reconcile()
        self.assertEqual((r1['status'], r2['status']), ('APPLIED', 'DUPLICATE'))
        self.assertEqual(s.get()['rev'], r1['rev'])

    def test_resolve_candidate_requires_fresh_view(self):
        s, (A, B) = fresh('A', 'B')
        A.load(); A.claim(); A.send(A.make('reading', 10))
        A.offline('reading', 200)
        B.load(); B.claim(); B.send(B.make('reading', 120))
        A.reconnect()
        rev = s.get()['rev']
        B.send(B.make('reading', 121))
        self.assertEqual(s.resolve('A', 'adopt', rev)['status'], 'STALE_VIEW')
        self.assertEqual(s.resolve('A', 'adopt', s.get()['rev'])['status'], 'RESOLVED')
        self.assertEqual(s.get()['reading'], 200)


class LegacyClients(unittest.TestCase):
    def test_legacy_only_record_keeps_todays_behaviour(self):
        s = Server()
        self.assertEqual(s.legacy_write('old-mobile', 40)['status'], 'APPLIED_LEGACY')
        self.assertEqual(s.get()['reading'], 40)

    def test_legacy_cannot_override_protocol2_progress(self):
        s, (A,) = fresh('A')
        A.load(); A.claim(); A.send(A.make('hybrid', 300, 1200.0))
        res = s.legacy_write('old-mobile', 12)
        self.assertEqual(res['status'], 'LEGACY_NOT_APPLIED')
        st = s.get()
        self.assertEqual((st['reading'], st['audio']['phrase']), (300, 300))
        self.assertEqual(st['candidates']['old-mobile']['reading'], 12)


def run_scenario(seed, offsets):
    """Seeded random schedule over 3 devices: claims, writes, delays, duplicates, offline periods,
    clock changes. Returns (final snapshot, outcome log). Clocks only feed device_time."""
    rnd = random.Random(seed)
    s = Server()
    cs = {n: Client(s, n, clock_offset=offsets[n]) for n in 'ABC'}
    for c in cs.values():
        c.load()
    inflight, log, offline = [], [], set()
    audio_before = None
    for step in range(400):
        n = rnd.choice('ABC')
        c = cs[n]
        act = rnd.random()
        if rnd.random() < 0.02:
            c.clock += rnd.choice([-86400.0, -3600.0, 3600.0])     # clock change mid-run
        if n in offline:
            if act < 0.7:
                c.offline(rnd.choice(['reading', 'hybrid']), rnd.randrange(1000), rnd.random() * 9e3, step)
            else:
                offline.discard(n)
                res = c.reconnect()
                log.append((step, n, 'reconcile', res['status']))
                c.offline_ops = []
                c.load()
            continue
        if act < 0.10:
            res = c.claim(force=rnd.random() < 0.5)
            if res['status'] == 'CONTENDED':
                c.load()
            log.append((step, n, 'claim', res['status']))
        elif act < 0.70 and c.gen:
            kind = rnd.choice(['reading', 'hybrid', 'audio'])
            w = c.make(kind, rnd.randrange(1000), rnd.random() * 9e3, step)
            inflight.append(w)
            if rnd.random() < 0.15:
                inflight.append(dict(w))                             # duplicate delivery
        elif act < 0.80:
            offline.add(n)
            c.offline_ops = []
        # deliver a random in-flight message (arbitrary delay and reordering)
        if inflight and rnd.random() < 0.8:
            w = inflight.pop(rnd.randrange(len(inflight)))
            before = s.get()
            res = cs[w['device']].send(w)
            after = s.get()
            log.append((step, w['device'], w['op_id'], res['status']))
            if res['status'] == 'APPLIED' and w['kind'] == 'reading':
                assert after['audio'] == before['audio'], 'text-only write changed audio'
            if res['status'] == 'APPLIED' and w['kind'] == 'hybrid':
                assert after['reading'] == after['audio']['phrase'], 'hybrid not atomic'
            if res['status'] == 'APPLIED' and w['kind'] == 'audio':
                assert after['reading'] == before['reading'], 'audio-only write changed reading'
    assert len(s.applied_ops) == len(set(s.applied_ops)), 'an op was applied twice'
    return s.get(), log


class Properties(unittest.TestCase):
    def test_invariants_over_seeded_schedules(self):
        for seed in range(200):
            run_scenario(seed, dict(A=0.0, B=0.0, C=0.0))

    def test_clock_independence(self):
        skews = [dict(A=0.0, B=0.0, C=0.0), dict(A=-300.0, B=300.0, C=0.0),
                 dict(A=86400.0, B=-86400.0, C=7.0), dict(A=-1e6, B=0.001, C=1e6)]
        for seed in range(100):
            ref = None
            for sk in skews:
                final, log = run_scenario(seed, sk)
                for c in final['candidates'].values():
                    c.pop('device_time', None)                      # display-only field
                if ref is None:
                    ref = (final, log)
                else:
                    self.assertEqual(ref, (final, log), f'seed {seed} depends on clocks {sk}')


if __name__ == '__main__':
    unittest.main(verbosity=2)
