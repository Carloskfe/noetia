# NEM-027 Mission E-1B-P0: persistence and compatibility migration preparation. **STOP for PA review and PO decisions**

**Status:** preparation complete.
- Specification only.
- **No migration file written or executed.** No ORM schema or application service change, no database connection (production, staging or local), no merge, deployment or activation.
- The draft PR stays open.

## 1. Isolation and dependency

| Item | Value |
|---|---|
| Branch | `nem027/e1b-persistence-preparation` (worktree `/home/carloskfe/Noetia-e1b`) |
| Base | reviewed E-1A HEAD `4e048acb0ff688d4543bb966f7c36bf31151c442` (application code = `main` `8f2f294`) |
| PR | separate Draft PR, stacked on `nem027/e1a-player-correction`, so the diff shows only E-1B commits. PR #99 and #98 are **not merged** |
| Contract source | E-1A-R1 `r1/contracts-v3.md` at `95e1c8d` (**not yet PA-accepted**), read by commit, not merged; the schema is **provisional, not frozen** |

## 2. Deliverables

| # | Deliverable | Location |
|---|---|---|
| 1 | Consolidated architecture report | this file |
| 2 | Verified current-schema inventory | [`01-current-schema.md`](01-current-schema.md) |
| 3 | Revised M-1…M-6 assessment | [`02-schema-proposal.md`](02-schema-proposal.md) §2.1 |
| 4 | Proposed minimal schema | `02` §2.2–2.3 |
| 5 | Database invariant register (DB / TX / CP / OP) | [`03-invariants-concurrency.md`](03-invariants-concurrency.md) §3.1 |
| 6 | Transaction and concurrency specification + vectors | `03` §3.2–3.3; `harness/concurrency_vectors.json`, `harness/run_vectors.py`; `evidence/concurrency-vectors.txt` |
| 7 | Existing-data preservation strategy | [`04-data-preservation-compatibility.md`](04-data-preservation-compatibility.md) §4.1 |
| 8 | Bundle and legacy compatibility specification | `04` §4.2 |
| 9 | UX-5 / PD-1…PD-6 decision matrix | [`05-ux5-pd-matrix.md`](05-ux5-pd-matrix.md) |
| 10 | Migration sequence specification | `02` §2.4 |
| 11 | Rollback and recovery architecture | [`06-rollback-storage.md`](06-rollback-storage.md) §6.1 |
| 12 | Storage and resource assessment | `06` §6.2 |
| 13 | E-1A-R1 dependency register | §5 |
| 14 | Future bounded migration implementation mission | [`07-future-mission.md`](07-future-mission.md) |
| 15 | Changed-file inventory and commits | §6 |

## 3. Key findings from the current schema

| ID | Finding | Evidence |
|---|---|---|
| E1B-F1 | `reading_progress` = one integer `phraseIndex` per (user, book), unique, CASCADE on user and book. **No transactions or row locks are used anywhere in the API** | `1714000000005`; `grep` |
| E1B-F2 | `sync_maps` = one map per book, **overwritten in place** (including timing rewrites by migration `…062`); no version history | `uq_sync_maps_book`; `sync-map.service.ts` |
| E1B-F3 | account deletion runs several statements **outside a transaction** before the CASCADE delete | `users.service.ts:54-76` |
| E1B-F4 | `shares` has **no foreign keys** (rows survive book or fragment deletion) | `1748300000065` |
| E1B-F5 | `fragments`, `club_discussions` and `club_sessions` store phrase indices without phrase-set identity: the same reinterpretation risk as progress; out of this migration's scope | entities |
| E1B-F6 | `pg` returns `bigint` as a string, and no type parser exists, so integer representation matters (§2.3) | `grep` |

## 4. Summary of the proposal

**Schema (additive):**

| Object | Change |
|---|---|
| `reading_progress` | ALTER: stream state, ownership, phrase-set binding, `nextCandidateId` |
| `position_candidates` | new: typed slot per (device, stream), non-reusable ids |
| `position_reconciliations` | new: payload-digest idempotency |
| `playback_bundles` | new: pinned asset, map version, phrase set, timeline, qualified duration, qualification evidence |
| `bundle_relations` | new: evidence-bound compatibility |
| `books` | ALTER: `currentBundleId`, `legacyAccess` |
| `sync_map_versions` | new: immutable |

M-5 (`legacy_serving` table) is **rejected**: the legacy pair is the existing `audioStreamKey` + `sync_maps`.

**Invariants:** 17, each classed by enforcement. **Triggers** keep `readingRev` correct even for old application code, which is essential for application rollback.

**Concurrency:**
- one transaction per operation, with a `SELECT … FOR UPDATE` on the record row;
- a fixed lock order;
- compare-and-swap inside the lock;
- idempotency by unique keys.

The 9 concurrent vectors × 2 serial orders give **18/18 as specified** against the R1 model (in-memory). My first run showed 2 vector-specification errors, the expected outcomes written in the wrong order for two symmetric vectors. Those were corrected, and the runner's comparison was simplified to plain equality.

**Existing data:** no backfill. Legacy progress stays unbound (phrase set NULL). There are no invented audio positions and no bulk correction. An optional lazy-binding rule is offered for decision.

**Rollback:**
- application rollback is safe with stated conditions;
- schema rollback only before any protocol-2 data exists (otherwise forward fix only);
- data rollback is a last resort;
- bundle-serving rollback is a pointer change.

**Storage:** about 0.4–0.5 KB per protocol-2 progress, candidate or reconciliation row; map versions 32 KB–1.74 MB raw per version. **The existing infrastructure is sufficient.** Unbounded growth paths: candidates per new device id, and reconciliation records (bounded technical retention proposed).

## 5. E-1A-R1 dependency register

| ID | Dependency | Status |
|---|---|---|
| DEP-1 | **Integer range:** R1 contract 0…2⁵³−1 vs proposed PostgreSQL `integer` 0…2³¹−1 (avoids bigint string serialization) | **amendment request to R1**; not applied unilaterally; PA/PO decision |
| DEP-2 | Concurrency vectors run against `position_model_v3.py` at R1 `95e1c8d` (read-only `git show`) | if R1 changes, re-run |
| DEP-3 | Schema freeze waits for PA acceptance of R1 `contracts-v3.md` (position/3, candidate/2, reconcile/2, compatibility/2, DB-1…DB-9) | **open** |
| DEP-4 | R1 DB-2 says revisions strictly increase per applied change; E-1B adds the trigger path for legacy-code writes (a consistent extension) | to note in R1 acceptance |
| DEP-5 | UX-5 (PD-1…PD-6 and R1 UX5-1…7) governs any deletion of candidates | open (PO) |

## 6. Changed files and commits

All files are new, under `docs/reports/nem027-e1b-20261205/`. **No `services/` file and no migration or entity file is touched.**

| Commit | Content |
|---|---|
| *(this commit)* | `README.md`, `01-current-schema.md` … `07-future-mission.md`, `harness/concurrency_vectors.json`, `harness/run_vectors.py`, `evidence/concurrency-vectors.txt`, `evidence/resources.jsonl` |

## 7. PO / PA decisions requested

1. **DEP-1** integer representation.
2. Acceptance of the M-1…M-6 verdicts, including the M-5 rejection and the M-6 database-stored map versions.
3. The optional lazy-binding rule for legacy progress (default: no binding).
4. UX-5 decisions (`05`), in particular **candidate retention** (no silent deletion of unresolved progress).
5. Technical-record retention for reconciliations (30 days proposed).
6. Authorization of the future mission E-1B-I1 (`07`) after R1 acceptance.
7. Optional: an `deleteAccount` single-transaction fix (E1B-F3) as part of E-1B-I1 or separately.

**STOP:** waiting for independent PA review.
