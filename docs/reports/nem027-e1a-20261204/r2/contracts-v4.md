# E-1A-R2: versioned contracts v4 (position, candidate, reconcile, integer, bundle relation)

**Authoritative executable form:** `harness/position_model_v4.py`, `harness/bundle_relation.py`, `harness/qualification.py`, `harness/test_r2.py`.

These contracts amend `../r1/contracts-v3.md`, which stays unchanged as a historical record. Anything not mentioned here is unchanged from v3.

**Status labels:**
- **[PO]** decided by the Product Owner;
- **[R2]** R2 correction, pending PA review;
- **[COORD]** requires E-1B-P1 coordination before schema freeze (see `e1b-p1-dependency-register.md`). Nothing here redefines E-1B's documents.

## X-1. Integer contract `integer-contract/1` [PO: DEP-1, 2026-12-05]

| Rule | Value |
|---|---|
| Representation | nonnegative PostgreSQL `integer` (signed 32-bit) |
| Range | **0 … 2,147,483,647** (`INT_MAX`) for every persistent counter |
| Lower bounds | sequences, offline ordinals, candidate ids, candidate revisions ≥ 1; generations and revisions ≥ 0 |
| Wire type | JSON number that is an integer (`type(x) is int`). Booleans, floats (including `1.0`), strings, null, NaN/∞, arrays and out-of-range values → **INVALID / REJECTED**. No coercion. |
| Arithmetic | no counter is ever summed with another. Comparisons are per-field or lexicographic tuples, so overflow-free by construction. |
| Wraparound / reuse / truncation | **never** |

## X-2. Exhaustion behaviour [R2; final legal increment and overflow tested in `test_r2.py` `DEP1`]

| Counter | Max permitted | Final legal increment | Attempt beyond | State change on the failing attempt | Recovery |
|---|---|---|---|---|---|
| Ownership generation `gen` | INT_MAX | claim at `gen = INT_MAX−1` → `INT_MAX` | claim → `GENERATION_EXHAUSTED` | none (owner kept; current owner keeps writing) | record re-baseline only (X-3) |
| Reading / audio sequence | INT_MAX | write with `seq = INT_MAX` applies | next write → `CLAIM_REQUIRED`; `seq = 2³¹` → `INVALID` | none | a new **claim** (gen + 1) resets the **server** sequence. A client resetting its own sequence **does not** (still `CLAIM_REQUIRED`). If `gen` is also exhausted → closed (X-3). |
| Reading / audio revision | INT_MAX | apply at `INT_MAX−1` → `INT_MAX` | apply / reconcile-apply / adopt / legacy apply → `REVISION_EXHAUSTED` (per stream; hybrid → `PARTIAL`) | none (other stream unaffected) | a claim does **not** reset revisions; record re-baseline only (X-3) |
| Candidate id (`nextCandidateId`) | counter ≤ INT_MAX; last issued id = INT_MAX−1 | create at `next = INT_MAX−1` | new candidate → `CANDIDATE_ID_EXHAUSTED`; replacing an **existing** candidate still works | none; no candidate is created, and the client keeps its unsent position | record re-baseline only (X-3) |
| Candidate revision | INT_MAX | replace at `INT_MAX−1` → `INT_MAX` | replacement → `CANDIDATE_REVISION_EXHAUSTED` (existing candidate kept) | none | resolve (adopt / dismiss) the candidate; the next occupant gets a fresh id with rev 1 |
| Offline-session ordinal (client value) | INT_MAX | `ordinal = INT_MAX` accepted | `2³¹` → `REJECTED` | none | a new claim: keys `(gen, ordinal, seq)` of the new generation order after every older key. A client ordinal reset under the same generation is older (`CANDIDATE_NOT_REPLACED_OLDER`) and is never accepted as newer. |
| Logical key `(gen, ordinal, seq)` | each component as above | — | — | — | compared as a tuple; no arithmetic |

**Practical reach.** Exhaustion needs about 2.1 × 10⁹ events on one (user, book) record. It is practically unreachable, but it is specified so that it fails closed.

## X-3. Record re-baseline [COORD D-P1-5: proposal, NOT specified as normative]

Exhaustion of `gen`, of a revision or of `nextCandidateId` cannot be recovered without risking reuse. Resetting a counter on the same record lets a stale token match again (ABA).

The proposed recovery is an administrative re-baseline:
- open a new **record epoch**: a server-issued opaque id, not a counter;
- carry over the applied positions;
- give unresolved candidates fresh ids in the new epoch;
- keep the reconciliation digests;
- require every token (gen, candidate id, observed revisions) to carry the epoch.

This needs a schema column and a wire field. So it is **recorded for E-1B-P1 and PA**, and the reference model keeps the fail-closed state instead.

## C-1. Position contract `position-contract/4`

| Change from /3 | Rule | Label |
|---|---|---|
| Integer range | X-1 (2⁵³−1 → 2³¹−1) | [PO] |
| Exhaustion outcomes | `GENERATION_EXHAUSTED`, `CLAIM_REQUIRED`, `REVISION_EXHAUSTED`, `CANDIDATE_ID_EXHAUSTED`, `CANDIDATE_REVISION_EXHAUSTED` (X-2) | [R2] |
| **Audio-only representation** | `audio = {phraseIndex, phraseSet, seconds, bundle}`. `phraseIndex` and `phraseSet` are **both null** (sync unavailable, no association) or **both set**. A `reading` position always has a phrase. `hybrid` requires a phrase-bearing audio position with an equal index. | [R2] + [COORD D-P1-1/2] |
| PD-5 | an `audio` write never changes the reading stream (unchanged mechanism; now PO-decided) | [PO] |
| **Payload-bound write idempotency** | per stream `lastOp = (opId, digest(kind, position, seq))`. Same opId + same digest → `DUPLICATE`; same opId + different digest → `REJECTED_PAYLOAD_MISMATCH` (no change). Fixes R2-F2: /3 returned `DUPLICATE`. | [R2] + [COORD D-P1-4] |

## C-2. Candidate contract `candidate-contract/3`

| Change from /2 | Rule | Label |
|---|---|---|
| Retention | a candidate is kept per (device, stream) **until resolved**; never removed by elapsed time (supersedes B.1's 30-day default) | [PO: PD-3] |
| Legacy | legacy-client updates after protocol 2 are kept as candidates (`('legacy', 'reading')`, replaced by arrival as before) | [PO: PD-4] |
| Resolve view | `observedRevs = {reading, audio}`, compared **per stream** (no `totalRev`). An aggregate integer → `INVALID`. | [R2] |
| Exhaustion | X-2 rows for candidate id and revision | [R2] |
| Presentation | PD-1 / PD-2 are client presentation rules: offer a choice, never jump automatically; the authoritative server position is the default; device time is informational only. The contract never orders by device time (keys hold only server/ordinal/sequence integers). | [PO] |

## C-3. Reconcile contract `reconcile-contract/3`

- Integer rules per X-1 (`ordinal`, `baseGen`, base revisions).
- Owned apply at an exhausted revision → `REVISION_EXHAUSTED`.
- **Technical retention** of reconciliation records stays **open**, subject to replay-safety design (D-P1-6). Purging a record allows a replayed payload to **resurrect a candidate the user already resolved** (`evidence/replay-after-purge.txt`). It cannot overwrite applied state.

## C-4. Compatibility `compatibility-contract/3`

| Change from /2 | Rule | Label |
|---|---|---|
| Restore across bundles | replaced by `bundle-relation/1` (`specs/bundle-relation.md`): directed descriptor pair, implementation, params, mapping and scope digests; PA approves relation digests | [R2] + [COORD D-P1-3] |
| Legacy serving | K2 default `withhold`. `enforce` needs a **separate PO authorization** (PD-6) as well as compatibility evidence and adoption. TTL drainage is never a strategy. K2/K3 activation stays blocked. | [PO] |

## C-5. Database invariants (amending DB-1…DB-9 of v3, for E-1B-P1)

| # | Invariant |
|---|---|
| DB-2′ | `ownerSeq*` ∈ [0, INT_MAX]; `rev*` ∈ [0, INT_MAX], strictly increasing per applied change; **no wrap** (a CHECK plus an exhaustion branch; the legacy `readingRev` trigger must **raise** at INT_MAX, never wrap: D-P1-7) |
| DB-3′ | `nextCandidateId` ∈ [1, INT_MAX], never decreasing; candidate ids ∈ [1, INT_MAX−1] |
| DB-4′ | `candidateRev` ∈ [1, INT_MAX]; candidate rows are never deleted by time (PD-3) |
| DB-6′ | audio phrase columns are both null or both set; if set, `phraseIndex ≥ 0`; seconds finite, ≥ 0, ≤ qualified duration |
| DB-10 | `gen` ∈ [0, INT_MAX]; offline ordinal and key columns ∈ [0, INT_MAX] |
| DB-11 | per-stream `lastOpDigest char(64)` stored with `lastOp` (payload-bound idempotency) |
