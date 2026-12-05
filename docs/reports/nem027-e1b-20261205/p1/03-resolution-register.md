# E-1B-P1 · 3. Resolution register (PA-E1B-01 … PA-E1B-06)

"Resolved" means specified, and verified in memory where possible, pending PA review. **No real-database qualification was performed.**

| Finding | Resolution | Specification | In-memory evidence | Requires PostgreSQL (E-1B-I1) |
|---|---|---|---|---|
| **PA-E1B-01** rollback lets old code overwrite protocol-2 positions | DB trigger `tg_rp_protect`: protocol-2 records divert legacy overwrites into the legacy candidate; revision step +1 only; monotonic counters; fail closed at exhaustion. OS-1…OS-6. Clients queue rather than fall back. | `04` | R-1…R-11, A-10; 3 mutants killed | PG-5, PG-6, PG-17, PG-19, PG-20; rollback drill |
| **PA-E1B-02** schema forces a phrase for audio | split CHECKs; nullable phrase on audio candidates; phrase set bound to the bundle's by composite FK; states S-0…S-5; `unverifiedPhraseSetDigest` | `05` | A-1…A-10; 2 mutants | all A-vectors as SQL |
| **PA-E1B-03** replay after record expiry | proposal `reconcile-replay/1`: per-(device, stream) watermark, compact tombstones, monotonic `(baseGen, ordinal)`, server-time retention; 30 days not adopted | `06` | 12 tests on pinned R2 v4; 3 mutants | PG-9 |
| **PA-E1B-04** HEAD+ETag does not bind retrieval | `immutable-asset/1`: content-addressed write-once keys; re-read SHA-256 at publication; immutable bundle binding; presign only `bundle.assetKey`; audit tripwire; versioning as future PO-S1; ETag informational only | `07` | D-10, D-11; 1 mutant | conditional-write support after image pinning; audit sizing |
| **PA-E1B-05** CASCADE / RESTRICT not qualified | full dependency graph; RESTRICT on new tables; explicit transactional `delete_book`; account deletion in one transaction; existing vs proposed behaviour separated; no storage or extra user-data deletion | `09` §9.1, §9.3, §9.4 | D-1…D-9; 2 mutants | PG-10…PG-16 |
| **PA-E1B-06** UUID-only FKs allow cross-book references | composite keys with `bookId` (and `phraseSetId`) everywhere; `book_phrase_sets`; pointer and same-timeline triggers; service, client and operational layers | `09` §9.2 | X-0…X-19 (16 negative with valid ids of the wrong book or phrase set); 5 mutants | all X-vectors as SQL |
| §10 concurrency | `books` FOR SHARE in progress writes; full lock order; deadlock accepted only for account-vs-book deletion, with retry | `10` | 18/18 vectors on R1 v3 and R2 v4 (serial-order outcomes only) | PG-1…PG-20 |
| DEP-1 | SQL / TS / JSON agreement; no bigint counters; native overflow backstop; JSON `1.0` conflict recorded (E1B-D-4) | `08` §8.3 | R-8, R-9, R-11; replay exhaustion tests | DTO tests |

## New findings in this mission

| ID | Finding | Status |
|---|---|---|
| E1B-P1-F1 | `POST /books/:id/progress` body is a plain type, not a DTO, so it is not validated (strings, floats, out-of-range reach PostgreSQL) | existing behaviour; recorded; P1 CHECKs refuse out-of-range values |
| E1B-P1-F2 | ingestion writes deterministic audio keys (`books/<slug>-audio.mp3`), so re-ingestion overwrites in place | existing behaviour; content-addressed bundle keys avoid it for protocol 2 |
| E1B-P1-F3 | `minio/minio:latest` is unpinned, so storage capabilities cannot be asserted from the repository | recorded; pinning is a future infra proposal |
| E1B-P1-F4 | the API holds the MinIO root credentials (compose passes the same variables as `MINIO_ROOT_USER`) | recorded; least-privilege credentials fall under PO-S1 (b) |
| E1B-P1-F5 | P0's "position operations never lock books" allows an unlocked compatibility check | corrected (`10`) |
| E1B-P1-F6 | JSON cannot represent R2's `1.0`-is-invalid rule | E1B-D-4 (STOP) |
