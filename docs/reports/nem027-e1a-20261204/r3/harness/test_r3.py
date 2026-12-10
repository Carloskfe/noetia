#!/usr/bin/env python3
"""NEM-027 r3: independent tests of position_model_v5 and its client queue. Expected values come from the E-1B-P2
mission text (sections 4-6, 8-10) and the PO decisions, not from running the model. Q01..Q18 follow section 6's list.
STRUCTURAL, in memory. No database, network or storage is involved."""
import copy, json, os, random, shutil, subprocess, sys, unittest

HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE); sys.dont_write_bytecode = True
import position_model_v5 as pm                      # noqa: E402

MAX, DAY = 2147483647, 86400
ME, OTHER, ANON, NOBOOK = pm.Session('u', {'B'}), pm.Session('x', {'B'}), pm.Session(None, {'B'}), pm.Session('u', {'C'})
R = lambda i, ps='P1': dict(phraseIndex=i, phraseSet=ps)
A = lambda s, i=None, ps=None, b='B1': dict(phraseIndex=i, phraseSet=ps, seconds=s, bundle=b)


def rec(current='P1', claimed=True):
    r = pm.Record('u', 'B', {'P1': 200, 'P2': 50}, current, {
        'B1': dict(duration=900, phrase_set='P1'), 'B2': dict(duration=300, phrase_set='P2'), 'OLD': dict(duration=900, phrase_set='P1', retired=True)}, 40)
    if claimed:
        assert r.claim(ME, 'phone', 'p', 0) == 'CLAIMED' and r.claim(ME, 'web', 'w', 1) == 'CLAIMED'      # phone is superseded
    return r


def req(ordinal, final=None, base_gen=1, device='phone', **over):
    final = final or {'reading': R(10)}
    return dict(dict(device=device, instance='p', ordinal=ordinal, base_gen=base_gen, base={s: 0 for s in final}, final=final), **over)


def state(r):
    return copy.deepcopy((r.gen, r.owner, r.seq, r.rev, r.pos, r.cands, r.next_candidate_id, r.rows, r.last_op, r.spent))


class Base(unittest.TestCase):
    def refused(self, r, session, body, status, field=None):
        before = state(r); st, res, marks = r.reconcile(session, body, 0)
        self.assertEqual(st, status); self.assertEqual(state(r), before, 'a refused request changed state'); self.assertEqual(marks, {})
        if field:
            self.assertEqual(res, {'field': field})


# what a fully processed session looks like; every variant below damages one thing in a replay of it
def replayed():
    r = rec(); body = req(5, {'reading': R(10), 'audio': A(30)})
    assert r.reconcile(ME, body, 0)[0] == 'DONE'
    r.reconcile(ME, req(6, {'reading': R(11), 'audio': A(31)}), 0); r.purge(99 * DAY)
    assert r.reconcile(ME, body, 99 * DAY)[0] == 'NOT_NEWER'
    return r, body


class Validation(Base):
    def test_Q01_unauthenticated_replay(self):
        r, body = replayed()
        self.refused(r, ANON, body, 'UNAUTHENTICATED'); self.refused(r, None, body, 'UNAUTHENTICATED')
        self.refused(r, ANON, {'garbage': 1}, 'UNAUTHENTICATED')          # nothing about the payload is revealed

    def test_Q02_unauthorized_book_replay(self):
        r, body = replayed()
        self.refused(r, NOBOOK, body, 'FORBIDDEN'); self.refused(r, OTHER, body, 'FORBIDDEN')

    def test_Q03_forged_identity(self):
        r, body = replayed()
        self.refused(r, ME, dict(body, device='legacy'), 'INVALID', 'device')          # reserved server slot
        for op in (lambda: r.claim(ME, 'legacy', 'i', 2), lambda: r.write(ME, 'legacy', 'i', 2, 'reading', {'reading': R(1)}, {'reading': 1}, 'o')):
            self.assertEqual(op(), 'INVALID')
        # another device id of the same user is only another scope; it cannot apply or touch the real one's candidate
        mine = copy.deepcopy(r.cands[('phone', 'reading')])
        self.assertTrue(r.reconcile(ME, req(1, device='forged'), 0)[1]['reading'].startswith('CONFLICT'))
        self.assertEqual(r.cands[('phone', 'reading')], mine)

    def test_Q04_malformed_full_replay(self):
        bad = {'position.reading': [dict(phraseIndex='10', phraseSet='P1'), dict(phraseIndex=10), dict(phraseIndex=200, phraseSet='P1'), None, [1]],
               'position.audio': [A(-1), A(901), A('30'), A(30, b='nope'), A(30, 1), A(30, 1, 'P2'), A(float('nan')), A(float('inf')), A(True), dict(A(30), extra=1)]}
        for field, values in bad.items():
            s = field.split('.')[1]
            for v in values:
                with self.subTest(field=field, v=v):
                    r, body = replayed(); self.refused(r, ME, dict(body, final=dict(body['final'], **{s: v})), 'INVALID', field)

    def test_Q05_malformed_data_in_the_replayed_stream_of_a_partial_replay(self):
        r = rec(); r.reconcile(ME, req(6, {'reading': R(20)}), 0)
        good = req(5, {'reading': R(1), 'audio': A(40)})                                # reading is old, audio is new
        self.refused(r, ME, dict(good, final={'reading': R('x'), 'audio': A(40)}), 'INVALID', 'position.reading')
        self.refused(r, ME, dict(good, final={'reading': R(999), 'audio': A(40)}), 'INVALID', 'position.reading')
        st, res, _ = r.reconcile(ME, good, 0)
        self.assertEqual((st, res), ('DONE', {'reading': 'NOT_NEWER', 'audio': 'CONFLICT:CANDIDATE_CREATED'}))

    def test_Q06_invalid_base_revision_in_a_filtered_stream(self):
        r = rec(); r.reconcile(ME, req(6, {'reading': R(20)}), 0)
        for b in (-1, 1.5, '0', None, True, MAX + 1, 1):                                # 1: a revision that never existed
            with self.subTest(b=b):
                self.refused(r, ME, dict(req(5, {'reading': R(1), 'audio': A(40)}), base={'reading': b, 'audio': 0}), 'INVALID', 'base')

    def test_Q07_missing_and_Q08_unexpected_fields(self):
        r, body = replayed()
        for k in body:
            with self.subTest(missing=k):
                self.refused(r, ME, {x: v for x, v in body.items() if x != k}, 'INVALID', 'fields')
        for extra in ({'offline_session': 's1'}, {'deviceTime': 1}, {'user': 'x'}):
            self.refused(r, ME, dict(body, **extra), 'INVALID', 'fields')
        self.refused(r, ME, dict(body, final={}), 'INVALID', 'final')
        self.refused(r, ME, dict(body, final=dict(body['final'], video=R(1))), 'INVALID', 'final')
        self.refused(r, ME, dict(body, base={'reading': 0}), 'INVALID', 'base')
        self.refused(r, ME, dict(body, base=dict(body['base'], video=0)), 'INVALID', 'base')

    def test_Q09_invalid_identifier_types_including_unhashable(self):
        r, body = replayed()
        for v in ([], {}, ['phone'], {'a': 1}, None, 5, True, 1.0, '', 'a' * 65, 'a b', 'a\n', 'é', 'a\x00', '\ud800'):
            for k in ('device', 'instance'):
                with self.subTest(k=k, v=repr(v)):
                    self.refused(r, ME, dict(body, **{k: v}), 'INVALID', k)
            for k in ('ordinal', 'base_gen'):
                if v != 5 and v != 1.0:
                    self.refused(r, ME, dict(body, **{k: v}), 'INVALID', k)
            self.refused(r, ME, dict(body, final=dict(body['final'], reading=dict(phraseIndex=1, phraseSet=v))), 'INVALID', 'position.reading')
            self.refused(r, ME, dict(body, final=dict(body['final'], audio=dict(A(30), bundle=v))), 'INVALID', 'position.audio')
            self.assertEqual(r.write(ME, 'web', 'w', 2, v, {'reading': R(1)}, {'reading': 1}, 'o'), 'INVALID')
            self.assertEqual(r.resolve(ME, 'phone', v, 'adopt', 1, 1, {'reading': 0, 'audio': 0}), 'INVALID')
        for v in ([], None, 'x', 5):
            self.refused(r, ME, v, 'INVALID', 'fields'); self.refused(r, ME, dict(body, final=v), 'INVALID', 'final')

    def test_future_generation_is_refused_even_for_an_old_stream(self):
        r, body = replayed(); self.refused(r, ME, dict(body, base_gen=3), 'INVALID', 'base_gen')

    def test_superseded_write_is_validated_before_it_becomes_a_candidate(self):
        r = rec(); before = state(r)                                                    # v4 stored these unvalidated
        for p in (A(30, b='nope'), A(901), A(30, 5, 'P2')):
            self.assertEqual(r.write(ME, 'phone', 'p', 1, 'audio', {'audio': p}, {'audio': 1}, 'o'), 'INVALID')
        self.assertEqual(state(r), before)


class Replay(Base):
    def test_Q10_changed_payload_before_expiry(self):
        r = rec(); r.reconcile(ME, req(1), 0); before = state(r)
        self.assertEqual(r.reconcile(ME, req(1, {'reading': R(11)}), DAY)[0], 'REJECTED_PAYLOAD_MISMATCH'); self.assertEqual(state(r), before)
        self.assertEqual(r.reconcile(ME, req(1), DAY)[0], 'DUPLICATE'); self.assertEqual(state(r), before)

    def test_Q11_after_expiry_the_answer_claims_order_not_identity(self):
        r = rec(); r.reconcile(ME, req(1), 0); r.reconcile(ME, req(2), 1); r.purge(40 * DAY); before = state(r)
        self.assertNotIn(('phone', (1, 1)), r.rows)
        self.assertEqual(r.reconcile(ME, req(1), 40 * DAY)[:2], ('NOT_NEWER', {'reading': 'NOT_NEWER'}))
        self.assertEqual(r.reconcile(ME, req(1, {'reading': R(99)}), 40 * DAY)[:2], ('NOT_NEWER', {'reading': 'NOT_NEWER'}))   # same answer: it cannot tell
        self.assertEqual(r.reconcile(ME, req(2, {'reading': R(99)}), 40 * DAY)[0], 'REJECTED_PAYLOAD_MISMATCH')  # the newest key keeps its digest
        self.assertEqual(state(r), before)

    def test_Q12_after_resolution_a_candidate_never_comes_back(self):
        for purge in (False, True):
            r = rec(); r.reconcile(ME, req(1), 0); c = r.cands[('phone', 'reading')]
            self.assertEqual(r.resolve(ME, 'phone', 'reading', 'dismiss', c['id'], c['rev'], r.rev), 'RESOLVED')
            if purge:
                r.purge(9999 * DAY)
            self.assertEqual(r.reconcile(ME, req(1), 9999 * DAY)[0], 'DUPLICATE'); self.assertEqual(r.cands, {})

    def test_Q13_a_session_identifier_cannot_be_reused_under_a_newer_key(self):
        self.assertNotIn('offline_session', pm.RECONCILE_KEYS)                          # the key is the identity
        r, body = replayed(); self.refused(r, ME, dict(body, ordinal=7, offline_session='s5'), 'INVALID', 'fields')

    def test_Q14_delayed_independent_stream_is_accepted(self):
        r = rec(); r.reconcile(ME, req(6, {'reading': R(20)}), 0)
        self.assertEqual(r.reconcile(ME, req(5, {'audio': A(40)}), 1)[:2], ('DONE', {'audio': 'CONFLICT:CANDIDATE_CREATED'}))
        self.assertEqual(r.cands[('phone', 'reading')]['position'], R(20))

    def test_Q15_out_of_order_same_stream_keeps_the_latest(self):
        r = rec(); r.reconcile(ME, req(6, {'reading': R(20)}), 0); before = copy.deepcopy(r.cands)
        self.assertEqual(r.reconcile(ME, req(5, {'reading': R(1)}), 1)[0], 'NOT_NEWER'); self.assertEqual(r.cands, before)

    def test_partial_replay_is_stable_when_retried(self):
        r = rec(); r.reconcile(ME, req(6, {'reading': R(20)}), 0); mixed = req(5, {'reading': R(1), 'audio': A(40)})
        first = r.reconcile(ME, mixed, 1); before = state(r)
        self.assertEqual(r.reconcile(ME, mixed, 2), ('DUPLICATE',) + first[1:]); self.assertEqual(state(r), before)

    def test_Q16_reinstall(self):
        r = rec(); r.reconcile(ME, req(9), 0)
        self.assertEqual(r.reconcile(ME, req(1, device='phone2'), 1)[0], 'DONE'); self.assertIn(('phone', 'reading'), r.cands)

    def test_Q17_exhaustion_never_settles_or_wraps(self):
        r = rec(); self.assertEqual(r.reconcile(ME, req(MAX), 0)[0], 'DONE'); self.refused(r, ME, req(MAX + 1), 'INVALID', 'ordinal')
        self.assertEqual(r.reconcile(ME, req(1), 0)[0], 'NOT_NEWER')                    # a client reset alone renews nothing
        r = rec(); r.next_candidate_id = MAX; before = state(r)
        self.assertEqual(r.reconcile(ME, req(1), 0)[1], {'reading': 'CONFLICT:CANDIDATE_ID_EXHAUSTED'}); self.assertEqual(state(r), before)
        r = rec(); r.gen = MAX; r.owner = ('web', 'w'); self.assertEqual(r.claim(ME, 'web', 'w', MAX), 'GENERATION_EXHAUSTED')

    def test_a_stream_refused_for_exhaustion_is_tried_again_later(self):
        r = rec(); r.reconcile(ME, req(1, {'reading': R(1)}), 0); c = r.cands[('phone', 'reading')]; c['rev'] = MAX
        both = req(2, {'reading': R(2), 'audio': A(40)})
        self.assertEqual(r.reconcile(ME, both, 1)[1], {'reading': 'CONFLICT:CANDIDATE_REVISION_EXHAUSTED', 'audio': 'CONFLICT:CANDIDATE_CREATED'})
        self.assertEqual(r.reconcile(ME, both, 2)[0], 'DUPLICATE')                      # still refused, still reported as such
        r.resolve(ME, 'phone', 'reading', 'dismiss', c['id'], MAX, r.rev)
        self.assertEqual(r.reconcile(ME, both, 3)[1]['reading'], 'CONFLICT:CANDIDATE_CREATED')
        self.assertEqual(r.cands[('phone', 'reading')]['position'], R(2))

    def test_Q18_purge_interleaved_with_reconciliation(self):
        """The purge's selection is taken first and its deletion last, with any operation in between. Structural only."""
        for between in (req(1, {'reading': R(1)}), req(3, {'reading': R(3)}), req(4), req(5, {'reading': R(9), 'audio': A(9)})):
            r = rec()
            for k in (1, 2, 3):
                r.reconcile(ME, req(k, {'reading': R(k)}), 0)
            marks = r.marks('phone'); chosen = r.purge_select(99 * DAY)
            out = r.reconcile(ME, copy.deepcopy(between), 99 * DAY); after = r.marks('phone'); cands = copy.deepcopy(r.cands)
            r.purge_delete(chosen)
            with self.subTest(between=between['ordinal']):
                self.assertEqual(r.marks('phone'), after)                               # no protection is lost
                self.assertTrue(all(a is None or b >= a for a, b in zip(marks.values(), after.values())))
                again = r.reconcile(ME, copy.deepcopy(between), 99 * DAY)
                self.assertIn(again[0], ('DUPLICATE', 'NOT_NEWER')); self.assertEqual(r.cands, cands); self.assertIn(out[0], ('DONE', 'DUPLICATE', 'NOT_NEWER'))

    def test_LIMIT_after_a_purge_a_key_can_carry_a_stream_it_never_carried(self):
        """Documented limitation L-1: the watermark is per stream, and the purged digest is gone."""
        r = rec(); r.reconcile(ME, req(1, {'reading': R(1)}), 0); r.reconcile(ME, req(2, {'reading': R(2)}), 0); other = req(1, {'audio': A(5)})
        self.assertEqual(r.reconcile(ME, other, 1)[0], 'REJECTED_PAYLOAD_MISMATCH'); r.purge(99 * DAY); reading = copy.deepcopy(r.cands[('phone', 'reading')])
        self.assertEqual(r.reconcile(ME, other, 99 * DAY)[1], {'audio': 'CONFLICT:CANDIDATE_CREATED'})
        self.assertEqual(r.cands[('phone', 'reading')], reading)                        # nothing settled is reopened
        self.assertEqual(r.reconcile(ME, req(1, {'reading': R(1)}), 99 * DAY)[0], 'REJECTED_PAYLOAD_MISMATCH')

    def test_retention_is_thirty_days_and_never_touches_candidates(self):
        self.assertEqual(pm.RETENTION_S, 30 * DAY); r = rec()
        for k in range(1, 41):
            r.reconcile(ME, req(k, {'reading': R(k)} if k % 2 else {'audio': A(k)}), 0)
        cands = copy.deepcopy(r.cands)
        self.assertEqual(r.purge(30 * DAY), 0); self.assertEqual(r.purge(30 * DAY + 1), 38)
        self.assertEqual(sorted(k[1][1] for k in r.rows), [39, 40]); self.assertEqual(r.cands, cands)
        r.purge(10 ** 12); self.assertEqual(r.cands, cands)


class Integers(Base):
    def test_integer_valued_numbers_are_the_same_integer(self):
        r = rec(); self.assertEqual(r.reconcile(ME, req(1.0, {'reading': dict(phraseIndex=10.0, phraseSet='P1')}, base_gen=1.0, base={'reading': 0.0}), 0)[0], 'DONE')
        self.assertEqual(r.reconcile(ME, req(1), 0)[0], 'DUPLICATE')                    # 1 and 1.0: one key, one digest
        self.assertIs(type(r.cands[('phone', 'reading')]['position']['phraseIndex']), int)
        self.assertEqual(pm.integer(-0.0, 'x'), 0); self.assertEqual(pm.integer(float(MAX), 'x'), MAX)

    def test_everything_else_is_refused(self):
        for v in (1.5, '1', True, False, None, float('nan'), float('inf'), -1, -1.0, MAX + 1, 2147483648.0, 1e300, [1], {}):
            with self.subTest(v=v), self.assertRaises(pm.Invalid):
                pm.integer(v, 'x')
        for field, lo in (('ordinal', 1), ('seq', 1), ('gen', 0)):
            pm.integer(lo, field, lo)
            with self.assertRaises(pm.Invalid):
                pm.integer(lo - 1, field, lo)


class PhraseSets(Base):
    def test_four_kinds_of_identity(self):
        r = rec(); r.claim(ME, 'web', 'w2', 2); w = lambda p, n, o: r.write(ME, 'web', 'w2', 3, 'reading', {'reading': p}, {'reading': n}, o)
        self.assertEqual(w(R(5), 1, 'a'), 'APPLIED')
        self.assertEqual(w(R(6, 'P2'), 2, 'b'), 'PHRASE_SET_MISMATCH:CANDIDATE_CREATED'); self.assertEqual(r.cands[('web', 'reading')]['identity'], 'known_other')
        self.assertEqual(w(R(7, 'feed'), 3, 'c'), 'PHRASE_SET_MISMATCH:CANDIDATE_REPLACED'); self.assertEqual(r.cands[('web', 'reading')]['identity'], 'unverified')
        self.assertEqual(r.pos['reading'], R(5)); self.assertEqual(r.legacy_write(ME, 3), 'CANDIDATE:CANDIDATE_CREATED')
        self.assertEqual(r.cands[('legacy', 'reading')]['identity'], 'missing')

    def adopt(self, r, device):
        c = r.cands[(device, 'reading')]; return r.resolve(ME, device, 'reading', 'adopt', c['id'], c['rev'], dict(r.rev))

    def test_an_unverified_digest_is_never_proof_even_if_that_set_appears_later(self):
        r = rec(); r.reconcile(ME, req(1, {'reading': R(500, 'feed')}), 0)              # range unknown, so kept as submitted
        self.assertEqual(self.adopt(r, 'phone'), 'INCOMPATIBLE_REQUIRES_MAPPING')
        r.phrase_sets['feed'] = 1000; r.current = 'feed'
        self.assertEqual(self.adopt(r, 'phone'), 'INCOMPATIBLE_REQUIRES_MAPPING'); self.assertEqual(r.cands[('phone', 'reading')]['position'], R(500, 'feed'))

    def test_a_known_set_can_be_adopted_only_while_it_is_current(self):
        r = rec(); r.reconcile(ME, req(1, {'reading': R(5, 'P2')}), 0); self.assertEqual(self.adopt(r, 'phone'), 'INCOMPATIBLE_REQUIRES_MAPPING')
        r.current = 'P2'; self.assertEqual(self.adopt(r, 'phone'), 'RESOLVED'); self.assertEqual(r.pos['reading'], R(5, 'P2'))

    def test_legacy_values_are_never_bound_to_a_phrase_set(self):
        r = rec(claimed=False); self.assertEqual(r.legacy_write(ME, 7), 'APPLIED'); self.assertEqual(r.pos['reading'], dict(phraseIndex=7, phraseSet=None))
        r = rec(); r.legacy_write(ME, 7); self.assertEqual(self.adopt(r, 'legacy'), 'INCOMPATIBLE_REQUIRES_MAPPING')
        c = r.cands[('legacy', 'reading')]; self.assertEqual(r.resolve(ME, 'legacy', 'reading', 'dismiss', c['id'], c['rev'], dict(r.rev)), 'RESOLVED')

    def test_offline_audio_on_a_bundle_retired_meanwhile_is_kept(self):
        r = rec(); self.assertEqual(r.reconcile(ME, req(1, {'audio': A(30, b='OLD')}), 0)[1], {'audio': 'BUNDLE_RETIRED:CANDIDATE_CREATED'})

    def test_phrase_set_identity_needs_no_audio_and_survives_storage(self):
        ph = [dict(index=0, type='heading', text='CAPÍTULO I', startTime=0, endTime=0), dict(index=1, text='Él dijo: "sí" \\ 🎧', startTime=1.5, endTime=2)]
        h = pm.phrase_set_id(ph); self.assertRegex(h, r'^[0-9a-f]{64}$')
        untimed = [dict(text=p['text'], type=p.get('type', 'text'), index=p['index'], exception=True) for p in ph]   # other key order, no times
        self.assertEqual(pm.phrase_set_id(untimed), h)
        for change in (lambda q: q[1].update(text='El dijo'), lambda q: q[1].update(type='heading'), lambda q: q.pop()):
            q = copy.deepcopy(ph); change(q); self.assertNotEqual(pm.phrase_set_id(q), h)
        for bad in ([], [dict(index=1, text='a')], [dict(index='0', text='a')], [dict(index=0)]):
            with self.assertRaises(ValueError):
                pm.phrase_set_id(bad)

    @unittest.skipUnless(shutil.which('node'), 'node not available')
    def test_phrase_set_identity_is_the_same_in_javascript(self):
        ph = [dict(index=i, type='text', text=t) for i, t in enumerate(['a', 'Ñandú "x" \\ /', '  \x7f\x01\t\n\r\b\f', '🎧é é', '<b>&amp;'])]
        js = ("const c=require('crypto');let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const b=JSON.parse(s).map(p=>[p.index,p.type??'text',p.text]);"
              "process.stdout.write(c.createHash('sha256').update(JSON.stringify(b),'utf8').digest('hex'))})")
        self.assertEqual(subprocess.run(['node', '-e', js], input=json.dumps(ph), capture_output=True, text=True, check=True).stdout, pm.phrase_set_id(ph))


class TextOnly(Base):
    def test_reading_is_protected_without_any_audio(self):
        r = pm.Record('u', 'B', {'P1': 200}, 'P1', {}, 0); self.assertEqual(r.claim(ME, 'web', 'w', 0), 'CLAIMED')
        self.assertEqual(r.write(ME, 'web', 'w', 1, 'reading', {'reading': R(9)}, {'reading': 1}, 'a'), 'APPLIED'); self.assertIsNone(r.pos['audio'])

    def test_without_canonical_phrases_ordinary_progress_keeps_working(self):
        r = pm.Record('u', 'B', {}, None, {}, 0)
        self.assertEqual(r.claim(ME, 'web', 'w', 0), 'NO_PHRASE_SET'); self.assertTrue(r.legacy_only)
        self.assertEqual(r.legacy_write(ME, 12), 'APPLIED'); self.assertEqual(r.pos['reading'], dict(phraseIndex=12, phraseSet=None))

    def test_losing_the_phrase_set_never_demotes_a_protected_record(self):
        r = rec(); r.claim(ME, 'web', 'w2', 2); r.write(ME, 'web', 'w2', 3, 'reading', {'reading': R(9)}, {'reading': 1}, 'a'); r.current = None
        self.assertEqual(r.write(ME, 'web', 'w2', 3, 'reading', {'reading': R(10)}, {'reading': 2}, 'b'), 'NO_PHRASE_SET:CANDIDATE_CREATED')
        self.assertEqual(r.legacy_write(ME, 3), 'CANDIDATE:CANDIDATE_CREATED')
        self.assertEqual(r.pos['reading'], R(9)); self.assertFalse(r.legacy_only); self.assertEqual(r.claim(ME, 'web', 'w3', 3), 'CLAIMED')
        r.current = 'P1'; c = r.cands[('web', 'reading')]
        self.assertEqual(r.resolve(ME, 'web', 'reading', 'adopt', c['id'], c['rev'], dict(r.rev)), 'RESOLVED')


class Vectors(Base):
    def test_preserved_concurrency_vectors_in_both_orders(self):
        """The 9 E-1B-P0 pairs, unchanged. Only the request encoding is adapted: v5 has no offline_session."""
        path = os.environ.get('NEM027_VECTORS')
        self.assertTrue(path and os.path.exists(path), 'set NEM027_VECTORS to concurrency_vectors.json')
        pos = lambda spec: {k: R(v[1]) if v[0] == 'R' else A(float(v[2]), v[1], 'P1') for k, v in spec.items()}

        def do(r, o, ctx):
            k = o['op']
            if k == 'claim':
                return r.claim(ME, o['device'], o['instance'], o['observed'])
            if k == 'write':
                return r.write(ME, o['device'], o['instance'], o['gen'], o['kind'], pos(o['pos']), o['seq'], o['opid'])
            if k == 'reconcile':
                st, res, _ = r.reconcile(ME, dict(device=o['device'], instance=o['instance'], ordinal=o['ordinal'], base_gen=o['base_gen'], base=o['base'], final=pos(o['final'])), 0)
                return st + (':' + ','.join(f'{a}={b}' for a, b in sorted(res.items())) if st == 'DONE' else '')
            if k == 'legacy':
                return r.legacy_write(ME, o['index'])
            c = r.cands[(o['device'], o['stream'])] if k == 'view' else None
            if c:
                ctx['view'] = (c['id'], c['rev'], dict(r.rev)); return 'VIEW'
            return r.resolve(ME, o['device'], o['stream'], o['choice'], *ctx['view'])
        n = 0
        with open(path) as f:
            vectors = json.load(f)['vectors']
        for v in vectors:
            for order in ('AB', 'BA'):
                r = pm.Record('u', 'B', {'P1': 200}, 'P1', {'B1': dict(duration=900, phrase_set='P1')}, 40); ctx = {}
                for o in v['setup']:
                    do(r, o, ctx)
                a, b = (v['A'], v['B']) if order == 'AB' else (v['B'], v['A'])
                x, y = do(r, a, ctx), do(r, b, ctx); got = [[x], [y]] if order == 'AB' else [[y], [x]]
                with self.subTest(v['id'], order=order):
                    self.assertEqual(got, v[order]); r.invariants()
                    for key, want in (v.get('final_candidate_phrase') or {}).items():
                        self.assertEqual(r.cands[tuple(key.split('/'))]['position']['phraseIndex'], want)
                n += 1
        self.assertEqual(n, 18)


class Client(Base):
    ids = 0

    def new_id(self):
        Client.ids += 1; return f'dev{Client.ids}'

    def test_restored_backup_does_not_lose_new_progress(self):
        """The case a watermark alone gets wrong: after a restore the counter is behind, so NEW positions look old."""
        r = rec(); d = pm.Device(self.new_id); old = d.backup()
        for i in (1, 2, 3):
            d.record('p', 2, r.rev, {'reading': R(i)}); b = d.disk['queue'][0]; d.answer(b, *r.reconcile(ME, b, 0))
        r.purge(99 * DAY); d = pm.Device(self.new_id, old); d.record('p', 2, r.rev, {'reading': R(77)}); b = d.disk['queue'][0]
        out = r.reconcile(ME, b, 99 * DAY); self.assertEqual(out[0], 'NOT_NEWER'); self.assertEqual(d.answer(b, *out), 'forked')
        b = d.disk['queue'][0]; self.assertEqual(r.reconcile(ME, b, 99 * DAY)[1], {'reading': 'CONFLICT:CANDIDATE_CREATED'})
        self.assertIn(R(77), [c['position'] for c in r.cands.values()]); self.assertIn(R(3), [c['position'] for c in r.cands.values()])

    def test_a_lost_answer_is_retried_with_the_same_key(self):
        r = rec(); d = pm.Device(self.new_id); d.record('p', 2, r.rev, {'reading': R(5)}); r.reconcile(ME, d.disk['queue'][0], 0)
        d = pm.Device(self.new_id, d.backup())                                          # crash after sending, before the answer
        b = d.disk['queue'][0]; out = r.reconcile(ME, b, 1); self.assertEqual(out[0], 'DUPLICATE'); self.assertIsNone(d.answer(b, *out)); self.assertEqual(d.disk['queue'], [])

    def test_a_refused_entry_is_kept_aside_not_dropped(self):
        r = rec(); d = pm.Device(self.new_id); d.record('p', 2, r.rev, {'reading': R(999)}); b = d.disk['queue'][0]; d.answer(b, *r.reconcile(ME, b, 0))
        self.assertEqual((len(d.disk['queue']), len(d.disk['quarantine'])), (0, 1))

    def test_an_exhausted_stream_stays_queued(self):
        r = rec(); r.next_candidate_id = MAX; d = pm.Device(self.new_id); d.record('p', 2, r.rev, {'reading': R(5)}); b = d.disk['queue'][0]
        d.answer(b, *r.reconcile(ME, b, 0)); self.assertEqual(len(d.disk['queue']), 1)

    def test_server_restored_from_a_backup(self):
        r = rec(); snapshot = copy.deepcopy(r); r.claim(ME, 'tab', 't', 2); r.write(ME, 'tab', 't', 3, 'reading', {'reading': R(50)}, {'reading': 1}, 'a')
        d = pm.Device(self.new_id); d.record('p', r.gen, r.rev, {'reading': R(60)}); r = snapshot; b = d.disk['queue'][0]
        out = r.reconcile(ME, b, 0); self.assertEqual(out[0], 'INVALID'); self.assertEqual(d.answer(b, *out), 'refresh'); self.assertEqual(len(d.disk['queue']), 1)
        d.rebase('p', r.gen, r.rev); b = d.disk['queue'][0]; self.assertEqual(r.reconcile(ME, b, 0)[1], {'reading': 'CONFLICT:CANDIDATE_CREATED'})

    def test_randomized_devices_network_backups_and_purges(self):
        forks = restores = 0
        for seed in range(400):
            rng = random.Random(seed); r = pm.Record('u', 'B', {'P1': 10 ** 6}, 'P1', {'B1': dict(duration=10 ** 6, phrase_set='P1')}, 0); r.claim(ME, 'web', 'w', 0)
            installs = [pm.Device(self.new_id)]; newest = {}; now = 0; n = 0; flight = []; backups = []; dismissed = []

            def deliver(inst, body, lose):
                out = r.reconcile(ME, copy.deepcopy(body), now)
                return 0 if lose else installs[inst].answer(body, *out) == 'forked'
            for _ in range(60):
                a = rng.random(); i = rng.randrange(len(installs)); d = installs[i]; now += rng.choice([0, DAY, 20 * DAY])
                if a < .30:
                    n += 1; streams = rng.choice([('reading',), ('audio',), ('reading', 'audio')])
                    d.record('p', r.gen if rng.random() < .5 else d.disk['last'][0], {s: 0 for s in streams}, {s: R(n) if s == 'reading' else A(n) for s in streams})
                    newest.update({(i, s): n for s in streams})
                elif a < .55 and d.disk['queue']:
                    flight.append((i, copy.deepcopy(rng.choice(d.disk['queue'])) if rng.random() < .3 else copy.deepcopy(d.disk['queue'][0])))
                elif a < .75 and flight:
                    inst, body = flight[rng.randrange(len(flight))]                    # reordered, possibly delivered twice
                    if rng.random() < .7:
                        flight.remove((inst, body))
                    forks += deliver(inst, body, lose=rng.random() < .3)
                elif a < .80:
                    r.purge(now)
                elif a < .86 and r.cands:
                    (dev, s), c = rng.choice(list(r.cands.items())); dismissed.append((dev, s, c['position'])); r.resolve(ME, dev, s, 'dismiss', c['id'], c['rev'], dict(r.rev))
                elif a < .90:
                    r.claim(ME, 'web', 'w', r.gen)
                elif a < .95:
                    backups.append(d.backup())
                elif backups and len(installs) < 3:
                    restores += 1; installs.append(pm.Device(self.new_id, copy.deepcopy(rng.choice(backups))))     # the original lives on
            for inst, d in enumerate(installs):                                        # the network recovers
                for _ in range(400):
                    if not d.disk['queue']:
                        break
                    forks += deliver(inst, d.disk['queue'][0], lose=False)
                self.assertEqual((d.disk['queue'], d.disk['quarantine']), ([], []), seed)
            r.invariants(); kept = [(dev, s, p['phraseIndex'] if s == 'reading' else p['seconds']) for dev, s, how, p in r.log if how in ('kept', 'applied')]
            for (inst, s), content in newest.items():                                  # nobody's latest position is lost
                self.assertIn(content, [c for _, st, c in kept if st == s], (seed, inst, s))
            self.assertEqual(len(kept), len(set(kept)), f'seed {seed}: one device had the same position stored twice')
        self.assertGreater(forks, 50); self.assertGreater(restores, 50)


if __name__ == '__main__':
    unittest.main(verbosity=2)
