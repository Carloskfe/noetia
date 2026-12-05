#!/usr/bin/env python3
"""NEM-027 C/D-6 — logic tests for listening_evaluate.py and fa1_evaluate_v2.py.
ALL operator inputs below are SYNTHETIC test fixtures. They are not, and must never be reported as, human observations.
The tests assert structure and classification logic only and print no sealed timing."""
import copy, json, os, sys, unittest
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import listening_evaluate as le   # noqa: E402
import fa1_evaluate_v2 as fe      # noqa: E402
import listening_evaluate_v2 as le2  # noqa: E402

R = os.path.join(HERE, '..', '..')
TREF = {x['id']: x for x in json.load(open(le.TREF))['excerpts']}
CREF = json.load(open(le.CREF))


def synthetic_listening(e11_heard):
    rows = []
    for x in le.PKG['excerpts']:
        heard = ' '.join(TREF[x['id']]['cue_text_overlapping'])[:120]
        if x['id'] == 'E11':
            heard = e11_heard
        rows.append(dict(id=x['id'], segment_index=x['segment_index'], start_s=x['start_s'], end_s=x['end_s'],
                         first_word_mark_s=round(TREF[x['id']]['first_cue_start_s'] + 0.2, 3), heard=heard, unintelligible=False))
    return dict(form='NEM-027 listening v2 (SYNTHETIC TEST FIXTURE)', package_asset_sha256=le.PKG['asset']['sha256'],
                sealed_expected_reference_sha256=le.PKG['sealed_expected_reference_sha256'], listener='synthetic-test', responses=rows)


class Listening(unittest.TestCase):
    def test_refuses_wrong_asset_or_incomplete(self):
        r = synthetic_listening('x'); r['package_asset_sha256'] = '0' * 64
        self.assertTrue(le.evaluate(r)['status'].startswith('REFUSED'))
        r = synthetic_listening('x'); r['responses'].pop()
        self.assertTrue(le.evaluate(r)['status'].startswith('REFUSED'))

    def test_e11_canonical_match_is_transcript_defect_not_recording_fault(self):
        out = le.evaluate(synthetic_listening(CREF['candidates'][0]['text']))
        e11 = out['layer3_canonical_correspondence']
        self.assertFalse(e11['transcript_match']); self.assertTrue(e11['canonical_match'])
        self.assertEqual(e11['e11_classification'], 'transcript_defect_recording_consistent_with_canonical_text')
        self.assertEqual(out['layer4_timestamp_accuracy'][:15], 'NOT ESTABLISHED')
        self.assertNotEqual(out['layer1_recording_identity']['state'], 'VERIFIED_PROVENANCE')
        self.assertTrue(all(r['transcript_match'] for r in out['layer2_transcript_accuracy'] if r['id'] != 'E11'))

    def test_e11_neither_reference_is_unresolved(self):
        e11 = le.evaluate(synthetic_listening('palabras que no aparecen en ninguna referencia conocida'))['layer3_canonical_correspondence']
        self.assertEqual(e11['e11_classification'], 'unresolved_neither_reference_heard')

    def test_e11_transcript_match_is_flagged_unexpected(self):
        e11 = le.evaluate(synthetic_listening(' '.join(TREF['E11']['cue_text_overlapping'])))['layer3_canonical_correspondence']
        self.assertEqual(e11['e11_classification'], 'unexpected_transcript_match')

    def test_transcript_binding_reports_merged_and_derived(self):
        out = le.evaluate(synthetic_listening('x y z w'))
        self.assertEqual(out['transcript_binding']['merged_source_sha256'][:8], 'b315f842')
        self.assertEqual(len(out['transcript_binding']['derived_per_segment_sha256']), 4)


class ListeningV2Marks(unittest.TestCase):
    def test_marks_at_file_end_or_missing_are_excluded(self):
        r = synthetic_listening(CREF['candidates'][0]['text'])
        r['responses'][0]['first_word_mark_s'] = r['responses'][0]['end_s'] + 0.25      # pressed after playback ended
        r['responses'][1]['first_word_mark_s'] = None
        out = le2.evaluate(r)
        self.assertEqual(out['marks'], dict(valid=10, missing=1, invalid=1))
        rows = {x['id']: x for x in out['layer2_transcript_accuracy']}
        self.assertFalse(rows['E01']['mark_valid']); self.assertTrue(rows['E01']['transcript_match'])   # words still evaluated


def synthetic_fa1():
    man = json.load(open(fe.MANIFEST))
    rows = [dict(phrase=p['phrase'], file=p['file'], start_s=1.0, end_s=2.0, uncertainty_s=0.05, situation='narrated') for p in man['phrases']]
    return dict(form='NEM-027 FA-1 v1', operator='synthetic-test', pass1=dict(rows=rows), pass2=dict(rows=copy.deepcopy(rows)))


class FA1v2(unittest.TestCase):
    def test_refusals(self):
        op = synthetic_fa1(); op['form'] = 'other'
        self.assertEqual(fe.evaluate(op)['status'], 'REFUSED')
        op = synthetic_fa1(); op['pass2']['rows'][0]['end_s'] = 0.5
        self.assertIn('invalid timing range', ' '.join(fe.evaluate(op)['reasons']))
        op = synthetic_fa1(); op['pass1']['rows'][3]['start_s'] = 50.0; op['pass1']['rows'][3]['end_s'] = 51.0
        self.assertEqual(fe.evaluate(op)['status'], 'REFUSED')
        op = synthetic_fa1(); op['pass1']['rows'].pop()
        self.assertIn('pass1 phrase list differs from the package', fe.evaluate(op)['reasons'])
        op = synthetic_fa1(); del op['pass2']
        self.assertIn('pass2 missing', fe.evaluate(op)['reasons'])

    def test_structure_identical_set_and_quality_assessment(self):
        op = synthetic_fa1(); op['pass2']['rows'][1]['situation'] = 'not_narrated'; op['pass2']['rows'][1]['start_s'] = None
        op['pass1']['rows'][2]['situation'] = op['pass2']['rows'][2]['situation'] = 'narrated_differently'
        out = fe.evaluate(op)
        self.assertEqual(out['status'], 'EVALUATED')
        self.assertIn('situation differs between passes', out['reference']['excluded'].values())
        for m in ('A', 'B1', 'B2'):
            self.assertEqual(out['methods'][m]['identical']['n'], len(out['identical_phrase_set']))
            self.assertIsNone(out['methods'][m]['identical']['p95_upper_95ci'])
        for m in ('B1', 'B2'):
            self.assertIn('quality_flag_assessment', out['methods'][m])
        self.assertTrue(all(x['threshold_s'] >= 0.5 for x in out['recovered_previously_unmatched']))


if __name__ == '__main__':
    unittest.main(verbosity=2)
