# E-1B-P0 · 3. Database invariant register and transaction / concurrency specification

**Enforcement classes:**
- **DB** = database constraint or trigger;
- **TX** = transactional service logic under a row lock;
- **CP** = client protocol;
- **OP** = operational release gate.

Protected persisted state never relies on CP alone.

## 3.1 Invariant register

| # | Invariant | Enforced by |
|---|---|---|
| I-1 | user/book isolation: every position, candidate and reconciliation row belongs to exactly one (userId, bookId); the API derives userId from the JWT, never from the body | DB (composite FK to `reading_progress`, PK prefixes) + TX |
| I-2 | ownership generation: `gen ≥ 0`; owner set iff `gen > 0`; current-owner writes require `gen == record.gen` ∧ owner equality; a future gen is rejected | DB (CHECKs) + TX |
| I-3 | independent reading/audio revisions: each stream revision increments only on an applied change of that stream; `readingRev` also increments on any `phraseIndex` change made by legacy code | DB (trigger for `phraseIndex`) + TX |
| I-4 | sequence validation: integer, 1…2³¹−1, per stream; strictly increasing within a generation | DB (type + CHECK range) + TX (monotonic comparison) + CP (strict JSON integers) |
| I-5 | atomic hybrid update: both streams in one transaction; each part obeys its own order; equal phrase indices when both apply | TX |
| I-6 | candidate non-reuse: `candidateId` taken from `nextCandidateId`, which never decreases | DB (UNIQUE (user, book, candidateId); trigger forbids decreasing `nextCandidateId`) + TX |
| I-7 | candidate revision conflicts: replacement only by a strictly greater logical key `(keyGen, keyOrdinal, keySeq)`; resolve requires id + rev + viewed record revision | TX (row lock) |
| I-8 | offline-session idempotency: one row per (user, book, device, offlineSession) | DB (PK) |
| I-9 | changed-payload replay rejection: a stored `payloadDigest` that differs → REJECTED_PAYLOAD_MISMATCH | TX (compare under lock) + DB (PK prevents a second row) |
| I-10 | phrase-set compatibility: applied positions carry the book's current phrase set; mismatches become candidates; legacy NULL is never bound automatically | TX + DB (NULL allowed only for legacy candidate rows: CHECK `source = 'legacy_after_protocol2'` OR `phraseSetId IS NOT NULL`) |
| I-11 | bundle identity: a bundle row is immutable except status; (book, assetEtag, mapVersion) unique; bundle phrase set = map version phrase set | DB (trigger, UNIQUE, CHECK via trigger) |
| I-12 | map/asset/timeline coherence: protocol-2 clients receive only bundle-addressed pairs; restoring across bundles requires a `bundle_relations` row with reviewed evidence | DB (FK, NOT NULL evidence columns) + TX + CP |
| I-13 | qualified-reference preservation: bundles, map versions and relations referenced by positions, candidates, `books.currentBundleId` or relations cannot be deleted; retirement = status change after reference checks | DB (FK RESTRICT) + TX (retirement under lock) + OP |
| I-14 | legacy-client compatibility: legacy endpoints keep serving `books.audioStreamKey` + `sync_maps` (withhold); `legacyAccess = 'refuse'` only by PO policy; no K2/K3 activation | TX + OP |
| I-15 | account deletion removes all position state | DB (CASCADE chain from `users` → `reading_progress` → candidates and reconciliations). **Recommendation:** wrap `deleteAccount` in one transaction (today it is not; finding E1B-F3) |
| I-16 | book deletion removes position state, bundles, map versions and relations | DB (CASCADE); `shares` has no FK today (existing behaviour, E1B-F4) |
| I-17 | audio seconds finite, ≥ 0, ≤ qualified duration | DB (finite, ≥ 0) + TX (duration bound) |

## 3.2 Transaction boundaries

**Common rule.** Every position operation:
1. runs in one transaction at READ COMMITTED (the default);
2. first ensures the record row exists (`INSERT … ON CONFLICT ("userId","bookId") DO NOTHING`);
3. then locks it with `SELECT … FOR UPDATE`;
4. makes every decision after the lock, so concurrent operations on the same record are serialized.

**Lock order** (deadlock avoidance):
1. the `reading_progress` row;
2. `position_candidates` rows of that record, in ascending (device, stream) order;
3. `position_reconciliations`;
4. the referenced `playback_bundles` row `FOR SHARE` (validates status).

Position operations never lock `books`. Bundle publication and retirement never lock `reading_progress`.

| Operation | Boundary and statements |
|---|---|
| Ownership claim | lock record → compare `observedGen` → `UPDATE gen = gen + 1, owner, seqs = 0, legacyOnly = false` → commit |
| Reading write | lock record → validate (types, gen, owner, phrase set, index) → compare `readingSeq` → `UPDATE phraseIndex, readingPhraseSetId, readingRev+1, readingSeq, readingLastOp` → clear the same-stream candidate if its key is lower → commit |
| Audio write | as reading, plus a bundle `FOR SHARE` (status ≠ retired, phrase set, duration) |
| Hybrid write | one transaction; per-stream decisions; equal indices |
| Offline reconciliation | lock record → `SELECT` reconciliation row (same digest → return the stored result; different → reject) → validate everything → per stream: apply (`base_gen == gen` ∧ owner ∧ `rev == base`) or upsert a candidate → `INSERT` reconciliation row → commit |
| Candidate create/replace | inside the writing transaction: `nextCandidateId` read and incremented on the locked record; upsert by PK only if the new key is greater (`ON CONFLICT … DO UPDATE … WHERE (excluded key) > (current key)`) |
| Candidate adopt/dismiss | lock record → lock candidate → compare id, rev and record revision → apply (adopt: as a write of that stream) or delete → commit |
| Bundle publication | lock the `books` row `FOR UPDATE` → `INSERT` map version (if new) and bundle (status draft) → after release gates, `UPDATE status = 'active'`, `books.currentBundleId` → commit |
| Legacy-serving transition | K0/K1 only: lock `books` → update `audioStreamKey` + `sync_maps` row in **one** transaction (atomic legacy pair) → commit; K2/K3 blocked (OP gate) |
| Bundle retirement | lock the bundle `FOR UPDATE` → check references (positions, candidates, `currentBundleId`, relations, legacy pair) → set status `retired` → commit. Concurrent audio writes holding `FOR SHARE` serialize against it |

**Optimistic concurrency** (revision compare-and-swap) is used **inside** the locked transaction for resolve (the viewed revision) and offline base revisions. It is not a replacement for the row lock.

**Idempotent retries:** a retried write with the same `opId` → `DUPLICATE`; a retried reconcile → the stored result; a retried claim with a stale `observedGen` → `CONTENDED`.

## 3.3 Independent concurrent execution vectors

Defined in `harness/concurrency_vectors.json`. Executed in-memory by `harness/run_vectors.py`, which tests **both serial orders** of each pair of operations against the R1 reference model, loaded **read-only** from commit `95e1c8d` with `git show`, not merged. The row lock makes every concurrent pair equivalent to one of its serial orders; each vector lists the outcomes acceptable in each order.

The vectors cover:
- two claims;
- claim vs owner write;
- reading vs audio from the same session;
- hybrid vs reading;
- two reconciles with the same session id and different payloads;
- reconcile vs claim;
- delayed superseded write vs candidate replacement;
- resolve vs candidate replacement (ABA);
- legacy write vs claim.

Real-database concurrency qualification (two PostgreSQL sessions) requires a separate authorization (`07-future-mission.md`).
