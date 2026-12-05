# E-1A: bounded migration proposal (STOP path for PA-B1-01 / PA-B1-02 implementation)

**No migration is written, run or deployed.** The mission prohibits migrations and database mutations. The persistence (PA-B1-01) and compatibility (PA-B1-02) mechanisms need stored state that the current schema does not have, so **those implementation paths are STOPPED** and this proposal is returned for PA/PO review. It would be authorized separately: it touches protected reader data, which requires a snapshot and PA review.

## 1. Additive changes only

| # | Object | Change | Purpose |
|---|---|---|---|
| M-1 | `reading_progress` | add `revReading int default 0`, `revAudio int default 0`, `gen int default 0`, `ownerDevice varchar null`, `ownerInstance varchar null`, `ownerSeqReading bigint default 0`, `ownerSeqAudio bigint default 0`, `ownerLastOpReading varchar null`, `ownerLastOpAudio varchar null`, `legacyOnly boolean default true`, `readingPhraseSet varchar null`, `audioPhraseIndex int null`, `audioSeconds numeric null`, `audioBundle varchar null`, `audioPhraseSet varchar null` | persistence v2 streams, ownership, phrase-set binding |
| M-2 | new `position_candidates` | `(userId, bookId, device, candidateId, candidateRev, source, positions jsonb, deviceTime null, createdAt)`, unique on (userId, bookId, device) | C-3 candidates with identity |
| M-3 | new `position_reconciliations` | `(userId, bookId, deviceId, offlineSession, result jsonb, createdAt)`, unique key; retention 30 days | idempotent offline reconcile |
| M-4 | new `playback_bundles` | `(id, bookId, assetVersion, mapVersion, phraseSetId, timelineId null, qualification ref, createdAt, retiredAt null)` | bundle history, rollback, retirement |
| M-5 | new `legacy_serving` | `(bookId, audioBundleId, mapMode 'map'|'absent', mapBundleId null, phaseStartedAt, planId)` | the K0/K1 atomic switch and the (blocked) K2 drain plan |
| M-6 | `sync_maps` | no change (the current map stays the legacy source); versioned maps are stored per bundle (M-4 reference or an immutable object) | no rewrite of existing maps |

## 2. Data handling

- **Backfill: none.** Existing rows read as `reading = phraseIndex` (phrase set unbound, `LEGACY_UNVERIFIED`), `audio = null`, all revisions 0, `legacyOnly = true`.
- Existing readers of `reading_progress.phraseIndex` (stats, persona) are unchanged. `phraseIndex` stays the reading position.

## 3. Rollback and safety

- **Rollback:** today's code ignores the new columns and tables, and `phraseIndex` is still maintained.
- **Before running:** a snapshot is required (CLAUDE.md, protected reader data).
- **No production data change** until a separately authorized deployment.

## 4. Sequencing proposal

1. PA review of this proposal.
2. PO authorization.
3. A migration plus API unit and DB-concurrency tests (the oracle: `harness/test_e1a.py` scenarios).
4. Client adoption: protocol-2 headers and confirmed-only writes.
5. Legacy-rule activation.
