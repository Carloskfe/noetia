#!/usr/bin/env python3
"""NEM-027 E-1B-P1: in-memory qualification of the P1 specification.

Covers:
  - integrity_vectors.json against schema_model.py (cross-book, audio-only, rollback protection, deletion);
  - the reconcile-replay/1 proposal against E-1A-R2 position_model_v4 (pinned to 38191ec).

IN-MEMORY ONLY. Nothing here is database qualification (no PostgreSQL, no locks, no MVCC); see
pg_two_session_matrix.json and ../14-future-mission-i1.md. Expected values are hand-authored in the vector file and
below, from the specification text, not derived from the models.
"""
import copy, json, os, sys, unittest

HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import reconcile_watermark as rw    # noqa: E402
import schema_model as sm           # noqa: E402

V = json.load(open(os.path.join(HERE, 'integrity_vectors.json')))
U = 'u'
INT_MAX = 2147483647


def build():
    db = sm.DB(); fx = V['fixture']
    for t in ('users', 'books', 'book_phrase_sets', 'sync_map_versions', 'playback_bundles', 'bundle_relations'):
        for r in fx[t]:
            db.insert(t, r)
    for p in fx['book_pointers']:
        db.update('books', {'id': p['id']}, {k: v for k, v in p.items() if k != 'id'})
    for t in ('reading_progress', 'position_candidates', 'position_reconciliations', 'fragments', 'club_discussions', 'club_sessions', 'shares'):
        for r in fx[t]:
            db.insert(t, r)
    return db


def row(table, partial):
    r = dict(V['templates'].get(table, {})); r.update(partial); return r


def apply(db, v):
    op = v['op']
    if op == 'insert':
        db.insert(v['table'], row(v['table'], v['row']))
    elif op == 'update':
        db.update(v['table'], v['where'], v['set'])
    elif op == 'delete':
        db.delete(v['table'], **v['where'])
    elif op == 'delete_book':
        db.delete_book(v['book'], fail_after=v.get('fail_after'))
    elif op == 'delete_account':
        db.delete_account(v['user'])
    elif op == 'sequence':
        for kind, table, where, changes in v['steps']:
            if kind == 'raw':                              # direct state set-up, bypassing triggers
                for r in db.find(table, **where):
                    r.update(changes)
            else:
                db.update(table, where, changes)
    else:
        raise ValueError(op)


def matches(expect, code):
    return code == expect or (expect.endswith(':*') and code.startswith(expect[:-1]))


class IntegrityVectors(unittest.TestCase):
    def test_fixture_is_valid(self):
        build()._validate_all()

    def test_vectors(self):
        for v in V['vectors']:
            with self.subTest(v['id'], why=v['why']):
                db = build(); code = 'ok'
                try:
                    apply(db, v)
                except sm.Violation as e:
                    code = e.code
                self.assertTrue(matches(v['expect'], code), f"{v['id']}: expected {v['expect']}, got {code}")
                for p in v.get('post', []):
                    if p[0] == 'count':
                        self.assertEqual(len(db.find(p[1], **p[2])), p[3], (v['id'], p))
                    else:
                        r = db.one(p[0], **p[1]); self.assertIsNotNone(r, (v['id'], p)); self.assertEqual(r.get(p[2]), p[3], (v['id'], p))

    def test_every_group_has_negative_and_positive_coverage(self):
        groups = {}
        for v in V['vectors']:
            groups.setdefault(v['group'], set()).add(v['expect'] == 'ok')
        self.assertTrue(groups['cross-book'] >= {True, False})
        self.assertGreaterEqual(sum(1 for v in V['vectors'] if v['group'] == 'cross-book' and v['expect'] != 'ok'), 13)

    def test_failed_statement_is_atomic(self):
        db = build(); before = copy.deepcopy(db.t)
        for v in V['vectors']:
            if v['expect'] != 'ok' and v['op'] in ('insert', 'update', 'delete'):
                try:
                    apply(db, v)
                except sm.Violation:
                    pass
                self.assertEqual(db.t, before, v['id'])


# ────────────── reconcile-replay/1 (proposal) on E-1A-R2 v4 ──────────────
def R(i):
    return dict(phraseIndex=i, phraseSet='P1')


def A(i, s):
    return dict(phraseIndex=i, phraseSet='P1', seconds=float(s), bundle='B1')


def rec():
    r = rw.Record(U, 'book', 'P1', 200, {'B1': 900.0}); r.claim(U, 'phone', 'p', 0); r.claim(U, 'web', 'w', 1); return r


def req(sess, ordinal, base_gen=1, final=None, device='phone', instance='p'):
    final = final or {'reading': R(12)}
    return dict(device=device, instance=instance, offline_session=sess, ordinal=ordinal, base_gen=base_gen,
                base={s: 0 for s in final}, final=final)


DAY = 86400


class ReplayProtection(unittest.TestCase):
    def test_pinned_base_is_r2_v4(self):
        self.assertEqual(rw.pm.INT_MAX, INT_MAX); self.assertTrue(hasattr(rw.pm.Record, 'revs'))

    def test_identical_and_changed_payload_retries_within_retention(self):
        r = rec(); first = r.reconcile_at(U, req('s1', 1), now=0)
        self.assertEqual(r.reconcile_at(U, req('s1', 1), now=10), ('DUPLICATE', first[1]))
        self.assertEqual(r.reconcile_at(U, req('s1', 1, final={'reading': R(13)}), now=10)[0], 'REJECTED_PAYLOAD_MISMATCH')

    def test_replay_after_purge_never_recreates_a_resolved_candidate(self):
        r = rec(); r.reconcile_at(U, req('trip-1', 1), now=0)
        c = r.cands[('phone', 'reading')]
        self.assertEqual(r.resolve(U, 'phone', 'reading', 'dismiss', c['id'], c['rev'], r.revs()), 'RESOLVED')
        r.reconcile_at(U, req('trip-2', 2, final={'audio': A(3, 30)}), now=40 * DAY)   # newer audio session
        self.assertEqual(r.purge(now=60 * DAY, retention_s=30 * DAY), 0)               # trip-1 is the reading tombstone
        r.reconcile_at(U, req('trip-3', 3), now=61 * DAY)                              # newer reading session
        c = r.cands[('phone', 'reading')]; r.resolve(U, 'phone', 'reading', 'dismiss', c['id'], c['rev'], r.revs())
        self.assertEqual(r.purge(now=200 * DAY, retention_s=30 * DAY), 1)              # trip-1 purged; trip-2/3 tombstones
        out = r.reconcile_at(U, req('trip-1', 1), now=201 * DAY)
        self.assertEqual(out, ('REJECTED_REPLAY', {'reading': 'REJECTED_REPLAY'}))
        self.assertNotIn(('phone', 'reading'), r.cands)

    def test_changed_payload_replay_after_purge_rejected(self):
        r = rec(); r.reconcile_at(U, req('s1', 1), now=0); r.reconcile_at(U, req('s2', 2), now=1)
        r.purge(now=100 * DAY, retention_s=30 * DAY)
        self.assertEqual(r.reconcile_at(U, req('s1', 1, final={'reading': R(77)}), now=101 * DAY)[0], 'REJECTED_REPLAY')

    def test_reused_ordinal_with_new_session_id_rejected(self):
        r = rec(); r.reconcile_at(U, req('s1', 5), now=0)
        self.assertEqual(r.reconcile_at(U, req('other', 5), now=1)[0], 'REJECTED_REPLAY')
        self.assertEqual(r.reconcile_at(U, req('older', 4), now=1)[0], 'REJECTED_REPLAY')

    def test_delayed_legitimate_submission_other_stream_accepted(self):
        r = rec()
        self.assertEqual(r.reconcile_at(U, req('s6', 6, final={'reading': R(20)}), now=0)[0], 'DONE')
        st, res = r.reconcile_at(U, req('s5', 5, final={'audio': A(4, 40)}), now=1)          # older, other stream
        self.assertEqual(st, 'DONE'); self.assertTrue(res['audio'].startswith('CONFLICT'))
        st, res = r.reconcile_at(U, req('s4', 4, final={'reading': R(1), 'audio': A(1, 1)}), now=2)
        self.assertEqual(res['reading'], 'REJECTED_REPLAY'); self.assertEqual(res['audio'], 'REJECTED_REPLAY')
        st, res = r.reconcile_at(U, req('s7', 7, final={'reading': R(30), 'audio': A(5, 50)}), now=3)
        self.assertEqual(st, 'DONE'); self.assertNotIn('REJECTED_REPLAY', res.values())

    def test_partial_replay_keeps_original_payload_for_dedupe(self):
        r = rec(); r.reconcile_at(U, req('s6', 6, final={'reading': R(20)}), now=0)
        mixed = req('s5', 5, final={'reading': R(1), 'audio': A(4, 40)})
        st, res = r.reconcile_at(U, mixed, now=1)
        self.assertEqual(res['reading'], 'REJECTED_REPLAY')
        self.assertEqual(r.reconcile_at(U, mixed, now=2), ('DUPLICATE', res))

    def test_device_reinstall_and_session_renewal(self):
        r = rec(); r.reconcile_at(U, req('s1', 9), now=0)
        self.assertEqual(r.reconcile_at(U, req('n1', 1, device='phone-reinstalled', instance='x'), now=1)[0], 'DONE')
        self.assertEqual(r.claim(U, 'phone', 'p2', 2), 'CLAIMED')                              # renewal: gen 3
        self.assertEqual(r.reconcile_at(U, req('g3', 1, base_gen=3, instance='p2'), now=2)[0], 'DONE')

    def test_untrusted_device_clock_is_never_an_input(self):
        r = rec()
        bad = dict(req('s1', 1), deviceTime=10 ** 12)
        self.assertEqual(r.reconcile_at(U, bad, now=0)[0], 'REJECTED')                         # exact fields: clock not accepted
        r.reconcile_at(U, req('s1', 1), now=5 * DAY); r.reconcile_at(U, req('s2', 2), now=5 * DAY)
        self.assertEqual(r.purge(now=10 * DAY, retention_s=30 * DAY), 0)                       # server time only

    def test_counter_exhaustion(self):
        r = rec()
        self.assertEqual(r.reconcile_at(U, req('max', INT_MAX), now=0)[0], 'DONE')
        self.assertEqual(r.reconcile_at(U, req('over', INT_MAX + 1), now=0)[0], 'REJECTED')
        self.assertEqual(r.reconcile_at(U, req('reset', 1), now=0)[0], 'REJECTED_REPLAY')      # client reset alone
        r.claim(U, 'phone', 'p', 2)
        self.assertEqual(r.reconcile_at(U, req('renewed', 1, base_gen=3), now=0)[0], 'DONE')   # recovery = claim
        r2 = rec(); r2.gen = INT_MAX; r2.owner = ('phone', 'p')
        r2.reconcile_at(U, req('last', INT_MAX, base_gen=INT_MAX), now=0)
        self.assertEqual(r2.reconcile_at(U, req('none-left', INT_MAX, base_gen=INT_MAX), now=0)[0], 'REJECTED_REPLAY')

    def test_retention_bounds_technical_rows_without_touching_candidates(self):
        r = rec()
        for k in range(1, 41):
            r.reconcile_at(U, req(f's{k}', k, final={'reading': R(k)} if k % 2 else {'audio': A(k, k)}), now=k * DAY)
        cands_before = copy.deepcopy(r.cands)
        r.purge(now=1000 * DAY, retention_s=30 * DAY)
        self.assertLessEqual(len(r.retained), 2); self.assertEqual(r.cands, cands_before)
        self.assertEqual(r.reconcile_at(U, req('s37', 37, final={'reading': R(37)}), now=1001 * DAY)[0], 'REJECTED_REPLAY')  # purged
        self.assertEqual(r.reconcile_at(U, req('s39', 39, final={'reading': R(39)}), now=1001 * DAY)[0], 'DUPLICATE')        # tombstone

    def test_v4_validation_unchanged(self):
        r = rec()
        self.assertEqual(r.reconcile_at(U, dict(req('s1', 1), ordinal=True), now=0)[0], 'REJECTED')
        self.assertEqual(r.reconcile_at(U, dict(req('s1', 1), base_gen=9), now=0)[0], 'REJECTED')


if __name__ == '__main__':
    unittest.main(verbosity=2)
