# E-1B-P2 · 8. Proposed schema and dependency inventory (NOT frozen)

`../p1/08-schema-p1.md` with the changes below. Executable form: `harness/schema_model_p2.py`. All 53 P1 vectors keep their
expected result on it. No migration, entity or database exists for any of this.

## 1. Changes from P1

| # | Table | Change | Why |
|---|---|---|---|
| S-1 | `position_reconciliations` | `offlineSession` removed. PK (`userId`, `bookId`, `device`, `baseGen`, `ordinal`); the separate key index is no longer needed. `hasReading`/`hasAudio` mean **settled** | P2-F3, P2-F5 |
| S-2 | `book_phrase_sets` | `phraseCount integer NOT NULL` (≥ 1), moved from `sync_map_versions`; rows immutable (`tg_bps_immutable`) | P2-F10 |
| S-3 | `books` | `currentPhraseSetId varchar(64) NULL`, FK (`id`, `currentPhraseSetId`) → `book_phrase_sets`. The map pointer FK now also carries it: (`id`, `currentMapVersionId`, `currentPhraseSetId`) → `sync_map_versions`(`bookId`, `id`, `phraseSetId`). CHECK: a map needs a phrase set | P2-F10 |
| S-4 | `sync_maps` (existing) | `tg_sm_phrases`, AFTER INSERT, UPDATE OF `phrases`, DELETE: if the book has no `currentMapVersionId`, clear `currentPhraseSetId` | P2-F11 |
| S-5 | `playback_bundles` | `assetBucket varchar NOT NULL`, `assetVersionId varchar(128) NOT NULL`, CHECK not empty and not `'null'`; both immutable | PA-E1B-08 |
| S-6 | `position_candidates` | CHECK: device `legacy` **if and only if** the source is legacy. `source` values: `superseded_session`, `offline_conflict`, `incompatible`, `legacy_after_protocol2` | P2-F7, P2-F8 |
| S-7 | `reading_progress` | `tg_rp_protect` with three more guards ([`04`](04-rollback-protection.md)) | P2-F9 |

Still additive. No backfill: an existing `phraseIndex` is never bound to a phrase set. `sync_map_versions` keeps its
`phrases`; text-only books store nothing extra.

**`currentPhraseSetId` is set by a server step** that computes `phrase-set-identity/1` from the stored phrases under the
`books` lock. It is not computed in the database.

## 2. Required invariants

| ID | Invariant | Enforced by |
|---|---|---|
| I-1 | A protected reading position changes only together with `readingRev + 1` | `tg_rp_protect` |
| I-2 | A protected record is never demoted | `tg_rp_protect` |
| I-3 | Counters stay in 0…2,147,483,647, never decrease or wrap | CHECK, trigger, service |
| I-4 | Every reference stays inside its book, and its phrase set matches | composite FKs |
| I-5 | A phrase is absent, verified by FK, or explicitly unverified | CHECKs |
| I-6 | Candidates are removed only by resolution, by the same device moving on, or by account or book deletion | service; no TTL anywhere |
| I-7 | A row holding a watermark is never purged | purge statement, under the record lock |
| I-8 | A bundle's object, version, digest, map and phrase set never change | `tg_pb_immutable` |
| I-9 | An active bundle names a real object version | CHECK, plus the publisher |
| I-10 | State and its reconciliation row commit together | one transaction |

## 3. Review of references and transactions

| Topic | Result |
|---|---|
| Book, map, phrase-set consistency | Stronger than P1: the two pointers cannot disagree (S-3) |
| Active and legacy pointers; directed relations; retirement | Unchanged from P1; vectors pass |
| Account deletion | Unchanged: one transaction, no `books` lock |
| Book deletion | Step 1 now also clears `currentPhraseSetId`. Stored audio is not deleted |
| Purge | Safe even if it selects rows before a concurrent write: watermarks only rise, so a row selected as deletable stays deletable (r3 Q18) |
| Lock order | P1 order, plus `sync_maps` **after** `books`. Old ingestion code updates `sync_maps` first and the trigger then updates `books`: the reverse order, so a deadlock with `delete_book` is possible. Retry on 40P01 (PG-21) |

**Performance risk to measure.** Progress writes take `books … FOR SHARE`. On a popular book many sessions lock the same row,
and PostgreSQL writes that lock to the row. E-1B-I1 must measure it (PG-31) before the lock mode is final.

## 4. Dependencies consumed

| Contract | Commit | State |
|---|---|---|
| Shared contracts v5 and model (`…/r3/`) | `03916a68e912d1680a718564273a1b785cb88b92` (PR #99) | pending PA review |
| `bundle-relation/1` (`…/r2/specs/`) | `38191ec6511ecc9e7fbb959b7b8bce4ccb0b89df` | approved with follow-up |
| P1 specifications and vectors | `532187adb4fc07a0d4f0f1c23a26ecc3e7848e88` | preparation accepted |
| Application code read | `8f2f294378a8cdc7472f2849ce533981605fcb01` | — |

The state of every open dependency is in the shared register, `…/r3/dependency-register-v2.md`. It is not repeated here.
