# E-1B-P0 · 4. Existing-data preservation, and bundle / legacy compatibility storage

## 4.1 Existing data: safe legacy representation (no backfill)

| Existing data | Representation after migration | Rule |
|---|---|---|
| `reading_progress.phraseIndex` (every row) | unchanged; `readingPhraseSetId = NULL` (unknown), `readingRev = 0`, `legacyOnly = true` | **preserved exactly; never bound automatically** to the current phrase set because the index is in range |
| audio position | none exists today | `audio*` columns NULL; **no audio position is invented** |
| books whose map was re-seeded or changed (e.g. 2026-07/08 re-seed of 60 books; migration `1748300000062` rewrote timings in place) | unknown whether the phrase lists changed; `sync_maps` keeps only the current map | legacy references stay unbound. The first map version is recorded **after** the migration, so later changes are exact. Earlier history cannot be reconstructed |
| books with **no sync map** (text-only) | progress indices may refer to text-only rendering | unchanged; no binding; reconciliation per UX-3 if a map appears later |
| progress pointing at an **untimed or exception phrase** | unchanged | resume applies D-1 only within a known phrase set; unbound legacy references follow UX-3 |
| mobile offline progress queued on devices | replayed through the legacy endpoint | `legacyWrite`: applied while `legacyOnly`, otherwise a candidate (never lost) |
| `fragments`, `club_discussions`, `club_sessions` (other canonical phrase references) | **untouched** by this migration | **E1B-F5:** they carry the same unbound-index risk on phrase-set change; binding them to map versions is a separate, later mission |

**Is no-backfill sufficient? Yes.**
- **No exception is required:** every new column is NULL or a neutral default, and old rows keep their meaning.
- **One optional rule needs a PO/PA decision** (not adopted by default). Binding could happen **lazily at first read**, never in bulk, when `reading_progress.updatedAt > sync_maps.updatedAt`. That means the progress was written while the current map already existed; both timestamps come from the same database clock. Even this is an inference, so the default remains "unbound + UX-3 reconciliation when identity cannot be established".

**Prohibited:** bulk timestamp correction, automatic reconciliation, and invented audio positions.

## 4.2 Bundle and legacy compatibility storage (PA-E1A-05, R1 compatibility/2)

| Need | Storage design |
|---|---|
| Immutable map versions | `sync_map_versions` (T-7): rows never updated (trigger); identified by (book, `mapSha256`); `phraseSetId` stored |
| Version-pinned audio | `playback_bundles.assetKey` + `assetEtag` (+ `assetSha256`). **Operational rule:** new audio is uploaded under a **new object key**, never overwriting a key referenced by a bundle. The ETag pin detects violations at serving time (HEAD before presigning) |
| Bundle-addressed retrieval | protocol-2 endpoints resolve `bundleId` → map version + pinned asset. The map is immutable (long cache); the audio presign is bound to the bundle's asset |
| Legacy-compatible serving | **the existing pair** `books.audioStreamKey` + `sync_maps` row. Withhold is the default: legacy requests keep this pair for K2 changes. `books.legacyAccess = 'refuse'` implements `enforce` (a PO policy). K0/K1 legacy switches update both in **one** transaction |
| Active session references | not enumerable server-side (buffered media, in-memory maps). Handled **only** by never serving incompatible pairs to legacy clients and by never retiring an asset that legacy sessions may still hold (R1 retirement rule). **No TTL argument** |
| Offline references | stored positions and candidates reference bundles (FK RESTRICT); mobile downloads keep maps only (no audio today) |
| Rollback references | the previous bundle stays `active` or `draft` until the rollback window closes (OP gate); FK RESTRICT prevents deletion |
| Qualification records | `playback_bundles.qualificationRef` + `qualificationSha256`; `bundle_relations.evidenceRef` + `evidenceSha256` + `reviewedBy` / `reviewedAt` (NOT NULL). Evidence documents live in the repository (`docs/reports/…/evidence/`) or another reviewed store; the database stores the pointer and digest |
| Reference-safe retirement | status change only, under the bundle row lock, after checking references: positions, candidates, `books.currentBundleId`, relations, the legacy pair. Assets ever served to legacy clients additionally need a K0/K1 legacy replacement **or** `legacyAccess = 'refuse'` |

**A content-derived bundle id does not prove compatibility.** Compatibility between two bundles exists only as a `bundle_relations` row whose evidence was reviewed. The digest only identifies content.

**K2 and K3 activation remain blocked** (OP gate). The schema supports them; the release gates do not allow them.
