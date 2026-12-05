# E-1B-P0 · 1. Verified current-schema inventory

**Source:**
- the repository at branch base `4e048ac`; application code = `main` `8f2f294`;
- migrations: `services/api/src/migrations/` (68 files, last `1748300000067`).

**Not inferred:** production database contents. **No database connection was made** (repository declarations only).

## 1.1 Tables relevant to positions, maps and phrase references

| Table | Definition (migration) | Columns of interest | Keys / constraints | Referential actions |
|---|---|---|---|---|
| `reading_progress` | `1714000000005-CreateSyncMapsAndProgress.ts` | `id uuid PK default gen_random_uuid()`, `userId uuid NOT NULL`, `bookId uuid NOT NULL`, `phraseIndex integer NOT NULL DEFAULT 0`, `updatedAt timestamptz NOT NULL DEFAULT now()` | `uq_reading_progress_user_book UNIQUE(userId, bookId)` (also the only index) | `userId → users ON DELETE CASCADE`; `bookId → books ON DELETE CASCADE` |
| `sync_maps` | same migration; `1714000000033-AddSyncSource` (`syncSource varchar NOT NULL DEFAULT 'auto'`); `1748200000056-AddSyncCoverage` (`syncCoverage float`, `syncExceptions integer`, `syncAvgConfidence float`, nullable) | `id uuid PK`, `bookId uuid NOT NULL`, `phrases jsonb NOT NULL DEFAULT '[]'`, `createdAt`, `updatedAt` | `uq_sync_maps_book UNIQUE(bookId)`: **one map per book, overwritten in place** (`sync-map.service.ts:18-34`); `1748300000062` rewrote timings in place (seconds) | `bookId → books ON DELETE CASCADE` |
| `books` (audio references) | `1714000000004-CreateBooksTable.ts`; `1714000000013-AddAudioStreamKey.ts` | `audioFileKey varchar null`, `audioStreamKey varchar null`, `textFileKey varchar null` (MinIO object keys or `http…` URLs; presigned at read time `books.controller.ts:97-115`) | no audio version or ETag stored | — |
| `fragments` (highlights + notes) | `1714000000006-CreateFragments.ts`; `…011` (nullable then NOT NULL again); `1748300000058` (themes) | `startPhraseIndex integer NOT NULL`, `endPhraseIndex integer NOT NULL`, `text text NOT NULL`, `note text` | `idx_fragments_user_book (userId, bookId)` | user CASCADE; book CASCADE |
| `club_discussions` | `1714000000050` | `phraseIndex int NOT NULL` | `idx_club_discussions_phrase (clubId, bookId, phraseIndex)` | club, book, user CASCADE |
| `club_sessions` | `1714000000052` | `startPhraseIndex`, `endPhraseIndex` | `CHK_club_sessions_phrase_range (end > start)` | club, book, host CASCADE |
| `shares` | `1748300000065` | `bookId uuid NOT NULL`, `fragmentId uuid null`, quote text | `IDX_shares_bookId` | **no foreign keys**: shares survive book or fragment deletion |

**Phrase references are stored only as integer indices into the current map.** No table stores a phrase-set identity, so a map whose phrase list changed would silently reinterpret indices in `reading_progress`, `fragments`, `club_discussions` and `club_sessions`.

## 1.2 Database capabilities and usage

| Fact | Evidence |
|---|---|
| PostgreSQL 16 (dev/prod compose); TypeORM `^0.3.20`, `pg ^8.11.5`; `synchronize: false` (migrations only) | `CLAUDE.md` tech stack; `services/api/package.json:52,59`; `app.module.ts:40-47`, `data-source.ts` |
| **No application transactions or row locks today** (no `.transaction(`, `startTransaction`, `FOR UPDATE` or `pessimistic` lock outside migrations) | `grep` over `services/api/src` |
| Progress write = read-then-save, last writer wins | `reading-progress.service.ts:16-24`, `books.controller.ts:274-284` |
| No `bigint` column and no `pg` type parser: by default `pg` returns `int8` as a **string** | `grep` (`setTypeParser`, `bigint`): none |
| Default isolation: PostgreSQL READ COMMITTED (no override) | `app.module.ts` |

## 1.3 Offline and client paths

| Path | Behaviour |
|---|---|
| Mobile offline progress | `offline/progress-storage.ts`: one latest copy per book plus an "unsynced" id list; replay `offline/sync.ts:56-69` posts `{bookId, chapterIndex, phraseIndex, updatedAt}`; **the server reads only `phraseIndex`** |
| Mobile downloaded books | map phrases stored indefinitely (`book-download.ts`, `book-storage.ts`); no audio offline |
| Web | writes progress from audio (activePhraseIndex), scroll and paged mode to the same field (E1A-0 F-7) |

## 1.4 Deletion behaviour

| Operation | Behaviour |
|---|---|
| Account deletion | `users.service.ts:54-76`: separate `DELETE` statements (`user_books`, `token_ledger`, `user_cause_preferences`, `courtesy_token_quotas`, `subscriptions`, `waitlist_entries`), then `DELETE users`, whose CASCADE covers `reading_progress`, `fragments`, club rows. **Not wrapped in one transaction** (a partial failure leaves some rows deleted) |
| Book deletion | `books.service.ts:79-82` `repo.remove(book)`; CASCADE removes `sync_maps`, `reading_progress`, `fragments`, club rows; **`shares` rows remain (no FK)**; storage objects are not deleted by this path |

## 1.5 Measured local data sizes (local dev exports; NOT production)

Sync-map JSON per book (`work/d-phrases`, exported from the local dev database in C/D-2):

| Book | Phrases | Size |
|---|---|---|
| Filipenses | 223 | 32.5 KB |
| Santiago | 236 | 34.8 KB |
| Marianela | 3,473 | 645 KB |
| Salmos | 5,769 | 899 KB |
| Crimen y Castigo | 7,834 | 1.74 MB |

That is about 150–225 bytes per phrase.
