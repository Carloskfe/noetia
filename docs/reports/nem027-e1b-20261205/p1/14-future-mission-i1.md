# E-1B-P1 · 14. Revised future mission E-1B-I1 (NOT executed; separately authorizable)

This supersedes `../07-future-mission.md`, which stays unchanged as a historical record.

**Name:** NEM-027 E-1B-I1. Migration implementation and real PostgreSQL 16 qualification.

**Preconditions (all required):**
1. PA acceptance of E-1A-R2 (`38191ec`) and of this P1 specification.
2. Decisions on E1B-D-2…D-5 and D-P1-5.
3. PO decisions PO-R1 (retention value) and PO-S1 (storage residual risk).
4. An explicit PO authorization naming E-1B-I1.

| Area | Scope |
|---|---|
| Migrations | MS-1…MS-5 exactly as accepted (`08` §8.4), as new TypeORM migrations + entities, with unit tests under `services/api/tests/unit/`. **No edit of deployed migrations.** `tg_rp_protect` ships in MS-4. |
| Local database | a disposable PostgreSQL 16 container (same major version as production), ≤ 2 GiB, synthetic data only; **no production or staging connection** |
| Single-session qualification | every vector in `harness/integrity_vectors.json` as SQL, with the same expected constraint or trigger (composite MATCH SIMPLE; trigger semantics; atomic failure) |
| Two-session qualification | every case in `harness/pg_two_session_matrix.json` (PG-1…PG-20), both interleavings, with timeouts; deadlock only for PG-12, with retry |
| Legacy compatibility | run `main` `8f2f294` API against the migrated schema. Verify that TypeORM `save()` emits UPDATE without `readingRev` and is diverted (PG-5, PG-17), that GET progress returns the protected position, and that INSERT races behave as PG-20 |
| Rollback drill | protocol-2 data present → roll the app back to `8f2f294` → legacy writes from web, old tabs and mobile offline replay → verify no protected position changes and that legacy candidates appear → roll forward |
| Deletion | `delete_book` procedure (PG-10, PG-11, PG-15, PG-16); admin endpoint switched to it; account deletion in one transaction (E1B-F3) |
| Replay protection | only if E1B-D-2 is adopted: watermark + tombstone purge under concurrency (PG-9) |
| Storage (read-only) | pin the MinIO image version in a **proposal** only (infra change needs its own authorization); verify conditional-write support on that version; measure total audio size (`mc du`) for the audit estimate. **No bucket change, no object write** |
| Integer agreement | DTOs per `08` §8.3; tests for strings, floats, out-of-range, booleans, null; the `1.0` behaviour per the E1B-D-4 decision |
| Resource limits | one heavy job at a time; container ≤ 2 GiB; storage ≤ 8 GB |
| Gate | independent PA review before any deployment; no merge or deployment within the mission |
