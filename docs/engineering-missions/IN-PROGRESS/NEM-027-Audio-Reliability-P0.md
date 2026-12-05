# NOETIA ENGINEERING MISSION — NEM-027
## Audio Reliability P0

**Status:** IN PROGRESS — Mission C/D-6 in **REVIEW**, STOPPED at the operator-evidence gate: Firefox Q-10 (0-byte cache rebuild of the sink image): Q-10U PASS 22.05/24/44.1 kHz, 8 kHz FAIL; Q-10P 18/21 neutral, 3 junction pairs +1 frame (packaging-correlated, C6-F2); C6-F1 Firefox bimodal; listening/FA-1/device packages re-verified; E11 canonical reference sealed; FA-1 evaluator v2; FA-2 proposal; export review index. Application correction runs separately as E-1A (Draft PR #99). Earlier: C/D-5 in REVIEW: Q-10 split into Q-10P/E/U (Chromium: Q-10E bimodal −1,105/−529 samples C5-F1; Q-10P PASS 18/18 at 22.05/24/44.1 kHz, 8 kHz 2 FAIL; Q-10U Filipenses FAIL 51.1 ms — player problem); Firefox Q-10P BLOCKED; seek-controller architecture (design only); PA-CD-24…27 implemented; forced-alignment preflight + FA-0 feasible, STOPPED at the FA-1 operator gate; listening/device packages v2 NOT RUN; PO decisions D5-1…D5-9. Earlier: C/D-4 in REVIEW: Chromium and Firefox qualified with valid WAV calibration at 8/22.05/24/44.1 kHz; new engine-level finding C4-F1 (Chromium lands every mid-file MP3 seek ≈ 1,105 samples early, controls included) → A2 v2 overall UNVERIFIED, A1 FAIL; WebKit-GTK path stopped; Q-5 recommendation K0-provisional; PO decisions D4-1…D4-8. Earlier: C/D-3 in REVIEW: A1 Q-10 FAIL reproduced in Chromium; experimental A2 passes Chromium Q-10 but cross-engine evidence is incomplete (Firefox BLOCKED, WebKit UNVERIFIED, 44.1/8 kHz UNVERIFIED) → overall A2 UNVERIFIED; D (gate v3, validator v3, v2.1, cue-timing holdouts) and export v3 qualified locally; production packaging remains blocked. Earlier: C/D-2 in REVIEW: A1 browser path stopped at Q-10 (Chromium); D and export qualified locally; C/D qualification is **not** complete. Earlier: C/D-1 stopped at C step 6 (PA ruled on Q-1; Q-5 pending). G0 executed (PO, under PA supervision); G0 consolidation follow-up and C/D readiness package in **REVIEW**. Earlier: Checkpoint B.1 (corrective architecture refinement, PA-B01…PA-B07 resolution, qualified G0 runbook) complete, in **REVIEW** (awaiting independent Product Architecture review). Checkpoint B PA verdict: **APPROVE WITH REQUIRED FOLLOW-UP** (head `d1978c4`). A.1 tools were executed in production by the PO/PA for P-1…P-4 (operator-reported results, reconciled in B.1)
**Mission type:** DISCOVERY / DESIGN (Checkpoints A, A.1, B, B.1). Later checkpoints are IMPLEMENTATION or REMEDIATION and each needs its own authorization
**Implementation authorization:** NONE for application code. Checkpoint A.1 = DOCUMENTATION ONLY plus diagnostic tooling inside the report directory
**Schema changes:** NOT AUTHORIZED
**Infrastructure changes:** NOT AUTHORIZED
**Production deployment:** NOT AUTHORIZED
**Production access:** NOT AUTHORIZED (read-only production diagnostics are conditionally approved under D-8, behind a PA review gate; no execution in A.1)
**Product Owner approval:** GIVEN for the identifier and Checkpoint A.1 on 2026-12-04 (record: [`PO-APPROVAL-NEM-027-2026-12-04.md`](PO-APPROVAL-NEM-027-2026-12-04.md))

> **APPROVED ≠ EXECUTE.** Each checkpoint runs only on an explicit Product Owner instruction naming it. Checkpoints B and B.1 were authorized by PO briefs of 2026-12-04 (design, documentation and local verification only). G0 was executed by the PO under PA supervision (2026-12-04). Checkpoints C–H (and R1–R3 of the B.1 dependency matrix) are **not** authorized.

---

## 1. Context

Users report audio failures on web and mobile: seeks that land at the wrong place or restart, highlighting that does not follow the narration, lost listening position, and mobile audio that does not load. The reader is the top product priority (CLAUDE.md, Product Hierarchy §1).

## 2. Objective

Make synchronized reading and listening (Escucha Activa, hybrid mode) reliable on web and mobile, without replacing the synchronization architecture (phrase list + timestamps + one full-book audio file), and without silent changes to phrase identity, reading progress or media.

## 3. Checkpoints

| Checkpoint | Content | Authorization | State |
|---|---|---|---|
| **A** (ARP0-A) | Unified root-cause diagnosis (diagnostic only) | PO "Option A", 2026-12-04 | Done at `213e7fc`; PA verdict **APPROVE WITH FOLLOW-UP** |
| **A.1** | Diagnostic qualification and product-contract consolidation: decisions D-0…D-9 recorded, PA-A01…A06 addressed, diagnostics corrected and locally qualified, production runbook P-1…P-5 prepared | PO, 2026-12-04 (brief archived verbatim: [`a1/mission-brief-a1.md`](../../reports/audio-reliability-p0-a-20261204/a1/mission-brief-a1.md)) | **REVIEW** |
| P-1…P-4 | PO/PA-run read-only production checks (A.1 runbook) | PO/PA, under D-8 | **Done** (operator-reported; P-2 used a simplified SQL; P-5 not executed) |
| **B** | Corrective architecture and recovery design (B1–B8), PA-A1-01…05 follow-ups, production evidence consolidation | PO, 2026-12-04 (brief archived verbatim: [`b/mission-brief-b.md`](../../reports/audio-reliability-p0-a-20261204/b/mission-brief-b.md)) | PA: **APPROVE WITH REQUIRED FOLLOW-UP** (PA-B01…B07) |
| **B.1** | Corrective architecture refinement: PA-B01…PA-B07 resolved (resources, causal position ordering, playback bundles and release sequencing, seek confirmation, packaging comparison protocol, audio identity, evidence reconciliation), qualified G0 runbook | PO "Option A", 2026-12-04 (brief archived verbatim: [`b1/mission-brief-b1.md`](../../reports/audio-reliability-p0-a-20261204/b1/mission-brief-b1.md)) | **REVIEW** |
| **G0** | Read-only production diagnostics per the B.1 runbook (G0-1, G0-2a, G0-2b, G0-3 five samples, G0-4, G0-5) | Executed by the PO under PA supervision, 2026-12-04; samples deleted | Done [OR]. Consolidation [`g0/README.md`](../../reports/audio-reliability-p0-a-20261204/g0/README.md): PA verdict on `f7363c5` = approve partial deliverable with required follow-up; follow-up (PA-G0-01…05) + C/D readiness package in **REVIEW** |
| **C / D readiness** | Execution specifications for Checkpoint C (local audio qualification) and D (independent synchronization qualification) | PA follow-up brief, 2026-12-04 (preparation only) | Prepared, **not executed**: [`c/README.md`](../../reports/audio-reliability-p0-a-20261204/c/README.md), [`d/README.md`](../../reports/audio-reliability-p0-a-20261204/d/README.md) |
| **C/D-1** | Local qualification (C local portions, D-0…D-5, export mechanism design) | PO "Option A" + PA brief Mission C/D-1, 2026-12-04 | **STOPPED** at C step 6: A1 failed mandatory Q-1 and Q-5 on valid concatenated fixtures (evidence preserved, no A2); report [`cd1/README.md`](../../reports/audio-reliability-p0-a-20261204/cd1/README.md); awaiting PA ruling |
| **C/D-2** | Continuation: harness corrections PA-CD-07…10, corrected Q-1, Q-5 effects, browser (Chromium), Range, D-0…D-5 (gate, validator, v1 vs v2), export-mechanism qualification | PO "Option A" + PA brief Mission C/D-2, 2026-12-04 | **REVIEW**. A1 browser path **STOPPED** at a new mandatory failure (Q-10, Chromium, A1 Filipenses seeks up to 0.131 s off). D and export complete locally; report [`cd2/README.md`](../../reports/audio-reliability-p0-a-20261204/cd2/README.md) |
| **C/D-3** | Comparative audio and synchronization qualification: A1 vs experimental A2, strengthened browser measurement (PA-CD-15), L-4 benchmark, D3-1…D3-4, export hardening (PA-CD-16), resources/cleanup (PA-CD-17) | PA brief Mission C/D-3 (reviewed HEAD `ca0891f`), 2026-12-04 | **REVIEW** at `1af94c4`. A1 overall FAIL (Q-10, 2 Chromium runs); A2 overall UNVERIFIED (no FAIL; Firefox BLOCKED by missing audio device, WebKit-GTK UNVERIFIED, 44.1/8 kHz u > 10 ms); 50 ms criterion unchanged; export v3 27/27; cue-level timing does not meet 0.5 s on holdouts; PO decisions D-1…D-7; report [`cd3/README.md`](../../reports/audio-reliability-p0-a-20261204/cd3/README.md) |
| **C/D-4** | Cross-engine qualification and timing pilot readiness: A2 v2 hardening (PA-CD-18…20), Firefox audio (C4-1), AudioWorklet instrumentation (C4-2), cross-engine matrix (C4-3), Q-5, device/listening/forced-alignment/provenance/export packages, D (PA-CD-21…23) | PO Option A + PA brief Mission C/D-4 (reviewed HEAD `32e43fd`), 2026-12-04 | **REVIEW** at `0a1c277`. A2 v2 overall UNVERIFIED (no candidate failure; Q-10 bounded by C4-F1 at 22.05 kHz and 8 kHz); A1 FAIL; Firefox via test-only PulseAudio image (removed); WebKit-GTK stopped after bounded remediation; A2 tests 18/18, D tests 29/29, L-4 PASS; all packages NOT RUN; report [`cd4/README.md`](../../reports/audio-reliability-p0-a-20261204/cd4/README.md) |
| **C/D-5** | Packaging qualification (Q-10P/E/U), seek-controller architecture (design), PA-CD-24…28, bounded one-book forced-alignment pilot, listening/device packages, export r4 | PO Option A + PA brief Mission C/D-5 (reviewed HEAD `ba7a366`), 2026-12-04 | **REVIEW** at `fd8e7f0`. A2 v2 Q-10P PASS at 22.05/24/44.1 kHz (Chromium matched controls), Q-10U unchanged (22.05 kHz FAIL in Chromium: player-side); D v5 29/29; export r4 47/39/27 checks; FA-0 feasible, accuracy UNVERIFIED; FA-1 operator STOP; findings C5-F1…F5; report [`cd5/README.md`](../../reports/audio-reliability-p0-a-20261204/cd5/README.md) |
| **C/D-6** | Qualification closure and operator support: targeted Firefox Q-10P (D5-2), A2 classification, listening/E11 protocol, FA-1 package + evaluator v2, FA-2 proposal, device readiness, export review index | PO Option A + PA brief Mission C/D-6 (reviewed HEAD `7829e41`), 2026-12-04 | **REVIEW** at `468cced`; STOPPED at the operator-evidence gate (listening session, FA-1 marking, device rows NOT RUN); report [`cd6/README.md`](../../reports/audio-reliability-p0-a-20261204/cd6/README.md) |
| G0, C, D, E-1, E-compat, F, R1–R3, G | Proposed in [`b1/10-implementation-dependency-matrix.md`](../../reports/audio-reliability-p0-a-20261204/b1/10-implementation-dependency-matrix.md) (supersedes `b/12`) | Each separately | Not authorized |

## 4. Source-of-truth references

- PO decisions D-0…D-9: [`PO-APPROVAL-NEM-027-2026-12-04.md`](PO-APPROVAL-NEM-027-2026-12-04.md)
- Checkpoint A report: [`docs/reports/audio-reliability-p0-a-20261204/README.md`](../../reports/audio-reliability-p0-a-20261204/README.md) (preserved unchanged)
- Checkpoint A.1 report: [`docs/reports/audio-reliability-p0-a-20261204/a1/README.md`](../../reports/audio-reliability-p0-a-20261204/a1/README.md)
- Checkpoint B report: [`docs/reports/audio-reliability-p0-a-20261204/b/README.md`](../../reports/audio-reliability-p0-a-20261204/b/README.md) (historical; superseded parts bannered)
- Checkpoint B.1 report: [`docs/reports/audio-reliability-p0-a-20261204/b1/README.md`](../../reports/audio-reliability-p0-a-20261204/b1/README.md)
- G0 consolidation: [`g0/README.md`](../../reports/audio-reliability-p0-a-20261204/g0/README.md); C spec [`c/README.md`](../../reports/audio-reliability-p0-a-20261204/c/README.md); D spec [`d/README.md`](../../reports/audio-reliability-p0-a-20261204/d/README.md)
- Revised product contract: [`a1/product-contract.md`](../../reports/audio-reliability-p0-a-20261204/a1/product-contract.md)
- Code baseline: `main` `8f2f294378a8cdc7472f2849ce533981605fcb01`

## 5. In scope (A.1 only)

Governance records (this file, the PO approval record), documentation and diagnostic tooling under `docs/reports/audio-reliability-p0-a-20261204/` on branch `docs/audio-reliability-p0-a-20261204` (Draft PR #98).

## 6. Out of scope (A.1)

Application source (web, mobile, api, worker, image-gen), migrations, API contracts, CI/CD, infrastructure, production access or execution, audio objects, Whisper, re-ingestion, sync-map regeneration, new runtime dependencies, EAS/OTA, payments, merge, deploy, other PRs.

## 7. Product rules

D-1…D-6 (approved requirements) as recorded. Boundary behaviours not decided by the PO are **proposals** in the product contract, not rules.

## 8. Protected systems

Escucha Activa / reader; reading progress; fragments/highlights; club anchors; Escucha Juntos; sync maps; audio objects; production data. None is modified by A.1.

## 9–13. Technical, security, acceptance, tests, observability

See the A.1 report: §5 qualification (expected vs actual), §8 security and sanitization of tool output, §10 acceptance-gate self-check. No application observability changes.

## 14. Deployment / rollout

None. PR #98 stays Draft and targets the content-free base ref `docs/audio-reliability-p0-a-base-20261204` (= `8f2f294`), not `main`, so that no CI run generates production traffic (until #64 lands).

## 15. Documentation deliverables

Listed in the A.1 report §2.

## 16. Open decisions

See [`a1/open-decisions-and-risks.md`](../../reports/audio-reliability-p0-a-20261204/a1/open-decisions-and-risks.md).

## 17. Stop conditions

STOP and ask the PO on: any conflict with D-0…D-9; any need to touch application code, data, media, CI or infrastructure; any production access; a changed baseline; an identifier conflict.

## 18. Completion report

A.1 report §12 (final SHA and changed files are given in the PR #98 completion comment, because a commit cannot contain its own SHA).

## 19. Product Architecture review

Pending. Verdict field: — (APPROVE / APPROVE WITH FOLLOW-UP / REJECT-REMEDIATE). Not self-declared.
