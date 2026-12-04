# NEM-027 Checkpoint B — 13. Outstanding risks, blockers and required PO decisions

> **Checkpoint B.1 notice (2026-12-04).** overlapping items are superseded by [`../b1/12`](../b1/12-risks-blockers-decisions.md). The text below is kept unchanged as historical evidence.

## 1. Required PO decisions

| ID | Decision | Proposal (not approved) | Needed before |
|---|---|---|---|
| BP-1…BP-10 | Boundary items from A.1 (`a1/open-decisions-and-risks.md`) | unchanged proposals | E |
| PO-B1 | Authorize G0 read-only checks (P-6, P-7, G0-1…G0-5) | PO/PA operator, corrected tools | G0 |
| PO-B2 | Authorize Checkpoint C and D (repo work, local data) | — | C, D |
| PO-B3 | E-1 fast track for mobile F02/F03 and web F04/F05/F08/F09 | yes, after D-9 review of #14 and G-4 | E-1 |
| PO-B4 | Asset/map binding storage: manifests only (I2) vs additive table/columns (I3) | I2 for C/D/G; I3 at E with PA review | E |
| PO-B5 | Product policy for partial capability PP-1…PP-6 (`08` §4) | — | E, G |
| PO-B6 | Interim handling of suspected wrong-audio books (Genesis en, Ephesians, Philippians, Exodus) — PP-3 | decide after G0-2/G0-3 | G0 result |
| PO-B7 | Acts: identity-changing re-ingestion + reconciliation design | separate design after P-7 | G (R-E) |
| PO-B8 | Call of the Wild: first-time transcription (Colab) | yes, free tier | G (R-F) |
| PO-B9 | Semantic thresholds S1–S7 and human spot-check frequency (PP-5) | values in `04` §4.3 | D |
| PO-B10 | Observation window before retiring originals | 14 days | G8 |
| G-2, G-3, G-4, G-5 | From A.1: P-5 devices; D-9 #14 review; #72 ordering; PO-### numbering | unchanged | F / E |
| M-1 | Separate maintenance mission for Node 20 → 22 (AWS SDK) | outside NEM-027 | — |

## 2. Blockers

| ID | Blocker | Unblocks with |
|---|---|---|
| BL-1 | Which Genesis record is wrong is inferred, not verified | G0-3 |
| BL-2 | Ephesians/Philippians byte identity not established | G0-2 |
| BL-3 | Native and Safari behaviour unverified | F / P-5 |
| BL-4 | Library size and storage headroom unknown | P-1 JSON sums / G0-5 |
| BL-5 | Aligner v2 performance unmeasured | D benchmark |
| BL-6 | Persistence and contract changes need a migration and API authorization | PO-B4 / E authorization |

## 3. Risks

| ID | Risk | Sev. | Mitigation |
|---|---|---|---|
| RB-1 | Repackaging changes the timeline on some engine (inner frame handling) | High | A2 removes inner frames deterministically; per-boundary measurement (AT-M4); maps re-timed against the new asset |
| RB-2 | Aligner v2 worse on some books than v1 | Medium | v1 output kept as a baseline; S-metrics comparison per book; activation only if better and passing |
| RB-3 | Identity change slips through a write path | High | I-1…I-6 fence in every path; tests (`07` §5) |
| RB-4 | Wrong-audio books keep serving until G | High (UX) | PO-B6 interim decision |
| RB-5 | Mobile installed versions keep reading raw keys after the API changes | Critical | additive contract (old fields kept); E-1 priority; OTA eligibility (JS-only change) |
| RB-6 | Storage space for coexisting versions | Medium | G0-5; retire in waves |
| RB-7 | Processing load on production | Low | process on the dev VM, one book at a time |
| RB-8 | Diagnostics executed with superseded command forms | Low | A.1 runbook banner; corrected forms in `diagnostic-followups.md` |
| RB-9 | Wikisource/LibriVox sources change over time (Acts redirect) | Medium | T-1 completeness gate; record source revision ids in manifests |
| RB-10 | Coverage gate semantics change hides currently listed books | Medium | PP policy; compute new metrics in report-only mode first |
| A.1 R-1…R-14 | carried forward; R-1, R-2 now partly answered by P-1/P-2 [OP] | — | — |

## 4. Remaining uncertainties

Production results are operator-reported and not re-verifiable by the agent; image→commit provenance; installed mobile versions; overlap/gap/unmatched counts in production; distinct object count; the two maps without regressions; real per-engine handling of inner Info frames; Safari and native behaviour.
