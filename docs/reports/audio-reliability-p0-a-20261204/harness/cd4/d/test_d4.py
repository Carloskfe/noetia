#!/usr/bin/env python3
"""NEM-027 C/D-4 — tests for PA-CD-21 (scope), PA-CD-22 (exact + canonical transcript identity), PA-CD-23 (recursive
identity, independent navigation vectors). Synthetic fixtures only (harness/cd2/d/synth.py)."""
import copy, json, os, sys, unittest
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE); sys.path.insert(0, os.path.join(HERE, '..', '..', 'cd2', 'd'))
import synth                      # noqa: E402
import transcript_identity as ti  # noqa: E402
import identity_gate_v4 as g4     # noqa: E402
import validator_v4 as v4         # noqa: E402

ISSUER = 'nem027-trusted-ingestion'


def on_asset(fx):
    return [fx['transcripts'][k] if k is not None else None for k in fx['order']]


def vtts(fx, **kw):
    return [ti.render_vtt(c, **kw) if c is not None else None for c in on_asset(fx)]


def asset_sha(fx):
    return ('%064x' % abs(hash(tuple(s['payload_sha'] for s in fx['segments']))))[:64]


def record_for(fx, files, parser_version=None, asset=None):
    entries = []
    for k, s in enumerate(fx['segments']):
        idn = ti.identity(files[k])
        entries.append(dict(segment_index=k, segment_payload_sha256=s['payload_sha'], transcript_source_sha256=idn['source_sha256'],
                            transcript_canonical_sha256=idn['canonical_sha256'], parser_version=parser_version or idn['parser_version']))
    rec = dict(issuer=ISSUER, asset_payload_sha256=asset or asset_sha(fx), entries=entries)
    return rec, {ISSUER: g4.record_digest(rec)}


def gt_map(fx):
    m = copy.deepcopy(fx['phrases'])
    for p in m:
        if p['type'] == 'text':
            g = fx['gt'].get(p['index'])
            if g:
                p['startTime'], p['endTime'] = round(g[0], 3), round(g[1], 3)
            else:
                p['startTime'], p['endTime'], p['exception'] = 0, 0, True
    return m


def dur(fx):
    return fx['segments'][-1]['start'] + fx['segments'][-1]['duration']


class TranscriptIdentity(unittest.TestCase):
    def setUp(self):
        self.cues = [dict(start=0.5, end=2.25, text='Pablo y Timoteo,  siervos'), dict(start=2.25, end=4.0, text='de Jesucristo')]

    def test_formatting_change_same_canonical_different_source(self):
        a, b = ti.render_vtt(self.cues), ti.render_vtt(self.cues, crlf=True, extra_blank=True, ident=True)
        self.assertNotEqual(ti.source_sha256(a), ti.source_sha256(b))
        self.assertEqual(ti.identity(a)['canonical_sha256'], ti.identity(b)['canonical_sha256'])

    def test_timestamp_change_below_precision(self):
        c2 = [dict(self.cues[0], start=0.5001), self.cues[1]]
        a, b = ti.render_vtt(self.cues), ti.render_vtt(c2, digits=4)
        self.assertNotEqual(ti.source_sha256(a), ti.source_sha256(b))
        self.assertEqual(ti.identity(a)['canonical_sha256'], ti.identity(b)['canonical_sha256'])

    def test_timestamp_change_above_precision(self):
        c2 = [dict(self.cues[0], start=0.502), self.cues[1]]
        self.assertNotEqual(ti.identity(ti.render_vtt(self.cues))['canonical_sha256'], ti.identity(ti.render_vtt(c2))['canonical_sha256'])

    def test_text_substitution(self):
        c2 = [self.cues[0], dict(self.cues[1], text='de Cristo Jesús')]
        a, b = ti.identity(ti.render_vtt(self.cues)), ti.identity(ti.render_vtt(c2))
        self.assertNotEqual(a['source_sha256'], b['source_sha256']); self.assertNotEqual(a['canonical_sha256'], b['canonical_sha256'])

    def test_source_identity_requires_bytes(self):
        with self.assertRaises(ti.TranscriptError):
            ti.source_sha256('a string, not the stored bytes')


class Gate(unittest.TestCase):
    def setUp(self):
        self.fx = synth.fixture('normal'); self.files = vtts(self.fx); self.asset = asset_sha(self.fx)

    def test_exact_provenance_whole_book(self):
        rec, tr = record_for(self.fx, self.files)
        s = g4.gate(self.asset, self.fx['segments'], self.files, rec, tr)
        self.assertEqual(s['state'], 'VERIFIED_PROVENANCE'); self.assertTrue(s['whole_book_identity'])
        self.assertFalse(s['timestamp_accuracy_established'])
        self.assertTrue(all(x['basis'] == 'provenance' and x['transcript']['source_sha256'] for x in s['segments']))

    def test_reformatted_transcript_is_canonical_only_not_verified(self):
        rec, tr = record_for(self.fx, self.files)
        s = g4.gate(self.asset, self.fx['segments'], vtts(self.fx, crlf=True, ident=True), rec, tr)
        self.assertEqual(s['state'], 'UNVERIFIED'); self.assertFalse(s['contradictions'])
        self.assertTrue(any('canonical_only' in n for n in s['notes']))

    def test_substituted_transcript_contradicted(self):
        rec, tr = record_for(self.fx, self.files)
        files = list(self.files); files[1] = vtts(synth.fixture('normal', seed=9))[1]
        self.assertEqual(g4.gate(self.asset, self.fx['segments'], files, rec, tr)['state'], 'CONTRADICTED')

    def test_substituted_recording_contradicted(self):
        rec, tr = record_for(self.fx, self.files)
        segs = copy.deepcopy(self.fx['segments']); segs[0]['payload_sha'] = 'f' * 64
        self.assertEqual(g4.gate(self.asset, segs, self.files, rec, tr)['state'], 'CONTRADICTED')

    def test_asset_digest_mismatch_contradicted(self):
        rec, tr = record_for(self.fx, self.files)
        self.assertEqual(g4.gate('e' * 64, self.fx['segments'], self.files, rec, tr)['state'], 'CONTRADICTED')

    def test_parser_version_difference(self):
        rec, tr = record_for(self.fx, self.files, parser_version='other-parser/0')
        s = g4.gate(self.asset, self.fx['segments'], self.files, rec, tr)          # exact bytes still decide
        self.assertEqual(s['state'], 'VERIFIED_PROVENANCE'); self.assertTrue(any('parser_version_differs' in n for n in s['notes']))
        s2 = g4.gate(self.asset, self.fx['segments'], vtts(self.fx, crlf=True), rec, tr)
        self.assertEqual(s2['state'], 'UNVERIFIED'); self.assertFalse(s2['contradictions'])

    def test_untrusted_or_unpinned_record_ignored(self):
        rec, tr = record_for(self.fx, self.files)
        self.assertEqual(g4.gate(self.asset, self.fx['segments'], self.files, rec, {ISSUER: '0' * 64})['state'], 'UNVERIFIED')
        self.assertEqual(g4.gate(self.asset, self.fx['segments'], self.files, dict(rec, issuer='self'), tr)['state'], 'UNVERIFIED')


class Scope(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.fx = None
        for seed in range(1, 41):                      # a correct recording whose sparse listening verifies (C/D-3 rules)
            fx = synth.fixture('normal', seed=seed)
            s = g4.gate(asset_sha(fx), fx['segments'], vtts(fx), listening=fx['listening'], listening_origin='synthetic listener')
            if s['state'] == 'VERIFIED_SAMPLED_REGIONS':
                cls.fx, cls.scope = fx, s; break

    def test_sampled_scope_is_explicit_and_partial(self):
        self.assertIsNotNone(self.fx, 'no synthetic seed verified by listening')
        s = self.scope
        self.assertFalse(s['whole_book_identity']); self.assertFalse(s['timestamp_accuracy_established'])
        total = sum(b - a for x in s['segments'] for a, b in x['sampled_ranges'])
        self.assertLess(total, 0.5 * dur(self.fx))
        self.assertTrue(all(x['sampled_ranges'] and x['uncertainty_s'] and x['origin'] == 'synthetic listener' for x in s['segments']))

    def test_validator_never_whole_book_qualifies_on_samples(self):
        fx, s = self.fx, self.scope
        binding = dict(asset_payload_sha256=asset_sha(fx), transcript_canonical_sha256=[x['transcript']['canonical_sha256'] for x in s['segments']])
        r = v4.validate(copy.deepcopy(fx['phrases']), gt_map(fx), dur(fx), scope=s, binding=binding, gt=fx['gt'])
        self.assertEqual(r['structural_verdict'], 'ACCEPT')
        self.assertTrue(r['semantic_verdict'].startswith('SAMPLED REGIONS ONLY'), r['semantic_verdict'])
        self.assertLess(r['metrics']['evaluated_phrases'], sum(1 for p in fx['phrases'] if p['type'] == 'text'))

    def test_unbound_scope_not_eligible(self):
        fx = synth.fixture('normal'); files = vtts(fx); rec, tr = record_for(fx, files)
        s = g4.gate(asset_sha(fx), fx['segments'], files, rec, tr)
        bad = dict(asset_payload_sha256='a' * 64, transcript_canonical_sha256=[x['transcript']['canonical_sha256'] for x in s['segments']])
        r = v4.validate(copy.deepcopy(fx['phrases']), gt_map(fx), dur(fx), scope=s, binding=bad, gt=fx['gt'])
        self.assertIn('not bound', r['semantic_verdict'])

    def test_provenance_scope_allows_whole_book_qualification(self):
        fx = synth.fixture('normal'); files = vtts(fx); rec, tr = record_for(fx, files)
        s = g4.gate(asset_sha(fx), fx['segments'], files, rec, tr)
        binding = dict(asset_payload_sha256=asset_sha(fx), transcript_canonical_sha256=[x['transcript']['canonical_sha256'] for x in s['segments']])
        r = v4.validate(copy.deepcopy(fx['phrases']), gt_map(fx), dur(fx), scope=s, binding=binding, gt=fx['gt'])
        self.assertEqual(r['semantic_verdict'], 'QUALIFIED')

    def test_generic_verified_string_is_not_enough(self):
        fx = synth.fixture('normal')
        r = v4.validate(copy.deepcopy(fx['phrases']), gt_map(fx), dur(fx), scope={'state': 'VERIFIED'}, binding={}, gt=fx['gt'])
        self.assertTrue(r['semantic_verdict'].startswith('NOT ELIGIBLE'))


class RecursiveIdentity(unittest.TestCase):
    def setUp(self):
        self.frozen = [dict(index=0, type='text', text='a b c', chapter=1, meta={'section': [1, 2], 'flags': {'verse': True}}, startTime=0, endTime=0),
                       dict(index=1, type='text', text='d e f', chapter=1, meta={'section': [1, 3], 'flags': {'verse': False}}, startTime=0, endTime=0)]

    def cand(self):
        c = copy.deepcopy(self.frozen); c[0].update(startTime=1.0, endTime=2.0); c[1].update(startTime=2.0, endTime=3.0); return c

    def test_timing_only_changes_accepted(self):
        self.assertEqual(v4.identity_ok(self.frozen, self.cand()), (True, None))

    def test_nested_bool_vs_int(self):
        c = self.cand(); c[0]['meta']['flags']['verse'] = 1
        self.assertFalse(v4.identity_ok(self.frozen, c)[0])

    def test_nested_int_vs_float(self):
        c = self.cand(); c[1]['meta']['section'][1] = 3.0
        self.assertFalse(v4.identity_ok(self.frozen, c)[0])

    def test_chapter_association_type_and_value(self):
        c = self.cand(); c[1]['chapter'] = True
        self.assertFalse(v4.identity_ok(self.frozen, c)[0])
        c = self.cand(); c[1]['chapter'] = 2
        self.assertFalse(v4.identity_ok(self.frozen, c)[0])

    def test_field_order_presence_and_extra_fields(self):
        c = self.cand(); c[0] = dict(reversed(list(c[0].items())))
        self.assertFalse(v4.identity_ok(self.frozen, c)[0])
        c = self.cand(); del c[1]['meta']
        self.assertFalse(v4.identity_ok(self.frozen, c)[0])
        c = self.cand(); c[1]['canonicalExtra'] = None
        self.assertFalse(v4.identity_ok(self.frozen, c)[0])

    def test_nested_list_order(self):
        c = self.cand(); c[0]['meta']['section'] = [2, 1]
        self.assertFalse(v4.identity_ok(self.frozen, c)[0])

    def test_v3_would_have_accepted_nested_bool(self):
        # documents the PA-CD-23 gap: v3 compared nested values with ==, where 1 == True
        import importlib.util
        s = importlib.util.spec_from_file_location('v3', os.path.join(HERE, '..', '..', 'cd3', 'd', 'validator_v3.py')); v3 = importlib.util.module_from_spec(s); s.loader.exec_module(v3)
        c = self.cand(); c[0]['meta']['flags']['verse'] = 1
        self.assertTrue(v3.identity_ok(self.frozen, c)[0])
        self.assertFalse(v4.identity_ok(self.frozen, c)[0])


class Navigation(unittest.TestCase):
    V = json.load(open(os.path.join(HERE, 'navigation_vectors.json')))['fixtures']

    def run_fixture(self, name):
        fxt = self.V[name]; nav = v4.Navigator(fxt['phrases'])
        self.assertEqual(nav.narrated, fxt['narrated'])
        for i, (tgt, rule) in fxt['select'].items():
            self.assertEqual(list(nav.select(int(i))), [tgt, rule], f'{name} select {i}')
        for p, t in fxt['seek_time'].items():
            self.assertAlmostEqual(nav.seek_time(int(p)), t, places=6, msg=f'{name} seek_time {p}')
        for cur, n, tgt, rule in fxt['step']:
            self.assertEqual(list(nav.step(cur, n)), [tgt, rule], f'{name} step {cur} {n:+d}')

    def test_F1_chapters_unmatched_headings_separators_repeats(self):
        self.run_fixture('F1_two_chapters')

    def test_F2_start_boundary_and_unreachable(self):
        self.run_fixture('F2_start_unmatched_and_unreachable')

    def test_D1_never_seeks_to_zero(self):
        nav = v4.Navigator(self.V['F2_start_unmatched_and_unreachable']['phrases'])
        tgt, _ = nav.select(0)
        self.assertIsNone(tgt); self.assertIsNone(nav.seek_time(tgt))

    def test_repeated_text_navigates_by_position(self):
        nav = v4.Navigator(self.V['F1_two_chapters']['phrases'])
        self.assertEqual(nav.step(4, 2)[0], 9); self.assertEqual(nav.step(10, -2)[0], 6)

    def test_validator_reports_proposals_used(self):
        ph = self.V['F1_two_chapters']['phrases']
        frozen = [{k: v for k, v in p.items() if k not in ('startTime', 'endTime', 'exception')} for p in ph]
        r = v4.validate(frozen, ph, 12.0)
        self.assertEqual(r['structural_verdict'], 'ACCEPT', r['failed_structural'])
        self.assertTrue({'P-NAV-1', 'P-NAV-2', 'P-NAV-3'} <= set(r['proposals_used']))
        self.assertTrue(r['semantic_verdict'].startswith('NOT ELIGIBLE'))


if __name__ == '__main__':
    unittest.main(verbosity=2)
