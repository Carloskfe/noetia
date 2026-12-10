# E-1B-P0 · 7. Future bounded migration implementation mission (NOT executed; separately authorizable)

**Proposed name:** NEM-027 E-1B-I1. Migration implementation and local qualification.

**Preconditions:**
- PA acceptance of E-1A-R1 contracts and of this specification;
- DEP-1 decided (integer representation);
- UX-5 retention decisions for anything that deletes data;
- PO authorization.

| Area | Scope |
|---|---|
| Approved migration scope | MS-1…MS-5 exactly as accepted (§2.4), as TypeORM migrations + entity changes, with unit tests mirrored under `services/api/tests/unit/` |
| Local database environment | a disposable PostgreSQL 16 container (same major version as production); no production or staging connection; synthetic data only |
| Synthetic fixtures | users, books, maps (including a re-seeded map), legacy progress rows (including index 0, out-of-range, text-only books), fragments and club references |
| Existing-schema upgrade tests | migrate from schema `…067` with fixtures; verify unchanged counts, defaults, validated CHECKs, trigger presence; down-migration on an **empty** state only |
| Concurrent transaction tests | the `concurrency_vectors.json` scenarios executed with **two real database sessions** (both interleavings at the row lock); deadlock-free lock order; idempotent retries |
| Legacy application compatibility | run the current API (8f2f294) against the migrated schema: progress reads and writes, the readingRev trigger, ignored columns |
| Account deletion | cascade removes progress, candidates and reconciliations; recommend and test `deleteAccount` in one transaction (E1B-F3) |
| Book deletion and reference protection | cascade with RESTRICT FKs inside the cascade; bundle retirement blocked while referenced; `shares` behaviour documented |
| Failure recovery | crash between migration steps; lock-timeout retry; partial deploy |
| Rollback qualification | application rollback with protocol-2 data present; schema rollback only on empty objects; snapshot restore drill on a copy |
| Resource limits | one heavy job at a time; container ≤ 2 GiB; storage ≤ 8 GB; no production data |
| Gate | independent PA review before any deployment; no merge or deployment within the mission |
