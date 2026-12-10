# E-1B-P0 · 2. M-1…M-6 assessment, proposed minimal schema, integer representation, migration sequence

**Specification only.**
- No migration file is written.
- No ORM entity is changed.
- Nothing is executed.

**Contract source:** E-1A-R1 `r1/contracts-v3.md` at `95e1c8d`. It is **not yet PA-accepted**, so this schema is **provisional and not frozen** (dependency register, README §5).

## 2.1 Revised M-1…M-6 assessment

| Item | E-1A proposal | Verdict | Minimal form |
|---|---|---|---|
| **M-1** reading progress | many columns on `reading_progress` | **ACCEPT, revised**: keep one row per (user, book); the record lock and the legacy `phraseIndex` stay where they are | add stream state, ownership and phrase-set binding columns (§2.2 T-1); `phraseIndex` stays **the reading position** (no duplication) |
| **M-2** position candidates | jsonb positions | **ACCEPT, revised**: typed columns instead of jsonb (DB CHECKs can validate them); slot per (device, stream); durable id | §2.2 T-2 |
| **M-3** offline reconciliations | result + 30-day retention | **ACCEPT**, plus `payloadDigest` (PA-E1A-02); bounded retention proposed (§6) | §2.2 T-3 |
| **M-4** playback bundles | bundles table | **ACCEPT, revised**: version-pinned asset (key + ETag), map version, phrase set, timeline, qualified duration, qualification evidence. **Plus `bundle_relations`**, because a content-derived id does not prove compatibility; restore relations (PA-E1A-07) need stored, evidence-bound relations | §2.2 T-4, T-5 |
| **M-5** `legacy_serving` table | separate table with phase times | **REJECT** as a table. Under R1 (no TTL phases) the legacy pair **is** the existing `books.audioStreamKey` + `sync_maps` row (the `withhold` default). Only the protocol-2 pointer and an `enforce` flag are new: two nullable/defaulted columns on `books` | §2.2 T-6 |
| **M-6** versioned maps | reference only | **ACCEPT** as an immutable `sync_map_versions` table in the database: transactional coherence with bundles and covered by database backups. `sync_maps` stays the legacy current map, unchanged | §2.2 T-7 |

**Rejected:** jsonb positions (unvalidated), duplicated reading position, a phase/TTL legacy table, a separate phrase-set table (a phrase-set id is a 64-hex digest; no extra entity is needed).

## 2.2 Proposed minimal schema

All additions are additive. Names follow existing quoting conventions.

**T-1 `reading_progress` (ALTER, additive)**

| Column | Type | Null | Default | Rule |
|---|---|---|---|---|
| `phraseIndex` (existing) | integer | NOT NULL | 0 | the reading position (legacy meaning preserved) |
| `readingPhraseSetId` | varchar(64) | NULL | — | NULL = legacy/unknown (never back-filled) |
| `readingRev` | integer | NOT NULL | 0 | ≥ 0; **trigger** increments it when `phraseIndex` changes and the statement did not change `readingRev` (protects rollback to old code) |
| `readingSeq` | integer | NOT NULL | 0 | 0…2³¹−1 |
| `readingLastOp` | varchar(64) | NULL | — | |
| `audioPhraseIndex` | integer | NULL | — | |
| `audioSeconds` | double precision | NULL | — | CHECK ≥ 0, ≠ 'NaN', < 'Infinity'; ≤ bundle qualified duration (service logic) |
| `audioBundleId` | uuid | NULL | — | FK → `playback_bundles(id)` ON DELETE RESTRICT |
| `audioPhraseSetId` | varchar(64) | NULL | — | |
| `audioRev`, `audioSeq` | integer | NOT NULL | 0 | as reading |
| `audioLastOp` | varchar(64) | NULL | — | |
| `gen` | integer | NOT NULL | 0 | ≥ 0 |
| `ownerDevice`, `ownerInstance` | varchar(64) | NULL | — | CHECK `(gen = 0) = (ownerDevice IS NULL)` and owner columns both null or both set |
| `legacyOnly` | boolean | NOT NULL | true | |
| `nextCandidateId` | integer | NOT NULL | 1 | ≥ 1; never decreases (trigger) |

CHECK: the audio columns `(audioPhraseIndex, audioSeconds, audioBundleId, audioPhraseSetId)` are all NULL or all NOT NULL.

**T-2 `position_candidates` (new)**

| Column | Type | Null | Rule |
|---|---|---|---|
| `userId`, `bookId` | uuid | NOT NULL | FK (`userId`, `bookId`) → `reading_progress("userId","bookId")` ON DELETE CASCADE |
| `device` | varchar(64) | NOT NULL | 'legacy' reserved |
| `stream` | varchar(8) | NOT NULL | CHECK IN ('reading', 'audio') |
| `candidateId` | integer | NOT NULL | from `reading_progress.nextCandidateId` |
| `candidateRev` | integer | NOT NULL | ≥ 1 |
| `keyGen`, `keyOrdinal` | integer | NOT NULL | ≥ 0 |
| `keySeq` | integer | NULL | NULL only for legacy |
| `source` | varchar(32) | NOT NULL | CHECK IN ('superseded_session', 'offline_conflict', 'phrase_set_mismatch', 'legacy_after_protocol2') |
| `phraseIndex` | integer | NOT NULL | ≥ 0 |
| `phraseSetId` | varchar(64) | NULL | NULL only for legacy |
| `seconds` | double precision | NULL | audio only (CHECK by stream) |
| `bundleId` | uuid | NULL | FK → bundles RESTRICT; audio only |
| `createdAt`, `updatedAt` | timestamptz | NOT NULL | |

**PK:** (`userId`, `bookId`, `device`, `stream`). **UNIQUE** (`userId`, `bookId`, `candidateId`).

**T-3 `position_reconciliations` (new)**

| Column | Type | Rule |
|---|---|---|
| `userId`, `bookId` | uuid | FK → `reading_progress` CASCADE |
| `device`, `offlineSession` | varchar(64) | |
| `payloadDigest` | char(64) | |
| `result` | jsonb | |
| `createdAt` | timestamptz | |

**PK:** (`userId`, `bookId`, `device`, `offlineSession`). **Index:** (`createdAt`), for bounded purging.

**T-4 `playback_bundles` (new; immutable rows except status)**

| Column | Type | Rule |
|---|---|---|
| `id` | uuid PK | |
| `bookId` | uuid | FK → `books` ON DELETE CASCADE |
| `assetKey` | varchar | NOT NULL |
| `assetEtag` | varchar(128) | NOT NULL (version pin) |
| `assetSha256` | char(64) | NULL |
| `mapVersionId` | uuid | FK → `sync_map_versions` RESTRICT |
| `phraseSetId` | varchar(64) | NOT NULL; must equal the map version's |
| `timelineId` | varchar(64) | NULL |
| `qualifiedDurationS` | double precision | NOT NULL, > 0 |
| `qualificationRef` | varchar | NULL |
| `qualificationSha256` | char(64) | NULL |
| `status` | varchar(8) | CHECK IN ('draft', 'active', 'retired') |
| `retiredAt` | timestamptz | NULL |
| `createdAt` | timestamptz | |

**UNIQUE** (`bookId`, `assetEtag`, `mapVersionId`). A trigger forbids changing anything except `status` and `retiredAt`.

**T-5 `bundle_relations` (new)**

| Column | Type | Rule |
|---|---|---|
| `fromBundleId`, `toBundleId` | uuid | FK RESTRICT |
| `relation` | varchar(24) | CHECK IN ('same_timeline', 'phrase_mapping') |
| `evidenceRef` | varchar | NOT NULL |
| `evidenceSha256` | char(64) | NOT NULL |
| `mapping` | jsonb | NULL; required for phrase_mapping |
| `reviewedBy` | varchar | NOT NULL |
| `reviewedAt` | timestamptz | NOT NULL |

**PK:** (`fromBundleId`, `toBundleId`).

**T-6 `books` (ALTER, additive)**

| Column | Type | Rule |
|---|---|---|
| `currentBundleId` | uuid NULL | FK → `playback_bundles` RESTRICT; the protocol-2 pointer |
| `legacyAccess` | varchar(8) NOT NULL DEFAULT 'serve' | CHECK IN ('serve', 'refuse'); 'refuse' = `enforce`, a PO policy |

**T-7 `sync_map_versions` (new; immutable)**

| Column | Type | Rule |
|---|---|---|
| `id` | uuid PK | |
| `bookId` | uuid | FK → `books` CASCADE |
| `mapSha256` | char(64) | NOT NULL |
| `phraseSetId` | varchar(64) | NOT NULL |
| `phrases` | jsonb | NOT NULL |
| `syncSource` | varchar | |
| `createdAt` | timestamptz | |

**UNIQUE** (`bookId`, `mapSha256`). A trigger forbids UPDATE.

**Deletion behaviour of new objects:**
- **Account deletion:** the `reading_progress` CASCADE removes candidates and reconciliations.
- **Book deletion:** CASCADE removes progress, candidates, reconciliations, bundles, map versions and relations. The RESTRICT FKs inside the cascade are satisfied because every referencing row is deleted in the same cascade (to be proven by test F-6).

## 2.3 Integer capacity and representation

| Layer | Limit |
|---|---|
| PostgreSQL `integer` | −2³¹ … 2³¹−1 = 2,147,483,647 |
| PostgreSQL `bigint` | 2⁶³−1, returned by `pg` as a **string** (no type parser configured) |
| JavaScript / JSON safe integer | 2⁵³−1 |

**Recommendation:** use `integer` for every sequence, generation, revision and candidate id.
- At one write per second, 2³¹−1 lasts more than 68 years of continuous writes per session.
- Sequences reset at every claim.
- Exhaustion → `CLAIM_REQUIRED` (sequences) or `GENERATION_EXHAUSTED` (generation).
- This avoids bigint string serialization entirely.

**Contract impact (DEP-1).** R1 `contracts-v3.md` states 0…2⁵³−1. This schema proposes **0…2³¹−1**. That is an explicit amendment request to the R1 contract, recorded and **not applied unilaterally**. Until PA decides, an alternative is `bigint` plus a `pg` int8 parser plus explicit string or number serialization tests.

`audioSeconds`: double precision (IEEE-754, same as JS numbers). Finite values only; NaN and ±∞ are rejected by CHECK and by API validation.

## 2.4 Proposed additive migration sequence (each step its own transaction)

| Step | Change | Expected locking (PostgreSQL 16) | Compatibility with the current app (8f2f294) |
|---|---|---|---|
| MS-1 | CREATE `sync_map_versions` (+ immutability trigger) | none on existing tables | unaffected |
| MS-2 | CREATE `playback_bundles`, `bundle_relations` (+ triggers) | brief SHARE ROW EXCLUSIVE on `books` for the FK | unaffected |
| MS-3 | ALTER `books` ADD `currentBundleId` (NULL), `legacyAccess` (constant default): metadata-only, no rewrite; FK `NOT VALID`, then `VALIDATE` | brief ACCESS EXCLUSIVE for ADD COLUMN; VALIDATE takes SHARE UPDATE EXCLUSIVE | TypeORM selects mapped columns only; inserts get defaults |
| MS-4 | ALTER `reading_progress` ADD columns (constant defaults, no rewrite); CHECKs `NOT VALID`, then `VALIDATE`; revision and candidate-counter triggers | brief ACCESS EXCLUSIVE | old code reads/writes `phraseIndex` only; the trigger keeps `readingRev` correct |
| MS-5 | CREATE `position_candidates`, `position_reconciliations` with FKs | brief SHARE ROW EXCLUSIVE on `reading_progress` | unaffected |

**Settings per step:** `lock_timeout = '5s'`, `statement_timeout` bounded; retry on lock timeout.

**Deployment prerequisites:**
- snapshot and backup verification (§6);
- migration preflight: counts, constraint dry-run on a restored copy;
- no protocol-2 client or API code active until the migration is verified;
- the API deploy that uses the new columns comes **after** the migration.
