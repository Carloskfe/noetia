# E-1B-P1 · 10. Transaction and lock-order specification (updated)

This supersedes `../03-invariants-concurrency.md` §3.2 where it differs.

## 10.1 Correction

P0 stated that "position operations never lock `books`".

That leaves a window. A progress write validates `bundle` / `phraseSet` against `books.currentBundleId` / `currentMapVersionId`, then commits. A concurrent publication can change the pointer in between. The compatibility check then holds only in the write's snapshot, not at commit.

PA §10 forbids an unlocked compatibility check whose result concurrent publication can change.

## 10.2 Lock order (all position operations and publication / retirement / deletion)

1. **`books` row:**
   - `FOR SHARE` for progress writes, reconcile, resolve (adopt) and claim. `FOR SHARE` (not `FOR KEY SHARE`) conflicts with the `FOR NO KEY UPDATE` that an `UPDATE books SET currentBundleId…` takes, so publication waits for in-flight writes, and writes wait for publication.
   - `FOR UPDATE` for publication pointer changes, bundle retirement and `delete_book`.
2. **`reading_progress` row:**
   - ensured by `INSERT … ON CONFLICT ("userId","bookId") DO NOTHING`, then `SELECT … FOR UPDATE`.
3. **`position_candidates`** of that record, in ascending (`device`, `stream`) order.
4. **`position_reconciliations`** of that record (the dedupe row, then the watermark rows for the device).
5. **`playback_bundles`:**
   - `FOR SHARE` when a write references a bundle (status must not be `retired`);
   - `FOR UPDATE` for retirement.

**Account deletion** locks `users`, then cascades to `reading_progress`. It takes no `books` lock, so there is no cycle with progress writes (PG-13). It may deadlock with `delete_book` (PG-12); that is accepted with a retry on SQLSTATE 40P01.

## 10.3 Operations

| Operation | Boundary |
|---|---|
| Claim | books `FOR SHARE` → record `FOR UPDATE` → compare `observedGen` → `gen + 1` (exhaustion → `GENERATION_EXHAUSTED`) |
| Reading write | books `FOR SHARE` (read `currentMapVersionId` → phrase set) → record `FOR UPDATE` → validate (types, gen, owner, **phrase set = the locked current set**, index < `phraseCount`) → compare seq / opId digest → `UPDATE phraseIndex, readingPhraseSetId, readingRev = readingRev + 1, …` (the trigger allows exactly +1) → same-stream candidate clear → commit |
| Audio write | as reading, plus bundle `FOR SHARE` (same book, status ≠ retired, seconds ≤ qualified duration, phrase set = the bundle's) |
| Reconcile | books `FOR SHARE` → record → reconciliation dedupe row → watermark comparison (`reconcile-replay/1`, if adopted) → validate → per stream apply / candidate → insert row |
| Resolve (adopt / dismiss) | books `FOR SHARE` (adopt re-validates the phrase set and bundle) → record → candidate → compare id, rev, **per-stream** `observedRevs` |
| Legacy write (old code) | no explicit locks; the UPDATE takes the record row lock; `tg_rp_protect` diverts under it |
| Publication | books `FOR UPDATE` → insert phrase set / map version / bundle (draft) → after gates, `status = active` + pointers in one statement (pointer trigger) |
| Retirement | books `FOR UPDATE` → bundle `FOR UPDATE` → `tg_pb_retire_referenced` |
| Technical purge | per record: record `FOR UPDATE` → delete expired rows except tombstones |
| `delete_book` / `delete_account` | `09` §9.3 / §9.4 |

## 10.4 Guarantee boundary

| Guarantee | In-memory reference models | Requires real PostgreSQL transactions |
|---|---|---|
| Outcome of every pair of operations equals one of its serial orders | yes: 18/18 vectors × 2 orders on R1 v3 **and** R2 v4 | that the row locks actually serialize them (PG-1…PG-14) |
| Constraint set rejects cross-book references, invalid audio states, legacy overwrites | yes: 53 vectors (`schema_model`) | that PostgreSQL enforces the same constraints, composite MATCH SIMPLE and trigger semantics (all vectors as SQL) |
| A compatibility check cannot be invalidated before commit | **no** (no concurrency in the model) | PG-1, PG-2, PG-3, PG-4 |
| Deletion is atomic and ordered | atomicity simulated (D-3) | PG-10, PG-11, PG-15, PG-16 |
| Replay protection under concurrent purge | semantics only | PG-9 |
| Deadlock behaviour and retry | no | PG-12 |
