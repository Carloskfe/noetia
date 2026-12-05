# E-1A-R1: updated migration requirements (input to E-1B-P0; nothing executed)

This supersedes `../migration-proposal.md` M-1…M-3 where they differ. It is additive only. No migration or database mutation exists, and none is authorized here.

| # | Change vs E-1A proposal | Reason |
|---|---|---|
| MR-1 | `position_candidates`: key **(userId, bookId, device, stream)**; columns `candidateId bigint` (unique per record), `candidateRev int ≥ 1`, `keyGen bigint`, `keyOrdinal bigint`, `keySeq bigint` (nullable for legacy), `source`, `position jsonb`, `createdAt` | PA-E1A-01/04: a slot per stream, logical keys, durable identity |
| MR-2 | `reading_progress`: add `nextCandidateId bigint not null default 1`, never decremented | PA-E1A-04 (no ABA) |
| MR-3 | `position_reconciliations`: add `payloadDigest char(64)` and keep `result jsonb`; unique (userId, bookId, device, offlineSession) | PA-E1A-02 (changed-payload retries rejected) |
| MR-4 | sequence and generation columns `bigint` with a CHECK `0 ≤ x ≤ 9007199254740991` | PA-E1A-03 (JSON-safe integer bound) |
| MR-5 | `playback_bundles`: add `qualifiedDurationS numeric not null`, `timelineEvidenceId varchar null`; `legacy_serving` mode ∈ {atomic, withhold, enforce} (no time-phase plan) | PA-E1A-02 (seconds bound), PA-E1A-05 (no TTL drain) |
| MR-6 | retirement guard: constraint or trigger preventing `retiredAt` while referenced by `legacy_serving`, protocol-2 descriptors or stored audio positions | PA-E1A-05 / DB-9 |
| MR-7 | the invariants DB-1…DB-9 in `contracts-v3.md` §C-5 are the acceptance oracle for migration tests (DB-level concurrency tests with two transactions) | — |
