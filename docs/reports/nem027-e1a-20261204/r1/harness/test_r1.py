#!/usr/bin/env python3
"""NEM-027 E-1A-R1 — adversarial and regression tests for PA-E1A-01 … PA-E1A-09 and the approved navigation decisions.
STRUCTURAL reference-model evidence only (fake engine, in-memory persistence); not real-browser or database proof."""
import json, math, os, random, sys, unittest
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import navigation_v2 as nav        # noqa: E402
import position_model_v3 as pm     # noqa: E402
import compatibility_v2 as cp      # noqa: E402
import seek_controller_v2 as sc    # noqa: E402

V = json.load(open(os.path.join(HERE, 'navigation_vectors_v2.json')))
U = 'user-1'


# ───────────── navigation (approved decisions) ─────────────
class Navigation(unittest.TestCase):
    def test_select(self):
        for v in V['select']:
            with self.subTest(v['why']):
                self.assertEqual(list(nav.select(V['fixtures'][v['f']], v['i'])), v['expect'])

    def test_step(self):
        for v in V['step']:
            with self.subTest(v['why']):
                self.assertEqual(list(nav.step(V['fixtures'][v['f']], v['cur'], v['dir'], v.get('mode', 'hybrid'))), v['expect'])

    def test_never_zero_for_unmatched_or_undefined(self):
        for f in V['fixtures'].values():
            for i, p in enumerate(f):
                t, r = nav.select(f, i)
                if nav.kind(p) == 'unmatched':
                    self.assertTrue(t is None or (t < i and f[t]['startTime'] > 0), (i, t, r))
                for d in (1, -1):
                    t2, r2 = nav.step(f, i, d)
                    self.assertTrue(t2 is None or nav.narrated(f[t2]))


# ───────────── persistence v3 ─────────────
def R(i, ps='P1'):
    return dict(phraseIndex=i, phraseSet=ps)


def A(i, s, ps='P1', b='B1'):
    return dict(phraseIndex=i, phraseSet=ps, seconds=float(s), bundle=b)


def rec():
    return pm.Record(U, 'book-1', 'P1', 200, {'B1': 900.0}, legacy_reading=dict(phraseIndex=40, phraseSet='P1'))


class PAE1A01(unittest.TestCase):
    """Superseded candidate ordering."""

    def setUp(self):
        self.r = rec(); r = self.r
        r.claim(U, 'd1', 'tabA', 0); r.claim(U, 'd2', 'phone', 1)          # d1/tabA superseded at gen 1

    def test_newer_candidate_not_replaced_by_delayed_older_write(self):
        r = self.r
        self.assertTrue(r.write(U, 'd1', 'tabA', 1, 'audio', {'audio': A(50, 300)}, {'audio': 5}, 'o5').endswith('CANDIDATE_CREATED'))
        self.assertTrue(r.write(U, 'd1', 'tabA', 1, 'audio', {'audio': A(30, 200)}, {'audio': 3}, 'o3').endswith('CANDIDATE_NOT_REPLACED_OLDER'))
        self.assertEqual(r.cands[('d1', 'audio')]['position']['phraseIndex'], 50)

    def test_duplicate_superseded_write(self):
        r = self.r
        r.write(U, 'd1', 'tabA', 1, 'reading', {'reading': R(10)}, {'reading': 2}, 'x')
        rev = r.cands[('d1', 'reading')]['rev']
        self.assertTrue(r.write(U, 'd1', 'tabA', 1, 'reading', {'reading': R(10)}, {'reading': 2}, 'x').endswith('NOT_REPLACED_OLDER'))
        self.assertEqual(r.cands[('d1', 'reading')]['rev'], rev)

    def test_reading_update_keeps_unresolved_audio_candidate(self):
        r = self.r
        r.write(U, 'd1', 'tabA', 1, 'audio', {'audio': A(60, 360)}, {'audio': 1}, 'a')
        self.assertEqual(r.claim(U, 'd1', 'tabA2', 2), 'CLAIMED')
        self.assertEqual(r.write(U, 'd1', 'tabA2', 3, 'reading', {'reading': R(70)}, {'reading': 1}, 'r'), 'APPLIED')
        self.assertIn(('d1', 'audio'), r.cands)                            # independent stream: not discarded

    def test_multiple_competing_sessions_same_device(self):
        r = self.r
        r.claim(U, 'd1', 'tabB', 2)                                        # gen 3, tabB owns
        r.claim(U, 'd1', 'tabC', 3)                                        # gen 4, tabC owns; tabB superseded
        r.write(U, 'd1', 'tabB', 3, 'audio', {'audio': A(80, 480)}, {'audio': 2}, 'b2')
        r.write(U, 'd1', 'tabA', 1, 'audio', {'audio': A(20, 100)}, {'audio': 9}, 'a9')   # older generation, delayed
        self.assertEqual(r.cands[('d1', 'audio')]['position']['phraseIndex'], 80)

    def test_intentional_backward_candidate_movement(self):
        r = self.r
        r.write(U, 'd1', 'tabA', 1, 'audio', {'audio': A(90, 540)}, {'audio': 1}, 'f')
        out = r.write(U, 'd1', 'tabA', 1, 'audio', {'audio': A(5, 20)}, {'audio': 2}, 'g')   # logically newer, earlier position
        self.assertTrue(out.endswith('CANDIDATE_REPLACED')); self.assertEqual(r.cands[('d1', 'audio')]['position']['phraseIndex'], 5)

    def test_replacement_during_reconciliation(self):
        r = self.r
        r.write(U, 'd1', 'tabA', 1, 'reading', {'reading': R(11)}, {'reading': 1}, 'a')
        c = r.cands[('d1', 'reading')]; view = (c['id'], c['rev'], r.total_rev())
        r.write(U, 'd1', 'tabA', 1, 'reading', {'reading': R(12)}, {'reading': 2}, 'b')
        self.assertEqual(r.resolve(U, 'd1', 'reading', 'adopt', *view), 'STALE_CANDIDATE')
        c = r.cands[('d1', 'reading')]
        self.assertEqual(r.resolve(U, 'd1', 'reading', 'adopt', c['id'], c['rev'], r.total_rev()), 'RESOLVED')
        self.assertEqual(r.pos['reading']['phraseIndex'], 12)


class PAE1A02(unittest.TestCase):
    """Offline reconciliation contract."""

    def req(self, **kw):
        base = dict(device='d1', instance='tabA', offline_session='s1', ordinal=1, base_gen=1, base={'audio': 0}, final={'audio': A(10, 50)})
        base.update(kw); return base

    def owned(self):
        r = rec(); r.claim(U, 'd1', 'tabA', 0); return r

    def test_apply_only_when_owned_and_unchanged(self):
        r = self.owned()
        self.assertEqual(r.reconcile(U, self.req()), ('DONE', {'audio': 'APPLIED'}))

    def test_conflict_when_ownership_or_revision_changed(self):
        r = self.owned(); r.claim(U, 'd2', 'p', 1)
        st, res = r.reconcile(U, self.req())
        self.assertTrue(res['audio'].startswith('CONFLICT')); self.assertIsNone(r.pos['audio'])
        r2 = self.owned(); r2.write(U, 'd1', 'tabA', 1, 'audio', {'audio': A(3, 9)}, {'audio': 1}, 'o')
        self.assertTrue(r2.reconcile(U, self.req())[1]['audio'].startswith('CONFLICT'))

    def test_rejections(self):
        cases = {
            'forged user': (dict(), 'user-2'),
            'future generation': (dict(base_gen=7), U),
            'malformed: extra field': (dict(final={'audio': dict(A(1, 2), extra=1)}), U),
            'malformed: bool index': (dict(final={'audio': dict(A(1, 2), phraseIndex=True)}), U),
            'malformed: NaN seconds': (dict(final={'audio': A(1, float('nan'))}), U),
            'negative seconds': (dict(final={'audio': A(1, -1)}), U),
            'seconds beyond qualified duration': (dict(final={'audio': A(1, 9999)}), U),
            'unknown bundle': (dict(final={'audio': A(1, 2, b='B9')}), U),
            'index out of range': (dict(final={'audio': A(999, 2)}), U),
            'empty session id': (dict(offline_session=''), U),
            'ordinal 0': (dict(ordinal=0), U),
            'float base revision': (dict(base={'audio': 0.0}), U),
            'streams mismatch': (dict(base={'reading': 0}), U),
        }
        for name, (kw, user) in cases.items():
            with self.subTest(name):
                r = self.owned(); st, _ = r.reconcile(user, self.req(**kw))
                self.assertTrue(st.startswith('REJECTED'), (name, st)); self.assertIsNone(r.pos['audio']); self.assertEqual(r.offline, {})

    def test_duplicate_and_changed_payload_retry(self):
        r = self.owned(); first = r.reconcile(U, self.req())
        self.assertEqual(r.reconcile(U, self.req()), ('DUPLICATE', first[1]))
        self.assertEqual(r.reconcile(U, self.req(final={'audio': A(11, 51)}))[0], 'REJECTED_PAYLOAD_MISMATCH')

    def test_conflicting_streams_independent(self):
        r = self.owned(); r.write(U, 'd1', 'tabA', 1, 'reading', {'reading': R(5)}, {'reading': 1}, 'x')
        st, res = r.reconcile(U, self.req(base={'reading': 0, 'audio': 0}, final={'reading': R(9), 'audio': A(9, 40)}))
        self.assertTrue(res['reading'].startswith('CONFLICT')); self.assertEqual(res['audio'], 'APPLIED')

    def test_phrase_set_mismatch_is_candidate_not_applied(self):
        r = self.owned(); st, res = r.reconcile(U, self.req(final={'audio': A(1, 2, ps='P0')}))
        self.assertTrue(res['audio'].startswith('PHRASE_SET_MISMATCH')); self.assertIsNone(r.pos['audio'])


class PAE1A03(unittest.TestCase):
    """Generation and sequence validation."""

    def test_invalid_integers(self):
        r = rec(); r.claim(U, 'd1', 't', 0)
        for bad in (True, -1, 1.5, '2', 2 ** 53, None, float('inf')):
            with self.subTest(seq=bad):
                self.assertEqual(r.write(U, 'd1', 't', 1, 'reading', {'reading': R(1)}, {'reading': bad}, 'o'), 'INVALID')
            with self.subTest(gen=bad):
                self.assertEqual(r.write(U, 'd1', 't', bad, 'reading', {'reading': R(1)}, {'reading': 1}, 'o'), 'INVALID')
        self.assertEqual(r.write(U, 'd1', 't', 1, 'reading', {'reading': R(1)}, {'reading': 0}, 'o'), 'INVALID')   # seq >= 1

    def test_exact_generation_and_forged_future(self):
        r = rec(); r.claim(U, 'd1', 't', 0)
        self.assertEqual(r.write(U, 'd1', 't', 2, 'reading', {'reading': R(1)}, {'reading': 1}, 'o'), 'REJECTED')
        self.assertTrue(r.write(U, 'd1', 't', 0, 'reading', {'reading': R(1)}, {'reading': 1}, 'o').startswith('SESSION_SUPERSEDED'))
        self.assertEqual(r.claim(U, 'd1', 't', 5), 'REJECTED')

    def test_exhaustion_restart_renewal(self):
        r = rec(); r.claim(U, 'd1', 't', 0)
        self.assertEqual(r.write(U, 'd1', 't', 1, 'audio', {'audio': A(1, 1)}, {'audio': pm.INT_MAX}, 'last'), 'APPLIED')
        self.assertEqual(r.write(U, 'd1', 't', 1, 'audio', {'audio': A(2, 2)}, {'audio': pm.INT_MAX}, 'again'), 'CLAIM_REQUIRED')
        self.assertEqual(r.write(U, 'd1', 't', 1, 'reading', {'reading': R(3)}, {'reading': 1}, 'r'), 'APPLIED')    # other stream fine
        self.assertEqual(r.claim(U, 'd1', 't-restarted', 1), 'CLAIMED')                                            # restart = new instance
        self.assertEqual(r.write(U, 'd1', 't-restarted', 2, 'audio', {'audio': A(4, 4)}, {'audio': 1}, 'n'), 'APPLIED')


class PAE1A04(unittest.TestCase):
    """Durable candidate identity (ABA)."""

    def test_aba(self):
        r = rec(); r.claim(U, 'd1', 'old', 0); r.claim(U, 'd2', 'p', 1)
        r.write(U, 'd1', 'old', 1, 'reading', {'reading': R(10)}, {'reading': 1}, 'a')       # candidate A
        a = r.cands[('d1', 'reading')]; view = (a['id'], a['rev'], r.total_rev())
        self.assertEqual(r.resolve(U, 'd1', 'reading', 'dismiss', *view), 'RESOLVED')        # A removed
        r.write(U, 'd1', 'old', 1, 'reading', {'reading': R(20)}, {'reading': 2}, 'b')       # candidate B (same device)
        b = r.cands[('d1', 'reading')]
        self.assertNotEqual(b['id'], a['id']); self.assertEqual(b['rev'], 1)
        self.assertEqual(r.resolve(U, 'd1', 'reading', 'adopt', *view), 'CANDIDATE_GONE')     # delayed resolution for A
        self.assertEqual(r.cands[('d1', 'reading')]['position']['phraseIndex'], 20)          # B unaffected

    def test_invalid_choice_is_not_dismissal(self):
        r = rec(); r.claim(U, 'd1', 'o', 0); r.claim(U, 'd2', 'p', 1)
        r.write(U, 'd1', 'o', 1, 'reading', {'reading': R(1)}, {'reading': 1}, 'a'); c = r.cands[('d1', 'reading')]
        for bad in ('Adopt', '', None, 'delete'):
            self.assertEqual(r.resolve(U, 'd1', 'reading', bad, c['id'], c['rev'], r.total_rev()), 'INVALID')
        self.assertIn(('d1', 'reading'), r.cands)

    def test_legacy_and_offline_candidates_get_fresh_ids(self):
        r = rec(); r.claim(U, 'd1', 't', 0)
        r.legacy_write(U, 7); r.claim(U, 'd2', 'p', 1)
        r.reconcile(U, dict(device='d1', instance='t', offline_session='s', ordinal=1, base_gen=1, base={'reading': 0}, final={'reading': R(4)}))
        ids = [c['id'] for c in r.cands.values()]
        self.assertEqual(len(ids), len(set(ids)))


class PersistenceRandomized(unittest.TestCase):
    """Random interleavings: ownership changes, independent streams, delays, retries, candidate replacement, offline."""

    def test_random_interleavings(self):
        for seed in range(150):
            rng = random.Random(seed); r = rec(); devs = ['d1', 'd2', 'd3']
            known = {d: 0 for d in devs}; inst = {d: f'{d}-i0' for d in devs}; seq = {d: {'reading': 0, 'audio': 0} for d in devs}
            history = []; seen_ids = set()
            for k in range(80):
                d = rng.choice(devs); act = rng.random()
                if act < 0.15:
                    if rng.random() < 0.2:
                        inst[d] = f'{d}-i{k}'
                    out = r.claim(U, d, inst[d], known[d] if rng.random() < 0.7 else r.gen)
                    known[d] = r.gen
                    if out == 'CLAIMED':
                        seq[d] = {'reading': 0, 'audio': 0}
                    continue
                if act < 0.25:
                    st = rng.choice(['reading', 'audio']); p = R(rng.randrange(200)) if st == 'reading' else A(rng.randrange(200), rng.uniform(0, 900))
                    r.reconcile(U, dict(device=d, instance=inst[d], offline_session=f's{seed}-{k % 7}', ordinal=1 + k, base_gen=min(known[d], r.gen),
                                        base={st: rng.randrange(0, 5)}, final={st: p}))
                    continue
                kind = rng.choice(['reading', 'audio', 'hybrid']); i = rng.randrange(200)
                pos = {'reading': R(i)} if kind == 'reading' else {'audio': A(i, i * 4.0)} if kind == 'audio' else {'reading': R(i), 'audio': A(i, i * 4.0)}
                s = {}
                for st in pos:
                    seq[d][st] += 1; s[st] = max(1, seq[d][st] - (rng.randrange(3) if rng.random() < 0.3 else 0))
                before = {st: (dict(v) if v else None) for st, v in r.pos.items()}
                before_cands = {key: (c['id'], c['key']) for key, c in r.cands.items()}
                owner_before, gen_before = r.owner, r.gen
                out = r.write(U, d, inst[d], known[d], kind, pos, s, f'{d}-{seed}-{k}')
                if (d, inst[d]) != owner_before or known[d] != gen_before:
                    self.assertEqual(r.pos, before, 'non-owner write applied')
                if kind == 'reading':
                    self.assertEqual(r.pos['audio'], before['audio'])
                if kind == 'audio':
                    self.assertEqual(r.pos['reading'], before['reading'])
                for key, c in r.cands.items():
                    if key in before_cands and before_cands[key][0] == c['id'] and c['key'] is not None and before_cands[key][1] is not None:
                        self.assertGreaterEqual(c['key'], before_cands[key][1], 'candidate replaced by an older event')
                history.append(out)
            for c in r.cands.values():
                self.assertNotIn(c['id'], seen_ids - {c['id']})
            r.invariants()


# ───────────── compatibility v2 ─────────────
class PAE1A05(unittest.TestCase):
    O = dict(id='O', asset='a0', timeline='T0', phrase_set='P')
    K0 = dict(id='K0', asset='a1', timeline='T0', phrase_set='P')
    K1 = dict(id='K1', asset='a0', timeline='T0', phrase_set='P')
    K2 = dict(id='K2', asset='a2', timeline='T2', phrase_set='P')

    def test_ttl_drain_is_unsafe_for_long_lived_sessions(self):
        self.assertGreater(cp.simulate(self.O, self.K2, 'ttl_drain')['incoherent'], 0)

    def test_safe_strategies(self):
        for seed in range(4):
            self.assertEqual(cp.simulate(self.O, self.K2, 'withhold', seed=seed)['incoherent'], 0)
            self.assertEqual(cp.simulate(self.O, self.K2, 'enforce', seed=seed)['incoherent'], 0)
            self.assertEqual(cp.simulate(self.O, self.K0, 'atomic', seed=seed)['incoherent'], 0)
            self.assertEqual(cp.simulate(self.O, self.K1, 'atomic', seed=seed)['incoherent'], 0)

    def test_naive_atomic_k2_unsafe(self):
        self.assertGreater(cp.simulate(self.O, self.K2, 'atomic')['incoherent'], 0)

    def test_retirement_never_by_ttl(self):
        self.assertEqual(cp.retirement_ok('a0', {'a0'}, True, 'K2', False, set(), set(), False)[1], 'referenced_by_legacy_serving')
        self.assertEqual(cp.retirement_ok('a0', set(), True, 'K2', False, set(), set(), False)[1], 'long_lived_legacy_sessions_not_enforceable')
        self.assertEqual(cp.retirement_ok('a0', set(), True, 'K2', True, set(), set(), False), (True, 'retirable'))
        self.assertEqual(cp.retirement_ok('a0', set(), True, 'K0', False, set(), set(), False), (True, 'retirable'))
        self.assertEqual(cp.retirement_ok('a0', set(), True, 'K0', False, {'a0'}, set(), False)[1], 'referenced_by_protocol2_bundle')
        self.assertEqual(cp.retirement_ok('a0', set(), True, 'K0', False, set(), {'a0'}, False)[1], 'referenced_by_stored_position')
        self.assertEqual(cp.retirement_ok('a0', set(), True, 'K0', False, set(), set(), True)[1], 'rollback_window')


# ───────────── seek controller v2 ─────────────
ENV = dict(engine='chromium', version=147, header_class='lame-gapless', sample_rate=22050)


def mk(faults=(), reviewed=(), latency=0.05, bundle=None):
    clk = sc.Clock(); reg = sc.ModelRegistry(reviewed)
    c = sc.SeekControllerV2(clk, reg, ENV, faults=faults, latency=latency)
    c.load('a.mp3', bundle or dict(id='B1', timeline='T1', phrases=[])); go(clk, c, 0.1)
    return clk, c


def go(clk, c, dt):
    sc.run(clk, c.elements, c, dt)


class PAE1A06(unittest.TestCase):
    """Realistic source-event semantics."""

    def test_stale_event_after_source_replacement_dropped(self):
        clk, c = mk(latency=0.4); c.request(100.0); go(clk, c, 0.05)
        old = c.el; c.load('b.mp3', dict(id='B2', timeline='T2', phrases=[])); go(clk, c, 1.0)
        self.assertGreaterEqual(c.dropped.get('foreign_or_replaced_element', 0), 1); self.assertIsNone(c.confirmed)
        self.assertEqual(c.el.currentSrc, 'b.mp3'); self.assertEqual(old.currentSrc, 'a.mp3')

    def test_in_place_swap_currentSrc_is_new_and_nothing_confirms(self):
        clk, c = mk(latency=0.3); c.request(50.0); go(clk, c, 0.05); c.swap_in_place('b.mp3')
        self.assertEqual(c.el.currentSrc, 'b.mp3')
        go(clk, c, 1.0)
        self.assertEqual(c.state, 'UNATTRIBUTABLE'); self.assertIsNone(c.confirmed); self.assertEqual(c.persisted, [])

    def test_earlier_completion_during_newer_seek(self):
        clk, c = mk(faults={'stale_seeked'}, latency=0.4); c.request(100.0); go(clk, c, 0.05); c.request(200.0); go(clk, c, 0.2)
        self.assertGreaterEqual(c.dropped.get('newer_seek_in_flight', 0), 1); self.assertIsNone(c.confirmed)
        go(clk, c, 1.0); self.assertAlmostEqual(c.confirmed['canonical'], 200.0)

    def test_nearby_targets_marked_ambiguous_not_attributed(self):
        clk, c = mk(latency=0.3); c.request(100.0); go(clk, c, 0.05); c.request(100.05); go(clk, c, 1.0)
        self.assertEqual(c.confirmed['provenance'], 'ambiguous'); self.assertEqual(c.log[-1][3], 'ambiguous')

    def test_event_after_listener_replacement(self):
        clk, c = mk(); old = c.el; c.load('b.mp3', dict(id='B2', timeline='T2', phrases=[])); go(clk, c, 0.1)
        old.set_current_time(10.0); go(clk, c, 0.3)
        self.assertGreaterEqual(c.dropped.get('foreign_or_replaced_element', 0), 2)

    def test_metadata_of_new_source_only(self):
        clk, c = mk(); c.load('b.mp3', dict(id='B2', timeline='T2', phrases=[]), restore=None); go(clk, c, 0.1)
        self.assertEqual(c.state, 'READY')


class PAE1A07(unittest.TestCase):
    """Mandatory bundle translation."""

    def setUp(self):
        self.clk, self.c = mk(reviewed={'ev-k0', 'ev-map'}); self.c.request(120.0); go(self.clk, self.c, 0.3)

    def reload(self, bundle, restore):
        self.c.load('n.mp3', bundle, restore=restore); go(self.clk, self.c, 0.5); return self.c

    def test_no_relation_requires_reconciliation(self):
        c = self.reload(dict(id='B2', timeline='T2', phrases=[]), dict(relation=None, canonical=120.0, phrase=7))
        self.assertEqual(c.state, 'RECONCILIATION_REQUIRED'); self.assertIsNone(c.pending); self.assertIsNone(c.confirmed)
        self.assertEqual(c.historical_reference['canonical'], 120.0)

    def test_same_numeric_time_on_different_timeline(self):
        c = self.reload(dict(id='B2', timeline='T2', phrases=[]), dict(relation='qualified_same_timeline', evidence_sha256='ev-k0', from_timeline='T1', canonical=120.0))
        self.assertEqual(c.state, 'RECONCILIATION_REQUIRED')

    def test_unreviewed_evidence_rejected(self):
        c = self.reload(dict(id='B2', timeline='T1', phrases=[]), dict(relation='qualified_same_timeline', evidence_sha256='nope', from_timeline='T1', canonical=120.0))
        self.assertEqual(c.state, 'RECONCILIATION_REQUIRED')

    def test_qualified_same_timeline_restores(self):
        c = self.reload(dict(id='B2', timeline='T1', phrases=[]), dict(relation='qualified_same_timeline', evidence_sha256='ev-k0', from_timeline='T1', canonical=120.0))
        go(self.clk, c, 0.5); self.assertAlmostEqual(c.confirmed['canonical'], 120.0)

    def test_mapping_and_invalid_mapping(self):
        ph = [dict(startTime=0, endTime=0), dict(startTime=33.0, endTime=40.0)]
        c = self.reload(dict(id='B3', timeline='T3', phrases=ph), dict(relation='qualified_mapping', evidence_sha256='ev-map', phrase=7, mapping={7: 1}))
        go(self.clk, c, 0.5); self.assertAlmostEqual(c.confirmed['canonical'], 33.0)
        c = self.reload(dict(id='B4', timeline='T4', phrases=ph), dict(relation='qualified_mapping', evidence_sha256='ev-map', phrase=7, mapping={7: 9}))
        self.assertEqual(c.state, 'RECONCILIATION_REQUIRED')
        c = self.reload(dict(id='B5', timeline='T1', phrases=ph), dict(relation='same', from_bundle='B5', canonical=float('nan')))
        self.assertEqual(c.state, 'RECONCILIATION_REQUIRED')

    def test_mismatched_phrase_identity_without_mapping(self):
        c = self.reload(dict(id='B6', timeline='T6', phrases=[]), dict(relation='qualified_mapping', evidence_sha256='ev-map', phrase=7, mapping=None))
        self.assertEqual(c.state, 'RECONCILIATION_REQUIRED')


class PAE1A08(unittest.TestCase):
    """Source lifecycle invalidation."""

    def test_fresh_load(self):
        clk, c = mk(); self.assertEqual(c.state, 'READY'); self.assertIsNone(c.highlight_position()); self.assertEqual(c.persisted, [])

    def test_incompatible_replacement_invalidates(self):
        clk, c = mk(); c.request(60.0); go(clk, c, 0.4); c.play(); go(clk, c, 1.0)
        self.assertTrue(c.highlight_ok and c.persist_ok)
        c.load('x.mp3', dict(id='B9', timeline='T9', phrases=[]), restore=dict(relation=None, canonical=61.0)); go(clk, c, 0.5)
        self.assertFalse(c.highlight_ok); self.assertFalse(c.persist_ok); self.assertIsNone(c.estimate)
        self.assertIsNotNone(c.historical_reference); self.assertEqual(c.state, 'RECONCILIATION_REQUIRED')

    def test_no_restore_before_readiness(self):
        clk, c = mk(); c.request(60.0); go(clk, c, 0.4)
        c.load('a2.mp3', dict(id='B1', timeline='T1', phrases=[]), restore=dict(relation='same', from_bundle='B1', canonical=60.0))
        self.assertEqual(c.request(10.0), None); self.assertEqual(c.state, 'LOADING')
        go(clk, c, 0.5); self.assertAlmostEqual(c.confirmed['canonical'], 60.0)

    def test_stale_timeupdate_after_replacement(self):
        clk, c = mk(); c.request(30.0); go(clk, c, 0.4); c.play(); old = c.el
        c.load('b.mp3', dict(id='B2', timeline='T2', phrases=[])); old.paused = False; go(clk, c, 1.0)
        self.assertIsNone(c.estimate); self.assertGreaterEqual(c.dropped.get('foreign_or_replaced_element', 0), 1)

    def test_pending_seek_replaced_by_source_change(self):
        clk, c = mk(latency=0.5); c.request(300.0); go(clk, c, 0.1); c.load('b.mp3', dict(id='B2', timeline='T2', phrases=[])); go(clk, c, 1.0)
        self.assertIsNone(c.pending); self.assertIsNone(c.confirmed)

    def test_failed_recovery(self):
        clk, c = mk(); c.request(10.0); go(clk, c, 0.4)
        for _ in range(4):
            c.el.fail(); go(clk, c, 0.1)
        self.assertEqual(c.state, 'PLAYBACK_FAILED'); self.assertIsNone(c.highlight_position())


class PAE1A09(unittest.TestCase):
    """Qualification enforcement."""

    def model(self, **kw):
        m = dict(id='m1', kind='command', engine='chromium', version_range=(140, 150), header_class='lame-gapless', sample_rate=22050,
                 contexts={'post-seek'}, rates={1.0}, evidence_sha256='ev-1', max_correction_s=0.2, fn=lambda x, ctx: x + 0.05)
        m.update(kw); return m

    def test_unreviewed_model_never_applies(self):
        reg = sc.ModelRegistry(set()); reg.add(self.model(qualified=True))
        self.assertEqual(reg.apply('command', 10.0, ENV, 'post-seek', 1.0, 600), (10.0, 'unqualified'))

    def test_reviewed_model_applies_only_when_everything_matches(self):
        reg = sc.ModelRegistry({'ev-1'}); reg.add(self.model())
        self.assertEqual(reg.apply('command', 10.0, ENV, 'post-seek', 1.0, 600), (10.05, 'qualified:m1'))
        for env, ctx, rate in ((dict(ENV, version=151), 'post-seek', 1.0), (dict(ENV, engine='firefox'), 'post-seek', 1.0),
                               (dict(ENV, sample_rate=8000), 'post-seek', 1.0), (dict(ENV, header_class='honest'), 'post-seek', 1.0),
                               (ENV, 'continuous', 1.0), (ENV, 'post-seek', 2.0)):
            self.assertEqual(reg.apply('command', 10.0, env, ctx, rate, 600)[1], 'unqualified')

    def test_invalid_outputs_rejected(self):
        for fn in (lambda x, c: float('nan'), lambda x, c: x + 5.0, lambda x, c: -1.0, lambda x, c: float('inf')):
            reg = sc.ModelRegistry({'ev-1'}); reg.add(self.model(fn=fn))
            self.assertEqual(reg.apply('command', 10.0, ENV, 'post-seek', 1.0, 600), (10.0, 'unqualified(rejected_output)'))

    def test_confirmation_separate_from_accuracy(self):
        clk, c = mk(); c.request(42.0); go(clk, c, 0.4)
        self.assertEqual(c.state, 'CONFIRMED'); self.assertEqual(c.accuracy, 'unqualified'); self.assertAlmostEqual(c.confirmed['canonical'], 42.0)


class Consistency(unittest.TestCase):
    """Confirmed-only persistence, buffering, sync unavailable, rates, EOF, timeout, backward movement."""

    def test_confirmed_only_persistence_and_pending(self):
        clk, c = mk(latency=0.5); c.request(100.0); go(clk, c, 0.2)
        self.assertEqual(c.persisted, []); go(clk, c, 1.0); self.assertEqual(c.persisted[-1]['seconds'], 100.0)

    def test_sync_unavailable_persists_audio_only(self):
        clk, c = mk(bundle=dict(id='B1', timeline='T1', phrases=[], map_compatible=False)); c.request(70.0); go(clk, c, 0.4)
        self.assertIsNone(c.highlight_position()); self.assertTrue(all(p['phrase_eligible'] is False for p in c.persisted))

    def test_rates(self):
        for r in sc.RATES:
            clk, c = mk(); c.set_rate(r); c.request(120.0); go(clk, c, 0.4)
            self.assertAlmostEqual(c.confirmed['canonical'], 120.0)
        with self.assertRaises(ValueError):
            mk()[1].set_rate(3.0)

    def test_near_eof_and_backward(self):
        clk, c = mk(); c.request(9999.0); go(clk, c, 0.4); self.assertAlmostEqual(c.confirmed['canonical'], 600.0)
        c.request(5.0); go(clk, c, 0.4); self.assertAlmostEqual(c.confirmed['canonical'], 5.0)

    def test_stall_timeout_reissue_then_unconfirmed(self):
        clk, c = mk(); c.request(50.0); go(clk, c, 0.4); c.el.stalled = True; c.request(300.0); go(clk, c, 25.0)
        self.assertEqual(c.state, 'SEEK_UNCONFIRMED'); self.assertAlmostEqual(c.highlight_position(), 50.0)
        self.assertTrue(all(p['seconds'] != 300.0 for p in c.persisted)); self.assertIn(('reissue', 2), c.log)


class ControllerRandomized(unittest.TestCase):
    """Random interleavings: requests, stale/duplicate events, source replacement, in-place swaps, errors."""

    def test_random(self):
        for seed in range(60):
            rng = random.Random(seed)
            clk, c = mk(faults=rng.choice([(), ('stale_seeked',), ('dup',), ('stale_seeked', 'dup')]), latency=rng.choice([0.05, 0.2, 0.4]))
            for k in range(25):
                a = rng.random()
                if a < 0.55:
                    rg = c.request(rng.uniform(0, 600))
                elif a < 0.65:
                    c.load(f'u{k}.mp3', dict(id=rng.choice(['B1', 'B2']), timeline='T1', phrases=[]),
                           restore=rng.choice([None, dict(relation='same', from_bundle='B1', canonical=rng.uniform(0, 600))]))
                elif a < 0.70:
                    c.swap_in_place(f'w{k}.mp3'); c.load(f'fresh{k}.mp3', dict(id='B1', timeline='T1', phrases=[]))
                elif a < 0.80:
                    c.play()
                elif a < 0.85:
                    c.el.fail()
                n_before = len(c.persisted)
                go(clk, c, rng.choice([0.03, 0.1, 0.5]))
                if c.pending is not None:
                    self.assertEqual(len(c.persisted), n_before, 'persisted while a seek is pending')
                if c.state in ('LOADING', 'RECONCILIATION_REQUIRED', 'UNATTRIBUTABLE', 'PLAYBACK_FAILED'):
                    self.assertIsNone(c.highlight_position())
                if c.confirmed is not None and c.state == 'CONFIRMED':
                    self.assertTrue(math.isfinite(c.confirmed['canonical']))
            confirmed_reqs = [x[1] for x in c.log if x[0] == 'confirmed']
            self.assertEqual(confirmed_reqs, sorted(confirmed_reqs), 'an older request confirmed after a newer one')


if __name__ == '__main__':
    unittest.main(verbosity=2)
