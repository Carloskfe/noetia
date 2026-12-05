#!/usr/bin/env python3
"""NEM-027 E-1A-R2: replay-safety evidence for the E-1B-P1 dependency register (D-P1-6).

E-1B-P0 (05 §5.2) proposes 30-day retention for reconciliation idempotency rows and argues that a replay after
the purge "cannot overwrite newer state". This script checks that claim against position_model_v4 and
reports a second effect: a replay after the purge RESURRECTS a candidate the user already resolved.
Not a test; prints observations only."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import position_model_v4 as pm   # noqa: E402

U = 'u'
r = pm.Record(U, 'b', 'P1', 100, {'B1': 900.0}); r.claim(U, 'phone', 'p', 0); r.claim(U, 'web', 'w', 1)
req = dict(device='phone', instance='p', offline_session='trip-1', ordinal=1, base_gen=1, base={'reading': 0},
           final={'reading': dict(phraseIndex=12, phraseSet='P1')})
print('1 first delivery      ', r.reconcile(U, req))
c = r.cands[('phone', 'reading')]
print('2 user dismisses      ', r.resolve(U, 'phone', 'reading', 'dismiss', c['id'], c['rev'], r.revs()))
print('3 retry before purge  ', r.reconcile(U, req)[0], '-> candidates:', sorted(r.cands))
del r.offline[('phone', 'trip-1')]                     # 30-day technical purge
out = r.reconcile(U, req)
print('4 replay after purge  ', out, '-> candidates:', sorted(r.cands))
print('   overwrote applied state:', r.pos['reading'] is not None and r.pos['reading'].get('phraseIndex') == 12)
print('   resurrected a resolved candidate:', ('phone', 'reading') in r.cands)
