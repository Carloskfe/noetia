# NEM-027: shared persistence contracts, version 5

**Single definition.** E-1A and E-1B both consume this file and `harness/position_model_v5.py` by exact commit. Anything
not mentioned is unchanged from `../r2/contracts-v4.md`, which stays as a historical record.
**Status:** for PA review. Structural, in-memory evidence only.

| Contract | Version | Owner |
|---|---|---|
| Position write | `position-contract/5` | here |
| Candidate | `candidate-contract/4` | here |
| Offline reconciliation and replay | `reconcile-contract/4` (absorbs the E-1B-P1 proposal `reconcile-replay/1`) | here |
| Integer | `integer-contract/2` | here |
| Phrase-set identity | `phrase-set-identity/1` | here |
| Bundle compatibility | `bundle-relation/1`, unchanged (`../r2/specs/bundle-relation.md`); K2 and K3 blocked | R2 |
| Immutable audio retrieval | `immutable-asset/2` | E-1B `p2/07-immutable-retrieval.md` |
| Database invariants | — | E-1B `p2/08-schema-p2.md` |

## 1. Processing order (PA-E1B-07)

Every protocol-2 request goes through these stages. A refusal at stage 1, 2 or 3 changes nothing.

| # | Stage | Refusal |
|---|---|---|
| 1 | Authentication, then user and book authorization | `UNAUTHENTICATED`, `FORBIDDEN`: the answer does not depend on the payload |
| 2 | Shape: exact fields, no extras, object types | `INVALID` + the field name |
| 3 | **Every** submitted identifier, integer, revision, generation and position, in **every** stream, including checks against known bundles, durations and phrase counts | `INVALID` + the field name |
| 4 | Digest of the parsed request | — |
| 5 | Replay decision | `REJECTED_PAYLOAD_MISMATCH`, `DUPLICATE`, `NOT_NEWER` |
| 6 | Per-stream application or conflict resolution | per stream |
| 7 | State and bookkeeping row, in one transaction | — |

- A submitted identifier is never used as a key or a lookup before it has been parsed.
- Nothing is removed from a request before the whole request is valid.
- A `SESSION_SUPERSEDED` write is validated too. v4 stored such positions unvalidated, including unknown bundles.

**Identifiers** match `[A-Za-z0-9_-]{1,64}`. The device id `legacy` is reserved for the server; v4 let a client use it and
overwrite the legacy candidate.

## 2. Integers (`integer-contract/2`; E1B-D-4)

- A JSON number whose value is an integer in 0…2,147,483,647, at least 1 for sequences, ordinals, candidate ids and
  candidate revisions. `1` and `1.0` are the same number; no raw JSON parser is needed.
- Refused: fractions, strings, booleans, null, non-finite, out of range. Nothing is coerced or truncated.
- Normalization happens before the digest, so `1` and `1.0` give one digest.

**Exhaustion** (D-P1-5, decided): fail closed. No wrap, no reuse, no record epoch, no automatic reset. The v4 table X-2
applies; the re-baseline proposal X-3 is **withdrawn**.

*Operational handling of an exhausted record:* the stored position stays readable and the client keeps its unsent one.
Raise an alert. Do not edit counters by hand and do not delete the row: both would let old tokens match again. Any repair
needs its own reviewed procedure. Reaching the limit takes about 2.1 × 10⁹ events on one book for one user.

## 3. Phrase-set identity (`phrase-set-identity/1`)

Three definitions existed: mission B hashed `[index, type, text]`; C/D-5 hashed all non-timing fields **in stored key
order**, which `jsonb` rewrites; E-1A said only "without timing fields". They could give one book two identities.

**Definition.** Lower-case hex SHA-256 of the UTF-8 compact JSON (`JSON.stringify`) of `[[index, type, text], …]`.
- An absent `type` is `"text"`. Timing, `exception` and all other fields are excluded.
- `text` is hashed as stored, without Unicode normalization.
- `index` must equal the array position. Otherwise, or for an empty list, there is **no** identity.

It needs no audio. Verified equal in Python and Node on control, separator, combining and non-BMP characters. The values in
C/D-5 evidence use the older formula and are **not** comparable.

| Kind of reference | Meaning | Can be applied or adopted? |
|---|---|---|
| `qualified` | a known set, and the book's current one | yes |
| `known_other` (incompatible) | a known set of this book, not current | no, unless it becomes current again |
| `unverified` (E1B-D-3) | a well-formed digest the server does not know | **never**, not even if that set is published later |
| `missing` | no set: legacy values, and audio without a phrase | legacy: never bound automatically |

An unverified reference is stored exactly as submitted, without a foreign key and without creating a phrase-set row.

## 4. Positions (`position-contract/5`)

| Change | Rule |
|---|---|
| Reading authority (E1B-D-5) | the book's **current phrase set**. Audio is not required |
| No current phrase set | a first claim answers `NO_PHRASE_SET` and the record stays a legacy record, so ordinary progress keeps working |
| Phrase set lost later | a protected record stays protected; writes answer `NO_PHRASE_SET` and are kept as candidates |
| Audio phrase set | if known, it must be the **bundle's** phrase set |
| Retired bundle | never applied; kept as a candidate (`BUNDLE_RETIRED`). Offline listening may finish after a retirement |
| Incompatible stream in a hybrid write | only that stream becomes a candidate |
| Legacy value | stored with **no** phrase set. v4 bound it to the current set, which is the automatic binding rejected as P0-opt |

Audio-only progress is unchanged: phrase fields both null or both set, and it never moves reading (PD-5).

## 5. Candidates (`candidate-contract/4`)

- One per (device, stream), kept until the user resolves it. **No expiry.** Replaced only by a newer key.
- Each stores its kind of identity (section 3) at creation; it is never upgraded.
- `adopt` of an `unverified`, `missing` (legacy) or non-current one answers `INCOMPATIBLE_REQUIRES_MAPPING` and keeps it.
- A legacy candidate can be dismissed, or opened for viewing. Reading on from there creates a normal position.

## 6. Offline reconciliation (`reconcile-contract/4`; E1B-D-2)

**Request:** exactly `device, instance, base_gen, ordinal, base, final`.

**Session identity is the key `(device, base_gen, ordinal)`.** The separate `offline_session` id is removed. With it, an old
id could be reused under a newer key once its row was purged. Now that cannot be expressed.

**Watermark.** For each device and stream, the greatest key **settled**: applied, kept as a candidate, or superseded. It
proves **order**, not that a purged request had the same content.

| Situation | Answer |
|---|---|
| Processed, row retained, same content | `DUPLICATE` with the stored result |
| Processed, row retained, other content | `REJECTED_PAYLOAD_MISMATCH` |
| Processed, row purged (any content) | `NOT_NEWER`: "this or something newer was already processed" |
| New session | applied, or kept as a candidate |
| Older session, stream not yet seen at that key or later | processed normally |
| Older session, same stream | `NOT_NEWER`: the same device's later position is already kept |
| Partly old hybrid | old streams `NOT_NEWER`, the others processed |
| Stream refused by an exhausted counter | not settled; a retry is evaluated again |
| Unknown device | a new scope; nothing can be applied, because it owns nothing |
| Malformed device | `INVALID` |

Every answer after stage 3 returns the device's watermarks.

**Retention (PO-R1).** 30 days by server time, for these rows only. A row holding a watermark is never purged. Adopted on
condition that this contract is accepted and later qualified on PostgreSQL. Candidates are never purged.

## 7. Client queue

A watermark is safe only if a client's keys never go backwards. A **restored backup** breaks that: the counter is behind, so
*new* positions look old and would be discarded silently. P1 did not cover this.

| Rule | Why |
|---|---|
| CQ-1 The device id, issued keys and queue are one durable record | they cannot be restored separately |
| CQ-2 The key is stored before anything is sent | a crash cannot reuse a key |
| CQ-3 Retry the identical request with the same key | gives `DUPLICATE` |
| CQ-4 If a returned watermark is above the highest key this installation issued **for that stream**, or a payload mismatch is answered, another installation shares the identity: take a **new device id** and resubmit what is queued | nothing is lost, and the new id owns nothing, so nothing is applied silently |
| CQ-5 On `NOT_NEWER` without CQ-4, drop that stream | its own newer position is already kept |
| CQ-6 `INVALID` goes to a visible quarantine | never dropped silently |
| CQ-7 `INVALID` on `base` or `base_gen` means the server is behind (restored from a backup): refresh, take a new id, resubmit | honest progress survives a server restore |
| CQ-8 The instance id is never stored | two restored copies cannot both be the owner |

**Evidence:** 400 random histories with loss, duplication, reordering, purges, user decisions and up to three live copies
from backups. No installation's latest position was lost, and no device had one position stored twice.

## 8. Limits stated openly

| ID | Limit |
|---|---|
| L-1 | After a purge, a key may carry a stream it never carried before, even with other content. Nothing settled is reopened |
| L-2 | After CQ-4, an entry whose first answer was lost may come back as one more candidate under the new id. The user sees an extra choice; nothing is overwritten |
| L-3 | Two copies of one backup share a candidate slot until the first conflict reveals them |
| L-4 | A caller can damage only its own devices' ordering, within its own account |
| L-5 | The rules in section 7 are not implemented by any client today |
