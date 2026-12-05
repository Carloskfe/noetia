# E-1A: position persistence v2 (resolves PA-B1-01)

**Status:** specification + reference model (`../harness/position_model_v2.py`) + tests (`Persistence.*` in `../harness/test_e1a.py`).

**Implementation path: STOPPED.** The mechanism needs additive persistence fields, so it requires a migration. `../migration-proposal.md` gives the bounded proposal. Nothing is implemented, migrated or mutated.

**Base:** B.1 `04-persistence-architecture.md` (on PR #98, unchanged): server-issued generation and claims, per-session sequences, revision-based offline reconciliation, conflict candidates, and the legacy rule. Its guarantees are kept. **No rule reads a clock, and no rule compares positions.**

## 1. PA-B1-01 findings and their resolution

| PA-B1-01 requirement | Defect in the B.1 model | v2 correction | Test |
|---|---|---|---|
| Independent ordering for text-reading and audio events | one `ownerSeq` per session for both kinds | **C-1:** two streams with separate client sequences, applied sequences and stream revisions | `test_delayed_audio_write_not_discarded_by_newer_reading` |
| Valid delayed audio writes are not discarded because a newer reading event arrived | B.1 returned `STALE_SEQUENCE` for the audio write | C-1 / **C-5:** applied, because the audio stream's own sequence is newer | same |
| Stale writes do not overwrite newer state | kept | per-stream `seq ≤ ownerSeq` → `STALE_SEQUENCE` / `DUPLICATE` | `test_stale_write_never_overwrites`, `test_duplicate_retry_idempotent` |
| Hybrid (Escucha Activa) writes | all-or-nothing on one sequence | **C-2:** one transaction; each part obeys its stream order; phrase equality enforced when both apply; partial outcome reported explicitly | `test_hybrid_partial_by_stream`, `test_hybrid_equality_enforced` |
| Explicit revision and candidate ownership | candidates had no identity; resolve checked only the record revision | **C-3:** candidate `(device, id, rev)`; `resolve` requires the viewed record revision **and** `candidateRev`; replaced candidate → `STALE_CANDIDATE` | `test_candidate_revision_conflict`, `test_stale_view` |
| Safe offline replay | one `baseRev` for the record | **C-6:** `baseRevR` / `baseRevA`; each stream applies only if unchanged since the base, otherwise a candidate (`offline_conflict`); idempotent by `(device, offlineSession)` | `test_offline_replay_per_stream` |
| Safe ownership claims | kept | **C-7:** `observedGen` must equal `gen` (stale → `CONTENDED`; future → `REJECTED`); claims only on explicit interaction; a claim grants only writer status | `test_claims` |
| Valid intentional backward navigation | kept | no position comparison anywhere | `test_intentional_backward_movement` |
| Version and phrase-set compatibility | absent | **C-4:** every position carries `phraseSet` (audio also `bundle`, `seconds`); mismatch → candidate `phrase_set_mismatch`, never applied; a published new phrase set flags stored positions and never reinterprets them; adoption across phrase sets refused | `test_incompatible_phrase_set_write_preserved_as_candidate`, `test_new_phrase_set_flags_and_blocks_adoption` |
| No silent loss of existing reading progress | kept | the legacy `phraseIndex` becomes `reading` (phrase set unbound, flagged); superseded, conflicting and legacy-after-protocol-2 writes become candidates, not drops | `test_existing_progress_preserved`, `test_superseded_session_becomes_candidate_not_lost`, `test_legacy_client` |
| Text-only never moves audio, audio-only never moves reading | kept | property over 100 random schedules (claims, delayed/retried sequences, all kinds) | `test_property_random_schedules` |

## 2. Write contract (proposed; additive; field names are proposals)

**Write request:**
```
POST /books/:id/position
{ deviceId, instanceId, gen, kind: reading|audio|hybrid, opId,
  seq: {reading?: n, audio?: n},
  reading?: {phraseIndex, phraseSet},
  audio?: {phraseIndex, phraseSet, seconds, bundle} }
→ 200 {status: APPLIED|DUPLICATE|STALE_SEQUENCE|PARTIAL:…|SESSION_SUPERSEDED|PHRASE_SET_MISMATCH, rev: {reading, audio}}
```

**Reconcile request:**
```
POST /books/:id/position/reconcile
{ deviceId, offlineSession, base: {reading, audio}, final: {reading?, audio?} }
→ 200 {status: DONE|DUPLICATE, result: {reading?: APPLIED|CONFLICT|PHRASE_SET_MISMATCH, audio?: …}}
```

**Resolve request:**
```
POST /books/:id/position/candidates/:device/resolve
{ choice: adopt|dismiss, observedRev, candidateRev }
→ 200 RESOLVED | 409 STALE_VIEW | STALE_CANDIDATE | INCOMPATIBLE_REQUIRES_MAPPING
```

**Existing endpoints, unchanged shape:**
- `GET /books/:id/progress` returns `{phraseIndex}`, which is the reading position.
- `POST /books/:id/progress` becomes the legacy write: applied while `legacyOnly`, otherwise a candidate.

**Client obligations (implementation phase):**
- Write only **confirmed** positions (seek controller §4).
- The text-only mode sends only `reading`.
- Keep per-stream sequences in memory and in the offline queue.
- Send `phraseSet` and `bundle` with every position.

## 3. Race and conflict test vectors

The reference tests are the oracle for the future NestJS implementation: unit tests with fake clock/network, plus DB-level tests with two concurrent transactions.

**Covered:**
- delayed online request (same device);
- delayed audio after a newer reading write;
- duplicate/retry;
- superseded session;
- stale claim / forged claim;
- candidate replaced between view and resolve;
- stale view;
- offline replay with an intervening write on one stream only;
- reconcile retry;
- legacy write before and after protocol 2;
- intentional backward movement;
- hybrid partial;
- phrase-set mismatch;
- a new phrase set published.

**Unapproved conflict-resolution UX** (PD-1…PD-6 from B.1) stays with the PO; see `../ux-decisions.md` UX-5.
