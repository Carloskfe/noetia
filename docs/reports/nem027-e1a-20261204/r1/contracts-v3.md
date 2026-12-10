# E-1A-R1: versioned contracts for E-1B-P0 (persistence migration preparation)

**Authoritative executable form:** `harness/position_model_v3.py`, `harness/compatibility_v2.py`, `harness/test_r1.py`.

These contracts supersede `../specs/persistence-v2.md` §2 and `../specs/compatibility-contract.md` §2–4 where they differ. Those documents are unchanged and historical.

**E-1B-P0 status at publication:** no E-1B-P0 branch or pull request exists (checked on 2026-12-05). There is **no conflicting persistence definition**. If E-1B-P0 needs a change to anything below, the dependency is recorded, and both missions STOP for coordination.

## C-1. Position contract `position-contract/3`

| Field | Type / range | Rule |
|---|---|---|
| user, book | authenticated user (JWT) and path book | the record key; no cross-user access |
| `device`, `instance`, `opId`, `offlineSession`, `phraseSet`, `bundle` | string, length 1…64 | exact type; no coercion |
| `gen` | integer, 0 ≤ x ≤ 2⁵³−1 | current-owner writes need `gen == record.gen` **and** owner equality; `gen > record.gen` → REJECTED; smaller → superseded (candidate) |
| `seq.reading`, `seq.audio` | integer, 1 ≤ x ≤ 2⁵³−1 | independent per stream. A write at `seq = 2⁵³−1` exhausts the stream, and the next write → `CLAIM_REQUIRED`. Client restart = new instance → claim → sequences restart at 1 |
| `reading` | `{phraseIndex: int ≥ 0, phraseSet}`, exactly these keys | `phraseIndex < mapLength` |
| `audio` | `{phraseIndex, phraseSet, seconds, bundle}`, exactly these keys | `seconds` finite, ≥ 0, ≤ the bundle's **qualified duration**; `bundle` ∈ the bundles allowed for the current phrase set |
| `kind` | `reading` \| `audio` \| `hybrid` | hybrid requires equal phrase indices; each stream obeys its own order |
| Booleans, floats where integers are required, NaN/∞, extra or missing keys | — | **INVALID** |

**Outcomes:**
- `APPLIED`, `DUPLICATE`, `STALE_SEQUENCE` (per stream);
- `PARTIAL:<stream>=…`;
- `CLAIM_REQUIRED`;
- `SESSION_SUPERSEDED:<candidate outcome>`;
- `PHRASE_SET_MISMATCH:<candidate outcome>`;
- `REJECTED` (forged future generation);
- `INVALID[:reason]`.

## C-2. Candidate identity and revision contract `candidate-contract/2`

| Rule | Detail |
|---|---|
| Slot | one per (device, stream); the legacy client has one `('legacy', 'reading')` slot |
| Logical order key | `(gen, ordinal, seq)`: online writes `ordinal = 0`; offline sessions `ordinal ≥ 1` (device-monotonic). **Never** arrival order or device time. Stated assumption: within one generation, an offline session follows that session's online writes |
| Replacement | only by a strictly greater key (`CANDIDATE_NOT_REPLACED_OLDER` otherwise); keys order events, never positions (backward movement is valid) |
| Clearing | only by an **applied** write of the **same stream** from the same device with a greater key; other streams' candidates are untouched |
| Identity | `candidateId` from a record-wide counter that is **never reset or reused**; `candidateRev` starts at 1 and increments on replacement |
| Resolve | `{stream, choice ∈ {adopt, dismiss}, candidateId, candidateRev, observedRev}`. An unknown or removed id → `CANDIDATE_GONE`, with no effect on any other candidate; a revision mismatch → `STALE_CANDIDATE`; a record mismatch → `STALE_VIEW`; an invalid choice → `INVALID` (**never** an implicit dismissal); adopting across phrase sets → `INCOMPATIBLE_REQUIRES_MAPPING` |
| Legacy | `legacyWrite` applies only while `legacyOnly`; afterwards the legacy slot is replaced by arrival (legacy writes carry no order; documented limitation) |

## C-3. Offline reconciliation contract `reconcile-contract/2`

**Request:** `{device, instance, offlineSession, ordinal ≥ 1, baseGen, base: {stream: rev}, final: {stream: position}}`
- Exactly these fields.
- The `base` streams must equal the `final` streams.
- Every value is validated **before** any state change.

| Condition | Result |
|---|---|
| `(device, offlineSession)` seen, same payload digest | `DUPLICATE` + stored result |
| seen, different payload | `REJECTED_PAYLOAD_MISMATCH` |
| malformed, forged user, `baseGen > gen`, unknown bundle, index or seconds out of range | `REJECTED`: nothing applied, nothing stored |
| phrase set ≠ current | the stream's candidate (`phrase_set_mismatch`) |
| `baseGen == gen` ∧ `owner == (device, instance)` ∧ stream `rev == base` | stream `APPLIED` |
| otherwise (ownership changed, revision moved) | the stream's candidate (`offline_conflict`); streams are independent |

## C-4. Bundle compatibility contract `compatibility-contract/2`

- **Identities:** asset version, map version, phrase set, qualified timeline (with a reviewed evidence id), bundle id.
- **Classes:**
  - K0: same timeline and phrases, different asset;
  - K1: same asset;
  - K2: different timeline;
  - K3: different phrase set.
- **Legacy clients** (no protocol-2 header) get one of:
  - **K0/K1:** an atomic switch is allowed;
  - **K2:** **withhold**: the legacy-compatible immutable bundle stays served to legacy requests (old asset retained), **or** **enforce**: legacy access to that book is refused, which is a PO policy;
  - **K3:** blocked.

  **No TTL-based drain is accepted.** Long-lived tabs keep their in-memory map across the media-error re-fetch path (`page.tsx:217-233`). The model shows the E-1A drain plan producing 2,371 incoherent pairings.
- **Protocol-2 clients:** bundle-addressed, immutable maps, and an audio URL bound to the bundle's asset.
- **Restore across bundles:** only `same` / `qualified_same_timeline` / `qualified_mapping`; otherwise `RECONCILIATION_REQUIRED`.
- **Retirement:** never by elapsed time. It requires all of:
  - no legacy-serving, protocol-2-bundle or stored-position reference;
  - a closed rollback window;
  - for assets ever served to legacy clients: a K0/K1 legacy replacement **or** enforced legacy access.

## C-5. Required database invariants (for E-1B-P0)

| # | Invariant |
|---|---|
| DB-1 | one position record per (userId, bookId); `gen ≥ 0`; `owner` is NULL iff `gen = 0` |
| DB-2 | `ownerSeqReading`, `ownerSeqAudio` ∈ [0, 2⁵³−1]; `revReading`, `revAudio` ≥ 0 and strictly increase on every applied change of their stream |
| DB-3 | `nextCandidateId` is monotonically non-decreasing and never reset; `candidateId` is unique per record and `< nextCandidateId`; at most one candidate per (device, stream) |
| DB-4 | `candidateRev ≥ 1`; candidate logical key `(gen, ordinal, seq)` is non-decreasing across replacements of the same candidate id |
| DB-5 | offline reconciliation `(userId, bookId, device, offlineSession)` unique, storing the payload digest and result |
| DB-6 | audio position: `seconds` finite, ≥ 0, ≤ the qualified duration of `bundle`; `phraseIndex ≥ 0` |
| DB-7 | every write is one transaction holding the record row lock (`SELECT … FOR UPDATE`); claim, write, reconcile and resolve are serialized per record |
| DB-8 | the legacy `phraseIndex` column remains the reading position (no data loss); all new columns are additive |
| DB-9 | bundles referenced by legacy serving, protocol-2 descriptors or stored positions cannot be marked retired (FK / check) |
