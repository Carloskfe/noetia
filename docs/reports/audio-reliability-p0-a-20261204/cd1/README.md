# NEM-027 Mission C/D-1 — local qualification: **STOPPED at Checkpoint C step 6 (A1 mandatory-criterion failure)**

| | |
|---|---|
| **Authority** | PO "Option A" (2026-12-04), PA brief "Checkpoint C/D Local Qualification — Mission C/D-1" |
| **Baseline** | `238f85f` (PA-reviewed) |
| **Frozen protocol commit** | `6f1ece6` (corrections PA-CD-01…06 committed **before** any execution) |
| **Status** | **STOPPED** per brief §4 and §10: *"A1 fails a mandatory criterion on a valid fixture."* Evidence preserved. **No A2 work started.** Awaiting PA review |
| **Production / external access** | none. Production transfer: 0 bytes. External audio download: 0 bytes. No ASR |

## 1. What ran (in the order of brief §4)

| # | Step | State | Evidence |
|---|---|---|---|
| 1 | Correct and freeze the protocol (PA-CD-01…06) | **DONE** (`6f1ece6`) | `../c/README.md` §6.0–§6.1; `../d/README.md` §3, §8, §9 |
| — | Shared execution lock (PA-CD-06) | **DONE**; self-test showed serialisation (a second job waited 1.8 s) | `../harness/cd/run-heavy.sh`; `../evidence/cd/resources.jsonl` |
| 2 | Tool versions and immutable input hashes | **DONE**: 21 files, mode 0444, verified before and after A1 | `../evidence/cd/c/inputs.manifest.json`, `inputs-verify-after-a1.txt` |
| 3 | Synthetic positive and negative fixtures (L-2, L-3) and L-4 (636,436,480 B) | **DONE** | `../harness/cd/c/make-fixtures-c.sh`, `build-large.sh` |
| 4 | Qualify the MPEG parser and identity walker | **PASS**: MPEG-1 44.1 kHz stereo (1,152 samples per frame), MPEG-2.5 8 and 11.025 kHz, MPEG-2 24 kHz and a mixed object. A new independent Python parser, the JS walker and ffprobe-per-chapter expectations all agree. P-1 classification correct on all 6 | `../evidence/cd/c/parser-qualification.json` |
| 5–6 | A1 offline: duration, payload, PCM, delay/padding, reservoir, boundaries, determinism, failure injection | **Ran; two mandatory criteria FAIL on valid fixtures → STOP** | `../evidence/cd/c/a1-offline.json`, `a1-failure-analysis.txt` |
| 7 | Browser engines (Q-4 per engine, Q-10, Q-11) | **NOT RUN** (STOP) | — |
| 8 | HTTP Range (Q-12) | **NOT RUN** (STOP) | — |
| 9 | L-4 resource benchmark (Q-13) | **NOT RUN** (STOP); L-4 built (2.2 s, 8 MiB) | — |
| 10 | Q-1…Q-14 matrix | partial (§3) | — |
| D | D-0…D-5 | **NOT RUN** (STOP applies to the mission) | — |
| Export | production-object export mechanism | **NOT STARTED** (STOP) | — |

## 2. The A1 failure

**Fixtures:** the valid concatenated inputs: Filipenses (local dev object) and synthetic A, B, C, D, G, J, L, N, P. The single-file controls I, K and M pass everything.

| Criterion (frozen `../c/README.md` §6.1, Q-5) | Result | Measurement [AR] |
|---|---|---|
| Q-1: `Xframes = Naudio ± 1` and `|Dhdr − Naudio·spf/sr| ≤ 1 frame` | **FAIL** on Filipenses, A, B, C, D, J (PASS on G, L, N, P) | On **every** accepted fixture, `Xframes − Naudio` = the number of **inner chapter Info frames** that the stream copy keeps (Filipenses 3, A–D 3, J 2, G/L/N 1, single files 0). FFmpeg's Xing count equals the physical frames after the leading header (`Nphys − 1`); inner Info frames are physical MPEG frames. The header-declared duration therefore exceeds the audio-frame duration by `innerInfo × spf/sr` (Filipenses: 3 × 26.1 ms = 78 ms) |
| Q-5: candidate delay = source first-segment delay **and** candidate padding = source last-segment padding | **FAIL** on every concatenated fixture (delay matches, **padding = 0**) | FFmpeg writes end padding 0 for concatenated inputs (Filipenses: source last-chapter padding 795, candidate 0). Single-file inputs keep their padding (I 765 → 765; K 1134 → 1134; M 1026 → 1026) |

**What does hold for every accepted fixture:**

| Criterion | Result |
|---|---|
| Q-2 audio payload identity (per segment and total) | PASS |
| Q-3 decoded PCM identical under ffmpeg | PASS (Filipenses 21,913,967 samples, source = candidate) |
| Q-6 no reservoir break (no frame removed; segment starts `main_data_begin` = 0) | PASS |
| Q-9 segment frame tables equal | PASS |
| Q-14 determinism (two runs, identical sha) | PASS |
| P-1 classification of the candidate | `consistent` |

### 2.1 Facts vs interpretation

| Item | Label |
|---|---|
| The two FAILs and the exact relations above | [AR] measured |
| FFmpeg also logs `Header missing` while decoding both source and candidate (inner ID3 bytes reach the decoder as packets); the decoded PCM is still identical | [AR] |
| The Q-1 rule as frozen compares quantities with **different semantics** (Xing counts physical frames incl. inner Info frames; `Naudio` excludes them) — the class of error PA-CD-01 warns against | [H], for PA ruling |
| Whether the 78 ms header/audio difference matters depends on decoders: a header-trusting engine (Firefox, WebKit) may report a duration 78 ms longer, and may or may not output ~26 ms of silence per inner Info frame (cumulative timeline shift). **This is exactly what step 7 (Q-4 per engine) would measure, and it did not run** | [H] |
| Padding 0 means a gapless-aware decoder will not trim the final ≈ 36 ms of encoder padding. Under ffmpeg the decoded output equals the source's (the source as served today also does not trim it) | [AR] for ffmpeg; other engines [UV] |

**Per the brief, the agent does not reclassify these FAILs.** They stand under the frozen protocol until the PA rules.

## 3. Q-matrix (partial, valid fixtures)

| Criterion | Filipenses | A–D | G | I (single) | J (MPEG-1) | K (MPEG-1 single) | L (MPEG-2.5) | M (2.5 single) | N (24 kHz) | P |
|---|---|---|---|---|---|---|---|---|---|---|
| Q-1 | FAIL | FAIL | PASS | PASS | FAIL | PASS | PASS | PASS | PASS | PASS |
| Q-2 | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS |
| Q-3 | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS |
| Q-4 ffmpeg / browsers | PASS / NOT RUN | PASS / NOT RUN | PASS / NOT RUN | PASS / NOT RUN | PASS / NOT RUN | PASS / NOT RUN | PASS / NOT RUN | PASS / NOT RUN | PASS / NOT RUN | PASS / NOT RUN |
| Q-5 | FAIL | FAIL | FAIL | PASS | FAIL | PASS | FAIL | PASS | FAIL | FAIL |
| Q-6 | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS |
| Q-7 | — | — | — | — | — | — | — | — | — | — |
| Q-8 (info) | 3 inner Info, inner tags kept | 3 | 1 | 0 | 2 | 0 | 1 | 0 | 1 | 0 |
| Q-9 | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS |
| Q-10, Q-11, Q-12, Q-13 | NOT RUN (STOP) | | | | | | | | | |
| Q-14 determinism | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS |

Rejection tests (expected rejections, **not** A1 failures): Q-7 mixed parameters (E, O) PASS; reservoir dependency at a segment start (P2) PASS; free-format (Q) PASS; corrupted region (R) PASS; truncated tail (H) PASS; junk between chapters (F) rejected by the fail-closed junk rule. Inputs were unchanged after all runs (Q-14 failure handling: PASS).

**Limitation found:** fixture P splices frames with a reservoir dependency **without** any tag or Info frame at the cut. No structural parser can see that boundary. The segment-start rule covers only cuts at tag/Info boundaries (P2). Production bundled sources split at walker boundaries are of the P2 kind. A CRC-protected fixture could not be built locally (libmp3lame here has no CRC option): **NOT RUN**.

## 4. Resources measured (lock-wrapped)

| Step | Elapsed | CPU (user+sys) | Peak RSS | Work-dir delta |
|---|---:|---:|---:|---:|
| Fixtures L1–L3 | 1.54 s | 1.56 s | 55 MiB | 18.0 MB |
| L-4 build | 2.19 s | 1.82 s | 8 MiB | 636.4 MB |
| Parser qualification | in `resources.jsonl` | | | |
| A1 offline (20 inputs, double remux + 2 decodes each) | 9.71 s | 10.66 s | 57 MiB | 9.0 MB |

Host at start: ≈ 3.98 GB available memory; 35.8 GB free disk. Working storage now ≈ 0.67 GB of the 8 GB cap.

## 5. PA-CD findings (proposed dispositions; none self-accepted)

| ID | Implementation | Evidence | Proposed disposition |
|---|---|---|---|
| PA-CD-01 | Corrected semantics in `../c/README.md` §6.1. Version-derived spf in the new parser and in the B.1 `expected.py`. MPEG-1/2/2.5 fixtures | parser qualification PASS on MPEG-1 and MPEG-2.5. **The frozen Q-1 relation itself turned out to conflate semantics (§2.1)** | implemented; Q-1 relation needs a PA ruling |
| PA-CD-02 | Per-entry TOC rule removed; TOC bounds and monotonicity checked (PASS on all candidates); seek accuracy and content remain mandatory | `a1-offline.json` | implemented; Q-10 not run |
| PA-CD-03 | Three-state gate specified (`../d/README.md` §3) | not executed (STOP) | spec only |
| PA-CD-04 | Retranscription classification specified (`../d/README.md` §9) | — | spec only |
| PA-CD-05 | Validator directionality and hard gates specified (`../d/README.md` §8) | not executed (STOP) | spec only |
| PA-CD-06 | Lock + host gate + measurement implemented and used for every heavy step | `resources.jsonl` | implemented |

Governance identifiers are restored as the PA defined them: PA-G0-01 incomplete mission; PA-G0-02 missing Genesis diagnostic evidence; PA-G0-03 storage budget assumptions; PA-G0-04 reading-progress reconciliation; PA-G0-05 existing architectural findings. PA-B1-01, -02, -03 remain open.

## 6. Decision requested from the PA

1. **Rule on the two FAILs.** Options:
   - (a) Confirm them as A1 failures. That authorizes the A2 local comparison per `../b1/07`.
   - (b) Correct Q-1 to the physical-frame semantics (`Xframes = Nphys − 1`; record `Dhdr − Daudio = innerInfo × spf/sr`) and decide on Q-5 (carry the last segment's padding, or match the source-as-served behaviour). Then resume at step 7, where per-engine Q-4 measures whether the retained inner Info frames shift any engine's timeline.
   - (c) Authorize steps 7–9 (browser, Range, L-4) as **evidence gathering only** before ruling. This needs no A2 implementation.
2. Whether D-0…D-5 and the export-mechanism design may continue during the review. They do not depend on A1.

**STOP.** PR #98 stays Draft. No A2, no production access, no merge or deploy.
