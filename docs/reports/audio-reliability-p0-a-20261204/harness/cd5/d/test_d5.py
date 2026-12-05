#!/usr/bin/env python3
"""NEM-027 C/D-5 — adversarial tests for PA-CD-24 (inconsistent trusted provenance), PA-CD-25 (complete identity
binding) and PA-CD-26 (ground-truth completeness). Synthetic fixtures only (harness/cd2/d/synth.py)."""
import copy, os, sys, unittest
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE); sys.path.insert(0, os.path.join(HERE, '..', '..', 'cd2', 'd')); sys.path.insert(0, os.path.join(HERE, '..', '..', 'cd4', 'd'))
import synth                      # noqa: E402
import transcript_identity as ti  # noqa: E402
import identity_gate_v4 as g4     # noqa: E402
import validator_v4 as v4         # noqa: E402
import identity_gate_v5 as g5     # noqa: E402
import validator_v5 as v5         # noqa: E402
import ground_truth as gt         # noqa: E402

ISSUER = 'nem027-trusted-ingestion'
H = lambda c: c * 64


def vtts(fx, **kw):
    return [ti.render_vtt(fx['transcripts'][k], **kw) if k is not None else None for k in fx['order']]


def asset_sha(fx):
    return ('%064x' % abs(hash(tuple(s['payload_sha'] for s in fx['segments']))))[:64]


def record(fx, files, asset=None, mutate=None):
    entries = []
    for k, s in enumerate(fx['segments']):
        t = g5.transcript_identity(files[k])
        entries.append(dict(segment_index=k, segment_payload_sha256=s['payload_sha'], transcript_source_sha256=t['source_sha256'],
                            transcript_canonical_sha256=t['canonical_sha256'], parser_version=t['parser_version'], canonical_rules_sha256=t['canonical_rules_sha256']))
    rec = dict(issuer=ISSUER, asset_payload_sha256=asset or asset_sha(fx), entries=entries)
    if mutate:
        mutate(rec)
    return rec, {ISSUER: g5.record_digest(rec)}           # pinned AFTER mutation: a trusted issuer issued this record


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


def evidence(fx, files, rec=None, tr=None, **kw):
    return dict(asset_payload_sha256=asset_sha(fx), segments=fx['segments'], transcript_files=files, record=rec, trusted=tr, **kw)


def manifest(fx, files, scope, version='asset-v1'):
    o = scope['observed']
    return dict(asset_payload_sha256=o['asset_payload_sha256'], asset_version=version, segments=copy.deepcopy(o['segments']),
                transcripts=copy.deepcopy(o['transcripts']), timeline_sha256=gt.timeline_digest(asset_sha(fx), fx['segments']),
                phrase_set_sha256=gt.phrase_set_digest(fx['phrases']), evidence=dict(state=scope['state'], origin=scope['origin'] or 'none'))


def inventory(fx, indices=None, coverage='complete', selection=None, **extra):
    texts = [p['index'] for p in fx['phrases'] if p['type'] == 'text']
    use = texts if indices is None else indices
    ent = {}
    for i in use:
        g = fx['gt'].get(i)
        ent[i] = dict(label='narrated', start=g[0], end=g[1], uncertainty_s=0.02) if g else \
            dict(label='non_narrated', evidence=dict(kind='listened_no_narration', origin='synthetic operator'))
    inv = dict(inventory_id='inv-1', origin='synthetic operator', independent=True, method='synthetic exact', asset_payload_sha256=asset_sha(fx),
               timeline_sha256=gt.timeline_digest(asset_sha(fx), fx['segments']), phrase_set_sha256=gt.phrase_set_digest(fx['phrases']),
               coverage=coverage, selection=selection or dict(method='exhaustive'), exclusions=[], entries=ent)
    inv.update(extra)
    return inv


class PACD24(unittest.TestCase):
    def setUp(self):
        self.fx = synth.fixture('normal'); self.files = vtts(self.fx); self.asset = asset_sha(self.fx)

    def run_gate(self, rec, tr, files=None, segs=None, asset=None):
        return g5.gate(asset or self.asset, segs or self.fx['segments'], files or self.files, rec, tr)

    def test_consistent_record_verifies(self):
        s = self.run_gate(*record(self.fx, self.files))
        self.assertEqual(s['state'], 'VERIFIED_PROVENANCE'); self.assertEqual(s['record_status'], 'consistent')
        self.assertFalse(s['timestamp_accuracy_established'])

    def test_exact_matches_canonical_differs_same_parser(self):
        def m(r): r['entries'][1]['transcript_canonical_sha256'] = H('a')
        rec, tr = record(self.fx, self.files, mutate=m)
        s = self.run_gate(rec, tr)
        self.assertEqual(s['state'], 'CONTRADICTED'); self.assertEqual(s['record_status'], 'inconsistent')
        self.assertTrue(any('record_inconsistent' in c for c in s['contradictions']))
        self.assertEqual(g4.gate(self.asset, self.fx['segments'], self.files, *self.v4_record())['state'], 'VERIFIED_PROVENANCE',
                         'v4 defect reproduced: exact match alone verified the segment')

    def v4_record(self):
        rec = dict(issuer=ISSUER, asset_payload_sha256=self.asset, entries=[])
        for k, s in enumerate(self.fx['segments']):
            t = ti.identity(self.files[k])
            rec['entries'].append(dict(segment_index=k, segment_payload_sha256=s['payload_sha'], transcript_source_sha256=t['source_sha256'],
                                       transcript_canonical_sha256=H('a') if k == 1 else t['canonical_sha256'], parser_version=t['parser_version']))
        return rec, {ISSUER: g4.record_digest(rec)}

    def test_exact_differs_canonical_matches(self):
        s = self.run_gate(*record(self.fx, self.files), files=vtts(self.fx, crlf=True, ident=True))
        self.assertEqual(s['state'], 'UNVERIFIED'); self.assertFalse(s['contradictions'])
        self.assertTrue(any('canonical_only' in n for n in s['notes']))

    def test_parser_version_differs_is_unverified(self):
        def m(r):
            for e in r['entries']:
                e['parser_version'] = 'other-parser/0'
        s = self.run_gate(*record(self.fx, self.files, mutate=m))
        self.assertEqual(s['state'], 'UNVERIFIED'); self.assertFalse(s['contradictions'])
        self.assertTrue(any('parser_or_rules_differ' in n for n in s['notes']))

    def test_canonical_rules_differ_is_unverified(self):
        def m(r): r['entries'][0]['canonical_rules_sha256'] = H('b')
        s = self.run_gate(*record(self.fx, self.files, mutate=m))
        self.assertEqual(s['state'], 'UNVERIFIED')

    def test_missing_or_malformed_identities(self):
        for name, m in [('missing field', lambda r: r['entries'][0].pop('parser_version')),
                        ('uppercase digest', lambda r: r['entries'][0].update(transcript_source_sha256=r['entries'][0]['transcript_source_sha256'].upper())),
                        ('short digest', lambda r: r['entries'][1].update(segment_payload_sha256='abc')),
                        ('bool index', lambda r: r['entries'][0].update(segment_index=False)),
                        ('extra field', lambda r: r['entries'][0].update(verified='yes')),
                        ('missing entry', lambda r: r['entries'].pop()),
                        ('asset digest missing', lambda r: r.pop('asset_payload_sha256'))]:
            with self.subTest(name):
                s = self.run_gate(*record(self.fx, self.files, mutate=m))
                self.assertEqual(s['state'], 'UNVERIFIED'); self.assertEqual(s['record_status'], 'invalid')
        files = list(self.files); files[0] = None
        self.assertEqual(self.run_gate(*record(self.fx, self.files), files=files)['state'], 'UNVERIFIED')
        segs = copy.deepcopy(self.fx['segments']); segs[2]['payload_sha'] = None
        self.assertEqual(self.run_gate(*record(self.fx, self.files), segs=segs)['state'], 'UNVERIFIED')

    def test_segment_substitution_and_reordering(self):
        segs = copy.deepcopy(self.fx['segments']); segs[1]['payload_sha'] = H('c')
        self.assertEqual(self.run_gate(*record(self.fx, self.files), segs=segs)['state'], 'CONTRADICTED')
        segs = copy.deepcopy(self.fx['segments']); segs[0], segs[1] = segs[1], segs[0]
        self.assertEqual(self.run_gate(*record(self.fx, self.files), segs=segs)['state'], 'CONTRADICTED')

    def test_transcript_substitution(self):
        files = list(self.files); files[2] = vtts(synth.fixture('normal', seed=7))[2]
        self.assertEqual(self.run_gate(*record(self.fx, self.files), files=files)['state'], 'CONTRADICTED')

    def test_asset_substitution(self):
        self.assertEqual(self.run_gate(*record(self.fx, self.files), asset=H('d'))['state'], 'CONTRADICTED')

    def test_contradictory_entries(self):
        def dup(r):
            e = dict(r['entries'][0]); e['transcript_source_sha256'] = H('e'); r['entries'].append(e)
        s = self.run_gate(*record(self.fx, self.files, mutate=dup))
        self.assertEqual(s['state'], 'CONTRADICTED'); self.assertEqual(s['record_status'], 'inconsistent')

        def two_canon(r):
            r['entries'][1]['transcript_source_sha256'] = r['entries'][0]['transcript_source_sha256']
        self.assertEqual(self.run_gate(*record(self.fx, self.files, mutate=two_canon))['record_status'], 'inconsistent')

        def same_dup(r): r['entries'].append(dict(r['entries'][0]))
        s = self.run_gate(*record(self.fx, self.files, mutate=same_dup))
        self.assertEqual((s['state'], s['record_status']), ('UNVERIFIED', 'invalid'))

    def test_untrusted_record_ignored(self):
        rec, tr = record(self.fx, self.files)
        self.assertEqual(self.run_gate(rec, {ISSUER: H('0')})['record_status'], 'untrusted')
        self.assertEqual(self.run_gate(dict(rec, issuer='self'), tr)['state'], 'UNVERIFIED')


class PACD25(unittest.TestCase):
    def setUp(self):
        self.fx = synth.fixture('normal'); self.files = vtts(self.fx)
        self.rec, self.tr = record(self.fx, self.files)
        self.ev = evidence(self.fx, self.files, self.rec, self.tr)
        self.scope = g5.gate(**self.ev)
        self.man = manifest(self.fx, self.files, self.scope)
        self.inv = inventory(self.fx)

    def val(self, man=None, ev=None, frozen=None, version='asset-v1', inv=None):
        return v5.validate(frozen or copy.deepcopy(self.fx['phrases']), gt_map(self.fx), dur(self.fx), manifest=man if man is not None else self.man,
                           evidence=ev or self.ev, inventory=inv or self.inv, asset_version=version)

    def test_complete_binding_qualifies(self):
        r = self.val()
        self.assertEqual(r['binding'], dict(manifest_problems=[], binding_problems=[], recomputed_state='VERIFIED_PROVENANCE', record_status='consistent'))
        self.assertTrue(r['semantic_verdict'].startswith('QUALIFIED'), r['semantic_verdict'])

    def mutated(self, f):
        m = copy.deepcopy(self.man); f(m); return self.val(man=m)

    def test_substitutions_rejected(self):
        cases = {
            'asset_payload_differs': lambda m: m.update(asset_payload_sha256=H('1')),
            'segment_identities_or_order_differ': lambda m: m['segments'][1].update(payload_sha256=H('2')),
            'transcript_identities_differ': lambda m: m['transcripts'][0].update(canonical_sha256=H('3')),
            'timeline_differs': lambda m: m.update(timeline_sha256=H('4')),
            'phrase_set_differs': lambda m: m.update(phrase_set_sha256=H('5')),
        }
        for want, f in cases.items():
            with self.subTest(want):
                r = self.mutated(f)
                self.assertTrue(r['semantic_verdict'].startswith('NOT ELIGIBLE'), r['semantic_verdict'])
                self.assertTrue(any(p.startswith(want) for p in r['binding']['binding_problems']), r['binding'])
        for field in ('source_sha256', 'parser_version', 'canonical_rules_sha256'):
            with self.subTest(field):
                r = self.mutated(lambda m: m['transcripts'][1].update({field: 'p/9' if field == 'parser_version' else H('6')}))
                self.assertTrue(r['semantic_verdict'].startswith('NOT ELIGIBLE'))

    def test_segment_order_swapped_in_manifest(self):
        def f(m):
            m['segments'][0]['payload_sha256'], m['segments'][1]['payload_sha256'] = m['segments'][1]['payload_sha256'], m['segments'][0]['payload_sha256']
        self.assertIn('segment_identities_or_order_differ', self.mutated(f)['binding']['binding_problems'])

    def test_asset_version_differs(self):
        r = self.val(version='asset-v2')
        self.assertIn('asset_version_differs', r['binding']['binding_problems'])

    def test_scope_reused_on_other_phrase_set_or_timeline(self):
        frozen = copy.deepcopy(self.fx['phrases']); frozen[3]['text'] += ' (edición distinta)'
        r = v5.validate(frozen, [dict(p, text=frozen[i]['text']) for i, p in enumerate(gt_map(self.fx))], dur(self.fx), manifest=self.man,
                        evidence=self.ev, inventory=self.inv, asset_version='asset-v1')
        self.assertIn('phrase_set_differs', r['binding']['binding_problems'])
        segs = copy.deepcopy(self.fx['segments']); segs[1]['start'] += 0.5
        r = self.val(ev=dict(self.ev, segments=segs))
        self.assertIn('timeline_differs', r['binding']['binding_problems'])

    def test_malformed_and_incomplete_manifests(self):
        cases = [lambda m: m.pop('phrase_set_sha256'), lambda m: m.update(asset_payload_sha256=m['asset_payload_sha256'].upper()),
                 lambda m: m.update(asset_version=' '), lambda m: m['segments'][0].update(index=True), lambda m: m['transcripts'].pop(),
                 lambda m: m.update(evidence={'state': 'VERIFIED'}), lambda m: m.update(timeline_sha256='0x' + H('7')[2:])]
        for k, f in enumerate(cases):
            with self.subTest(k):
                r = self.mutated(f)
                self.assertTrue(r['binding']['manifest_problems'], r['binding'])
                self.assertTrue(r['semantic_verdict'].startswith('NOT ELIGIBLE'))

    def test_label_alone_never_establishes_eligibility(self):
        ev = evidence(self.fx, self.files)                    # no record, no listening
        r = self.val(ev=ev)                                   # manifest still says VERIFIED_PROVENANCE
        self.assertTrue(any(p.startswith('evidence_scope_differs') for p in r['binding']['binding_problems']))
        self.assertTrue(r['semantic_verdict'].startswith('NOT ELIGIBLE'))
        m = copy.deepcopy(self.man); m['evidence'] = dict(state='UNVERIFIED', origin='none')
        r = self.val(man=m, ev=ev)
        self.assertEqual(r['semantic_verdict'], 'NOT ELIGIBLE (recording identity UNVERIFIED)')

    def test_precomputed_scope_not_accepted(self):
        r = v5.validate(copy.deepcopy(self.fx['phrases']), gt_map(self.fx), dur(self.fx), manifest=self.man, evidence=dict(scope=self.scope),
                        inventory=self.inv, asset_version='asset-v1')
        self.assertIn('raw_evidence_missing', r['binding']['binding_problems'])


class PACD26(unittest.TestCase):
    def setUp(self):
        self.fx = synth.fixture('normal'); self.files = vtts(self.fx)
        rec, tr = record(self.fx, self.files)
        self.ev = evidence(self.fx, self.files, rec, tr)
        self.man = manifest(self.fx, self.files, g5.gate(**self.ev))
        self.texts = [p['index'] for p in self.fx['phrases'] if p['type'] == 'text']
        self.difficult = set(self.texts[::6])                 # synthetic 'difficult' class (e.g. repeated passages)
        self.classes = dict(difficult=self.difficult, first_half=set(self.texts[:len(self.texts) // 2]), second_half=set(self.texts[len(self.texts) // 2:]))

    def val(self, inv, cand=None):
        return v5.validate(copy.deepcopy(self.fx['phrases']), cand or gt_map(self.fx), dur(self.fx), manifest=self.man, evidence=self.ev,
                           inventory=inv, asset_version='asset-v1', classes=self.classes)

    def test_trusted_provenance_alone_is_not_ground_truth(self):
        r = self.val(None)
        self.assertEqual(r['layers']['L1_recording_identity']['state'], 'VERIFIED_PROVENANCE')
        self.assertEqual(r['layers']['L4_whole_book_coverage']['state'], 'NOT ESTABLISHED')
        self.assertTrue(r['semantic_verdict'].startswith('NOT ELIGIBLE'))

    def test_sixty_phrase_sample_claimed_complete(self):
        r = self.val(inventory(self.fx, self.texts[:60], coverage='complete'))
        L = r['layers']
        self.assertIn('claimed_complete_but_incomplete', L['L2_sampled_timing']['inventory_findings'])
        self.assertEqual(L['L4_whole_book_coverage']['state'], 'NOT ESTABLISHED')
        self.assertTrue(L['L5_whole_book_semantic'].startswith('NOT ELIGIBLE'))
        self.assertEqual(L['L2_sampled_timing']['n_evaluated'], 60)
        self.assertEqual(L['L2_sampled_timing']['start_p95_upper_order_statistic'], 60, 'n = 60: the 95 % upper bound on p95 is the sample maximum')

    def test_small_sample_p95_bound_not_estimable(self):
        inv = inventory(self.fx, self.texts[::4], coverage='sampled', selection=dict(method='systematic'))
        L = self.val(inv)['layers']['L2_sampled_timing']
        self.assertIsNone(L['start_p95_upper_95ci']); self.assertLess(L['n_evaluated'], 59)

    def test_unannotated_phrases_are_not_non_narrated(self):
        inv = inventory(self.fx, self.texts[:30], coverage='sampled', selection=dict(method='systematic'))
        r = self.val(inv)
        self.assertEqual(r['layers']['L2_sampled_timing']['timed_but_labelled_non_narrated'], [])
        self.assertEqual(r['layers']['L2_sampled_timing']['unannotated'], len(self.texts) - 30)
        # contrast: v4 under a provenance scope treats the same timed, unannotated phrases as false timings
        partial = {i: self.fx['gt'][i] for i in self.texts[:30]}
        rec = dict(issuer=ISSUER, asset_payload_sha256=asset_sha(self.fx), entries=[])
        for k, sg in enumerate(self.fx['segments']):
            t = ti.identity(self.files[k])
            rec['entries'].append(dict(segment_index=k, segment_payload_sha256=sg['payload_sha'], transcript_source_sha256=t['source_sha256'],
                                       transcript_canonical_sha256=t['canonical_sha256'], parser_version=t['parser_version']))
        s4 = g4.gate(asset_sha(self.fx), self.fx['segments'], self.files, rec, {ISSUER: g4.record_digest(rec)})
        b4 = dict(asset_payload_sha256=asset_sha(self.fx), transcript_canonical_sha256=[x['transcript']['canonical_sha256'] for x in s4['segments']])
        r4 = v4.validate(copy.deepcopy(self.fx['phrases']), gt_map(self.fx), dur(self.fx), scope=s4, binding=b4, gt=partial)
        self.assertEqual(r4['metrics']['false_timed'], len(self.texts) - 30, 'v4 defect reproduced')
        self.assertIn('timed non-narrated', r4['semantic_verdict'])

    def test_non_narrated_from_absence_rejected(self):
        inv = inventory(self.fx, self.texts[:60], coverage='complete')
        for i in self.texts[60:]:
            inv['entries'][i] = dict(label='non_narrated', evidence=dict(kind='absent_from_sample', origin='auto-fill'))
        L = self.val(inv)['layers']
        self.assertTrue(any(f.startswith('invalid_labels:') for f in L['L2_sampled_timing']['inventory_findings']))
        self.assertEqual(L['L4_whole_book_coverage']['state'], 'NOT ESTABLISHED')

    def test_incorrect_non_narrated_label_is_surfaced(self):
        inv = inventory(self.fx)
        wrong = self.texts[10]
        inv['entries'][wrong] = dict(label='non_narrated', evidence=dict(kind='listened_no_narration', origin='operator B'))
        r = self.val(inv)
        self.assertIn(wrong, r['layers']['L2_sampled_timing']['timed_but_labelled_non_narrated'])
        self.assertIn('timed non-narrated', r['semantic_verdict'])

    def test_selective_sampling_and_omitted_difficult_passages(self):
        easy = [i for i in self.texts if i not in self.difficult]
        r = self.val(inventory(self.fx, easy[:40], coverage='sampled', selection=dict(method='stratified_random', seed=1)))
        self.assertTrue(any(f.startswith('omitted_class:difficult') for f in r['layers']['L2_sampled_timing']['representativeness_flags']))
        inv = inventory(self.fx, easy[:40], coverage='sampled', selection=dict(method='stratified_random', seed=1))
        inv['exclusions'] = [dict(index=i, reason='hard to mark') for i in self.difficult]
        flags = self.val(inv)['layers']['L2_sampled_timing']['representativeness_flags']
        self.assertTrue(any('all' in f and 'excluded' in f for f in flags), flags)
        first = [i for i in self.texts[:len(self.texts) // 2]]
        r = self.val(inventory(self.fx, first + self.texts[-2:], coverage='sampled', selection=dict(method='systematic')))
        self.assertTrue(any(f.startswith('underrepresented_class:second_half') for f in r['layers']['L2_sampled_timing']['representativeness_flags']))

    def test_selection_and_independence_required(self):
        L = self.val(inventory(self.fx, self.texts[:20], coverage='sampled', selection=dict(method='convenience')))['layers']['L2_sampled_timing']
        self.assertIn('selection_method_undeclared_or_not_permitted', L['inventory_findings'])
        L = self.val(inventory(self.fx, independent=False))['layers']
        self.assertFalse(L['L2_sampled_timing']['inventory_valid'])
        self.assertTrue(L['L5_whole_book_semantic'].startswith('NOT ELIGIBLE'))
        L = self.val(inventory(self.fx, phrase_set_sha256=H('8')))['layers']
        self.assertIn('inventory_bound_to_other_phrase_set', L['L2_sampled_timing']['inventory_findings'])

    def test_complete_independent_inventory_qualifies(self):
        r = self.val(inventory(self.fx))
        self.assertEqual(r['layers']['L4_whole_book_coverage']['state'], 'MEASURED')
        self.assertTrue(r['semantic_verdict'].startswith('QUALIFIED'), r['semantic_verdict'])

    def test_quantile_bound(self):
        self.assertEqual(gt.quantile_upper_bound(list(range(59)))[1], 59)
        self.assertEqual(gt.quantile_upper_bound(list(range(58))), (None, None))
        v, k = gt.quantile_upper_bound(list(range(200)))
        self.assertTrue(190 <= k <= 200)


if __name__ == '__main__':
    unittest.main(verbosity=2)
