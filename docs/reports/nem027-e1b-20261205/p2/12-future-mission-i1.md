# E-1B-P2 · 12. Future mission E-1B-I1, revised (NOT executed; needs explicit authorization)

Supersedes `../p1/14-future-mission-i1.md`.

**Before it may start:** PA accepts the shared contracts (`03916a6`) and this specification; PA freezes the schema; the PO
names the mission.

| Part | Scope |
|---|---|
| **A. Positions** | MS-1 (`book_phrase_sets`, `sync_map_versions`), MS-3 (`books` pointers), MS-4 (`reading_progress` with `tg_rp_protect` in the same migration), MS-5 (candidates, reconciliations), plus `tg_sm_phrases`. New migrations and entities, with unit tests. Deployed migrations are never edited |
| **B. Bundles** | MS-2 (`playback_bundles`, `bundle_relations`) and the pointer to them. **Only after E-1B-S1 passes**, because its result may change the asset columns |
| Database | a throwaway PostgreSQL 16 container, at most 2 GiB, synthetic data, no staging or production connection |
| One session | all 53 P1 vectors and the P2 cases of `test_p2.py`, as SQL |
| Two sessions | PG-1…PG-32, both orders, with timeouts. Deadlock only where the matrix allows it |
| Old code | API `8f2f294` against the new schema: PG-17, PG-28, PG-32 |
| Rollback drill | protocol-2 data → old API → legacy writes from web, stale tabs and the mobile queue → nothing protected changes → forward again |
| Replay | 30-day purge under concurrency: PG-9, PG-23. **Only its success makes PO-R1 effective** |
| Contract tests | the r3 tests replayed against the real service code, not only the model |
| Option to assess | a separate table-owner role, so that the API cannot disable triggers |

**Not included:** client queue rules CQ-1…CQ-8 (a separate client mission; protocol 2 must not be activated without it),
storage changes, deployment, K2 and K3.

**Stop** for PA review before any deployment.
