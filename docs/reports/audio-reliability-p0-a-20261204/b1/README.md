# NEM-027 Audio Reliability P0 — Checkpoint B.1: Corrective Architecture Refinement and PA Findings Resolution

| | |
|---|---|
| **Mission** | NEM-027 ([mission record](../../../engineering-missions/IN-PROGRESS/NEM-027-Audio-Reliability-P0.md), [PO decisions D-0…D-9](../../../engineering-missions/IN-PROGRESS/PO-APPROVAL-NEM-027-2026-12-04.md), preserved unchanged) |
| **Authority** | PO "Option A", brief archived verbatim: [`mission-brief-b1.md`](mission-brief-b1.md) |
| **Type** | Design, documentation and local verification only |
| **Status** | **REVIEW** — STOP for independent Product Architecture review |
| **PA-reviewed head (B)** | `d1978c4e9a9c0440836ac7906d7555d88f5541ac`, verdict **APPROVE WITH REQUIRED FOLLOW-UP** |
| **Baseline** | `8f2f294378a8cdc7472f2849ce533981605fcb01` (production checkout [OR]); PR #98 Draft, base = content-free ref at `8f2f294` |

## 1. Summary

- **PA-B01** Resource figures are rebuilt from the measured inventory: 13.12 GB referenced, largest object 636.9 MB, ≈ 452 h of audio. B.1 also found that weekly whole-volume MinIO backups amplify coexistence storage (up to ≈ 130 GB at full coexistence). The disk gates are explicit, and waves are sized by space.
- **PA-B02** Position ordering no longer uses timestamps. It uses server-issued session generations, per-session sequences, and a revision base for offline compare-and-set. When order is unknowable, the conflicting position is kept as a candidate. A Python reference model passes 19 deterministic tests, including 200 adversarial schedules and clock independence.
- **PA-B03** Clients consume immutable **playback bundles** (asset + map version + phrase set + duration + capabilities) through versioned endpoints. A legacy rule protects old clients. Activation comes only after a compatibility release and a 26 h cache drain. The compatibility matrix defines behaviour for every combination.
- **PA-B04** A seek is confirmed only when the shared resolver returns the intended phrase for the current operation and bundle. Unreachable phrases are classified, never falsely confirmed. A new validator, M-7, makes "every narrated phrase reachable" testable. Locally, the Checkpoint B rule would falsely confirm 33 Marianela seeks.
- **PA-B05** FFmpeg stream copy (A1) is now the preferred candidate. The custom repackager is experimental. A 14-criterion comparative protocol decides in Checkpoint C. Nothing is selected in B.1.
- **PA-B06** Identity now rests on evidence from the audio itself: frame-payload hashes, chapter structure, and offset-locked listening samples. Duration and text checks are supporting evidence only. A read-only identity walker is qualified locally (177/0).
- **PA-B07** The production report is corrected: P-4 procedure, P-2 available and unavailable measurements, the two regression-free maps, P-1 frame analysis, and memory evidence. Six evidence labels are applied.
- **G0** runbook: narrow, qualified, not executed. G0-1…G0-5 run; G0-6 is not recommended.

## 2. Deliverables

| # | Deliverable (brief §12) | File |
|---|---|---|
| 1 | PA-B01–PA-B07 resolution register | [`01-pa-findings-resolution-register.md`](01-pa-findings-resolution-register.md) |
| 2 | Corrected production evidence report | [`02-production-evidence-corrected.md`](02-production-evidence-corrected.md) |
| 3 | Corrected resource and cost assessment | [`03-resource-cost-assessment.md`](03-resource-cost-assessment.md) |
| 4 | Revised persistence architecture | [`04-persistence-architecture.md`](04-persistence-architecture.md) |
| 5 | Asset/map compatibility and activation architecture | [`05-asset-map-activation-compatibility.md`](05-asset-map-activation-compatibility.md) |
| 6 | Revised seek confirmation specification | [`06-seek-confirmation-spec.md`](06-seek-confirmation-spec.md) |
| 7 | Comparative media-packaging qualification protocol | [`07-media-packaging-qualification-protocol.md`](07-media-packaging-qualification-protocol.md) |
| 8 | Independent audio identity verification specification | [`08-audio-identity-verification.md`](08-audio-identity-verification.md) |
| 9 | Qualified G0 diagnostic runbook | [`09-g0-runbook.md`](09-g0-runbook.md) |
| 10 | Revised implementation checkpoint dependency matrix | [`10-implementation-dependency-matrix.md`](10-implementation-dependency-matrix.md) |
| 11 | Updated acceptance-test matrix | [`11-acceptance-test-matrix.md`](11-acceptance-test-matrix.md) |
| 12 | Remaining risks, blockers and required PO decisions | [`12-risks-blockers-decisions.md`](12-risks-blockers-decisions.md) |
| — | Executable references and G0 tools | [`../harness/b1/`](../harness/b1/README.md) |
| — | Evidence | [`../evidence/b1/`](../evidence/b1/) |

## 3. Superseded Checkpoint B specifications

Checkpoint B files are **kept unchanged as historical evidence**, apart from a one-line banner at the top of each affected file that points here.

| Checkpoint B location | Superseded by |
|---|---|
| `b/01` §1 (P-4 tool identity, P-1 confirmation), §3, §5 | `02` |
| `b/04` §2.2 (repackager selection), §3.3 (identity checks) | `07`, `08` |
| `b/05` §1 (packaging verdicts), §4 (ordering options) | `07`, `04` |
| `b/06` §2–§3 (descriptor, endpoints), §4 (seek rule), §6 (write envelope) | `05`, `06`, `04` |
| `b/08` §2 A-1/A-2, §3 (activation) | `08` §7, `05` |
| `b/09` §1 G6–G8 and temp-storage sentence, §2 (G0 list, P-6, P-7), §5 (rollback) | `05`, `09`, `03` |
| `b/10` §2 (library estimates) | `03` |
| `b/11` (changed rows) | `11` |
| `b/12` (sequence) | `10` |
| `b/13` (overlapping items) | `12` |
| `b/diagnostic-followups.md` §4 wording, §5 rule | `02` §6, `06` |

## 4. Scope compliance

- No application source, migration, API, CI/CD, deployment or infrastructure file changed. `git diff d1978c4 -- services infra .github nginx docker-compose*.yml scripts` is empty (verified before commit).
- Nothing ran on production; the agent has no production access. Production figures are **[OR]** or **[PD]**.
- Local work only: read-only exports from the local dev database (`default_transaction_read_only=on`), a read-only copy of the local Filipenses object (`mc cat`), synthetic fixtures, disposable containers on internal or no networks (removed after each run).
- No Whisper, no media replacement, no map replacement, no merge, deploy or OTA. No other PR touched; PR #14 integration not initiated. No new service or paid dependency.
- Separate maintenance items stay separate: M-1 (Node 22), X-B1 (persona).

**STOP.** G0, Checkpoint C, Checkpoint D and any corrective implementation need PA review and an explicit PO instruction.
