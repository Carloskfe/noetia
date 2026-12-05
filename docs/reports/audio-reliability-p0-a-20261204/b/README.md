# NEM-027 Audio Reliability P0 — Checkpoint B: Corrective Architecture and Recovery Design

> **Checkpoint B.1 notice (2026-12-04).** Checkpoint B.1 resolves PA-B01…PA-B07 and supersedes parts of this checkpoint; see [`../b1/README.md`](../b1/README.md) §3. The text below is kept unchanged as historical evidence.

| | |
|---|---|
| **Mission** | NEM-027 — Audio Reliability P0 ([mission record](../../../engineering-missions/IN-PROGRESS/NEM-027-Audio-Reliability-P0.md), [PO decisions D-0…D-9](../../../engineering-missions/IN-PROGRESS/PO-APPROVAL-NEM-027-2026-12-04.md)) |
| **Authority** | PO brief 2026-12-04, archived verbatim: [`mission-brief-b.md`](mission-brief-b.md) |
| **Type** | Design, investigation and local verification only |
| **Status** | **REVIEW** — STOP for independent Product Architecture review |
| **Baseline** | `main` = production checkout `8f2f294` [OP]; previous PA-reviewed commit `06bc779` (A.1); PR #98 (Draft, base = content-free ref at `8f2f294`) |

## 1. Summary

The audio defects come from a **shared content pipeline**, not mainly from client bugs:

1. **Packaging (F01, systemic):** 80/81 audio records carry the first chapter's header on a concatenated file [OP]. Root cause: byte concatenation in `migrate-audio-to-minio.ts:144`.
2. **Wrong assets (F24, F25, new, Critical):** `minioAudioKey()` folds accents, so Génesis and Genesis share one object (evidence points to Spanish audio). Multi-book LibriVox items are stored whole for Ephesians/Philippians (and suspected Genesis-en/Exodus).
3. **Alignment (F31, systemic):** 82/84 maps regress [OP] because `alignPhrases()` matches each phrase independently around a proportional estimate. Re-sync also re-splits text (F32).
4. **Incomplete content passes the gate (F26–F29):** Acts text is a Wikisource redirect stub with a partial transcript, yet shows 100 % coverage. The Call of the Wild has no transcript.
5. **No binding** between book, asset, transcript and map version (F33).
6. **Client defects** from Checkpoint A remain (F02 mobile raw key: all 81 audio books have internal keys [OP]).

Proposed architecture (`04`):
- a frame-accurate lossless repackager with manifests and content-addressed keys;
- identity and language checks per asset;
- reuse of the committed transcripts, re-merged with the asset's own chapter boundaries;
- an anchored monotonic aligner that re-times the **frozen** phrase list;
- independent validators and pointer-swap activation with rollback;
- one shared resolution module and an explicit playback/persistence contract.

## 2. Deliverables

| # | Deliverable | File |
|---|---|---|
| 1 | Consolidated production diagnostic report (operator vs agent evidence; reconciliation of the simplified P-2 SQL and extended P-1) | [`01-production-diagnostic-report.md`](01-production-diagnostic-report.md) |
| 2 | Updated defect register and severity | [`02-defect-register.md`](02-defect-register.md) |
| 3 | Root-cause → source traceability | [`03-traceability-matrix.md`](03-traceability-matrix.md) |
| 4 | Corrective architecture (B1–B8) | [`04-corrective-architecture.md`](04-corrective-architecture.md) |
| 5 | Alternatives and trade-offs | [`05-alternatives-tradeoffs.md`](05-alternatives-tradeoffs.md) |
| 6 | API and client playback contract (incl. B6, B7) | [`06-playback-contract.md`](06-playback-contract.md) |
| 7 | Phrase-identity preservation | [`07-phrase-identity-strategy.md`](07-phrase-identity-strategy.md) |
| 8 | Content validation and activation | [`08-content-validation-activation.md`](08-content-validation-activation.md) |
| 9 | Library recovery and rollback runbook | [`09-library-recovery-runbook.md`](09-library-recovery-runbook.md) |
| 10 | Resource and cost assessment | [`10-resource-cost-assessment.md`](10-resource-cost-assessment.md) |
| 11 | Acceptance-test matrix | [`11-acceptance-test-matrix.md`](11-acceptance-test-matrix.md) |
| 12 | Implementation checkpoint specifications | [`12-implementation-checkpoints.md`](12-implementation-checkpoints.md) |
| 13 | Risks, blockers, PO decisions | [`13-risks-blockers-decisions.md`](13-risks-blockers-decisions.md) |
| — | PA-A1-01…05 follow-ups and corrected tool hashes | [`diagnostic-followups.md`](diagnostic-followups.md) |

## 3. Local verification performed (all non-production)

| Item | Result | Evidence |
|---|---|---|
| PA-A1-01 SQL numeric safety | fixed; F01–F12 PASS on both schemas; A.1 version aborts on F12; 1.4 M elements in 30.6 s | `../evidence/b/sql-qualification/` |
| PA-A1-02 frame-bounded VBR parsing | fixed; cases A–D PASS; 25-fixture E2E + R1–R7 PASS; leak scan PASS | `../evidence/b/pa-a1-02-frame-bounds.txt`, `../evidence/b/audio-e2e/` |
| PA-A1-03 pipelines | failure masking demonstrated; corrected forms | `../evidence/b/pa-a1-03-pipefail-demo.txt` |
| PA-A1-05 seek tolerance | ±0.75 s accepts the previous phrase on 736/736 sampled early landings (Marianela, local dev); phrase-interval rule accepts 0 | `../evidence/b/pa-a1-05-seek-tolerance-marianela-localdev.txt` |
| Remux equivalence | stream copy fixes the header, PCM identical, inner tags remain | `10` §1 |
| Root causes F24–F33 | code reading + catalogue scan + committed transcript durations + public Wikisource state | `02`, `03` |

## 4. Scope compliance

No application source, migration, API, CI/CD or infrastructure file changed. `git diff 8f2f294 -- services infra .github nginx docker-compose*.yml` is empty. Nothing ran on production (the agent has no production access). No merge, deploy, EAS/OTA, or PR other than #98 modified. Production results are labelled **[OP]**, operator-reported, and are not reproduced by the agent. Local dev reads were read-only (`default_transaction_read_only=on`; MinIO `mc cat`).

**STOP.** Checkpoint C or any G0 production check needs PA review and an explicit PO instruction.
