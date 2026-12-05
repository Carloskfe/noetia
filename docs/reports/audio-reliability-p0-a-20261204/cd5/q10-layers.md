# C/D-5 C5-1: Q-10 split into Q-10P, Q-10E and Q-10U (specification and targeted evidence)

**PA/PO disposition D4-1:** separate packaging-induced seek accuracy from absolute end-to-end player accuracy.
- The 50 ms criterion and the 10 ms uncertainty gate are unchanged. **No tolerance is relaxed.**
- Historical Q-10 results (C/D-2 … C/D-4) are **not relabelled**. They remain what they were: absolute, end-to-end measurements in a given engine.
- **A packaging-relative PASS never implies an absolute end-to-end PASS.**

## 1. Definitions

| Layer | Question | Measured as | Criterion |
|---|---|---|---|
| **Q-10P: packaging-induced seek error** | Does the packaging candidate add seek error compared with an otherwise identical file? | P = (candidate landing error at T) − (matched control landing error at τ), both medians of the repeats, same engine, version, run and calibration, where τ addresses the same decoded content as T | **Proposal** (the 50 ms criterion applied to the packaging-attributable component; not a new tolerance): **PASS** iff all repeats of both are usable and \|P\| + u_P ≤ 50 ms; **FAIL** iff \|P\| − u_P > 50 ms; otherwise UNVERIFIED. u_P = √2·u(sr). A **neutral** flag (\|P\| ≤ u_P) records that the packaging effect is not distinguishable from zero |
| **Q-10E: engine behaviour** | Where does the engine land, in absolute terms, on qualified audio? | absolute landing error on the **matched controls** (and the PCM calibration controls), WAV-calibrated (C/D-4 instrumentation) | descriptive. Classified as reproducible engine offset / within instrumentation uncertainty / inconsistent; values in seconds **and samples**. It preserves C4-F1 (Chromium ≈ −1,105 samples), C4-F2 (Firefox ≈ +25 ms with LAME-style headers) and C4-F3 (8 kHz fails on both engines) |
| **Q-10U: end-to-end user accuracy** | Does the user land within 50 ms of the canonical position? | the candidate's absolute landing error, exactly as before (C/D-4 margin rule) | **unchanged:** PASS iff max\|err\| + u ≤ 50 ms, u ≤ 10 ms, all repeats usable; FAIL iff \|err\| − u > 50 ms; else UNVERIFIED. It is an end-to-end **player** requirement, whatever the origin of the error (asset or engine) |

## 2. Control matching (C5-1 requirements)

| Requirement | How the matched control satisfies it |
|---|---|
| MPEG version, sample rate, channel mode | the control **is** segment k's original byte range of the immutable source (the published track), so it has the same frames. Payload digest = the segment's (asserted in staging) |
| Header and gapless semantics | the control is repacked by **the same A2 v2 code** with the same `LAME-A2v2` marker. Same header class, same honoured delay (576). Only the end padding differs (the track's own); no target is placed in the end region |
| Encoder delay and padding | delay identical (576); padding only affects the last frame of each track |
| Seek position | τ = T − offset_k, where offset_k is found by **exact sample comparison** of the two independent reference decodes (all 11 segments: agreement 1.0 after the first overlap frame). Same decoded content, not "the same number of seconds" |
| Engine and version | same engine binary and version, same run (Chromium 147.0.7727.15) |
| Playback conditions | same page, same AudioContext rate, same repeat pattern (cold + forward/backward/forward), same calibration |
| Independent ground truth | reference decodes of each file (FFmpeg); synthetic J/N/L have generated sources; no generic engine average is subtracted |

**Fixtures:**
- Filipenses (MPEG-2 22.05 kHz, real), J (MPEG-1 44.1 kHz), N (MPEG-2 24 kHz), L (MPEG-2.5 8 kHz).
- 21 matched target pairs.
- 8 PCM WAV calibration controls.
- Staging: `harness/cd5/engines/prepare_staging_q10p.py`. Match file: `evidence/cd5/engines/q10p/q10p-match.json`.

**Engines:**
- **Chromium:** run.
- **Firefox:** **BLOCKED (authorization).** The C/D-4 PulseAudio test image was removed, and the cache-only rebuild failed safely with no download (`evidence/cd5/engines/sink-image-rebuild-from-cache.txt`). The package-download exception is not re-authorized in C/D-5 (PO decision D5-2).
- **WebKit-GTK:** discontinued (D4-5).
- **Safari:** device package v2, NOT RUN.

## 3. Results (Chromium)

**Evidence.** `evidence/cd5/engines/q10p/`:
- `chromium.json` and `chromium.report.{json,txt}` (unchanged C/D-4 rules);
- `chromium.q10-layers.{json,txt}`;
- `q10p-match.json`, `staged-media-hashes.json`.

**Run:** Chromium 147.0.7727.15, one run, 23 media files.

### 3.1 Calibration

PCM WAV controls, validation PASS at every rate:

| Rate | Latency | u | Validation |
|---|---|---|---|
| 8 kHz | +8.3 ms | 4.8 ms | PASS |
| 22.05 kHz | +1.6 ms | 0.5 ms | PASS |
| 24 kHz | +1.4 ms | 0.5 ms | PASS |
| 44.1 kHz | +0.4 ms | 0.3 ms | PASS |

Every WAV seek lands within u.

### 3.2 Q-10E: engine behaviour (absolute, on the matched controls)

| Source / rate | Control landing errors (median per target) | Classification |
|---|---|---|
| Filipenses, MPEG-2 22.05 kHz | −50.0 ms (≈ −1,103 samples) at early/middle targets; **−24.0 ms (≈ −529 samples)** at targets at about 80 % of each control | reproducible engine offset, **bimodal** |
| J, MPEG-1 44.1 kHz | −25.3 ms (≈ −1,115 samples) at every target | reproducible engine offset |
| N, MPEG-2 24 kHz | −46.8 ms (≈ −1,123 samples) / −22.5 ms (≈ −540 samples) | reproducible engine offset, bimodal |
| L, MPEG-2.5 8 kHz | −140 / −144 ms (≈ −1,120 samples) and −71 ms (≈ −571 samples) | reproducible, bimodal (classified "inconsistent across controls" by the automatic rule, because the two modes differ by 72 ms at 8 kHz) |

**Finding C5-F1** (refines C4-F1; it does not replace it):
- Chromium's mid-file MP3 landing error takes **one of two values**: ≈ −(576 + 529) = −1,105 samples, or ≈ −529 samples. The two differ by exactly one frame (576 samples).
- Which value applies depends on the target's position within the file (the later part of a file lands at −529).
- Untouched-frame controls show it exactly like the candidates, so it is **engine behaviour**.
- The mechanism is not established.
- C4-F2 (Firefox) and C4-F3 (8 kHz) are preserved from C/D-4. Firefox was not re-measured in C/D-5 (BLOCKED).

### 3.3 Q-10P: packaging-induced error (A2 v2 vs matched control, 21 pairs)

| Source | Pairs | P, neutral pairs (\|P\| ≤ u_P) | P, other pairs | Q-10P (proposed rule) |
|---|---|---|---|---|
| Filipenses 22.05 kHz | 12 | 7 pairs: −0.2 … +0.2 ms (−4 … +3 samples) | 5 pairs: **exactly ±1 frame** (−26.0, −26.0, +26.1, +26.2, +26.1 ms = −574 … +578 samples) | **12/12 PASS** (\|P\| + u_P ≤ 50 ms) |
| J 44.1 kHz | 4 | 4 pairs: ≤ 0.4 ms (≤ 18 samples) | — | **4/4 PASS**, all neutral |
| N 24 kHz | 2 | 1 pair: 0.5 ms | 1 pair: −23.6 ms (−565 samples, one frame) | **2/2 PASS** |
| L 8 kHz | 3 | 1 pair: 0.7 ms | 2 pairs: −68.1 ms (−545 samples), +78.4 ms (+627 samples) | **1 PASS, 2 FAIL** |

**Interpretation:**
- When candidate and control fall on the same mode of C5-F1, the packaging adds **nothing measurable**: ≤ 18 samples; 13 of 21 pairs are neutral.
- When they fall on different modes, P is ± one frame, and **in both directions**: the candidate is better in 4 pairs and worse in 4.
- This is the engine's position-dependent mode switching acting on files of different length. It is not a systematic packaging error.
- At 8 kHz one frame is 72 ms, so the proposed rule reports **Q-10P FAIL for 2 pairs**, one of them with the candidate *better* than its control. The rule is reported as written. Whether Q-10P should compare per-mode is a PA decision (D5-1).

### 3.4 Q-10U: end-to-end user accuracy (absolute, unchanged rule)

| Candidate | Q-10U | Worst \|error\| | Comment |
|---|---|---|---|
| Filipenses A2 v2 | **FAIL** | 51.1 ms (target 2.0 s, one repeat; \|err\| − u = 50.6 ms) | seven targets UNVERIFIED at about 50 ms, five PASS at about 24 ms (C5-F1). C/D-4 measured UNVERIFIED (50.4 ms) on different targets; both are the same engine behaviour |
| J A2 v2 (44.1 kHz) | PASS | 25.2 ms | |
| N A2 v2 (24 kHz) | PASS | 46.4 ms | |
| L A2 v2 (8 kHz) | FAIL | 141.8 ms | as in C/D-4 (C4-F3) |

**Q-10U conclusion.** In Chromium, Filipenses-class audio (22.05 kHz) does not meet the 50 ms end-to-end target, whatever the packaging. The **player** must solve it (seek-controller architecture §4, mechanisms A–C). **A Q-10P PASS does not change this.**

## 4. Summary for PA

| Layer | Chromium (C/D-5) | Firefox | Safari / native |
|---|---|---|---|
| Q-10E | bimodal engine offset −1,105 / −529 samples (C5-F1) on every rate | C/D-4: ≈ +25 ms with LAME-style headers (C4-F2); not re-measured (BLOCKED) | NOT RUN (device package v2) |
| Q-10P | 22.05 / 24 / 44.1 kHz: PASS (18/18 pairs; 12 neutral, 6 ± one frame both ways); 8 kHz: 1 PASS, 2 FAIL (± one frame = 72 ms, both directions) | BLOCKED | NOT RUN |
| Q-10U | 44.1 / 24 kHz PASS; 22.05 kHz FAIL (51.1 ms); 8 kHz FAIL | C/D-4 unchanged | NOT RUN |

