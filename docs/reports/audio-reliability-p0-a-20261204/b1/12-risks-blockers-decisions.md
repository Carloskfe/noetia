# NEM-027 Checkpoint B.1 — 12. Remaining risks, blockers and required PO decisions

It **supersedes** `../b/13-risks-blockers-decisions.md` where items overlap. Items not mentioned there carry forward unchanged (BP-1…BP-10, PP-1…PP-6, A.1 R-1…R-14).

## 1. Required PO decisions

### 1.1 New in B.1

| ID | Decision | Engineering proposal (not approved) | Needed before |
|---|---|---|---|
| **PO-B1-01** | Authorize G0 per the B.1 runbook (`09`): which checks | G0-1, G0-2 (steps 1 + 2a/2b, 2c only for flagged books), G0-3 (H only), G0-4, G0-5. **Not** G0-6 | G0 |
| **PO-B1-02** | G0-3 method | Human listening (H), ≤ 12 samples × 30 s. Sampled ASR (S) **not** requested; it would need its own approval (`08` §5) | G0-3 |
| **PO-B1-03** | Position conflict UX: PD-1…PD-6 (`04` §8) | defaults in `04` §8 | E-compat |
| **PO-B1-04** | Legacy window for K2 activations and the L3 mitigation (`05` §4.3, §6) | Decide from R2 version telemetry. During the window old clients keep the previous bundle; after it, K2 books are `sync: unavailable` for clients without protocol 2 | G-K2 / R3 |
| **PO-B1-05** | Authorize the additive migration + API contract for bundles and positions (merges B's PO-B4) | at E-compat, after PA review of the migration | E-compat |
| **PO-B1-06** | `L_min` and the policy for sub-resolution narrated phrases (`06` §5): require every phrase ≥ 0.10 s reachable, or accept a measured exception list | require reachability; reconsider only with D's data (Crimen y Castigo locally: 137 phrases < 0.10 s [AR]) | D exit |
| **PO-B1-07** | Authorize Checkpoint C (`07`), including the operator providing copies of 4–5 production objects to the processing host (≈ 1.5 GB) | yes | C |
| **PO-B1-08** | Authorize Checkpoint D | yes, in parallel with C | D |
| **PO-B1-09** | Observation window before retiring originals (= B's PO-B10) | 14 days with zero reverts, per book | G-waves |
| **PO-B1-10** | Storage gate reserve `R_vol` and the review capacity per wave (`03` §6) | `R_vol = max(10 % of the filesystem, 20 GiB)`; capacity set by the PO | G-upload |
| **PO-B1-11** | Processing location and transfer mechanism (T1/T2/T3, `03` §4) | T1 or T3 (off-server; no production CPU; no infrastructure change). T2 only with an operational authorization | G-prep |
| **PO-B1-12** | Interim handling of the suspected wrong-audio books once G0 confirms (= B's PO-B6 / PP-3) | decide on the G0-2/G0-3 verdicts | after G0 |

### 1.2 Carried forward (unchanged)

BP-1…BP-10 (A.1); PP-1…PP-6 (B `08` §4); PO-B3 (E-1 fast track); PO-B7 (Acts identity change + reconciliation); PO-B8 (Call of the Wild first transcription); PO-B9 (semantic thresholds S1–S7, now plus M-7); G-2 (P-5 devices), G-3 (D-9 #14 review), G-4 (#72 ordering), G-5 (PO-### numbering); M-1 (Node 22 maintenance mission); X-B1 (persona defect, separate owner).

## 2. Blockers

| ID | Blocker | Unblocks with |
|---|---|---|
| BL-1 | Which Genesis record carries the wrong narration | G0-2b + G0-3 |
| BL-2 | Whether Ephesians/Philippians carry identical audio frames | G0-2a |
| BL-3 | Safari and native behaviour, incl. timeline preservation (Q-4) | F / P-5 |
| BL-4 | Production free space, filesystem layout, archive sizes | G0-4 (the library size itself is now known [PD]) |
| BL-5 | Aligner v2 performance and M-7 outcome on real books | D |
| BL-6 | Migration and API authorization for bundles and positions | PO-B1-05 |
| BL-7 **NEW** | No activation of repaired assets is allowed before R1 + R2 (PA-B03) | R1 deployed and verified, 26 h drain |
| BL-8 **NEW** | Long production objects are not available locally (only Filipenses [AR]) | operator copies (PO-B1-07) |

## 3. Risks

| ID | Risk | Sev. | Mitigation |
|---|---|---|---|
| RB1-1 | A packaging change shifts the timeline on an untested engine (Safari/native) | High | K0 only after Q-4 on all engines (F); otherwise K2 with the legacy rule |
| RB1-2 | Backup amplification during coexistence fills the disk (≈ 130 GB at full coexistence, `03` §5.2) | High | gate 2 in `03` §6; waves; retire per wave |
| RB1-3 | Old mobile builds stay installed long after R1 | High | legacy rule; L3 mitigation; version telemetry (M-4); OTA eligibility (JS-only) |
| RB1-4 | Users who switch between several devices see reconciliation prompts more often than expected | Medium | PD-1…PD-3 copy and frequency; candidates expire; telemetry of conflict rates before tuning |
| RB1-5 | Sub-resolution phrases make M-7 unachievable for some books without timestamp manipulation | Medium | D measures; PO-B1-06; never manipulate timestamps |
| RB1-6 | Identity walker false chapter boundary (an Info-like pattern inside audio) | Low | successor confirmation + chaining; boundaries cross-checked with transcripts (E3); qualified on fixtures and Filipenses |
| RB1-7 | Operator transfer of ~26 GB over an unknown home link | Medium | waves; per-book transfer; T2 option if authorized |
| RB1-8 | G0 outputs are operator-reported and not re-verifiable by the agent | Low | sanitized outputs handed over in full; labels [OR] |
| RB-1…RB-10 (B) | carried; RB-1 replaced by RB1-1, RB-6 by RB1-2 | — | — |

## 4. Outstanding technical limitations (stated plainly)

- All B.1 executable evidence is local. **No production data was read by the agent.** Production figures are [OR] or [PD].
- The persistence and seek specifications are **reference models** (Python), not the NestJS/React/React Native implementation; they pin down behaviour and become the oracle for E.
- CPU and time figures for the library are extrapolated from one 994 s object [H] until C measures the largest object.
- Seek reachability was measured on 4 local dev maps, not on production maps.
- The identity walker reads whole objects when asked. G0 bounds it by explicit byte caps. Full walks of objects > 50 MiB are not part of G0.
- WebKit-GTK is not Safari. Native players have not been tested in any checkpoint.
