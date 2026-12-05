# E-1B-P1 · 15. Remaining PA and PO decisions

## Product Owner

| ID | Decision | Options | Recommendation |
|---|---|---|---|
| **PO-R1** | technical retention R for reconciliation rows (not user progress) | 7 / 30 / 90 days | **30 days**. It is safe only under `reconcile-replay/1` (E1B-D-2); R bounds duplicate-response storage only. Not adopted until both are accepted. |
| **PO-S1** | residual risk: an overwrite of a content-addressed audio key by root credentials within a presign window (detect-only today) | (a) accept, with audit and write-once publication; (b) authorize a future infra mission: bucket versioning + `VersionId` presign + least-privilege API credentials | (a) now. (b) if a reviewed threat model or any audit mismatch justifies it. |
| PO-D1 | book deletion discards users' progress, unresolved candidates and highlights (existing cascade behaviour, unchanged) | keep / restrict deletion of books with user data | none: existing behaviour, stated explicitly; no change proposed |

## Product Architecture

| ID | Decision |
|---|---|
| **E1B-D-2** | adopt `reconcile-replay/1` (`REJECTED_REPLAY`, client ordering rule, tombstones) into the E-1A reconcile contract |
| **E1B-D-3** | `unverifiedPhraseSetDigest` for candidates whose phrase set is unknown to the server |
| **E1B-D-4** | the JSON `1.0` vs `1` wording of integer-contract/1 |
| **E1B-D-5** | the `NO_PHRASE_SET` outcome for books without a current map version |
| D-P1-5 | counter-exhaustion recovery: permanent fail-closed (current schema) vs a record-epoch re-baseline (needs a column) |
| PA-01 | accept `tg_rp_protect` (DB-level divert) as the rollback protection, with OS-1…OS-6 |
| PA-04 | accept `immutable-asset/1`, with the guarantee boundary in `07` §7.5 |
| PA-05 | accept explicit `delete_book` with RESTRICT on new tables (the current single-statement delete fails safe for books with protocol-2 objects) |
| PA-10 | accept the corrected lock order (`books` FOR SHARE in progress writes) |
| P0-opt | P0's optional lazy-binding rule stays **not adopted** (default: unbound + UX-3) |
