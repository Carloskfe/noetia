# NEM-027 Mission E-1B-P1: persistence architecture corrections. **STOP for independent PA review**

**Status:** database architecture and migration **specification only**.
- No migration created or executed.
- No ORM or application change.
- **No database connection** (local, staging or production).
- No storage or infrastructure change, merge, deployment or data cleanup.
- PR #100 stays **Draft**.

The E-1B-P0 reports and evidence are unchanged (historical).

**Every executed result below is in-memory and is NOT real database qualification.**

## 1. Baseline and dependency governance

| Item | Verified value |
|---|---|
| PR #100 head (reviewed) | `1d0f8053b32185c9f7fe11002dec06162a9f4aa7`, equal to the live head before work; draft, open; base `nem027/e1a-player-correction` |
| Merge base with PR #99 | `4e048ac` (E-1A gate). PR #99 head is now `38191ec` (E-1A-R2, pending PA) |
| Branch | `nem027/e1b-persistence-preparation`, continued; **not** rebased or merged with PR #99 |
| Consumed contracts | E-1A-R2 at **`38191ec`** (`contracts-v4.md`, `position_model_v4.py`, `bundle-relation/1`), read by `git show`, pinned in `harness/pinned.py`; historical R1 at `95e1c8d` |
| Schema | **NOT frozen.** The contracts are pending PA review, and coordination items E1B-D-2…D-5 and D-P1-5 are open (`13`) |
| CI exposure | PR #100 targets a non-`main` branch; `ci.yml` runs only for PRs into `main`, so no workflow runs from this push |

## 2. Deliverables

| # | Deliverable | Location |
|---|---|---|
| 1 | Versioned consolidated correction report | this file |
| 2 | PO decision register | [`02-po-decisions.md`](02-po-decisions.md) |
| 3 | Resolution register PA-E1B-01…06 (+ new findings F1–F6) | [`03-resolution-register.md`](03-resolution-register.md) |
| 4 | Revised minimal schema (incl. DEP-1 SQL / TS / JSON agreement, migration sequence) | [`08-schema-p1.md`](08-schema-p1.md) |
| 5 | Rollback-safe write contract | [`04-rollback-safe-writes.md`](04-rollback-safe-writes.md) |
| 6 | Audio-only persistence contract | [`05-audio-only.md`](05-audio-only.md) |
| 7 | Replay-expiration and retention proposal | [`06-replay-retention.md`](06-replay-retention.md) |
| 8 | Immutable-object retrieval specification | [`07-immutable-retrieval.md`](07-immutable-retrieval.md) |
| 9 | Referential-integrity and deletion dependency graph | [`09-integrity-deletion.md`](09-integrity-deletion.md) |
| 10 | Transaction and lock-order specification | [`10-transactions-locks.md`](10-transactions-locks.md) |
| 11 | Cross-book and concurrency test vectors | [`11-vectors.md`](11-vectors.md); `harness/integrity_vectors.json`, `harness/pg_two_session_matrix.json` |
| 12 | Updated storage estimates | [`12-storage.md`](12-storage.md) |
| 13 | E-1A-R2 dependency register | [`13-e1a-r2-dependencies.md`](13-e1a-r2-dependencies.md) |
| 14 | Revised future E-1B-I1 mission | [`14-future-mission-i1.md`](14-future-mission-i1.md) |
| 15 | Remaining PA and PO decisions | [`15-open-decisions.md`](15-open-decisions.md) |
| 16 | Changed-file inventory and SHAs | §5 |

## 3. Results (in-memory; `python3 -I`)

| Run | Result | Evidence |
|---|---|---|
| P1 suite (`test_p1.py`: 53 integrity vectors, 12 replay tests, fixture and atomicity checks) | **16/16** | `evidence/test-p1.txt` |
| P1 first run | 15/16: one test-authoring error (`s39` is the tombstone, so `DUPLICATE` is correct); test corrected; models unchanged | `evidence/test-p1-first-run.txt` |
| P1 targeted mutation check | **17/17 killed** | `evidence/mutation-check-p1.txt` |
| **Preserved** P0 concurrency vectors (unchanged runner, R1 v3 at `95e1c8d`) | **18/18** (the preserved evidence is reproduced) | `evidence/regression-p0-vectors-r1.txt` |
| P0 vectors against the corrected contract (R2 v4 at `38191ec`) | **18/18** | `evidence/vectors-r1-v3-and-r2-v4.txt` |

**Resources:**
- P1 suite 0.25 s, 24 MiB;
- mutation run 5.7 s, 25 MiB;
- no services or containers.

## 4. Summary of corrections

- **PA-E1B-01 (rollback):** the database trigger `tg_rp_protect` diverts every legacy-style overwrite of a protocol-2 reading position into the legacy candidate. That covers old versions, delayed tabs, mobile offline queues and mixed-version instances. Revisions move by +1 only; counters are monotonic and fail closed at exhaustion. Clients queue instead of falling back. Operational safeguards OS-1…OS-6.
- **PA-E1B-02 (audio-only):** split CHECKs; nullable phrase fields (both or neither) bound to the bundle's phrase set; states S-0…S-5; `unverifiedPhraseSetDigest` preserves progress on an unknown phrase set.
- **PA-E1B-03 (replay):** proposal `reconcile-replay/1`:
  - a per-(device, stream) watermark over `(baseGen, ordinal)`;
  - the max-key reconciliation row is a permanent compact tombstone;
  - server-time retention.
  
  Replay after a purge can no longer re-create candidates. **30 days is not adopted** (PO-R1), and the contract change is E1B-D-2 (STOP).
- **PA-E1B-04 (retrieval):**
  - content-addressed, write-once keys;
  - SHA-256 of the stored object re-read at publication;
  - an immutable bundle binding;
  - presign only `bundle.assetKey`;
  - an audit tripwire.
  
  The ETag is informational only. Version-specific retrieval needs bucket versioning; that is a future infra decision (PO-S1), not activated. Repository facts: `minio:latest` is unpinned, the API holds root credentials, and ingestion overwrites deterministic keys.
- **PA-E1B-05 (deletion):**
  - a full graph;
  - RESTRICT on new book-scoped tables;
  - an explicit transactional `delete_book`. The current single-statement delete fails safe for books with protocol-2 objects;
  - account deletion in one transaction;
  - existing behaviour (progress, highlights and clubs cascade; shares survive) separated from the proposal;
  - no storage or additional user-data deletion.
- **PA-E1B-06 (cross-book):** composite keys carrying `bookId` (and `phraseSetId`) on every reference; `book_phrase_sets`; pointer and same-timeline triggers. 16 negative vectors use valid ids from the wrong book or phrase set.
- **§10:** progress writes take `books` FOR SHARE, so publication cannot change the phrase set or pointer between validation and commit. The two-session matrix is PG-1…PG-20.
- **DEP-1:** integer columns with CHECK; no bigint counters; native overflow backstop; per-stream comparisons. JSON `1.0` conflicts with the R2 wording (E1B-D-4, STOP).
- **§12 rollback kinds** (unchanged from P0, restated):
  - application rollback is safe, now enforced by the trigger;
  - schema rollback only before protocol-2 data exists, forward fix afterwards;
  - data recovery by snapshot is a last resort (no trigger-disabled restore, OS-5);
  - bundle-serving rollback is a pointer change.
  
  No backfill. Legacy progress is never auto-bound. Highlight, annotation and club indices are not reinterpreted. K2/K3 blocked. Deployed migrations unchanged.

## 5. Changed files and commits

All files are new, under `docs/reports/nem027-e1b-20261205/p1/`. **No P0 file, no `services/` file, no migration or entity is changed.**

| Commit | Content |
|---|---|
| `6e840ff0efb8185e76e7e5b38704f8c6f50379df` | `harness/{schema_model, reconcile_watermark, pinned, run_vectors_v2, test_p1, mutation_check_p1}.py`, `harness/{integrity_vectors, pg_two_session_matrix}.json`, `evidence/*` (6 files) |
| *(this commit; SHA in the PR comment)* | `README.md`, `02`…`15` (14 documents) |

## 6. Mandatory STOP

PR #100 stays open and draft.

**Coordination items STOPPED** (`13`):
- E1B-D-2: replay contract;
- E1B-D-3: unverified phrase set;
- E1B-D-4: JSON integers;
- E1B-D-5: books without a map;
- D-P1-5: exhaustion recovery.

**PO decisions:** PO-R1 and PO-S1 (`15`).

Waiting for independent PA review and an explicit authorization of any subsequent implementation (E-1B-I1).
