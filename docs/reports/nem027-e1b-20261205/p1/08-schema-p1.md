# E-1B-P1 · 8. Revised minimal additive schema (specification only; NOT frozen)

**Status:** a provisional specification.
- **Not frozen.** The consumed contracts, E-1A-R2 at `38191ec`, await PA review, and the dependency items in `13-e1a-r2-dependencies.md` are open.
- No migration file, ORM change or database connection exists.

This document supersedes `../02-schema-proposal.md` §2.2–2.4 where they differ. That file stays unchanged as a historical record.

**Executable coherence model:** `harness/schema_model.py`, with 53 vectors in `harness/integrity_vectors.json`. In-memory only.

## 8.1 Changes from E-1B-P0

| # | Change | Why |
|---|---|---|
| C-1 | Audio CHECK split: (seconds, bundle) both-or-none; (phraseIndex, phraseSetId) both-or-none; a phrase requires seconds | PA-E1B-02, R2 D-P1-1 |
| C-2 | Candidate `phraseIndex` nullable for audio; new `unverifiedPhraseSetDigest` | PA-E1B-02, R2 D-P1-2; phrase sets unknown to the server are preserved, not lost |
| C-3 | **Composite** foreign keys carrying `bookId` (and `phraseSetId` where it binds) everywhere; new `book_phrase_sets` | PA-E1B-06 |
| C-4 | `books.currentMapVersionId`, `books.legacyBundleId`, `books.legacyAccessAuthRef` | PA-E1B-06 (pointer coherence, legacy-serving references), PD-6 |
| C-5 | P0's revision trigger **replaced** by `tg_rp_protect` (divert legacy overwrites of protocol-2 records into the legacy candidate) | PA-E1B-01 |
| C-6 | `assetSha256` NOT NULL and a **content-addressed key** CHECK; the ETag is informational only | PA-E1B-04 |
| C-7 | New book-scoped tables use **RESTRICT**; book deletion is an explicit transactional procedure | PA-E1B-05 |
| C-8 | `bundle_relations` carries the R2 `bundle-relation/1` fields and `relationSha256` | R2 D-P1-3 |
| C-9 | Per-stream `lastOpDigest` | R2 D-P1-4 |
| C-10 | `position_reconciliations` carries `baseGen`, `ordinal`, `hasReading`, `hasAudio` (replay watermark tombstones) | PA-E1B-03 (proposal pending E-1A coordination) |
| C-11 | Every counter is `integer` with CHECK 0…2,147,483,647 (lower bound 1 where applicable) | DEP-1 |

## 8.2 Tables

**T-8 `book_phrase_sets` (new)**
- Columns: `bookId uuid NOT NULL`, `phraseSetId varchar(64) NOT NULL`, `createdAt`.
- PK (`bookId`, `phraseSetId`).
- FK `bookId` → `books` RESTRICT.

**T-7 `sync_map_versions` (new; immutable)**

| Element | Definition |
|---|---|
| Columns | `id uuid PK`, `bookId`, `mapSha256 char(64)`, `phraseSetId varchar(64)`, `phraseCount integer` (CHECK ≥ 0), `phrases jsonb`, `syncSource`, `createdAt` |
| Unique | (`bookId`, `mapSha256`); (`bookId`, `id`); (`bookId`, `id`, `phraseSetId`) |
| Foreign keys | (`bookId`, `phraseSetId`) → `book_phrase_sets` RESTRICT; `bookId` → `books` RESTRICT |
| Trigger | forbids UPDATE |

**T-4 `playback_bundles` (new; immutable except `status`, `retiredAt`)**

| Element | Definition |
|---|---|
| Columns | `id uuid PK`, `bookId`, `assetKey varchar NOT NULL`, `assetSha256 char(64) NOT NULL`, `assetEtag varchar(128) NULL` (informational), `mapVersionId uuid NOT NULL`, `phraseSetId varchar(64) NOT NULL`, `timelineId varchar(64) NULL`, `qualifiedDurationS double precision NOT NULL` (CHECK finite > 0), `qualificationRef`, `qualificationSha256`, `status` ∈ {draft, active, retired}, `retiredAt` (non-null iff retired), `createdAt` |
| Checks | `ck_pb_content_addressed_key`: `position(assetSha256 in assetKey) > 0` |
| Unique | (`bookId`, `id`); (`bookId`, `id`, `phraseSetId`); (`bookId`, `assetSha256`, `mapVersionId`) |
| Foreign keys | (`bookId`, `mapVersionId`, `phraseSetId`) → `sync_map_versions`(`bookId`, `id`, `phraseSetId`) RESTRICT; this binds book, map **and** phrase set |
| Triggers | `tg_pb_immutable`; `tg_pb_retire_referenced` (status → retired refused while referenced by a current or legacy pointer, a progress row, a candidate or a relation) |

**T-5 `bundle_relations` (new; immutable)**

| Element | Definition |
|---|---|
| Columns | `bookId`, `fromBundleId`, `toBundleId`, `kind` ∈ {same_timeline, phrase_mapping}, `implId`, `implVersion`, `sourceSha256 char(64)`, `params jsonb`, `paramsSha256`, `mapping jsonb NULL` (required iff phrase_mapping), `mappingSha256`, `scope jsonb`, `evidenceRef`, `evidenceSha256`, `relationSha256 char(64) UNIQUE`, `reviewedBy`, `reviewedAt` |
| Keys | PK (`bookId`, `fromBundleId`, `toBundleId`); CHECK from ≠ to |
| Foreign keys | (`bookId`, `fromBundleId`) and (`bookId`, `toBundleId`) → `playback_bundles`(`bookId`, `id`) RESTRICT. **Cross-book relations are impossible.** |
| Trigger | `tg_br_same_timeline`: both bundles have the same non-null `timelineId` and the same `phraseSetId` |

**Service rule:** `relationSha256` must equal the digest recomputed per `bundle-relation/1`. Approval = membership in the reviewed-relation list.

**T-6 `books` (ALTER, additive)**

| Element | Definition |
|---|---|
| Columns | `currentBundleId uuid NULL`, `currentMapVersionId uuid NULL`, `legacyBundleId uuid NULL`, `legacyAccess varchar(8) NOT NULL DEFAULT 'serve'` (∈ {serve, refuse}), `legacyAccessAuthRef varchar NULL` |
| Check | `ck_books_refuse_requires_po_authorization`: `legacyAccess = 'refuse'` ⇒ `legacyAccessAuthRef` not null (PD-6) |
| Foreign keys | (`id`, `currentBundleId`) → `playback_bundles`(`bookId`, `id`); (`id`, `currentMapVersionId`) → `sync_map_versions`(`bookId`, `id`); (`id`, `legacyBundleId`) → `playback_bundles`(`bookId`, `id`). All are MATCH SIMPLE, so NULL means unset. |
| Trigger | `tg_books_current_pointer`: a non-null `currentBundleId` ⇒ that bundle is `active` and its `mapVersionId = currentMapVersionId` |

**Phrase-set authority** for protocol-2 reading writes is `currentMapVersionId` → its `phraseSetId`.

**T-1 `reading_progress` (ALTER, additive)**

`phraseIndex` (existing) is the reading position.

| Column | Type | Null | Default | Rule |
|---|---|---|---|---|
| `readingPhraseSetId` | varchar(64) | NULL | — | NULL = legacy/unknown. FK (`bookId`, `readingPhraseSetId`) → `book_phrase_sets` |
| `readingRev`, `readingSeq` | integer | NOT NULL | 0 | 0…INT_MAX |
| `readingLastOp` / `readingLastOpDigest` | varchar(64) / char(64) | NULL | — | payload-bound idempotency |
| `audioSeconds` | double precision | NULL | — | finite, ≥ 0, ≤ the bundle's qualified duration (service) |
| `audioBundleId` | uuid | NULL | — | FK (`bookId`, `audioBundleId`) → `playback_bundles`(`bookId`, `id`) |
| `audioPhraseIndex` | integer | NULL | — | 0…INT_MAX |
| `audioPhraseSetId` | varchar(64) | NULL | — | FK (`bookId`, `audioBundleId`, `audioPhraseSetId`) → `playback_bundles`(`bookId`, `id`, `phraseSetId`): the phrase set **must be the bundle's** |
| `audioRev`, `audioSeq` | integer | NOT NULL | 0 | 0…INT_MAX |
| `audioLastOp` / `audioLastOpDigest` | varchar(64) / char(64) | NULL | — | |
| `gen` | integer | NOT NULL | 0 | 0…INT_MAX; never decreases |
| `ownerDevice`, `ownerInstance` | varchar(64) | NULL | — | `(gen = 0) = (ownerDevice IS NULL)`; both set or both null |
| `legacyOnly` | boolean | NOT NULL | true | |
| `nextCandidateId` | integer | NOT NULL | 1 | 1…INT_MAX; never decreases |

CHECKs:
- `ck_rp_audio_asset_pair`;
- `ck_rp_audio_phrase_pair`;
- `ck_rp_audio_phrase_requires_seconds`;
- `ck_rp_audio_seconds_finite`;
- the integer ranges.

Trigger: `tg_rp_protect`, see `04-rollback-safe-writes.md`. Existing FKs (user, book CASCADE) are unchanged.

**T-2 `position_candidates` (new)**

| Element | Definition |
|---|---|
| Columns | `userId`, `bookId`, `device varchar(64)`, `stream` ∈ {reading, audio}, `candidateId integer` (1…INT_MAX−1), `candidateRev integer` (1…INT_MAX), `keyGen`, `keyOrdinal`, `keySeq` integer NULL (all NULL only for legacy), `source` ∈ {superseded_session, offline_conflict, phrase_set_mismatch, legacy_after_protocol2}, `phraseIndex integer NULL`, `phraseSetId varchar(64) NULL`, `unverifiedPhraseSetDigest varchar(64) NULL`, `seconds double precision NULL`, `bundleId uuid NULL`, `createdAt`, `updatedAt` |
| Keys | PK (`userId`, `bookId`, `device`, `stream`); UNIQUE (`userId`, `bookId`, `candidateId`) |
| Foreign keys | (`userId`, `bookId`) → `reading_progress` CASCADE; (`bookId`, `bundleId`) → bundles(`bookId`, `id`); (`bookId`, `bundleId`, `phraseSetId`) → bundles(`bookId`, `id`, `phraseSetId`); (`bookId`, `phraseSetId`) → `book_phrase_sets`. All RESTRICT. |

CHECKs (`ck_pc_*`):
- **audio** ⇔ seconds and bundle are set;
- a phrase-less candidate must be audio, with both phrase-set columns null;
- a candidate with a phrase has exactly one of `phraseSetId` / `unverifiedPhraseSetDigest`, except legacy, where both are null;
- legacy ⇒ device `'legacy'`, stream reading, keys null;
- integer ranges.

**No time-based deletion** (PD-3).

**T-3 `position_reconciliations` (new)**

| Element | Definition |
|---|---|
| Columns | `userId`, `bookId`, `device`, `offlineSession` (varchar 64), `baseGen integer`, `ordinal integer` (≥ 1), `hasReading boolean`, `hasAudio boolean`, `payloadDigest char(64)`, `result jsonb`, `createdAt` |
| Keys | PK (`userId`, `bookId`, `device`, `offlineSession`) |
| Index | (`userId`, `bookId`, `device`, `baseGen` DESC, `ordinal` DESC) |
| Foreign key | → `reading_progress` CASCADE |
| Purge | must keep the max-key row per (record, device, stream); see `06` |

## 8.3 Integer agreement across SQL / TypeScript / JSON (DEP-1; consumes R2 X-1/X-2)

| Layer | Rule |
|---|---|
| SQL | `integer` + CHECK `BETWEEN 0 AND 2147483647` (≥ 1 where specified). PostgreSQL raises SQLSTATE 22003 on an integer overflow (`x + 1` at INT_MAX), so there is a native no-wrap backstop. Services still return the explicit R2 exhaustion outcomes **before** reaching it. |
| Driver | `pg` returns `int4` as a JS `number`, so no type parser is needed. **No counter uses `bigint`**, avoiding string serialization (P0 E1B-F6). |
| TypeScript | `typeof x === 'number' && Number.isInteger(x) && lo <= x && x <= 2147483647`. DTO classes with `@IsInt() @Min() @Max()`. No `@Type(() => Number)`, no `enableImplicitConversion`, so numeric strings are rejected. |
| JSON | an integer number token. **Conflict:** JSON/JS cannot distinguish `1.0` from `1`, but R2 X-1 says "floats (including `1.0`) → INVALID". Recorded as **E1B-D-4** (STOP; not redefined here). |
| Comparisons | logical keys use SQL row comparison `(keyGen, keyOrdinal, keySeq) > ($1, $2, $3)`, and revisions per-stream equality. No sums. Legacy keys are NULL and replaced by arrival; they are never compared, because a row comparison with NULL is unknown. |
| Exhaustion | exactly R2 `contracts-v4.md` X-2. In the trigger: `tg_rp_candidate_id_exhausted`, `tg_rp_candidate_rev_exhausted`, `tg_rp_reading_rev_exhausted`; nothing changes on failure. |

**Existing-code finding E1B-P1-F1.** `POST /books/:id/progress` declares `@Body() body: { phraseIndex: number }`, a plain type, not a DTO class. The global `ValidationPipe` therefore validates nothing. Strings, floats, negatives and values beyond int4 reach PostgreSQL: they are cast, or fail with a 500.

This is existing behaviour, not changed here. With P1, out-of-range values are additionally refused by CHECK (vector R-11).

## 8.4 Migration sequence (each step its own transaction; `lock_timeout` 5 s; retried)

| Step | Change | Note |
|---|---|---|
| MS-1 | CREATE `book_phrase_sets`, `sync_map_versions` (+ immutability trigger) | no lock on existing tables beyond FK SHARE ROW EXCLUSIVE on `books` |
| MS-2 | CREATE `playback_bundles`, `bundle_relations` (+ triggers) | as above |
| MS-3 | ALTER `books` ADD columns (NULL / constant default; metadata-only); composite FKs `NOT VALID` → `VALIDATE`; pointer trigger | brief ACCESS EXCLUSIVE |
| MS-4 | ALTER `reading_progress` ADD columns; CHECKs `NOT VALID` → `VALIDATE`; composite FKs; **`tg_rp_protect` in the same step** | the trigger must exist before **any** protocol-2 code can write |
| MS-5 | CREATE `position_candidates`, `position_reconciliations` | FK SHARE ROW EXCLUSIVE on `reading_progress` |

**Deployed migrations `1714…` – `1748300000067` stay unchanged.** All additions are additive. There is no backfill:
- every existing `reading_progress` row keeps `phraseIndex`, `readingPhraseSetId = NULL`, `legacyOnly = true`;
- no audio position is invented;
- `fragments`, `club_discussions` and `club_sessions` are untouched (E1B-F5 carries over: binding them to map versions is a later, separate mission).

No phrase-set change may be published for a book while those unbound indices would be reinterpreted. A K2/K3 publication stays **blocked**.
