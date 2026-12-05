#!/usr/bin/env python3
"""NEM-027 E-1A — independently specified tests for the corrected architecture (reference models).
FAKE-ENGINE STRUCTURAL tests only; none of them qualifies decoded-content seek accuracy (that is laboratory work:
C/D-4/C/D-5 instrumentation)."""
import json, os, sys, unittest
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import navigation as nav            # noqa: E402
import seek_controller as sc        # noqa: E402
import position_model_v2 as pm      # noqa: E402
import compatibility as cp          # noqa: E402

V = json.load(open(os.path.join(HERE, 'navigation_vectors.json')))


class Navigation(unittest.TestCase):
    """Unmatched selection, consecutive unmatched, chapter boundaries, two-narrated-phrase navigation (vectors)."""

    def test_select_vectors(self):
        for v in V['select']:
            with self.subTest(v['why']):
                self.assertEqual(list(nav.select(V['fixtures'][v['f']], v['i'])), v['expect'])

    def test_step_vectors(self):
        for v in V['step']:
            with self.subTest(v['why']):
                self.assertEqual(list(nav.step(V['fixtures'][v['f']], v['cur'], v['dir'])), v['expect'])

    def test_never_seeks_to_zero_for_unmatched(self):
        for f in V['fixtures'].values():
            for i, p in enumerate(f):
                if nav.kind(p) == 'unmatched':
                    t, rule = nav.select(f, i)
                    self.assertTrue(t is None or (nav.seek_target(f, t) > 0 and t < i), (i, t, rule))

    def test_phrase_identities_untouched(self):
        f = V['fixtures']['N1']; before = json.dumps(f, sort_keys=True)
        for i in range(len(f)):
            nav.select(f, i)
            if nav.narrated(f[i]):
                nav.step(f, i, 1); nav.step(f, i, -1)
        self.assertEqual(json.dumps(f, sort_keys=True), before)


def run(m, c, dt):
    m.advance(dt, c)


class SeekCorrelation(unittest.TestCase):
    """PA-CD-29: real stale-event correlation; rapid seeks; stale and duplicated events; source replacement."""

    def setup(self, **kw):
        m = sc.FakeMedia(**kw); c = sc.SeekController(m); c.load('a.mp3', dict(id='B1', phrase_set='P1')); run(m, c, 0.1)
        return m, c

    def test_simple_confirm(self):
        m, c = self.setup(); c.request(100.0); run(m, c, 0.2)
        self.assertEqual(c.state, 'CONFIRMED'); self.assertAlmostEqual(c.confirmed['canonical'], 100.0)

    def test_rapid_consecutive_seeks_latest_wins(self):
        m, c = self.setup(latency=0.3)
        c.request(100.0); run(m, c, 0.05); c.request(200.0); run(m, c, 0.05); c.request(300.0); run(m, c, 1.0)
        self.assertEqual(c.state, 'CONFIRMED'); self.assertAlmostEqual(c.confirmed['canonical'], 300.0)
        self.assertEqual([x for x in c.log if x[0] == 'confirmed'], [('confirmed', 3, 300.0)])

    def test_late_stale_seeked_from_aborted_request_is_dropped(self):
        m, c = self.setup(latency=0.4, faults={'stale_seeked'}, stale_delay=0.02)
        c.request(100.0); run(m, c, 0.05); c.request(200.0)          # the aborted seek's late 'seeked' arrives mid-flight
        run(m, c, 0.2)
        self.assertEqual(c.state, 'SEEK_PENDING'); self.assertIsNone(c.confirmed)
        self.assertGreaterEqual(c.dropped.get('newer_seek_in_flight', 0), 1)
        run(m, c, 1.0)
        self.assertAlmostEqual(c.confirmed['canonical'], 200.0)

    def test_stale_seeked_after_latest_confirmed_never_overwrites(self):
        m, c = self.setup(latency=0.05, faults={'stale_seeked'}, stale_delay=0.3)
        c.request(100.0); run(m, c, 0.01); c.request(250.0); run(m, c, 1.0)
        self.assertAlmostEqual(c.confirmed['canonical'], 250.0)
        self.assertEqual([x[1] for x in c.log if x[0] == 'confirmed'], [2])
        self.assertTrue(all(p['seconds'] != 100.0 for p in c.persisted))

    def test_duplicated_events(self):
        m, c = self.setup(faults={'dup'}); c.request(50.0); run(m, c, 0.5)
        self.assertEqual(len([x for x in c.log if x[0] == 'confirmed']), 1)
        self.assertGreaterEqual(c.dropped.get('seeked_without_pending', 0), 1)

    def test_source_replacement_invalidates_pending_and_old_events(self):
        m, c = self.setup(latency=0.5); c.request(100.0); run(m, c, 0.1)
        c.load('b.mp3', dict(id='B2', phrase_set='P1')); run(m, c, 1.0)
        self.assertIsNone(c.confirmed); self.assertGreaterEqual(c.dropped.get('superseded_by_source_change', 0), 1)

    def test_landing_mismatch_is_not_confirmed(self):
        m, c = self.setup(landing=lambda t: t - 0.5)                  # engine lands 0.5 s early (> EPS)
        c.request(100.0); run(m, c, 0.5)
        self.assertNotEqual(c.state, 'CONFIRMED'); self.assertGreaterEqual(c.dropped.get('landing_mismatch', 0), 1)

    def test_pending_freezes_highlight_and_persistence(self):
        m, c = self.setup(latency=0.5); c.request(100.0); run(m, c, 0.6); c.play(); run(m, c, 1.0)
        n = len(c.persisted); hl = c.highlight_position()
        c.request(400.0); run(m, c, 0.2)
        self.assertEqual(c.state, 'SEEK_PENDING'); self.assertEqual(len(c.persisted), n)
        self.assertLess(c.highlight_position(), 150.0); self.assertGreaterEqual(c.highlight_position(), hl - 1e-6)


class CommandObservation(unittest.TestCase):
    """PA-CD-30: separate command and observation mappings; no inverse assumption; effective content is lab-only."""

    def test_non_inverse_mappings_are_applied_independently(self):
        cmap = sc.Mapping(lambda x, ctx: x + 0.05, qualified=True, name='cmd+50ms')
        omap = sc.Mapping(lambda x, ctx: x - (0.024 if ctx == 'post-seek' else 0.0), qualified=True, name='obs')
        m = sc.FakeMedia(); c = sc.SeekController(m, cmap, omap); c.load('a', dict(id='B', phrase_set='P')); run(m, c, 0.1)
        c.request(100.0); run(m, c, 0.2)
        self.assertAlmostEqual(m.currentTime, 100.05)                 # command mapping
        self.assertAlmostEqual(c.confirmed['canonical'], 100.026)     # observation mapping, not cmap^-1
        c.play(); run(m, c, 1.0)
        c.on_event(sc.Ev(m.now, 'timeupdate', m.src))                 # observe at a known element clock
        self.assertAlmostEqual(c.estimate, m.currentTime, places=6)   # continuous context: no post-seek correction

    def test_no_runtime_effective_content_field(self):
        m = sc.FakeMedia(); c = sc.SeekController(m)
        self.assertFalse(any('effective' in k for k in vars(c)))

    def test_unqualified_default_is_identity(self):
        self.assertFalse(sc.Mapping().qualified); self.assertEqual(sc.Mapping()(12.5, 'post-seek'), 12.5)


class RatesEofNetwork(unittest.TestCase):
    """Playback-rate changes, near-EOF seeks, network interruption."""

    def test_rate_invariance(self):
        for r in (0.75, 1.0, 1.25, 1.5, 2.0):
            with self.subTest(rate=r):
                m = sc.FakeMedia(); c = sc.SeekController(m); c.load('a', dict(id='B', phrase_set='P')); run(m, c, 0.1)
                c.set_rate(r); c.request(120.0); run(m, c, 0.2)
                self.assertAlmostEqual(c.confirmed['canonical'], 120.0)
                c.play(); run(m, c, 2.0)
                self.assertAlmostEqual(c.estimate - 120.0, 2.0 * r - 0.0, delta=0.06 * r + 0.06)

    def test_unsupported_rate_rejected(self):
        c = sc.SeekController(sc.FakeMedia())
        with self.assertRaises(AssertionError):
            c.set_rate(3.0)

    def test_near_eof_seek_confirms_without_restart_loop(self):
        m = sc.FakeMedia(duration=100.0); c = sc.SeekController(m); c.load('a', dict(id='B', phrase_set='P')); run(m, c, 0.1)
        c.request(150.0); run(m, c, 0.2)                              # beyond the end -> clamped
        self.assertAlmostEqual(c.confirmed['canonical'], 100.0)
        c.play(); run(m, c, 1.0)
        self.assertEqual(len([x for x in c.log if x[0] == 'confirmed']), 1)

    def test_stall_extends_timeout_then_unconfirmed_keeps_last_confirmed(self):
        m = sc.FakeMedia(); c = sc.SeekController(m); c.load('a', dict(id='B', phrase_set='P')); run(m, c, 0.1)
        c.request(50.0); run(m, c, 0.2); m.stalled = True; c.request(300.0)
        run(m, c, 5.0)
        self.assertEqual(c.state, 'SEEK_PENDING')                     # buffering -> longer bound
        run(m, c, 20.0)
        self.assertEqual(c.state, 'SEEK_UNCONFIRMED'); self.assertAlmostEqual(c.highlight_position(), 50.0)
        self.assertTrue(all(p['seconds'] != 300.0 for p in c.persisted))
        self.assertIn(('reissue', 2), c.log)


class Recovery(unittest.TestCase):
    """PA-CD-33: recovery position per interruption state; races with stale events and source refresh."""

    def mk(self):
        m = sc.FakeMedia(); c = sc.SeekController(m); c.load('a.mp3', dict(id='B1', phrase_set='P1')); run(m, c, 0.1); return m, c

    def test_interrupt_during_active_seek_recovers_pending_target(self):
        m, c = self.mk(); m.latency = 1.0; c.request(200.0); run(m, c, 0.2)
        self.assertEqual(c.recover('error'), 200.0); m.latency = 0.05; run(m, c, 0.3)
        self.assertAlmostEqual(c.confirmed['canonical'], 200.0)

    def test_interrupt_during_playback_never_replays_old_seek(self):
        m, c = self.mk(); c.request(100.0); run(m, c, 0.2); c.play(); run(m, c, 30.0)
        t = c.recover('error'); run(m, c, 0.3)
        self.assertGreater(t, 125.0); self.assertGreater(c.confirmed['canonical'], 125.0)

    def test_interrupt_while_paused(self):
        m, c = self.mk(); c.request(80.0); run(m, c, 0.2); c.play(); run(m, c, 5.0); c.pause(); run(m, c, 3.0)
        t = c.recover('error'); self.assertAlmostEqual(t, c.estimate, places=6); self.assertEqual(c.mode, 'PAUSED')

    def test_bundle_change_translation_or_incompatible(self):
        m, c = self.mk(); c.request(60.0); run(m, c, 0.2)
        t = c.recover('bundle_change', 'b.mp3', dict(id='B2', phrase_set='P1'), translate=lambda x: x)      # K0: same timeline
        run(m, c, 0.3); self.assertAlmostEqual(c.confirmed['canonical'], 60.0); self.assertEqual(c.bundle['id'], 'B2')
        m2, c2 = self.mk(); c2.request(60.0); run(m2, c2, 0.2)
        self.assertIsNone(c2.recover('bundle_change', 'c.mp3', dict(id='B3', phrase_set='P2'), translate=lambda x: None))
        self.assertEqual(c2.state, 'RESUME_INCOMPATIBLE')

    def test_stale_events_from_previous_source_after_reload(self):
        m, c = self.mk(); m.faults.add('stale_seeked'); m.latency = 0.3; c.request(100.0); run(m, c, 0.05); c.request(110.0)
        c.recover('error'); run(m, c, 1.0)
        self.assertGreaterEqual(c.dropped.get('stale_source', 0), 1); self.assertAlmostEqual(c.confirmed['canonical'], 110.0)

    def test_bounded_recovery_attempts(self):
        m, c = self.mk()
        for _ in range(4):
            c.recover('error')
        self.assertEqual(c.state, 'PLAYBACK_FAILED')


class Degraded(unittest.TestCase):
    """PA-CD-32: persistent sync unavailability never fabricates phrase sync; audio position preserved."""

    def test_audio_only_when_map_incompatible(self):
        m = sc.FakeMedia(); c = sc.SeekController(m); c.load('a', dict(id='B', phrase_set='P', map_compatible=False)); run(m, c, 0.1)
        c.request(70.0); run(m, c, 0.2); c.play(); run(m, c, 2.0)
        self.assertIsNone(c.highlight_position())
        self.assertTrue(c.persisted and all(p['sync'] is False for p in c.persisted))


class PhraseSetResume(unittest.TestCase):
    """PA-CD-31: incompatible phrase sets."""

    def setUp(self):
        self.f = V['fixtures']['N1']

    def test_compatible_and_d1_fallback(self):
        self.assertEqual(sc.resume_reference(dict(phraseIndex=5, phraseSetId='P1'), dict(phraseSetId='P1', phrases=self.f)), ('COMPATIBLE', 3))

    def test_incompatible_never_guesses(self):
        saved = dict(phraseIndex=5, phraseSetId='P1')
        self.assertEqual(sc.resume_reference(saved, dict(phraseSetId='P2', phrases=self.f)), ('INCOMPATIBLE_RECONCILIATION_REQUIRED', None))
        self.assertEqual(saved, dict(phraseIndex=5, phraseSetId='P1'))
        self.assertEqual(sc.resume_reference(saved, dict(phraseSetId='P2', phrases=self.f), mapping={5: None}), ('INCOMPATIBLE_NO_COUNTERPART', None))
        self.assertEqual(sc.resume_reference(saved, dict(phraseSetId='P2', phrases=self.f), mapping={5: 9}), ('MAPPED', 9))

    def test_legacy_unbound_reference_flagged(self):
        self.assertEqual(sc.resume_reference(dict(phraseIndex=6, phraseSetId=None), dict(phraseSetId='P1', phrases=self.f)), ('LEGACY_UNVERIFIED', 6))
        self.assertEqual(sc.resume_reference(dict(phraseIndex=6, phraseSetId=None), dict(phraseSetId='P1', phrases=self.f), legacy_policy='reconcile'),
                         ('LEGACY_UNVERIFIED_RECONCILE', None))


def R(i, ps='P1'):
    return dict(phraseIndex=i, phraseSet=ps)


def A(i, s, ps='P1', b='B1'):
    return dict(phraseIndex=i, phraseSet=ps, seconds=s, bundle=b)


class Persistence(unittest.TestCase):
    """PA-B1-01: reading/audio ordering, delayed valid writes, offline replay, ownership and revision conflicts,
    intentional backward movement, legacy clients, incompatible phrase sets."""

    def owned(self):
        r = pm.Record('P1', legacy_reading=dict(phraseIndex=40, phraseSet=None, legacy=True))
        self.assertEqual(r.claim('d1', 'tab1', 0), 'CLAIMED'); return r

    def test_existing_progress_preserved(self):
        r = pm.Record('P1', legacy_reading=dict(phraseIndex=40, phraseSet=None, legacy=True))
        self.assertEqual(r.pos['reading']['phraseIndex'], 40)

    def test_delayed_audio_write_not_discarded_by_newer_reading(self):
        r = self.owned()
        self.assertEqual(r.write('d1', 'tab1', 1, 'reading', {'reading': R(12)}, {'reading': 1}, 'op2'), 'APPLIED')
        self.assertEqual(r.write('d1', 'tab1', 1, 'audio', {'audio': A(10, 55.0)}, {'audio': 1}, 'op1'), 'APPLIED')   # delayed, valid
        self.assertEqual((r.pos['reading']['phraseIndex'], r.pos['audio']['seconds']), (12, 55.0))

    def test_stale_write_never_overwrites(self):
        r = self.owned()
        r.write('d1', 'tab1', 1, 'audio', {'audio': A(20, 90.0)}, {'audio': 2}, 'op2')
        self.assertEqual(r.write('d1', 'tab1', 1, 'audio', {'audio': A(10, 50.0)}, {'audio': 1}, 'op1'), 'STALE_SEQUENCE')
        self.assertEqual(r.pos['audio']['seconds'], 90.0)

    def test_hybrid_partial_by_stream(self):
        r = self.owned()
        r.write('d1', 'tab1', 1, 'reading', {'reading': R(30)}, {'reading': 2}, 'r2')
        out = r.write('d1', 'tab1', 1, 'hybrid', {'reading': R(25), 'audio': A(25, 100.0)}, {'reading': 1, 'audio': 1}, 'h1')
        self.assertEqual(out, 'PARTIAL:audio=APPLIED,reading=STALE_SEQUENCE')
        self.assertEqual((r.pos['reading']['phraseIndex'], r.pos['audio']['phraseIndex']), (30, 25))

    def test_hybrid_equality_enforced(self):
        r = self.owned()
        self.assertEqual(r.write('d1', 'tab1', 1, 'hybrid', {'reading': R(5), 'audio': A(6, 10.0)}, {'reading': 1, 'audio': 1}, 'x'), 'INVALID')

    def test_intentional_backward_movement(self):
        r = self.owned()
        r.write('d1', 'tab1', 1, 'audio', {'audio': A(50, 300.0)}, {'audio': 1}, 'a1')
        self.assertEqual(r.write('d1', 'tab1', 1, 'audio', {'audio': A(10, 40.0)}, {'audio': 2}, 'a2'), 'APPLIED')
        self.assertEqual(r.pos['audio']['seconds'], 40.0)

    def test_duplicate_retry_idempotent(self):
        r = self.owned()
        r.write('d1', 'tab1', 1, 'reading', {'reading': R(3)}, {'reading': 1}, 'op')
        self.assertEqual(r.write('d1', 'tab1', 1, 'reading', {'reading': R(3)}, {'reading': 1}, 'op'), 'DUPLICATE')
        self.assertEqual(r.rev['reading'], 1)

    def test_superseded_session_becomes_candidate_not_lost(self):
        r = self.owned(); self.assertEqual(r.claim('d2', 'phone', 1), 'CLAIMED')
        self.assertEqual(r.write('d1', 'tab1', 1, 'reading', {'reading': R(99)}, {'reading': 1}, 'late'), 'SESSION_SUPERSEDED')
        self.assertIn('d1', r.candidates); self.assertEqual(r.pos['reading']['phraseIndex'], 40)

    def test_claims(self):
        r = self.owned()
        self.assertEqual(r.claim('d2', 'x', 0), 'CONTENDED'); self.assertEqual(r.claim('d2', 'x', 7), 'REJECTED')
        self.assertEqual(r.claim('d2', 'x', 1), 'CLAIMED'); self.assertEqual(r.owner, ('d2', 'x'))

    def test_candidate_revision_conflict(self):
        r = self.owned(); r.claim('d2', 'p', 1)
        r.write('d1', 'tab1', 1, 'reading', {'reading': R(70)}, {'reading': 1}, 'a')       # candidate rev 1
        view_total, view_cand = r.total_rev(), r.candidates['d1']['rev']
        r.write('d1', 'tab1', 1, 'reading', {'reading': R(71)}, {'reading': 2}, 'b')       # replaced -> rev 2
        self.assertEqual(r.resolve('d1', 'adopt', view_total, view_cand), 'STALE_CANDIDATE')
        self.assertEqual(r.resolve('d1', 'adopt', r.total_rev(), r.candidates['d1']['rev']), 'RESOLVED')
        self.assertEqual(r.pos['reading']['phraseIndex'], 71)

    def test_stale_view(self):
        r = self.owned(); r.claim('d2', 'p', 1); r.write('d1', 'tab1', 1, 'reading', {'reading': R(70)}, {'reading': 1}, 'a')
        v = r.total_rev(); r.write('d2', 'p', 2, 'reading', {'reading': R(5)}, {'reading': 1}, 'z')
        self.assertEqual(r.resolve('d1', 'adopt', v, 1), 'STALE_VIEW')

    def test_offline_replay_per_stream(self):
        r = self.owned(); base = dict(r.rev)
        r.write('d1', 'tab1', 1, 'reading', {'reading': R(15)}, {'reading': 1}, 'online')    # reading moved while d3 offline
        st, res = r.reconcile('d3', 's1', base, {'reading': R(80), 'audio': A(80, 400.0)})
        self.assertEqual(res, {'reading': 'CONFLICT', 'audio': 'APPLIED'})
        self.assertEqual((r.pos['reading']['phraseIndex'], r.pos['audio']['seconds']), (15, 400.0))
        self.assertEqual(r.candidates['d3']['source'], 'offline_conflict')
        self.assertEqual(r.reconcile('d3', 's1', base, {'reading': R(80)})[0], 'DUPLICATE')

    def test_legacy_client(self):
        r = pm.Record('P1', legacy_reading=dict(phraseIndex=1, phraseSet=None))
        self.assertEqual(r.legacy_write(9), 'APPLIED')
        r.claim('d1', 't', 0)
        self.assertEqual(r.legacy_write(3), 'CANDIDATE'); self.assertEqual(r.pos['reading']['phraseIndex'], 9)

    def test_incompatible_phrase_set_write_preserved_as_candidate(self):
        r = self.owned()
        self.assertEqual(r.write('d1', 'tab1', 1, 'reading', {'reading': R(5, 'P0')}, {'reading': 1}, 'o'), 'PHRASE_SET_MISMATCH')
        self.assertEqual(r.candidates['d1']['source'], 'phrase_set_mismatch')

    def test_new_phrase_set_flags_and_blocks_adoption(self):
        r = self.owned(); r.write('d1', 'tab1', 1, 'audio', {'audio': A(10, 50.0)}, {'audio': 1}, 'a')
        flagged = r.publish_phrase_set('P2')
        self.assertEqual(flagged['audio']['phraseSet'], 'P1'); self.assertEqual(r.pos['audio']['phraseSet'], 'P1')

    def test_property_random_schedules(self):
        import random
        for seed in range(100):
            rng = random.Random(seed); r = pm.Record('P1'); devs = ['a', 'b', 'c']; gens = {d: 0 for d in devs}; seqs = {d: {'reading': 0, 'audio': 0} for d in devs}
            log = []
            for _ in range(60):
                d = rng.choice(devs)
                if rng.random() < 0.2:
                    if r.claim(d, d, gens[d] if rng.random() < 0.7 else r.gen) == 'CLAIMED':
                        gens[d] = r.gen; seqs[d] = {'reading': 0, 'audio': 0}
                    else:
                        gens[d] = r.gen
                    continue
                kind = rng.choice(['reading', 'audio', 'hybrid']); i = rng.randrange(0, 50)
                pos = {'reading': R(i)} if kind == 'reading' else {'audio': A(i, i * 3.0)} if kind == 'audio' else {'reading': R(i), 'audio': A(i, i * 3.0)}
                s = {}
                for k in pos:
                    seqs[d][k] += 1; s[k] = seqs[d][k] - (1 if rng.random() < 0.2 else 0)   # some delayed/retried
                before = {k: (dict(v) if v else None) for k, v in r.pos.items()}
                out = r.write(d, d, gens[d], kind, pos, s, f'{d}{seed}{_}')
                if kind == 'reading':
                    self.assertEqual(r.pos['audio'], before['audio'])                        # text-only never touches audio
                if kind == 'audio':
                    self.assertEqual(r.pos['reading'], before['reading'])
                log.append(out)
            self.assertTrue(any(o == 'APPLIED' for o in log))


class Compatibility(unittest.TestCase):
    """PA-B1-02: audio/map mismatch, legacy client behaviour, rollback compatibility, reference-safe retirement."""

    B0 = dict(id='B0', asset='a0', timeline='T0', phrase_set='P1')
    BK0 = dict(id='BK0', asset='a1', timeline='T0', phrase_set='P1')       # repackaged, timeline preserved
    BK1 = dict(id='BK1', asset='a0', timeline='T0', phrase_set='P1')       # re-timed map, same asset
    BK2 = dict(id='BK2', asset='a2', timeline='T2', phrase_set='P1')       # different timeline
    BK3 = dict(id='BK3', asset='a0', timeline='T0', phrase_set='P9')       # phrase set changed

    def test_classes(self):
        self.assertEqual([cp.klass(self.B0, b) for b in (self.BK0, self.BK1, self.BK2, self.BK3)], ['K0', 'K1', 'K2', 'K3'])

    def test_mismatch_detected(self):
        self.assertFalse(cp.compatible(self.BK2, self.B0)); self.assertTrue(cp.compatible(self.BK0, self.B0))
        self.assertTrue(cp.compatible(None, self.BK2))

    def test_k0_k1_atomic_switch_is_coherent_for_legacy_clients(self):
        for new in (self.BK0, self.BK1):
            k, phases = cp.plan(self.B0, new)
            self.assertEqual(cp.simulate(self.B0, new, phases)['incoherent'], 0, k)

    def test_naive_k2_switch_breaks_legacy_clients(self):
        naive = [dict(at=0, audio=self.BK2, map_mode='map', map=self.BK2)]
        self.assertGreater(cp.simulate(self.B0, self.BK2, naive)['incoherent'], 0)

    def test_k2_blocked_but_drain_plan_is_coherent(self):
        self.assertEqual(cp.plan(self.B0, self.BK2), ('K2', None))
        k, phases = cp.plan(self.B0, self.BK2, allow_k2=True)
        for seed in range(5):
            self.assertEqual(cp.simulate(self.B0, self.BK2, phases, seed=seed)['incoherent'], 0)

    def test_k3_blocked(self):
        self.assertEqual(cp.plan(self.B0, self.BK3), ('K3', None))

    def test_rollback_reverse_plan_coherent(self):
        k, back = cp.plan(self.BK0, self.B0)
        self.assertEqual(cp.simulate(self.BK0, self.B0, back)['incoherent'], 0)
        k, back2 = cp.plan(self.BK2, self.B0, allow_k2=True)
        self.assertEqual(cp.simulate(self.BK2, self.B0, back2)['incoherent'], 0)

    def test_reference_safe_retirement(self):
        hist = [dict(audio='a0', map='B0', until=1000)]
        day = 24 * 3600
        self.assertEqual(cp.retirement_ok('a0', 1000 + 3600, hist, None, [], 0)[1], 'within_client_cache_or_url_window')
        self.assertEqual(cp.retirement_ok('a0', 1000 + 2 * day, hist, None, [dict(bundle='a0')], 0)[1], 'referenced_by_stored_position')
        self.assertEqual(cp.retirement_ok('a0', 1000 + 2 * day, hist, None, [], 1000 + 7 * day)[1], 'rollback_window')
        self.assertEqual(cp.retirement_ok('a0', 1000 + 8 * day, hist, None, [], 1000 + 7 * day), (True, 'retirable'))
        self.assertEqual(cp.retirement_ok('a1', 10 ** 9, hist, self.BK0, [], 0)[1], 'current_for_new_clients')


if __name__ == '__main__':
    unittest.main(verbosity=2)
