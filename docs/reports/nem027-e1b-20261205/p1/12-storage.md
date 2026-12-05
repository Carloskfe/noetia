# E-1B-P1 · 12. Updated storage and resource estimates

**Labels:**
- **[M]** measured (repository or local-dev evidence);
- **[A]** assumption (PostgreSQL row-format arithmetic: 24 B tuple header, 4 B integer, 8 B double, 16 B uuid, varchar with 1 B header for short values, alignment);
- **[S]** scenario.

These figures update `../06-rollback-storage.md` §6.2, which stays unchanged as a historical record. Nothing has been measured on production; there is no database connection.

## 12.1 Per-row deltas from P0

| Object | P0 estimate | P1 change | P1 estimate | Basis |
|---|---|---|---|---|
| `reading_progress`, protocol-2 row | ~420 B + 50 B index | + 2 × `lastOpDigest` char(64) ≈ 130 B | **~550 B + 50 B** | [A] |
| `reading_progress`, legacy row | ~90 B + 50 B | new columns NULL / constant defaults (metadata-only ADD COLUMN; null bitmap) | **~100 B + 50 B**; no rewrite | [A] |
| `position_candidates` | ~0.4 KB | + `unverifiedPhraseSetDigest` (usually NULL) | **~0.4 KB** | [A] |
| `position_reconciliations` | ~0.45 KB | + `baseGen`, `ordinal`, two booleans ≈ 10 B; + index (userId, bookId, device, baseGen, ordinal) ≈ 60 B | **~0.5 KB** | [A] |
| Reconciliation **tombstones** (new) | — | max-key row per (record, device, stream), permanent | **≤ 2 × 0.5 KB per (record, device)** | [A] |
| `book_phrase_sets` (new) | — | ~110 B per phrase set | negligible (per map publication with a new phrase set) | [A] |
| `playback_bundles` | ~0.4 KB | + 2 composite unique indexes ≈ 2 × 70 B; `assetSha256` NOT NULL | **~0.55 KB** | [A] |
| `bundle_relations` | ~0.3 KB + mapping | + impl, params, digests (4 × 65 B), scope jsonb | **~0.6 KB + mapping** (~8 B per mapped phrase) | [A] |
| `sync_map_versions` | 32.5 KB – 1.74 MB raw per version | + `phraseCount`, 2 composite unique indexes | unchanged, dominated by `phrases` | [M] local dev §1.5 of `01` |
| `books` | — | + 3 uuid + 2 short varchar | ~+60 B per book | [A] |

## 12.2 Scenarios [S]

Assume 10,000 users × 10 books = 100,000 progress records, all protocol-2 (the worst case).

| Item | Estimate |
|---|---|
| progress | ≈ 60 MB including indexes |
| candidates | 1 per 10 records ≈ 4 MB |
| reconciliations | 20 % of records offline, 2 devices each → tombstones ≈ 40,000 × 2 × 0.5 KB ≈ **40 MB**, plus rows inside the window (30 days × 1 session/day × 20,000 records ≈ 600,000 × 0.5 KB ≈ **300 MB**) |

**Window size dominates.** At R = 7 days it would be ≈ 70 MB. This is part of PO-R1.

**Map versions** stay as P0: ~63 books [A, project notes] × 1–3 versions × ~300 KB ≈ 20–60 MB raw.

## 12.3 Integrity audit cost (PA-E1B-04) [S]

Re-hashing every active or referenced bundle object reads the full audio internally (MinIO → API container, no egress). The total audio size is **not in the repository**: E-1B-I1 measures it with `mc du` once authorized. At an assumed 60 books × 300 MB ≈ 18 GB, a weekly full audit is about 18 GB of local disk reads, at roughly 3 min of CPU per GB of SHA-256. Sampling (for example 10 % per day) bounds it further. **No new service or storage is required.**

## 12.4 Unbounded growth paths

| Path | Bound |
|---|---|
| Candidates per new device id (reinstalls) | kept until resolved (PD-3). Bounded only by user resolution. Each ~0.4 KB. |
| Reconciliation tombstones per device id | permanent (replay safety); ~1 KB per (record, device) |
| Map versions and bundles per publication | operational (each publication is a reviewed act); never retired automatically |
| Reconciliation rows inside the window | bounded by R (PO-R1) |

## 12.5 Infrastructure

The existing server (400 GB SSD, PostgreSQL 16, MinIO) is **sufficient**. There are no new dependencies, paid services, storage expansion or infrastructure changes.

Versioning for strong retrieval binding (PO-S1) would add the storage of overwritten object versions. It is **not proposed for activation**.
