# E-1B-P1 · 4. Rollback-safe write contract (PA-E1B-01)

## 4.1 Defect in P0 (confirmed)

P0's trigger incremented `readingRev` when old code changed `phraseIndex`, but **applied** the change. After an application rollback, old code (`main` `8f2f294`: `reading-progress.service.ts` read-then-save) overwrites every protocol-2 reading position it touches:
- delayed requests from tabs open since before the rollback;
- queued mobile offline replays (`offline/sync.ts` posts the latest `phraseIndex` per book);
- mixed old and new instances.

Incrementing a revision records the overwrite; it does not prevent it.

## 4.2 Alternatives evaluated

| Option | Enforceable for old code? | Covers delayed / offline / mixed-version writes? | Cost | Verdict |
|---|---|---|---|---|
| A. Rollback-compatible write bridge in the API | only for versions that contain it; `8f2f294` and earlier do not | no (any pre-bridge instance overwrites) | medium | insufficient alone |
| B. **Database protection trigger** (`tg_rp_protect`) | **yes**: independent of application version | **yes**: every UPDATE path | small (one trigger) | **recommended** |
| C. Suspend protocol-2 writes before rollback | no: old code still overwrites the positions already written | no | operational | complementary only |
| D. Compatible rollback application version (never roll back below protocol-2-aware code) | operational discipline only | no (cannot recall old instances, offline queues) | low | complementary (OS-2) |
| E. Make `phraseIndex` read-only for the API's DB role and move writes to a function | yes | yes | high (role and endpoint change, breaks old code entirely: 500s) | rejected (fails legacy users instead of preserving their writes) |

## 4.3 Contract `rollback-protection/1` (executable: `schema_model._protect_progress`; vectors R-1…R-11, A-10)

`tg_rp_protect` is BEFORE UPDATE on `reading_progress`.

| Condition | Effect |
|---|---|
| `readingRev`/`audioRev` change by anything other than 0 or +1 | **raise** `tg_rp_rev_step` |
| `gen` or `nextCandidateId` decreases | **raise** `tg_rp_monotonic` |
| `phraseIndex` changes **and** `readingRev` unchanged (the signature of legacy code, which does not know `readingRev`) **and** `legacyOnly = true` | apply; `readingRev := readingRev + 1`; `readingPhraseSetId := NULL` (legacy index, unknown phrase set). At `readingRev = INT_MAX` → raise `tg_rp_reading_rev_exhausted` |
| same, but **`legacyOnly = false`** (a protocol-2 record) | **divert**: keep `OLD.phraseIndex`; upsert the `('legacy', 'reading')` candidate (`legacy_after_protocol2`, phrase set NULL). A new slot takes `nextCandidateId` and increments it; an existing slot gets `candidateRev + 1` and is replaced by arrival (PD-4, R2 candidate-contract/3). Exhaustion → raise `tg_rp_candidate_id_exhausted` / `_rev_exhausted`, and nothing changes |
| protocol-2 reading write | sets `phraseIndex`, `readingPhraseSetId`, `readingRev = OLD + 1`, `readingSeq`, `readingLastOp(Digest)` in **one** statement |
| audio-only write | touches only `audio*` columns. A protocol-2 bug that also changes `phraseIndex` without the revision is diverted, never applied (A-10, PD-5) |

**Invariant.** Once a record is protocol-2 (`legacyOnly = false`), its reading position changes **only** through a statement that increments `readingRev`. That is protocol-2 code under the record lock.

## 4.4 Scenarios

| Scenario | Outcome |
|---|---|
| Old application version writing after protocol-2 activation | diverted to the legacy candidate; protected position unchanged |
| Delayed legacy writes (old tabs) | same; a later delayed write replaces the legacy candidate by arrival (R-3) |
| Queued mobile offline writes (legacy endpoint) | same; never lost (a candidate), never overwriting |
| Mixed-version instances (partial deploy, restarts) | same; the trigger does not depend on which instance writes (PG-17) |
| New clients finding protocol-2 endpoints unavailable (404 / 503 during rollback) | **client contract:** queue protocol-2 writes locally and retry with backoff; **do not** fall back to the legacy endpoint automatically. Audio and candidate state cannot be expressed there, and the fallback would only create legacy candidates. Fallback is never unsafe (the trigger diverts it), but it is not the design path. |
| Rollback while unresolved candidates exist | old code ignores the new tables; candidates and reconciliations are preserved (no DDL change). On recovery the candidates surface at the next book opening (PD-3) |
| Old code INSERT for a user/book that has no row yet | creates a legacy-only row (no protected data exists); a race with a protocol-2 claim → unique violation for old code (existing behaviour; PG-20) |
| Values out of range from old code (no DTO validation, E1B-P1-F1) | refused by CHECK (R-11); old code returns 500 (existing failure mode) |
| Recovery (redeploy protocol-2) | no data repair needed: protected positions were never overwritten; the legacy candidate holds the latest legacy write |

## 4.5 Operational safeguards (required)

| ID | Safeguard |
|---|---|
| OS-1 | MS-4 (columns **and** `tg_rp_protect`) is deployed and verified **before** any protocol-2 API code. The trigger's presence is a release-gate check (`pg_trigger` query). |
| OS-2 | Rollback targets: any application version is allowed (the trigger protects data), but **schema rollback is forbidden once protocol-2 data exists** (forward fix only, §12 of the README). |
| OS-3 | **Never** `ALTER TABLE reading_progress DISABLE TRIGGER`, and never run application sessions with `session_replication_role = replica`. Both bypass the protection. Release check: `tgenabled = 'O'`. |
| OS-4 | Monitoring: count of `legacy_after_protocol2` candidates created per hour (diversions). A spike during a rollback is expected; outside it, it indicates a stale client population. |
| OS-5 | Restores: never `pg_restore --disable-triggers` into a live `reading_progress`. A data recovery uses a separate table plus a reviewed merge (PG-19). |
| OS-6 | Client protocol: protocol-2 clients queue on 404/503 (no automatic legacy fallback); a rollback runbook announces it. |

## 4.6 Guarantee boundary

- **In-memory evidence (`test_p1.py`):** the trigger logic (vectors R-1…R-11, A-10) and atomic failure.
- **Requires PostgreSQL** (PG-5, PG-6, PG-17, PG-19, PG-20):
  - BEFORE-trigger semantics under concurrency;
  - the candidate upsert inside the trigger under the row lock;
  - `tgenabled` checks;
  - TypeORM `save()` emitting an UPDATE without `readingRev`. The old entity has no such column, so this must be verified against `8f2f294`.
