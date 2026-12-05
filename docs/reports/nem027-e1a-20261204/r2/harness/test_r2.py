#!/usr/bin/env python3
"""NEM-027 E-1A-R2: independent adversarial tests for PA-E1A-10 … PA-E1A-13, DEP-1, PD-1 … PD-6, P-A … P-E and the
§8 consistency review.

STRUCTURAL reference-model evidence only: fake engine, in-memory persistence. These tests do not establish
real-browser, real-decoder or database correctness. Expected values come from the mission text and the contracts
(../contracts-v4.md, ../specs/*). None is derived from running the models.
"""
import copy, hashlib, json, math, os, random, sys, unittest

HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import bundle_relation as br            # noqa: E402
import compatibility_v3 as cp3          # noqa: E402
import navigation_v3 as nav             # noqa: E402
import position_model_v4 as pm          # noqa: E402
import qualification as q               # noqa: E402
import seek_controller_v3 as sc         # noqa: E402

U = 'user-1'
ENV = dict(engine='chromium', version=147, header_class='lame-gapless', sample_rate=22050)


def D(**kw):
    d = dict(bundle_id='B1', asset_id='a1', asset_sha256='s' * 64, map_version='m1', phrase_set='P1', timeline_id='T1',
             qualified_duration_s=600.0)
    d.update(kw); return d


# Controller fixture. Highlight expectations (hand-derived from UX-7 + map order):
#   t < 2 -> None; [2,4) -> 2; [4,7) -> 4; [7,9.5) -> 5; >= 9.5 -> 6
PH = [dict(id='h0', type='heading', startTime=0, endTime=0),
      dict(id='u0', type='text', startTime=0, endTime=0, exception=True),
      dict(id='pA', type='text', startTime=2.0, endTime=4.0),
      dict(id='s0', type='paragraph-break', startTime=0, endTime=0),
      dict(id='pB', type='text', startTime=4.0, endTime=7.0),
      dict(id='pC', type='text', startTime=7.0, endTime=9.5),
      dict(id='pD', type='text', startTime=9.5, endTime=12.0)]


def bundle(sync=True, **kw):
    return dict(descriptor=D(**kw), phrases=PH, sync_available=sync)


def mk(mode='hybrid', sync=True, duration=600.0, qual=None, rel=None, faults=(), fault_plan=None, latency=0.05, **dkw):
    clk = sc.Clock()
    c = sc.SeekControllerV3(clk, ENV, qualification=qual, relations=rel, faults=faults, fault_plan=fault_plan, latency=latency, mode=mode)
    c.load('a.mp3', bundle(sync, qualified_duration_s=duration, **dkw), duration=duration)
    go(clk, c, 0.1)
    return clk, c


def go(clk, c, dt):
    sc.run(clk, c, dt)


def until(clk, c, t_abs):
    go(clk, c, max(0.0, t_abs - clk.now))


# ════════════════════════ PA-E1A-10 exact qualification binding ════════════════════════
SRC = "def mapping(x, ctx, params):\n    return x + params['offset']\n"
SRC_OTHER = "def mapping(x, ctx, params):\n    return x + params['offset'] * 2\n"


def ident(source=SRC, params=None, **kw):
    a = dict(kind='command', impl_id='chromium-lame-cmd', impl_version='1.0.0', source=source,
             params=params if params is not None else {'offset': 0.05}, engine='chromium', version_range=(140, 150),
             header_class='lame-gapless', sample_rate=22050, contexts={'post-seek'}, rates={1.0, 1.25},
             max_correction_s=0.2, evidence_id='FA-1-run-7', evidence_sha256='e' * 64, scope={'bundles': ['B1']})
    a.update(kw); return q.make_identity(**a)


def registry_with(identity, impl, approve=True):
    reg = q.QualificationRegistry({q.identity_digest(identity)} if approve else ())
    reg.bind(identity, impl); return reg


def impl(source=SRC, params=None, impl_id='chromium-lame-cmd', impl_version='1.0.0'):
    return q.Implementation(impl_id, impl_version, source, params if params is not None else {'offset': 0.05})


def call(reg, x=10.0, env=ENV, ctx='post-seek', rate=1.0, kind='command', scope='B1'):
    return reg.apply(kind, x, env, ctx, rate, 600.0, scope)


class PAE1A10(unittest.TestCase):
    def test_positive_control_exact_binding_applies(self):
        reg = registry_with(ident(), impl())
        y, lab = call(reg)
        self.assertAlmostEqual(y, 10.05); self.assertTrue(lab.startswith('qualified:'))

    def test_no_compensation_model_is_active_by_default(self):
        self.assertEqual(q.QualificationRegistry().approved, frozenset())
        clk, c = mk(); c.request(42.0); go(clk, c, 0.5)
        self.assertEqual(c.confirmed['canonical'], 42.0); self.assertTrue(c.accuracy.startswith('unqualified'))

    def test_valid_evidence_with_modified_implementation(self):
        reg = registry_with(ident(), impl(source=SRC_OTHER))
        self.assertEqual(call(reg), (10.0, 'unqualified:source_digest'))

    def test_valid_evidence_with_altered_parameters(self):
        reg = registry_with(ident(), impl(params={'offset': 0.06}))
        self.assertEqual(call(reg), (10.0, 'unqualified:params_digest'))

    def test_reused_evidence_digest_with_unrelated_mapping(self):
        approved = ident()
        unrelated = ident(source=SRC_OTHER, impl_id='other-map')               # same evidence id + digest
        reg = q.QualificationRegistry({q.identity_digest(approved)})
        reg.bind(unrelated, impl(source=SRC_OTHER, impl_id='other-map'))
        self.assertEqual(call(reg), (10.0, 'unqualified:identity_not_approved'))
        reg2 = q.QualificationRegistry({q.identity_digest(approved)})        # approved identity, foreign artifact
        reg2.bind(approved, impl(source=SRC_OTHER, impl_id='other-map'))
        self.assertEqual(call(reg2)[0], 10.0); self.assertTrue(call(reg2)[1].startswith('unqualified'))

    def test_mismatched_engine_or_asset_context(self):
        reg = registry_with(ident(), impl())
        for env, why in ((dict(ENV, engine='firefox'), 'engine_or_asset_context'),
                         (dict(ENV, header_class='honest-vbr'), 'engine_or_asset_context'),
                         (dict(ENV, sample_rate=44100), 'engine_or_asset_context'),
                         (dict(ENV, version=151), 'engine_version'),
                         (dict(ENV, version='147'), 'engine_version')):
            with self.subTest(why=why, env=env):
                self.assertEqual(call(reg, env=env), (10.0, 'unqualified:' + why))
        self.assertEqual(call(reg, ctx='continuous'), (10.0, 'unqualified:playback_context'))
        self.assertEqual(call(reg, scope='B2'), (10.0, 'unqualified:applicability_scope'))

    def test_unsupported_playback_rate(self):
        reg = registry_with(ident(), impl())
        for r in (2.0, 0.75, 1.5):
            self.assertEqual(call(reg, rate=r), (10.0, 'unqualified:playback_rate'))
        self.assertAlmostEqual(call(reg, rate=1.25)[0], 10.05)

    def test_invalid_mapping_output(self):
        bad = {"nan": "return math.nan", "inf": "return math.inf", "negative": "return -1.0",
               "beyond_bound": "return x + 5.0", "string": "return '10'", "bool": "return True",
               "beyond_duration": "return 601.0"}
        for name, body in bad.items():
            src = "def mapping(x, ctx, params):\n    " + body + "\n"
            reg = registry_with(ident(source=src), impl(source=src))
            with self.subTest(name):
                self.assertEqual(call(reg), (10.0, 'unqualified(rejected_output)'))
        src = "def mapping(x, ctx, params):\n    return float('nan')\n"     # no builtins in the sandbox
        self.assertEqual(call(registry_with(ident(source=src), impl(source=src))), (10.0, 'unqualified:execution_error'))
        src = "def mapping(x, ctx, params):\n    return 1 / 0\n"
        self.assertEqual(call(registry_with(ident(source=src), impl(source=src))), (10.0, 'unqualified:execution_error'))

    def test_changed_implementation_after_qualification(self):
        art = impl(); reg = registry_with(ident(), art)
        self.assertAlmostEqual(call(reg)[0], 10.05)
        art.source = SRC_OTHER                                                 # deployed code changed later
        self.assertEqual(call(reg), (10.0, 'unqualified:source_digest'))
        art.source = SRC; art.params['offset'] = 0.15                          # parameters changed later
        self.assertEqual(call(reg), (10.0, 'unqualified:params_digest'))

    def test_identity_tampering_after_approval(self):
        idn = ident(); reg = registry_with(idn, impl())
        idn['max_correction_s'] = 10.0                                         # widen the bound after review
        self.assertEqual(call(reg), (10.0, 'unqualified:identity_not_approved'))

    def test_observation_unqualified_is_labelled_estimate(self):
        reg = registry_with(ident(kind='observation'), impl(), approve=False)
        self.assertEqual(call(reg, kind='observation'), (10.0, 'unqualified:identity_not_approved'))

    def test_controller_uses_identity_command_when_unqualified(self):
        reg = registry_with(ident(), impl(source=SRC_OTHER))                  # tampered: must not apply
        clk, c = mk(qual=reg); c.request(80.0)
        self.assertEqual(c.el.currentTime, 80.0)                              # identity command
        go(clk, c, 0.5); self.assertEqual(c.confirmed['canonical'], 80.0); self.assertTrue(c.accuracy.startswith('unqualified'))

    def test_controller_applies_only_exact_binding(self):
        reg = registry_with(ident(), impl())
        clk, c = mk(qual=reg); c.request(80.0)
        self.assertAlmostEqual(c.el.currentTime, 80.05)
        clk2, c2 = mk(qual=reg, bundle_id='B9'); c2.request(80.0)            # outside the reviewed scope
        self.assertEqual(c2.el.currentTime, 80.0)


# ════════════════════════ PA-E1A-11 relation-specific compatibility ════════════════════════
TR_SRC = "def translate(x):\n    return x\n"
A_ = D(bundle_id='BA', asset_id='aA', map_version='mA', phrase_set='P1', timeline_id='T1')
B_ = D(bundle_id='BB', asset_id='aB', map_version='mA', phrase_set='P1', timeline_id='T1')          # K0 of A
C_ = D(bundle_id='BC', asset_id='aC', map_version='mC', phrase_set='P2', timeline_id='T3')          # K3 of A
X_ = D(bundle_id='BX', asset_id='aX', map_version='mA', phrase_set='P1', timeline_id='T1')          # unrelated K0
PH_C = [dict(id='q1', type='heading', startTime=0, endTime=0), dict(id='q2', type='text', startTime=33.0, endTime=40.0),
        dict(id='q3', type='text', startTime=0, endTime=0, exception=True), dict(id='q4', type='text', startTime=700.0, endTime=701.0)]


def rel_ab(**kw):
    a = dict(frm=A_, to=B_, kind='same_timeline', impl_source=TR_SRC, params={}, mapping=None, scope={'stream': ['audio']},
             evidence_id='K0-review-3', evidence_sha256='f' * 64)
    a.update(kw); return br.make_relation(**a)


def rel_ac(**kw):
    a = dict(frm=A_, to=C_, kind='phrase_mapping', impl_source=TR_SRC, params={}, mapping={'p7': 'q2', 'p8': 'q3', 'p9': 'q4', 'p0': 'q99'},
             scope={'stream': ['audio', 'reading']}, evidence_id='MAP-review-1', evidence_sha256='d' * 64)
    a.update(kw); return br.make_relation(**a)


def rreg(*rels, approve=None, impls=None):
    reg = br.RelationRegistry({br.relation_digest(r) for r in (approve if approve is not None else rels)},
                              impls if impls is not None else {('translate', '1'): TR_SRC})
    for r in rels:
        reg.add(r)
    return reg


def saved(desc, secs=120.0, phrase=None, stream='audio'):
    return dict(descriptor=dict(desc), stream=stream, seconds=secs, phrase_id=phrase)


class PAE1A11(unittest.TestCase):
    def test_positive_controls(self):
        reg = rreg(rel_ab(), rel_ac())
        self.assertEqual(br.resolve_restore(reg, saved(A_), B_, PH), dict(outcome='RESTORE', relation='same_timeline', seconds=120.0, phrase_id=None))
        self.assertEqual(br.resolve_restore(reg, saved(A_, None, 'p7'), C_, PH_C), dict(outcome='RESTORE', relation='phrase_mapping', seconds=33.0, phrase_id='q2'))
        self.assertEqual(br.resolve_restore(reg, saved(A_), A_, PH)['relation'], 'same')

    def test_reusing_legitimate_relation_for_different_destination(self):
        reg = rreg(rel_ab())
        self.assertEqual(br.resolve_restore(reg, saved(A_), X_, PH)['reason'], 'missing_compatibility_evidence')
        forged = rel_ab(to=X_)                                                   # same evidence fields, new destination
        reg2 = rreg(rel_ab(), forged, approve=[rel_ab()])
        out = br.resolve_restore(reg2, saved(A_), X_, PH)
        self.assertEqual((out['outcome'], out['reason']), ('RECONCILIATION_REQUIRED', 'relation_not_approved'))

    def test_reversed_relation_direction(self):
        reg = rreg(rel_ab())
        self.assertEqual(br.resolve_restore(reg, saved(B_), A_, PH)['reason'], 'missing_compatibility_evidence')

    def test_changed_mapping_with_unchanged_evidence(self):
        changed = rel_ac(mapping={'p7': 'q4'})                                  # recomputed mapping digest, same evidence
        reg = rreg(changed, approve=[rel_ac()])
        self.assertEqual(br.resolve_restore(reg, saved(A_, None, 'p7'), C_, PH_C)['reason'], 'relation_not_approved')
        approved = rel_ac(); reg2 = rreg(approved)
        approved['mapping']['p7'] = 'q4'                                        # mutated in place after approval
        self.assertEqual(br.resolve_restore(reg2, saved(A_, None, 'p7'), C_, PH_C)['outcome'], 'RECONCILIATION_REQUIRED')
        changed_params = rel_ac(params={'shift': 1.0}); reg3 = rreg(changed_params, approve=[rel_ac()])
        self.assertEqual(br.resolve_restore(reg3, saved(A_, None, 'p7'), C_, PH_C)['reason'], 'relation_not_approved')

    def test_same_numeric_timestamp_on_different_timelines(self):
        bogus = br.make_relation(A_, dict(C_, phrase_set='P1'), 'same_timeline', TR_SRC, {}, None, {'stream': ['audio']}, 'x', 'c' * 64)
        reg = rreg(bogus)                                                        # even if (wrongly) approved
        out = br.resolve_restore(reg, saved(A_, 120.0), dict(C_, phrase_set='P1'), PH)
        self.assertEqual((out['outcome'], out['reason'], out['target']), ('RECONCILIATION_REQUIRED', 'timeline_mismatch', None))
        nulltl = dict(B_, timeline_id=None); a_null = dict(A_, timeline_id=None)
        reg2 = rreg(br.make_relation(a_null, nulltl, 'same_timeline', TR_SRC, {}, None, {'stream': ['audio']}, 'x', 'c' * 64))
        self.assertEqual(br.resolve_restore(reg2, saved(a_null), nulltl, PH)['reason'], 'timeline_mismatch')

    def test_mismatched_phrase_set_identities(self):
        other_ps = dict(B_, phrase_set='P9')
        reg = rreg(br.make_relation(A_, other_ps, 'same_timeline', TR_SRC, {}, None, {'stream': ['audio']}, 'x', 'c' * 64))
        self.assertEqual(br.resolve_restore(reg, saved(A_), other_ps, PH)['reason'], 'timeline_mismatch')
        reg2 = rreg(rel_ac())
        self.assertEqual(br.resolve_restore(reg2, saved(A_, None, 'pZZ'), C_, PH_C)['reason'], 'phrase_not_mapped')

    def test_invalid_or_out_of_range_translation(self):
        reg = rreg(rel_ab(), rel_ac())
        for pid, why in (('p0', 'invalid_translation'),       # target phrase does not exist
                         ('p8', 'invalid_translation'),       # target is unmatched (0 s): never a guessed 0
                         ('p9', 'invalid_translation')):      # beyond the destination's qualified duration
            with self.subTest(pid):
                out = br.resolve_restore(reg, saved(A_, None, pid), C_, PH_C)
                self.assertEqual((out['outcome'], out['reason'], out['target']), ('RECONCILIATION_REQUIRED', why, None))
        for secs in (9999.0, -1.0, float('nan'), float('inf'), '120'):
            with self.subTest(secs=secs):
                self.assertEqual(br.resolve_restore(reg, saved(A_, secs), B_, PH)['outcome'], 'RECONCILIATION_REQUIRED')

    def test_missing_compatibility_evidence(self):
        reg = br.RelationRegistry()
        out = br.resolve_restore(reg, saved(A_), B_, PH)
        self.assertEqual((out['outcome'], out['reason']), ('RECONCILIATION_REQUIRED', 'missing_compatibility_evidence'))
        self.assertEqual(br.resolve_restore(reg, dict(stream='audio', seconds=1.0), B_, PH)['reason'], 'missing_or_malformed_descriptor')

    def test_translation_implementation_and_scope_bound(self):
        reg = rreg(rel_ab(), impls={('translate', '1'): "def translate(x):\n    return x + 1\n"})
        self.assertEqual(br.resolve_restore(reg, saved(A_), B_, PH)['reason'], 'translation_implementation')
        reg2 = rreg(rel_ab())
        self.assertEqual(br.resolve_restore(reg2, saved(A_, 10.0, stream='reading'), B_, PH)['reason'], 'out_of_scope')
        dup = rreg(rel_ab(), rel_ab(evidence_id='second'))
        self.assertEqual(br.resolve_restore(dup, saved(A_), B_, PH)['reason'], 'ambiguous_relations')

    def test_reconciliation_preserves_historical_reference(self):
        s = saved(A_, 77.5, 'p7'); snapshot = copy.deepcopy(s)
        out = br.resolve_restore(rreg(), s, C_, PH_C)
        self.assertEqual(out['historical_reference'], snapshot); self.assertIsNone(out['target'])

    def test_controller_never_seeks_to_guessed_target(self):
        clk, c = mk(); c.request(120.0); go(clk, c, 0.5)
        s = saved(D(), 120.0)
        c.load('n.mp3', dict(descriptor=dict(D(), bundle_id='B2', asset_id='a2', timeline_id='T2'), phrases=PH, sync_available=True), restore=s)
        go(clk, c, 0.5)
        self.assertEqual(c.state, 'RECONCILIATION_REQUIRED'); self.assertEqual(c.el.currentTime, 0.0)
        self.assertEqual(c.historical_reference, s); self.assertIsNone(c.request(30.0)); self.assertEqual(c.persisted[-1]['seconds'], 120.0)


# ════════════════════════ PA-E1A-12 continuous playback initialization ════════════════════════
class PAE1A12(unittest.TestCase):
    def test_fresh_source_ready_without_synthetic_seek(self):
        clk, c = mk()
        st = c.status()
        self.assertEqual((st['source_ready'], st['engine_position'], st['seek'], st['state'], st['origin']),
                         (True, 0.0, 'none', 'READY', 'natural_start'))
        self.assertEqual(c.req_gen, 0); self.assertEqual(c.persisted, [])     # initial obs at 0 is not persisted
        self.assertFalse(st['persist_eligible'])

    def test_playback_begins_naturally_at_zero_and_progresses(self):
        clk, c = mk(); t0 = clk.now; c.play(); until(clk, c, t0 + 1.0)
        self.assertEqual(c.req_gen, 0); self.assertEqual(c.state, 'PLAYING')
        self.assertTrue(0.6 < c.estimate < 1.1); self.assertTrue(c.persist_eligible())

    def test_before_first_narrated_phrase_and_natural_transitions(self):
        clk, c = mk(); t0 = clk.now; c.play()
        seen = {}
        for t, want in ((1.0, None), (2.6, 2), (5.0, 4), (8.0, 5), (10.5, 6)):
            until(clk, c, t0 + t); seen[t] = c.highlight_phrase()
            self.assertEqual(c.highlight_phrase(), want, (t, c.estimate))
        early = [r for r in c.persisted if r['seconds'] < 2.0]
        self.assertTrue(early)
        self.assertTrue(all(r['phraseIndex'] is None and r['phraseSet'] is None and r['streams'] == ('audio',) for r in early))
        self.assertEqual(c.req_gen, 0)

    def test_paused_playback(self):
        clk, c = mk(); t0 = clk.now; c.play(); until(clk, c, t0 + 3.0); c.pause(); go(clk, c, 0.2)
        self.assertEqual(c.state, 'PAUSED'); n, e = len(c.persisted), c.estimate
        self.assertEqual(c.persisted[-1]['why'], 'paused')
        go(clk, c, 8.0)
        self.assertEqual((len(c.persisted), c.estimate), (n, e))

    def test_buffering_freezes_and_recovers(self):
        clk, c = mk(); t0 = clk.now; c.play(); until(clk, c, t0 + 2.6)
        hl = c.highlight_phrase(); c.el.stalled = True; go(clk, c, 0.3)
        self.assertTrue(c.buffering); self.assertFalse(c.persist_eligible()); n = len(c.persisted)
        go(clk, c, 3.0)
        self.assertEqual(c.highlight_phrase(), hl); self.assertEqual(len(c.persisted), n)
        c.el.stalled = False; go(clk, c, 2.0)
        self.assertFalse(c.buffering); self.assertEqual(c.dropped.get('unexplained_jump', 0), 0); self.assertTrue(c.persist_eligible())

    def test_long_buffering_reports_stalled_then_resumes(self):
        clk, c = mk(); c.play(); go(clk, c, 1.0); c.el.stalled = True; go(clk, c, sc.BUFFER_TIMEOUT + 0.5)
        self.assertEqual(c.state, 'STALLED'); c.el.stalled = False; go(clk, c, 0.5); self.assertEqual(c.state, 'PLAYING')

    def test_playback_rate_changes(self):
        clk, c = mk(); c.play(); go(clk, c, 1.0); e0 = c.estimate; c.set_rate(2.0); go(clk, c, 2.0)
        self.assertTrue(3.4 < c.estimate - e0 < 4.4, c.estimate - e0); self.assertEqual(c.dropped.get('unexplained_jump', 0), 0)
        with self.assertRaises(ValueError):
            c.set_rate(3.0)

    def test_end_of_file(self):
        clk, c = mk(duration=12.0); t0 = clk.now; c.play(); until(clk, c, t0 + 13.0)
        self.assertEqual(c.state, 'ENDED'); self.assertFalse(c.want_play)
        last = c.persisted[-1]
        self.assertEqual((last['why'], last['seconds'], last['phraseIndex']), ('ended', 12.0, 6))

    def test_continuous_observations_never_confirm_a_pending_seek(self):
        clk, c = mk(faults={'drop_seeked'}); c.play(); go(clk, c, 1.0)
        target = c.el.currentTime + 0.3; c.request(target); go(clk, c, 2.0)
        self.assertIsNone(c.confirmed); self.assertGreater(c.dropped.get('timeupdate_during_pending', 0), 0)
        go(clk, c, 10.0)
        self.assertEqual(c.state, 'SEEK_UNCONFIRMED'); self.assertIsNone(c.confirmed)
        self.assertFalse(any(r['why'] == 'confirmed' for r in c.persisted))

    def test_five_layers_are_distinct(self):
        clk, c = mk(latency=0.5); c.play(); go(clk, c, 1.0); c.request(300.0); go(clk, c, 0.1)
        st = c.status()
        self.assertTrue(st['source_ready']); self.assertEqual(st['seek'], 'pending'); self.assertFalse(st['persist_eligible'])
        self.assertTrue(st['accuracy'].startswith('unqualified'))
        go(clk, c, 1.0); st = c.status()
        self.assertEqual(st['seek'], 'confirmed'); self.assertTrue(st['persist_eligible']); self.assertTrue(st['accuracy'].startswith('unqualified'))

    def test_sync_unavailable_audio_only_progress_without_phrase(self):
        clk, c = mk(sync=False); c.play(); go(clk, c, 11.0)
        self.assertIsNone(c.highlight_phrase()); self.assertTrue(c.persisted)
        self.assertTrue(all(r['phraseIndex'] is None and r['phraseSet'] is None and r['streams'] == ('audio',) for r in c.persisted))

    def test_external_seek_and_unexplained_jump_make_position_unverified(self):
        clk, c = mk(); c.play(); go(clk, c, 1.0)
        c.el.set_current_time(200.0); go(clk, c, 0.5)                       # not issued by the controller
        self.assertIsNone(c.origin); n = len(c.persisted); go(clk, c, 6.0); self.assertEqual(len(c.persisted), n)
        c.request(50.0); go(clk, c, 0.5); self.assertEqual(c.origin, 'confirmed_seek')
        c.el.currentTime += 40.0; go(clk, c, 0.5)
        self.assertIsNone(c.origin); self.assertGreaterEqual(c.dropped.get('unexplained_jump', 0), 1)

    def test_pd5_audio_only_listening_never_moves_reading(self):
        clk, c = mk(mode='audio-only'); c.play(); go(clk, c, 11.0); c.request(5.0); go(clk, c, 0.5)
        self.assertTrue(c.persisted)
        self.assertTrue(all(r['streams'] == ('audio',) for r in c.persisted))
        self.assertTrue(any(r['phraseIndex'] is not None for r in c.persisted))   # association allowed when sync exists

    def test_records_are_accepted_by_position_contract_4(self):
        for mode, sync in (('hybrid', True), ('audio-only', True), ('hybrid', False)):
            clk, c = mk(mode=mode, sync=sync); c.play(); go(clk, c, 11.0)
            r = pm.Record(U, 'book', 'P1', len(PH), {'B1': 600.0}); r.claim(U, 'd1', 'i1', 0); seq = {'reading': 0, 'audio': 0}
            for k, rec in enumerate(c.persisted):
                audio = dict(phraseIndex=rec['phraseIndex'], phraseSet=rec['phraseSet'], seconds=rec['seconds'], bundle=rec['bundle'])
                if rec['streams'] == ('audio',):
                    kind, pos = 'audio', {'audio': audio}
                else:
                    kind, pos = 'hybrid', {'reading': dict(phraseIndex=rec['phraseIndex'], phraseSet=rec['phraseSet']), 'audio': audio}
                for s in pos:
                    seq[s] += 1
                with self.subTest(mode=mode, sync=sync, k=k):
                    self.assertEqual(r.write(U, 'd1', 'i1', 1, kind, pos, {s: seq[s] for s in pos}, f'op{k}'), 'APPLIED')
            if mode == 'audio-only' or not sync:
                self.assertEqual(r.rev['reading'], 0)                          # PD-5 / no fabricated reading


# ════════════════════════ PA-E1A-13 single player ownership and disposal ════════════════════════
def all_quiet(test, c):
    aud = sc.audible_elements(c)
    test.assertLessEqual(len(aud), 1)
    if aud:
        test.assertIs(aud[0], c.el)
    for e in c.elements:
        test.assertEqual(e.post_dispose_calls, 0, 'controller touched a disposed element')
        if e is not c.el:
            test.assertTrue(e.disposed and e.paused and e.src is None and e.released and not e.listeners)


class PAE1A13(unittest.TestCase):
    def test_replacing_an_actively_playing_element(self):
        clk, c = mk(); c.play(); go(clk, c, 2.0); old = c.el
        self.assertTrue(old.audible())
        c.load('b.mp3', bundle(bundle_id='B2')); go(clk, c, 1.0)
        self.assertFalse(old.audible()); all_quiet(self, c); self.assertEqual(sc.audible_elements(c), [])

    def test_replacing_an_element_with_a_pending_play_request(self):
        clk, c = mk(); c.play(); old = c.el; pp = old.pending_play
        self.assertIsNotNone(pp)
        c.load('b.mp3', bundle(bundle_id='B2')); go(clk, c, 1.0)
        self.assertEqual((pp.state, pp.reason), ('rejected', 'AbortError'))
        self.assertGreaterEqual(c.dropped.get('stale_play_rejection', 0), 1); all_quiet(self, c)

    def test_delayed_events_from_previous_element(self):
        clk, c = mk(); c.play(); go(clk, c, 2.6); old = c.el
        c.load('b.mp3', bundle(bundle_id='B2')); go(clk, c, 0.5); before = c.status()
        for t in ('timeupdate', 'seeked', 'playing', 'ended', 'error', 'waiting', 'loadedmetadata'):
            clk.push(0.0, t, old)
            c.on_event(sc.Ev(clk.now, t, old))                                 # even if a stale handler fired
        go(clk, c, 0.5)
        self.assertEqual(c.status()['state'], before['state']); self.assertEqual(c.recovery_attempts, 0)
        self.assertGreaterEqual(c.dropped.get('foreign_or_replaced_element', 0), 7); all_quiet(self, c)

    def test_delayed_resume_callback_from_previous_epoch(self):
        clk, c = mk(); c.play(); go(clk, c, 2.0)
        c.el.fail(); go(clk, c, 0.05)                                          # recover: restore + resume scheduled
        for _ in range(60):
            go(clk, c, 0.01)
            if any(x[0] == 'confirmed' for x in c.log):
                break
        c.load('c.mp3', bundle(bundle_id='B3'))                                # before the deferred resume fires
        go(clk, c, 1.0)
        self.assertGreaterEqual(c.dropped.get('stale_resume', 0), 1); all_quiet(self, c)

    def test_replacing_an_element_during_buffering(self):
        clk, c = mk(); c.play(); go(clk, c, 1.0); old = c.el; old.stalled = True; go(clk, c, 0.5)
        self.assertTrue(c.buffering)
        c.load('b.mp3', bundle(bundle_id='B2')); old.stalled = False; go(clk, c, 1.0)
        self.assertFalse(c.buffering); all_quiet(self, c)

    def test_failed_source_initialization(self):
        clk = sc.Clock(); c = sc.SeekControllerV3(clk, ENV, fault_plan=[{'init_error'}] * 10)
        c.load('a.mp3', bundle()); c.play(); go(clk, c, 2.0)
        self.assertEqual(c.state, 'PLAYBACK_FAILED'); self.assertLessEqual(len(c.elements), sc.MAX_RECOVERY + 1)
        self.assertIsNone(c.highlight_phrase()); self.assertEqual(c.persisted, []); all_quiet(self, c)
        self.assertTrue(c.elements[-1].disposed)

    def test_failed_initialization_then_success(self):
        clk = sc.Clock(); c = sc.SeekControllerV3(clk, ENV, fault_plan=[{'init_error'}, ()])
        c.load('a.mp3', bundle()); c.play(); go(clk, c, 1.0)
        self.assertEqual(c.state, 'PLAYING'); all_quiet(self, c)

    def test_repeated_source_replacement(self):
        clk, c = mk()
        for k in range(20):
            c.play(); go(clk, c, 0.03); c.load(f'u{k}.mp3', bundle(bundle_id=f'B{k}')); go(clk, c, 0.02)
            all_quiet(self, c)
        self.assertEqual(sum(1 for e in c.elements if not e.disposed), 1)

    def test_controller_destruction(self):
        clk, c = mk(latency=0.5); c.play(); go(clk, c, 1.0); c.request(100.0); c.play()
        old = c.el; c.destroy(); go(clk, c, 2.0)
        self.assertEqual(c.state, 'DESTROYED'); self.assertTrue(old.disposed); self.assertEqual(sc.audible_elements(c), [])
        self.assertIsNone(c.request(5.0)); self.assertIsNone(c.play()); self.assertIsNone(c.load('x.mp3', bundle()))
        for e in c.elements:
            self.assertEqual(e.post_dispose_calls, 0)

    def test_recovery_exhaustion(self):
        clk, c = mk(); c.play(); go(clk, c, 1.0)
        for _ in range(sc.MAX_RECOVERY + 1):
            c.el.fail(); go(clk, c, 0.04)
        go(clk, c, 1.0)
        self.assertEqual(c.state, 'PLAYBACK_FAILED'); self.assertEqual(sc.audible_elements(c), []); all_quiet(self, c)

    def test_randomized_single_authoritative_player(self):
        for seed in range(80):
            rng = random.Random(seed)
            clk, c = mk(faults=rng.choice([(), ('stale_seeked',), ('dup',)]), latency=rng.choice([0.05, 0.2]))
            confirmed = []
            for k in range(30):
                a = rng.random()
                if a < 0.25:
                    c.request(rng.uniform(0, 600), rng.choice(['time', 'phrase']), rng.choice([None, 2, 4]))
                elif a < 0.40:
                    c.play()
                elif a < 0.48:
                    c.pause()
                elif a < 0.60:
                    c.load(f'u{k}.mp3', bundle(bundle_id=rng.choice(['B1', 'B2'])),
                           restore=rng.choice([None, saved(D(), rng.uniform(0, 500))]))
                elif a < 0.66 and c.el is not None and not c.destroyed:
                    c.el.fail()
                elif a < 0.72:
                    c.set_mode(rng.choice(sc.MODES))
                elif a < 0.75 and c.el is not None:
                    c.el.stalled = not c.el.stalled
                elif a < 0.76:
                    c.destroy()
                n = len(c.persisted)
                go(clk, c, rng.choice([0.03, 0.1, 0.4]))
                all_quiet(self, c)
                if c.pending is not None:
                    self.assertEqual(len(c.persisted), n, 'persisted while a seek is pending')
                if c.state in ('LOADING', 'RECONCILIATION_REQUIRED', 'PLAYBACK_FAILED', 'DESTROYED'):
                    self.assertIsNone(c.highlight_phrase())
            reqs = [x[1] for x in c.log if x[0] == 'confirmed']
            self.assertEqual(reqs, sorted(reqs))


# ════════════════════════ P-E safe mode transitions ════════════════════════
class PE(unittest.TestCase):
    def test_phrase_intent_retained_into_audio_only_and_persists_audio_only(self):
        clk, c = mk(latency=0.4); c.request(4.0, 'phrase', 4); go(clk, c, 0.05)
        self.assertEqual(c.set_mode('audio-only'), 'retained'); go(clk, c, 1.0)
        self.assertEqual(c.confirmed['canonical'], 4.0); self.assertEqual(c.persisted[-1]['streams'], ('audio',))

    def test_time_intent_retained_into_hybrid(self):
        clk, c = mk(mode='audio-only', latency=0.4); c.request(8.0); go(clk, c, 0.05)
        self.assertEqual(c.set_mode('hybrid'), 'retained'); go(clk, c, 1.0)
        self.assertEqual(c.persisted[-1]['streams'], ('reading', 'audio')); self.assertEqual(c.persisted[-1]['phraseIndex'], 5)

    def test_incompatible_intent_cancelled(self):
        clk, c = mk(mode='audio-only', sync=False, latency=0.4); c.request(4.0, 'phrase', 4); go(clk, c, 0.05)
        self.assertEqual(c.set_mode('hybrid'), 'cancelled'); go(clk, c, 2.0)
        self.assertIsNone(c.confirmed); self.assertEqual(c.seek, 'cancelled'); self.assertIsNone(c.origin)
        self.assertFalse(any(r['seconds'] == 4.0 for r in c.persisted))
        clk2, c2 = mk(mode='audio-only', latency=0.4); c2.request(1.0, 'phrase', 1); go(clk2, c2, 0.05)   # phrase 1 unmatched
        self.assertEqual(c2.set_mode('hybrid'), 'cancelled')

    def test_only_the_latest_intent_is_retained(self):
        clk, c = mk(latency=0.4); c.request(100.0); go(clk, c, 0.05); c.request(200.0); go(clk, c, 0.05)
        self.assertEqual(c.set_mode('audio-only'), 'retained'); go(clk, c, 1.0)
        self.assertEqual([x[1] for x in c.log if x[0] == 'confirmed'], [2]); self.assertEqual(c.confirmed['canonical'], 200.0)

    def test_no_pending_and_source_change(self):
        clk, c = mk(); self.assertEqual(c.set_mode('audio-only'), 'no_pending')
        c.request(50.0); c.load('b.mp3', bundle(bundle_id='B2')); go(clk, c, 0.5)
        self.assertIsNone(c.pending); self.assertIsNone(c.confirmed)
        with self.assertRaises(ValueError):
            c.set_mode('reading')


# ════════════════════════ DEP-1 integer contract ════════════════════════
def R(i, ps='P1'):
    return dict(phraseIndex=i, phraseSet=ps)


def A(i, s, ps='P1', b='B1'):
    return dict(phraseIndex=i, phraseSet=ps, seconds=float(s), bundle=b)


def rec():
    return pm.Record(U, 'book-1', 'P1', 200, {'B1': 900.0}, legacy_reading=dict(phraseIndex=40, phraseSet='P1'))


MAX = 2147483647
BAD = (True, False, 1.0, '1', None, -1, 2 ** 31, float('inf'), float('nan'), [1])


class DEP1(unittest.TestCase):
    def test_range_is_signed_32_bit_nonnegative(self):
        self.assertEqual(pm.INT_MAX, MAX)

    def test_generation_final_increment_and_exhaustion(self):
        r = rec(); r.gen = MAX - 1; r.owner = ('d0', 'i0')
        self.assertEqual(r.claim(U, 'd1', 'i1', MAX - 1), 'CLAIMED'); self.assertEqual(r.gen, MAX)
        self.assertEqual(r.claim(U, 'd2', 'i2', MAX), 'GENERATION_EXHAUSTED')
        self.assertEqual((r.gen, r.owner), (MAX, ('d1', 'i1')))               # no wrap, owner unchanged
        self.assertEqual(r.write(U, 'd1', 'i1', MAX, 'reading', {'reading': R(1)}, {'reading': 1}, 'o'), 'APPLIED')
        self.assertEqual(r.claim(U, 'd1', 'i1', 2 ** 31), 'INVALID'); r.invariants()

    def test_sequence_final_value_overflow_and_recovery(self):
        r = rec(); r.claim(U, 'd1', 't', 0)
        self.assertEqual(r.write(U, 'd1', 't', 1, 'audio', {'audio': A(1, 1)}, {'audio': MAX}, 'last'), 'APPLIED')
        self.assertEqual(r.write(U, 'd1', 't', 1, 'audio', {'audio': A(2, 2)}, {'audio': 2 ** 31}, 'over'), 'INVALID')
        self.assertEqual(r.write(U, 'd1', 't', 1, 'audio', {'audio': A(2, 2)}, {'audio': 1}, 'reset'), 'CLAIM_REQUIRED')   # client reset alone
        self.assertEqual(r.pos['audio']['phraseIndex'], 1)
        self.assertEqual(r.claim(U, 'd1', 't', 1), 'CLAIMED')
        self.assertEqual(r.write(U, 'd1', 't', 2, 'audio', {'audio': A(3, 3)}, {'audio': 1}, 'n'), 'APPLIED')

    def test_sequence_exhaustion_with_generation_exhausted_stays_closed(self):
        r = rec(); r.gen = MAX - 1; r.owner = ('x', 'y'); r.claim(U, 'd1', 't', MAX - 1)
        r.write(U, 'd1', 't', MAX, 'reading', {'reading': R(1)}, {'reading': MAX}, 'last')
        self.assertEqual(r.claim(U, 'd1', 't2', MAX), 'GENERATION_EXHAUSTED')
        self.assertEqual(r.write(U, 'd1', 't', MAX, 'reading', {'reading': R(2)}, {'reading': 1}, 'z'), 'CLAIM_REQUIRED')
        self.assertEqual(r.pos['reading']['phraseIndex'], 1); r.invariants()

    def test_revision_final_increment_and_exhaustion(self):
        r = rec(); r.claim(U, 'd1', 't', 0); r.rev['reading'] = MAX - 1
        self.assertEqual(r.write(U, 'd1', 't', 1, 'reading', {'reading': R(5)}, {'reading': 1}, 'a'), 'APPLIED')
        self.assertEqual(r.rev['reading'], MAX)
        self.assertEqual(r.write(U, 'd1', 't', 1, 'reading', {'reading': R(6)}, {'reading': 2}, 'b'), 'REVISION_EXHAUSTED')
        self.assertEqual((r.pos['reading']['phraseIndex'], r.rev['reading']), (5, MAX))
        out = r.write(U, 'd1', 't', 1, 'hybrid', {'reading': R(7), 'audio': A(7, 7)}, {'reading': 3, 'audio': 1}, 'h')
        self.assertEqual(out, 'PARTIAL:audio=APPLIED,reading=REVISION_EXHAUSTED')
        self.assertEqual(r.claim(U, 'd1', 'fresh', 1), 'CLAIMED')               # a new claim does not reset revisions
        self.assertEqual(r.write(U, 'd1', 'fresh', 2, 'reading', {'reading': R(8)}, {'reading': 1}, 'c'), 'REVISION_EXHAUSTED')
        r2 = rec(); r2.rev['reading'] = MAX
        self.assertEqual(r2.legacy_write(U, 3), 'REVISION_EXHAUSTED')
        r.invariants()

    def test_reconcile_and_adopt_respect_revision_exhaustion(self):
        r = rec(); r.claim(U, 'd1', 't', 0); r.rev['audio'] = MAX
        st, res = r.reconcile(U, dict(device='d1', instance='t', offline_session='s', ordinal=1, base_gen=1, base={'audio': MAX}, final={'audio': A(1, 1)}))
        self.assertEqual(res, {'audio': 'REVISION_EXHAUSTED'})
        r.claim(U, 'd2', 'p', 1); r.write(U, 'd1', 't', 1, 'audio', {'audio': A(9, 9)}, {'audio': 1}, 'x')
        c = r.cands[('d1', 'audio')]
        self.assertEqual(r.resolve(U, 'd1', 'audio', 'adopt', c['id'], c['rev'], r.revs()), 'REVISION_EXHAUSTED')
        self.assertIn(('d1', 'audio'), r.cands)

    def test_candidate_id_final_value_and_exhaustion(self):
        r = rec(); r.claim(U, 'd1', 't', 0); r.claim(U, 'd2', 'p', 1); r.next_candidate_id = MAX - 1
        self.assertTrue(r.write(U, 'd1', 't', 1, 'reading', {'reading': R(1)}, {'reading': 1}, 'a').endswith('CANDIDATE_CREATED'))
        self.assertEqual((r.cands[('d1', 'reading')]['id'], r.next_candidate_id), (MAX - 1, MAX))
        self.assertTrue(r.write(U, 'd3', 'q', 1, 'reading', {'reading': R(2)}, {'reading': 1}, 'b').endswith('CANDIDATE_ID_EXHAUSTED'))
        self.assertNotIn(('d3', 'reading'), r.cands); self.assertEqual(r.next_candidate_id, MAX)
        self.assertTrue(r.write(U, 'd1', 't', 1, 'reading', {'reading': R(3)}, {'reading': 2}, 'c').endswith('CANDIDATE_REPLACED'))
        self.assertTrue(r.legacy_write(U, 4).endswith('CANDIDATE_ID_EXHAUSTED')); r.invariants()

    def test_candidate_revision_final_value_exhaustion_and_recovery(self):
        r = rec(); r.claim(U, 'd1', 't', 0); r.claim(U, 'd2', 'p', 1)
        r.write(U, 'd1', 't', 1, 'reading', {'reading': R(1)}, {'reading': 1}, 'a'); c = r.cands[('d1', 'reading')]; c['rev'] = MAX - 1
        self.assertTrue(r.write(U, 'd1', 't', 1, 'reading', {'reading': R(2)}, {'reading': 2}, 'b').endswith('CANDIDATE_REPLACED'))
        self.assertEqual(c['rev'], MAX)
        self.assertTrue(r.write(U, 'd1', 't', 1, 'reading', {'reading': R(3)}, {'reading': 3}, 'c').endswith('CANDIDATE_REVISION_EXHAUSTED'))
        self.assertEqual(c['position']['phraseIndex'], 2)
        self.assertEqual(r.resolve(U, 'd1', 'reading', 'dismiss', c['id'], MAX, r.revs()), 'RESOLVED')       # recovery
        self.assertTrue(r.write(U, 'd1', 't', 1, 'reading', {'reading': R(4)}, {'reading': 4}, 'd').endswith('CANDIDATE_CREATED'))
        self.assertEqual(r.cands[('d1', 'reading')]['rev'], 1); self.assertNotEqual(r.cands[('d1', 'reading')]['id'], c['id'])

    def test_offline_ordinal_final_value_overflow_and_recovery(self):
        r = rec(); r.claim(U, 'd1', 't', 0); r.claim(U, 'd2', 'p', 1)
        req = lambda o, s, g=1, i=10: dict(device='d1', instance='t', offline_session=s, ordinal=o, base_gen=g, base={'reading': 0}, final={'reading': R(i)})
        self.assertTrue(r.reconcile(U, req(MAX, 'last'))[1]['reading'].startswith('CONFLICT'))
        self.assertEqual(r.reconcile(U, req(2 ** 31, 'over'))[0], 'REJECTED')
        self.assertTrue(r.reconcile(U, req(1, 'reset', i=11))[1]['reading'].endswith('NOT_REPLACED_OLDER'))   # client reset, same gen
        r.claim(U, 'd1', 't2', 2)
        self.assertTrue(r.reconcile(U, dict(req(1, 'newgen', g=2, i=12), instance='t'))[1]['reading'].endswith('CANDIDATE_REPLACED'))
        self.assertEqual(r.cands[('d1', 'reading')]['position']['phraseIndex'], 12)

    def test_invalid_numeric_types_for_every_counter(self):
        r = rec(); r.claim(U, 'd1', 't', 0)
        base = dict(device='d1', instance='t', offline_session='s', ordinal=1, base_gen=1, base={'reading': 0}, final={'reading': R(1)})
        for bad in BAD:
            with self.subTest(bad=bad):
                self.assertEqual(r.claim(U, 'd1', 't', bad), 'INVALID')
                self.assertEqual(r.write(U, 'd1', 't', bad, 'reading', {'reading': R(1)}, {'reading': 1}, 'o'), 'INVALID')
                self.assertEqual(r.write(U, 'd1', 't', 1, 'reading', {'reading': R(1)}, {'reading': bad}, 'o'), 'INVALID')
                self.assertEqual(r.write(U, 'd1', 't', 1, 'reading', {'reading': R(bad)}, {'reading': 1}, 'o'), 'INVALID')
                for f in ('ordinal', 'base_gen'):
                    self.assertEqual(r.reconcile(U, dict(base, **{f: bad}, offline_session=f'{f}{bad!r}'))[0], 'REJECTED')
                self.assertEqual(r.reconcile(U, dict(base, base={'reading': bad}, offline_session=f'b{bad!r}'))[0], 'REJECTED')
                self.assertEqual(r.resolve(U, 'd1', 'reading', 'dismiss', bad, 1, r.revs()), 'INVALID')
                self.assertEqual(r.resolve(U, 'd1', 'reading', 'dismiss', 1, bad, r.revs()), 'INVALID')
                self.assertEqual(r.resolve(U, 'd1', 'reading', 'dismiss', 1, 1, {'reading': bad, 'audio': 0}), 'INVALID')
        self.assertEqual(r.offline, {})

    def test_structured_revision_comparison(self):
        r = rec(); r.claim(U, 'd1', 't', 0); r.claim(U, 'd2', 'p', 1)
        r.write(U, 'd1', 't', 1, 'reading', {'reading': R(1)}, {'reading': 1}, 'a'); c = r.cands[('d1', 'reading')]
        r.rev = {'reading': MAX, 'audio': MAX}
        self.assertEqual(r.resolve(U, 'd1', 'reading', 'dismiss', c['id'], c['rev'], 2 * MAX), 'INVALID')     # aggregate rejected
        self.assertEqual(r.resolve(U, 'd1', 'reading', 'dismiss', c['id'], c['rev'], {'reading': MAX}), 'INVALID')
        r.rev = {'reading': 3, 'audio': 5}
        self.assertEqual(r.resolve(U, 'd1', 'reading', 'dismiss', c['id'], c['rev'], {'reading': 5, 'audio': 3}), 'STALE_VIEW')   # same sum
        self.assertEqual(r.resolve(U, 'd1', 'reading', 'dismiss', c['id'], c['rev'], {'reading': 3, 'audio': 5}), 'RESOLVED')
        self.assertFalse(hasattr(r, 'total_rev'))

    def test_randomized_near_the_boundary(self):
        for seed in range(60):
            rng = random.Random(seed); r = rec()
            r.gen = MAX - rng.randrange(0, 3); r.owner = ('dX', 'iX')
            r.next_candidate_id = MAX - rng.randrange(0, 4); r.rev = {'reading': MAX - rng.randrange(0, 3), 'audio': MAX - rng.randrange(0, 3)}
            known = {'d1': r.gen, 'd2': r.gen}
            for k in range(40):
                d = rng.choice(['d1', 'd2']); a = rng.random()
                if a < 0.2:
                    r.claim(U, d, d + 'i', known[d]); known[d] = r.gen
                elif a < 0.3:
                    r.legacy_write(U, rng.randrange(200))
                elif a < 0.4 and r.cands:
                    (dev, st), c = rng.choice(sorted(r.cands.items()))
                    r.resolve(U, dev, st, rng.choice(['adopt', 'dismiss']), c['id'], c['rev'], r.revs())
                else:
                    s = rng.choice([1, MAX - 1, MAX, rng.randrange(1, 50)])
                    r.write(U, d, d + 'i', known[d], 'reading', {'reading': R(rng.randrange(200))}, {'reading': s}, f'o{k}')
                r.invariants()


# ════════════════════════ PO decisions PD-1 … PD-6 (model-level) ════════════════════════
class PODecisions(unittest.TestCase):
    def test_pd1_no_automatic_jump(self):
        r = rec(); r.claim(U, 'phone', 'p', 0); r.write(U, 'phone', 'p', 1, 'reading', {'reading': R(10)}, {'reading': 1}, 'a')
        r.claim(U, 'tablet', 't', 1); r.write(U, 'tablet', 't', 2, 'reading', {'reading': R(90)}, {'reading': 1}, 'b')
        self.assertEqual(r.claim(U, 'phone', 'p', 1), 'CONTENDED')                     # the phone must offer a choice
        out = r.write(U, 'phone', 'p', 1, 'reading', {'reading': R(11)}, {'reading': 2}, 'c')
        self.assertTrue(out.startswith('SESSION_SUPERSEDED')); self.assertEqual(r.pos['reading']['phraseIndex'], 90)

    def test_pd2_server_position_is_default_and_device_time_never_orders(self):
        r = rec(); r.claim(U, 'd1', 't', 0); r.claim(U, 'd2', 'p', 1)
        r.write(U, 'd2', 'p', 2, 'reading', {'reading': R(50)}, {'reading': 1}, 'x')
        r.write(U, 'd1', 't', 1, 'reading', {'reading': R(70)}, {'reading': 1}, 'y')
        self.assertEqual(r.pos['reading']['phraseIndex'], 50)
        self.assertTrue(all(all(type(v) is int for v in c['key']) and len(c['key']) == 3 for c in r.cands.values()))

    def test_pd3_candidate_kept_until_resolved_latest_per_device_stream(self):
        r = rec(); r.claim(U, 'd1', 't', 0); r.claim(U, 'd2', 'p', 1)
        r.write(U, 'd1', 't', 1, 'audio', {'audio': A(5, 50)}, {'audio': 1}, 'a')
        r.write(U, 'd1', 't', 1, 'reading', {'reading': R(6)}, {'reading': 1}, 'r')
        for k in range(2000):
            r.write(U, 'd2', 'p', 2, 'reading', {'reading': R(k % 200)}, {'reading': k + 1}, f'z{k}')
        self.assertIn(('d1', 'audio'), r.cands); self.assertIn(('d1', 'reading'), r.cands)
        r.write(U, 'd1', 't', 1, 'audio', {'audio': A(8, 80)}, {'audio': 2}, 'b')
        self.assertEqual(r.cands[('d1', 'audio')]['position']['phraseIndex'], 8)

    def test_pd4_legacy_updates_preserved_as_candidates(self):
        r = rec(); r.claim(U, 'd1', 't', 0)
        self.assertEqual(r.legacy_write(U, 7), 'CANDIDATE:CANDIDATE_CREATED'); self.assertEqual(r.legacy_write(U, 9), 'CANDIDATE:CANDIDATE_REPLACED')
        self.assertEqual(r.pos['reading']['phraseIndex'], 40); self.assertEqual(r.cands[('legacy', 'reading')]['position']['phraseIndex'], 9)

    def test_pd5_audio_write_does_not_move_reading(self):
        r = rec(); r.claim(U, 'd1', 't', 0)
        r.write(U, 'd1', 't', 1, 'audio', {'audio': dict(phraseIndex=None, phraseSet=None, seconds=12.0, bundle='B1')}, {'audio': 1}, 'a')
        self.assertEqual((r.pos['reading']['phraseIndex'], r.rev['reading']), (40, 0))
        for bad in (dict(phraseIndex=3, phraseSet=None, seconds=1.0, bundle='B1'), dict(phraseIndex=None, phraseSet='P1', seconds=1.0, bundle='B1')):
            self.assertEqual(r.write(U, 'd1', 't', 1, 'audio', {'audio': bad}, {'audio': 2}, 'b'), 'INVALID')
        self.assertEqual(r.write(U, 'd1', 't', 1, 'hybrid', {'reading': R(3), 'audio': dict(phraseIndex=None, phraseSet=None, seconds=1.0, bundle='B1')},
                                 {'reading': 1, 'audio': 2}, 'h'), 'INVALID')

    def test_pd6_no_mandatory_upgrade_without_po_authorization(self):
        self.assertEqual(cp3.legacy_policy('K2', None), ('withhold', 'default_no_mandatory_upgrade'))
        self.assertEqual(cp3.legacy_policy('K2', 'enforce'), (None, 'PD-6:separate_po_authorization_required'))
        self.assertEqual(cp3.legacy_policy('K2', 'enforce', '  '), (None, 'PD-6:separate_po_authorization_required'))
        self.assertEqual(cp3.legacy_policy('K2', 'enforce', 'PO-2027-001'), ('enforce', 'po_authorized'))
        self.assertEqual(cp3.legacy_policy('K2', 'ttl_drain', 'PO-x')[0], None)
        self.assertEqual(cp3.legacy_policy('K3', 'withhold'), (None, 'K3_blocked'))


# ════════════════════════ navigation v3 (P-A … P-D decided; UX-7) ════════════════════════
V2 = json.load(open(os.path.join(HERE, '..', '..', 'r1', 'harness', 'navigation_vectors_v2.json')))
RESOLUTION_PATH = os.path.join(HERE, '..', 'vectors', 'e1an-upstream-resolution.json')
RESOLUTION_SHA256 = '7c401cb4893c4cd582ab2af95a22e3e2718c64e27dc9a241f3b58d2cdcb8f991'


class NavigationV3(unittest.TestCase):
    def test_resolution_file_is_e1an_a891a61_verbatim(self):
        self.assertEqual(hashlib.sha256(open(RESOLUTION_PATH, 'rb').read()).hexdigest(), RESOLUTION_SHA256)

    def test_r1_vectors_with_po_resolution(self):
        res = json.load(open(RESOLUTION_PATH))['v2']
        rs = {(r['f'], r['i']): r for r in res['select']}; rt = {(r['f'], r['cur'], r['dir']): r for r in res['step']}
        for v in V2['select']:
            got = nav.select(V2['fixtures'][v['f']], v['i'])
            r = rs.get((v['f'], v['i']))
            self.assertEqual(list(got), [r['expect'][1], r['expect'][2]] if r else v['expect'], v)
        for v in V2['step']:
            got = nav.step(V2['fixtures'][v['f']], v['cur'], v['dir'], v.get('mode', 'hybrid'))
            r = rt.get((v['f'], v['cur'], v['dir']))
            self.assertEqual(list(got), [r['expect'][1], r['expect'][2]] if r else v['expect'], v)

    def test_backward_movement_and_ux7(self):
        self.assertEqual(nav.step(PH, 6, -1), (4, 'D-2'))          # narrated order [2, 4, 5, 6]
        self.assertEqual(nav.step(PH, 5, -1), (2, 'D-2'))
        self.assertEqual(nav.step(PH, 4, -1), (2, 'D-2+U-2'))
        for t, want in ((0.0, None), (1.99, None), (2.0, 2), (6.9, 4), (100.0, 6), (float('nan'), None)):
            self.assertEqual(nav.highlight_index(PH, t), want, t)


# ════════════════════════ §8 consistency review ════════════════════════
class ConsistencyReview(unittest.TestCase):
    def test_independent_reading_and_audio_progress(self):
        r = rec(); r.claim(U, 'd1', 't', 0)
        r.write(U, 'd1', 't', 1, 'reading', {'reading': R(9)}, {'reading': 1}, 'a')
        r.write(U, 'd1', 't', 1, 'audio', {'audio': A(3, 30)}, {'audio': 1}, 'b')
        self.assertEqual((r.pos['reading']['phraseIndex'], r.pos['audio']['phraseIndex']), (9, 3))

    def test_confirmed_only_seek_persistence(self):
        clk, c = mk(latency=0.5); c.request(100.0); go(clk, c, 0.2)
        self.assertEqual(c.persisted, []); go(clk, c, 1.0); self.assertEqual(c.persisted[-1]['seconds'], 100.0)

    def test_candidate_non_reuse(self):
        r = rec(); r.claim(U, 'd1', 't', 0); r.claim(U, 'd2', 'p', 1); issued = []
        for k in range(30):
            r.write(U, 'd1', 't', 1, 'reading', {'reading': R(k)}, {'reading': k + 1}, f'w{k}')
            c = r.cands[('d1', 'reading')]
            if not issued or issued[-1] != c['id']:
                issued.append(c['id'])
            r.resolve(U, 'd1', 'reading', 'dismiss', c['id'], c['rev'], r.revs())
        self.assertEqual(len(issued), len(set(issued)))

    def test_payload_bound_idempotency(self):
        r = rec(); r.claim(U, 'd1', 't', 0)
        self.assertEqual(r.write(U, 'd1', 't', 1, 'reading', {'reading': R(5)}, {'reading': 1}, 'op'), 'APPLIED')
        self.assertEqual(r.write(U, 'd1', 't', 1, 'reading', {'reading': R(5)}, {'reading': 1}, 'op'), 'DUPLICATE')
        self.assertEqual(r.write(U, 'd1', 't', 1, 'reading', {'reading': R(6)}, {'reading': 1}, 'op'), 'REJECTED_PAYLOAD_MISMATCH')
        self.assertEqual((r.pos['reading']['phraseIndex'], r.rev['reading']), (5, 1))
        st1 = r.reconcile(U, dict(device='d1', instance='t', offline_session='s', ordinal=1, base_gen=1, base={'audio': 0}, final={'audio': A(1, 1)}))
        self.assertEqual(r.reconcile(U, dict(device='d1', instance='t', offline_session='s', ordinal=1, base_gen=1, base={'audio': 0}, final={'audio': A(2, 2)}))[0],
                         'REJECTED_PAYLOAD_MISMATCH')
        self.assertEqual(st1[0], 'DONE')

    def test_backward_movement(self):
        clk, c = mk(); c.request(300.0); go(clk, c, 0.5); c.request(10.0); go(clk, c, 0.5)
        self.assertEqual(c.confirmed['canonical'], 10.0)
        r = rec(); r.claim(U, 'd1', 't', 0)
        r.write(U, 'd1', 't', 1, 'reading', {'reading': R(150)}, {'reading': 1}, 'a')
        self.assertEqual(r.write(U, 'd1', 't', 1, 'reading', {'reading': R(3)}, {'reading': 2}, 'b'), 'APPLIED')

    def test_unqualified_mapping_restrictions(self):
        reg = registry_with(ident(), impl(), approve=False)
        self.assertEqual(call(reg)[0], 10.0); self.assertEqual(call(reg, kind='observation')[0], 10.0)

    def test_source_lifecycle_isolation(self):
        clk, c = mk(); c.play(); go(clk, c, 3.0); c.load('b.mp3', bundle(bundle_id='B2')); go(clk, c, 0.1)
        self.assertEqual((c.estimate, c.hl_index, c.confirmed, c.pending), (0.0, None, None, None)); all_quiet(self, c)

    def test_legacy_compatibility_without_ttl_drainage(self):
        O = dict(id='O', asset='a0', timeline='T0', phrase_set='P'); K2 = dict(id='K2', asset='a2', timeline='T2', phrase_set='P')
        self.assertEqual(cp3.simulate(O, K2, 'withhold')['incoherent'], 0)
        self.assertGreater(cp3.simulate(O, K2, 'ttl_drain')['incoherent'], 0)


if __name__ == '__main__':
    unittest.main(verbosity=2)
