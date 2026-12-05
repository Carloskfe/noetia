# NEM-027 — Mission C/D-3: Comparative Audio and Synchronization Qualification

| | |
|---|---|
| **Mission** | NEM-027 Audio Reliability P0 — C/D-3 (brief reviewed by PA at `ca0891f`) |
| **Status** | **REVIEW — STOPPED for independent PA review.** No PA acceptance is claimed. PR #98 stays Draft |
| **Base** | `ca0891f` (C/D-2). C/D-1 (`cd1/`, `evidence/cd/`) and C/D-2 (`cd2/`, `evidence/cd2/`, `harness/cd2/`) unchanged |
| **This round** | `cd3/`, `harness/cd3/`, `evidence/cd3/` (new) |
| **States used** | PASS · FAIL · UNVERIFIED · NOT RUN · NOT APPLICABLE · BLOCKED (plus MEASURED / INFO / EXPLAINED_DIFFERENCE for measurement-only rows, as in C/D-2) |
| **Authorization** | Local only. 0 bytes production, 0 bytes external audio transfer, 0 paid services. No ASR, retranscription, forced alignment, re-encoding, DB mutation, application-source change, migration, infra change, new runtime dependency, merge or deploy. The proposed production export commands were **not** executed |

## 0. Summary

1. **A1 (FFmpeg stream copy) fails Q-10 in Chromium on Filipenses. The failure is reproducible.** Two independent runs gave a worst seek error of 0.136 s and 0.133 s, against the unchanged 50 ms criterion. The error is the same in all three passes (forward, backward, forward again). It is a constant per target, not jitter.
2. **A2 (experimental frame-level repackager, harness only) passes Q-10 in Chromium in both runs.** Filipenses worst error 0.026 s and 0.030 s; calibration uncertainty 3.6–6.4 ms.
3. **Cause isolated by single-change variants:**
   - **Retained inner ID3 tags produce the seek error.** Keeping ID3 and stripping Info gives a Q-10 FAIL of 0.082 s and 0.13 s absolute drift after the boundaries.
   - **Retained inner Info frames produce a one-frame (26.1 ms) shift at every boundary**, and +3×576 samples in ffmpeg.
   - A2 strips both.
4. **Offline Q-1/2/3/6/9/14 and P-1 pass for both A1 and A2 on all 17 valid inputs.** All 17 invalid or malformed inputs are rejected by the harness pre-check **and** by A2's own validation. Neither method changes any input.
5. **L-4 (636,436,480 B):**
   - Both methods: identical complete PCM (1,753,204,655 samples), deterministic output, 0 parse errors.
   - A1: 121.8 s, 52.5 MiB RSS.
   - A2: 43.4 s, 23.0 MiB RSS.
   - Both are within the 256 MiB limit.
   - A2 killed during its write phase (216 MB written) leaves no `.tmp` and no output.
6. **The cross-engine evidence is incomplete:**
   - **Firefox: BLOCKED.** No AudioContext runs in the headless container under any of 4 preference sets, and fixing that needs an audio sink, i.e. a new package.
   - **WebKit-GTK: UNVERIFIED.** `play()` does not resolve and calibration uncertainty is 14–348 ms. It does reproduce the original Filipenses defect: reported duration 280 s, restart at the end.
   - **44.1 kHz and 8 kHz stay UNVERIFIED in Chromium**, with calibration uncertainty of 26.6 ms and 37.2 ms.
   - **The 50 ms criterion was not relaxed.**
7. **D:**
   - Identity gate v3 and validator v3: 24/24 tests pass.
   - The v2.1 aligner adds repeated-passage handling. On Salmos, timed fraction goes from 0.842 to 0.886 with 0 regressions; most remaining unmatched phrases are now classified `ambiguous_repeat`, not `alignment_gap`.
   - **Cue-level refinement does not meet the 0.5 s proposal on any holdout split.** The best holdout start-time p95 was 0.67–0.90 s, so the semantic verdict is QUALIFIED 0/N everywhere.
   - All real local books remain identity **UNVERIFIED**, so they are not eligible for semantic qualification.
8. **Export v3 (PA-CD-16): 27/27 checks pass, and the leak scan passes.** This took a second run: run 1's fault-injection fixture was defective (see §9). Run 1 is kept as evidence.
9. **Recommendation (for PA/PO, not a decision):** A2 is the packaging candidate for concatenated multi-chapter assets, **conditional** on cross-engine evidence (§6). A1 is not eligible while Q-10 fails. **Production packaging remains blocked.**

## 1. Changed-file inventory (this round)

All paths are under `docs/reports/audio-reliability-p0-a-20261204/`. No other path was changed except the mission record and this PR's description.

| Path | What |
|---|---|
| `cd3/README.md` | this report |
| `cd3/timing-feasibility.md` | D3-4 comparison: cue refinement vs forced alignment vs retranscription (rows B and C not executed) |
| `harness/cd3/safe_cleanup.py` | PA-CD-17 enumerated, validated deletion |
| `harness/cd3/a2_repack.py` | A2 repackager (rev b: SIGTERM/SIGINT → `.tmp` removal) |
| `harness/cd3/qualify_cd3.py` | offline A1/A2 qualification (Q-1, 2, 3, 5, 6, 8, 9, 14, P-1; variants) |
| `harness/cd3/bench_l4.sh`, `harness/cd3/kill_write_phase.sh` | L-4 benchmark; kill during write phase |
| `harness/cd3/engines/engines.mjs` | browser instrumentation (repeated seeks, cold/warm, directions, 2×, boundary drift; rev b bounded awaits) |
| `harness/cd3/engines/engine_report.py` | calibration/uncertainty evaluation (rev c rules, §5.1) |
| `harness/cd3/engines/range.mjs` | Q-12 HTTP Range checks (rev b: EOF clamping for small files) |
| `harness/cd3/engines/run-engine.sh`, `prepare_staging.py`, `probe-firefox-audio.mjs` | container runner, staging, Firefox audio probe |
| `harness/cd3/d/identity_gate_v3.py`, `validator_v3.py`, `aligner_v21.py`, `test_d3.py`, `run_d3.py`, `run_local_d3.py` | D3-1 … D3-4 |
| `harness/cd3/export/prod-readonly-object-export.js` (rev 3), `fake-s3-v3.js`, `in-container.sh`, `run.sh`, `check.py` | PA-CD-16 |
| `evidence/cd3/**` | sanitized JSON/text evidence only. No audio, no storage keys, no credentials |

## 2. Inputs

`evidence/cd3/inputs.manifest.json` lists 25 immutable inputs (mode 0444) with sha256, inherited from C/D-2 plus 4 new same-rate controls:
- `S24-mpeg2-24k-single`
- `S08-mpeg25-8k-single`
- `S22b-mpeg2-22k-single`
- `S44b-mpeg1-44k-single`

These give two controls at 22.05 kHz and 44.1 kHz, and one at 24 kHz and 8 kHz. Inputs were verified unchanged after every run. No audio is committed.

## 3. A2 — design and limits

A2 (`harness/cd3/a2_repack.py`) works on the bitstream:
- It drops every ID3v2/ID3v1 block and every Info/Xing frame.
- It writes one leading Info frame in LAME layout, with frame count = audio frames, byte count, a 100-entry TOC (entry 0 = 0, otherwise 256 × offset / total), and delay/padding.
- Audio frames are copied byte-for-byte. Payload sha256 is identical to the source's on every input.

Delay and padding are taken "as served": the lead header's padding is used only when it describes the whole stream, otherwise 0. The encoder string `LAME3.100` is written because decoders read delay and padding from the LAME tag only when it is present.

**What A2 rejects:**
- malformed input (any C/D-2 PA-CD-10 code);
- mixed MPEG parameters;
- CRC-protected frames;
- any bit-reservoir dependency that crosses a removed block. Fixture P2 is rejected with `main_data_begin 255` at byte 24,966.

**What A2 does not do:** re-encode, patch audio, or change sample counts.

**Iteration history (kept as evidence):** iteration 1 had two defects, both corrected:
- **Q-3 FAIL on single files.** Padding was 0, while the source declared trimmed padding.
- **A non-zero TOC entry 0 on small files.** FFmpeg's TOC convention was checked empirically before the fix.

Evidence: `evidence/cd3/offline-a1-a2.A2-iteration1-defects.json`.

**Status:** harness code only. Using A2 in production would require its own mission (application code, tests, review).

## 4. Offline comparison (Q-1 … Q-9, Q-14, P-1)

`evidence/cd3/offline-a1-a2.json`, iteration 2, ffmpeg 8.0.1.

| Criterion | A1 | A2 | Note |
|---|---|---|---|
| Q-1 header ↔ frames (corrected rule, `cd2/q1-q5-spec.md` §1) | PASS 17/17 | PASS 17/17 | Filipenses: A1 header − frames = 0.078 s (3 inner Info frames counted); A2 0.000 s |
| Q-2 payload identity | PASS 17/17 | PASS 17/17 | audio payload sha256 = source |
| Q-3 complete PCM vs source-as-served | PASS 17/17 | PASS 17/17 | e.g. Filipenses 21,913,967 = 21,913,967 samples |
| Q-5 delay/padding | MEASURED | MEASURED | disposition proposal §7 |
| Q-6 reservoir at segment starts | PASS 17/17 | PASS 17/17 | A2 additionally rejects P2 (cross-removed-block dependency) |
| Q-7 parameters | PASS (E, O rejected) | PASS (E, O rejected) | |
| Q-8 retained metadata | INFO: inner ID3 and Info kept | INFO: none retained | Filipenses A1: 3 inner Info frames; J: 2; L: 1 |
| Q-9 boundaries | PASS 17/17 | PASS 17/17 | |
| Q-14 determinism / failure handling | PASS; 17 invalid inputs rejected | PASS; 17 rejected by pre-check **and** by A2 itself | inputs unchanged |
| P-1 header consistency | PASS 17/17 | PASS 17/17 | |

**Single-change variants** (diagnostic, A2 code path; not candidates). "id3only" means only ID3 was stripped and Info frames were kept; "infoonly" means only Info was stripped and ID3 was kept.

| Variant | Filipenses ffmpeg samples vs source | J | Meaning |
|---|---|---|---|
| A2-full | 21,913,967 = (PASS) | 603,695 = | — |
| A2-id3only (Info kept) | +1,728 = +3×576 (FAIL) | +2,304 = +4×576 | each retained inner Info frame decodes as one silent frame |
| A2-infoonly (ID3 kept) | −1,728 (FAIL) | −2,304 | the decoder skips the frame after each retained inner ID3 |
| A2-padded (true end padding declared) | −266 = 795 − 529 (EXPLAINED_DIFFERENCE) | −821 = 1,350 − 529 | declaring the real padding trims padding − decoder delay |

## 5. Browser evidence

### 5.1 Measurement method (PA-CD-15)

The harness runs in Playwright 1.59.1 in a container, against disposable MinIO on an internal Docker network. One engine runs at a time under the shared lock.

**Content capture:**
- The media element feeds a ScriptProcessor (512-sample blocks).
- Each captured snippet is located by normalized cross-correlation (NCC) against an independent ffmpeg decode of the **source as served**.
- `delta = content time − element time`.

**Calibration (per sample rate):**
- latency = median delta over control A's located, continuity-clean seeks;
- uncertainty u = max |delta − latency| over **all** control seeks (A and B, all repeats, all directions);
- validation: control B's median must be within 10 ms of control A's latency;
- 24 kHz and 8 kHz have only one control each and are flagged `single-control`.

**Seeks:**
- Each target is visited in three passes: forward, backward, forward again.
- The first visit is cold; repeats are warm.
- Landing error = delta − latency.

**Q-10 states:**

| State | Condition |
|---|---|
| PASS | every repeat located; continuity ≤ 10 ms; \|landing − target\| ≤ 50 ms; \|error\| ≤ 50 ms; u ≤ 10 ms |
| FAIL | a located repeat with \|error\| > 50 ms (with a valid calibration and u ≤ 10 ms), or a located repeat with broken continuity |
| UNVERIFIED | anything less: missing repeats, unvalidated calibration, or u > 10 ms |

**Q-11 checks:**
- **Boundaries:** both snippets located; |shift| ≤ one frame. Absolute drift = deltaAfter − latency, recorded per boundary as a cumulative list.
- **2×:** preservesPitch off; content located at two points; content advance 2.4 ± 0.1 s.
- **End:** `ended` fires, not prematurely, no restart.

**Aggregation:** any FAIL → FAIL; otherwise any UNVERIFIED, NOT RUN or BLOCKED → UNVERIFIED.

**Instrumentation revisions:** all are disclosed, and every engine and run was re-evaluated with the final rules.

| Revision | What changed | Effect |
|---|---|---|
| `engines.mjs` rev b | bounded `ctx.resume()` and `play()` to 5 s; per-file driver timeout | Firefox attempt 1 hung 38 min on an unbounded await and was stopped by the operator (`resources.jsonl`). Only hang paths changed |
| `engine_report.py` (iteration 2, before rev c) | 2× is not PASS when crossing is not demonstrated: UNVERIFIED | — |
| `engine_report.py` rev c (after the Firefox/WebKit runs) | FAIL requires **positive** evidence for every check. "Content not located" is UNVERIFIED for Q-10, boundaries and 2× | — |
| `engine_report.py` rev c | end PASS may come from an `ended` event in the recorded event log | WebKit listener race: the `play()` bound expired after `ended` had already fired |
| `engine_report.py` rev c | BLOCKED rows carry Q-10 and Q-11 = BLOCKED | — |

**Rev c does not change any Chromium verdict in either run.**

### 5.2 Chromium 147.0.7727.15: two independent runs (rev a, rev b)

Calibration, rev a / rev b:

| Rate | latency (s) | u (s) | validation |
|---|---|---|---|
| 22.05 kHz | −0.068 / −0.071 | **0.0064 / 0.0036** | PASS / PASS |
| 44.1 kHz | −0.0345 / −0.0344 | 0.0257 / 0.0266 (> 10 ms) | PASS / PASS |
| 24 kHz | −0.0651 / −0.0676 | **0.0029 / 0.0053** | single-control |
| 8 kHz | −0.1511 / −0.1516 | 0.043 / 0.037 (> 10 ms) | single-control |

Results:

| File | Q-10 rev a / rev b | worst \|error\| rev a / rev b (s) | Boundary shifts (s) | Absolute drift after boundaries, rev b (s) | Q-11 |
|---|---|---|---|---|---|
| Filipenses original | UNVERIFIED / UNVERIFIED | — | — | — | FAIL (end, boundaries) |
| **Filipenses A1** | **FAIL / FAIL** | **0.136 / 0.133** (fwd −0.128, bwd −0.133, fwd2 −0.127 at 761.9 s) | 0, 0, 0 | 0.102, 0.056, −0.002 | PASS |
| **Filipenses A2** | **PASS / PASS** | **0.026 / 0.030** | 0, 0, 0 | 0.003, 0.003, 0.029 | UNVERIFIED (2× crossing not demonstrated) |
| Filipenses A2-id3only (Info kept) | PASS / PASS | 0.027 / 0.030 | −0.026 ×3 (one frame) | −0.003, −0.003, 0.003 | UNVERIFIED |
| Filipenses A2-infoonly (ID3 kept) | FAIL / FAIL | 0.084 / 0.082 | 0.026–0.032 | 0.128, 0.128, 0.108 | FAIL |
| J (44.1 kHz) A1 / A2 | UNVERIFIED (u > 10 ms) | 0.035 / 0.005 (rev b) | ≤ 0.006 | ≤ 0.008 | PASS / PASS |
| N (24 kHz) A1 / A2 | **PASS / PASS** both runs | 0.029 / 0.029 | 0 | 0.005 / −0.001 | PASS / PASS |
| L (8 kHz) A1 / A2 | UNVERIFIED (u > 10 ms) | 0.037 / 0.037 | — | — | UNVERIFIED |
| Controls I, S22b, S24 | PASS (S22b rev b: UNVERIFIED, low-confidence repeats) | ≤ 0.005 | — | — | PASS |
| Controls K, S44b, S08 | UNVERIFIED (rate u > 10 ms) | — | — | — | PASS |

**Cold vs warm:** only the first seek of each file is cold, so cold samples are few. Where one is recorded on a calibrated target (for example J A2 at 1 s: cold −0.005 s, warm −0.005 / +0.001 s), it agrees with the warm repeats. A1's error is the **same** in every pass and direction, so it is a deterministic mis-seek, not a buffering or cache effect.

**Reported duration vs the reference decode:**

| File | Chromium | Firefox (metadata only) | WebKit |
|---|---|---|---|
| Filipenses original | +0.446 s | 280.03 s reported (reference 993.83 s) | 280.03 s reported |
| Filipenses A1 | +0.102 s | +0.105 s | +0.128 s |
| Filipenses A2 | +0.024 s | 0.000 s | +0.024 s |

Evidence: `evidence/cd3/engines/chromium{,.rev-a}.{json,report.json,report.txt}`.

### 5.3 Firefox 148.0.2: BLOCKED (environment)

- **Rev b run:** every file loads, but the `AudioContext` never leaves `suspended`. Result: 20/20 rows BLOCKED (`firefox.json`, `firefox.report.txt`).
- **Probe** (`probe-firefox-audio.mjs`, `--network none`, `about:blank` only): `resume()` times out and `currentTime` does not advance under all of the following preference sets:
  - base autoplay preferences;
  - `media.cubeb.force_null_context`;
  - `media.cubeb.sandbox=false`;
  - both of the above together.
  
  Evidence: `firefox.audio-probe.txt`.
- **Cause (inferred):** there is no audio output device in the container.
- **Remedy needs authorization:** a PulseAudio null sink inside the test container means a new package and an external download (§11, D-2). Not done.
- **Usable from Firefox:** metadata-only duration (table in §5.2).

### 5.4 WebKit-GTK (Playwright 1.59.1 build): UNVERIFIED

- `play()` repeatedly fails to resolve within 5 s (`playErrors` 3 per file), so each file takes about 143 s. The supervisor's 3,300 s bound expired during teardown, after all 20 files were written (`resources.jsonl`: TIMEOUT; `webkit.json` complete).
- Calibration fails at 22.05 kHz (control B offset −21.7 ms), and u is 14–348 ms at every rate. **Every Q-10 row is UNVERIFIED.**
- Every Q-11 row on the derived candidates is UNVERIFIED: 2× content was not located (NCC < 0.6). Boundary shifts measured PASS (0) for both A1 and A2 Filipenses.
- **Positive finding:** the Filipenses original FAILs. It reports 280 s and restarts at the end (`restartDetected`).
- **Interpretation:** headless WebKit-GTK without an audio sink is not a timing reference. It is no substitute for Safari or iOS evidence.

### 5.5 Q-12 HTTP Range: PASS

13 checks on each of 5 files: original, A1, A2 (Filipenses), A2 J and A2 L. They cover HEAD, begin/middle/end/last-byte, suffix, open-ended, 416 ×2, EOF clamping, 20 sequential and 8 concurrent ranges, and a full GET.
- **Rev a** failed 3 checks on the 18,936-byte L-A2. The checks expected unclamped 64 KiB ranges, while MinIO correctly clamped them to EOF (RFC 7233). That is a harness defect.
- Rev b clamps the expectations to EOF. Rev a is kept as evidence.

Evidence: `engines/range.json`, `range.rev-a-smallfile-defect.json`.

## 6. Q-1 … Q-14 comparison (controlled)

| Q | A1 | A2 |
|---|---|---|
| Q-1, Q-2, Q-3, Q-6, Q-7, Q-9, Q-14, P-1 | PASS | PASS |
| Q-4 boundary content (per engine) | ffmpeg PASS; Chromium PASS (0 shift); WebKit shift 0; Firefox BLOCKED | ffmpeg PASS; Chromium PASS (0 shift); WebKit shift 0; Firefox BLOCKED |
| Q-5 | MEASURED (§7) | MEASURED (§7) |
| Q-8 | INFO: inner ID3 + Info kept | INFO: none |
| **Q-10 seek** | **Chromium FAIL (Filipenses, 2 runs)**; PASS 24 kHz; UNVERIFIED 44.1/8 kHz; Firefox BLOCKED; WebKit UNVERIFIED | **Chromium PASS (Filipenses, N; 2 runs)**; UNVERIFIED 44.1/8 kHz; Firefox BLOCKED; WebKit UNVERIFIED |
| Q-11 continuous | Chromium PASS (Filipenses, J, N); WebKit UNVERIFIED; Firefox BLOCKED | Chromium UNVERIFIED (Filipenses: 2× crossing not demonstrated), PASS (J, N); WebKit UNVERIFIED; Firefox BLOCKED |
| Q-12 Range | PASS | PASS |
| Q-13 L-4 | PASS: 121.8 s, 52.5 MiB, PCM identical, deterministic | PASS: 43.4 s, 23.0 MiB, PCM identical, deterministic, kill-safe |
| **Overall** | **FAIL** (Q-10) | **UNVERIFIED**: no FAIL; cross-engine and 44.1/8 kHz evidence missing |

L-4 detail (`evidence/cd3/bench-l4-summary.json`):

| | A1 | A2 |
|---|---|---|
| output bytes | 636,435,319 | 636,083,782 |
| frames | 3,044,080 physical (320 Info, 244,327 ID3v2, 40,832 ID3v1 kept) | 3,043,761 physical (1 Info) |
| audio frames | 3,043,760 | 3,043,760 |
| PCM vs source | identical, 1,753,204,655 samples | identical, 1,753,204,655 samples |
| determinism (2 runs) | sha256 equal | sha256 equal |
| failure cleanup | — | killed in write phase at 216,068,738 B → exit 143, no `.tmp`, no output (`bench-l4-kill-write-phase.json`) |

The first kill test (2 s) landed in pass 1, before any `.tmp` existed, so it did not test cleanup. Reading the code then showed that SIGTERM bypassed cleanup. Rev b adds a handler (output bytes unaffected), and the write-phase test was added.

## 7. Q-5: proposed disposition (for PA)

1. **Contract:** packaging must reproduce the **source-as-served** decoded timeline: same samples, same chapter-start offsets. Both A1 and A2 meet this exactly in ffmpeg (Q-3).
2. **The independent-chapter timeline is not reconstructible** from the served object. Up to 45.9 ms per boundary (`cd2/q1-q5-spec.md` §2.1). It should not be a criterion. The sync maps are built against the served timeline.
3. **End padding:** A2 declares padding 0 for concatenated assets. Declaring the true last-chapter padding would trim padding − 529 samples (Filipenses 266 = 12 ms; J 821 = 19 ms). That is EXPLAINED_DIFFERENCE, under one frame, at the end of the book only.
4. **Proposed disposition:** Q-5 = PASS when Q-3 is PASS against the source as served **and** decoder-reported duration is within one frame of the reference decode in each qualified engine. A2 meets this in Chromium (+24 ms) and in Firefox metadata (0 ms); A1 does not (+102 ms). PA to decide.

## 8. D: recording identity, validator, alignment, timing

### 8.1 D3-1 identity gate v3 (PA-CD-11/12)

The gate is three-state.

- **VERIFIED requires one of the following:**
  - a manifest whose digest is pinned by a trusted issuer, binding each segment's payload sha256 to its transcript sha256. Self-asserted, unpinned, missing, malformed or absent-equals-absent provenance is ignored;
  - distributed, offset-locked listening evidence: distinct checkpoints, spread across thirds, restricted to segment, ambiguity-aware, offset-lock tolerance 0.35 s.
- **CONTRADICTED:** a substituted recording or transcript.
- **Tests: 14/14 pass** (Provenance 8, Listening 6).
- **Real local books:** UNVERIFIED (no trusted manifest, no listening sessions).

### 8.2 D3-2 validator v3 (PA-CD-13/14)

- **Identity allowlist:** the candidate may differ from the frozen phrases only in `startTime`, `endTime` and `exception`.
- **Hard checks:** finite times; times within EOF; marker validity.
- **Verdicts:** separate structural and semantic verdicts. Semantic is never ACCEPTED unless identity is VERIFIED. Legitimate coverage must be ≥ 0.90 (proposal), so an artificially small perfect subset does not qualify.
- **Tests: 10/10 pass.**

### 8.3 D3-3 aligner v2.1 (repeated passages)

v2.1 uses recursive local unique-n-gram anchors (6 → 2), LIS, and adaptive banded DP, and classifies ambiguity. Structural results on the 5 local books (`d3-local.json`; identity UNVERIFIED, so semantic NOT ELIGIBLE):

| Book | v1 | v2 | v2.1 | v2.1 unmatched classes |
|---|---|---|---|---|
| Filipenses | REJECT (10 regressions) | ACCEPT 0.768 | ACCEPT 0.768 | gap 22, ambiguous_repeat 3, no_transcript 1 |
| Santiago | REJECT (7) | ACCEPT 0.916 | ACCEPT 0.916 | ambiguous_repeat 10 (was gap 10) |
| Marianela | REJECT (73) | ACCEPT 0.988 | ACCEPT 0.988 | gap 26 |
| **Salmos** | REJECT (194) | ACCEPT 0.842 | **ACCEPT 0.886** | gap 59 (was 448), ambiguous_repeat 259, no_transcript 11 |
| Crimen y Castigo | REJECT (272) | ACCEPT 0.987 | ACCEPT 0.987 | gap 72, no_transcript 26 |

Additional facts:
- v2.1 leaves repeated passages **untimed and classified**, rather than guessing. 0 regressions on every book.
- Peak RSS 231 MiB, within the 2 GiB aligner limit.
- On synthetic refrains, false matches (error > 2 s) are 0–1 per fixture, the same as v2.

### 8.4 D3-4 cue-level precision (holdouts)

Estimators:
- **E0:** uniform.
- **E1:** proportional to characters.
- **E2:** proportional to syllables.
- **E3:** E2 plus cue-edge snapping.

Splits:
- **Tuning:** family A, seeds 1–10.
- **Holdout:** family A, seeds 11–30, and family B, seeds 1–20. Family B is an independent syllable-based generator with slow rate drift.

Holdout start-time p95 (median / worst) per estimator:

| Split | v2/E0 | v2.1 E0 | E1 | E2 |
|---|---|---|---|---|
| A normal | 0.665 / 0.837 | 0.665 / 0.837 | 0.701 / 0.914 | 0.745 / 0.913 |
| A refrain | 0.778 / 0.964 | 0.778 / 0.964 | 0.727 / 0.920 | 0.669 / 0.866 |
| A short | 0.695 / 0.807 | 0.695 / 0.807 | 0.845 / 1.049 | 0.885 / 1.014 |
| B normal | 0.860 / 0.967 | 0.860 / 0.967 | 0.852 / 1.010 | 0.829 / 1.030 |
| B refrain | 0.865 / 1.077 | 0.865 / 1.077 | 0.769 / 0.952 | 0.723 / 0.949 |
| B short | 0.896 / 1.129 | 0.896 / 1.129 | 1.016 / 1.252 | 0.947 / 1.191 |

- **No estimator reaches 0.5 s on any split, so QUALIFIED is 0/N everywhere.** Gains from E1 and E2 are split-dependent, and none of them generalizes.
- **E3 is a no-op by construction.** Proportional estimators already place a cue's first word at the cue start and its last word at the cue end, so snapping changes 0 phrases. Its results equal E2 everywhere and are not evidence for or against cue snapping.
- **Conclusion:** cue-level VTTs cannot deliver ≤ 0.5 s phrase timing on these holdouts. The next step is the bounded B-vs-C pilot in `timing-feasibility.md`. That needs its own authorization; neither forced alignment nor retranscription was executed.

## 9. Export v3 (PA-CD-16)

`harness/cd3/export/prod-readonly-object-export.js` rev 3, qualified against `fake-s3-v3.js` inside a container on an internal network with a disposable Postgres.

**Behaviour:**
- **Plan token:** sha256(bookId | bytes | key fingerprint | ETag | Last-Modified). A non-empty ETag is required (Y09 `etag_missing`).
- **Export:** requires `--plan-token`. A token bound to another object state fails (Y08, Y11 same-size replacement: no body read).
- **Requests:** `If-Match` on every ranged GET.
- **Timing:** a monotonic absolute deadline, plus idle and stdout-stall bounds.
- **`id:*` allowlist entries:** plan only, i.e. metadata-only preflight discovers the size (Y01); export with `*` is refused (Y07).

**Results:**

| Run | Result | Detail |
|---|---|---|
| Run 1 | 25/27 PASS | **Y13 and Y16 completed instead of failing closed.** Cause: a fixture defect. The fake server's throttle called `pause()` on a piped stream, and `pipe()` resumed it on `drain`, so nothing was throttled. Transfers took about 1 s: the replacement scheduled at 2 s came too late, and the 4 s deadline never came. Kept as evidence |
| Run 2 (fixed fixture) | **27/27 PASS** | see below |

Run 2 detail:
- **Y13:** fails closed with `precondition_failed_object_changed` (HTTP 412 on the next GET) after 16.4 s.
- **Y16:** fails closed with `deadline` at 4.004 s.
- **Y14:** `stdout_stalled` at 3.3 s.
- **Y18:** an interrupted body fails closed.
- **Y05:** 636 MB export, sha256 equal across tool, host and source; 87 MiB RSS; output file mode 600.
- **Leak scan:** PASS.
- **Cleanup:** 0 generated files remain.

The tool was not changed between runs.

Evidence:
- `evidence/cd3/export/`
- `evidence/cd3/export.run1-fixture-throttle-defect/`
- `export-run1-logs-cleanup.txt`

**The proposed production commands were not executed.**

## 10. Resources and cleanup (PA-CD-17)

- **Supervision:** every heavy step ran under `harness/cd2/supervise.py`. It provides:
  - a shared flock;
  - a host gate of `2W + 2 GiB`;
  - per-process, aggregate-tree and container memory limits;
  - a peak work-directory growth measurement;
  - timeouts.
  
  All records are in `evidence/cd3/resources.jsonl` (34 records).
- **Peaks:**
  - packaging: 52.5 MiB (A1), 23.0 MiB (A2), within the 256 MiB limit;
  - aligner: 231 MiB, within 2 GiB;
  - browser container: up to 1.21 GiB (Firefox);
  - work-directory growth: up to 733 MB (export); L-4 working set about 2.5 GB at once, within 8 GB.
- **Non-rc=0 records (all explained):**
  - `cd3-engine-firefox-attempt1` STOPPED_BY_OPERATOR_HANG;
  - `cd3-engine-webkit-revb` TIMEOUT in teardown, after complete output;
  - `L4-A2-killed-midway` TIMEOUT (intended).
- **Production and external transfer:** 0 bytes. Paid services: 0.
- **Cleanup:**
  - `harness/cd3/safe_cleanup.py` deletes only listed, absolute, normalised regular files inside the workspace. It rejects symlinks anywhere in the path, the immutable `inputs/` tree and the repositories, and refuses the **whole** list if any entry is bad.
  - Self-test: `safe-cleanup-selftest.txt`.
  - Every generated file was removed through it: `bench-l4-cleanup.txt`, `export/cleanup.txt`, `export-run1-logs-cleanup.txt`.
  - All temporary files stayed inside `/home/carloskfe/nem027-cd/work`.
  - No wildcard deletion, and no command-safety warning was bypassed.
  - Containers and networks were removed (`docker ps -a` shows no `nem027-cd3-*`).

## 11. Findings register

### 11.1 PA-CD-01 … 17 (individual dispositions; none is self-accepted)

PA-CD-11 … 17 are numbered as the C/D-3 brief groups them. The split between 11 and 12, and between 13 and 14, is **my mapping** and needs PA confirmation.

| ID | Subject | C/D-3 disposition | Evidence | State |
|---|---|---|---|---|
| PA-CD-01 | spf / duration semantics | unchanged; Q-1 PASS for A1 and A2 | `offline-a1-a2.json` | resolved, pending PA |
| PA-CD-02 | TOC rule / functional seek | functional seek: **A1 FAIL reproduced** (2 Chromium runs); A2 PASS; A2 TOC entry 0 fixed in iteration 2 | `engines/chromium*.report.json` | criterion resolved; A1 finding open |
| PA-CD-03 | identity gate leniency | superseded by gate v3 (PA-CD-11/12) | `test-d3.txt` | pending PA |
| PA-CD-04 | 98 % retranscription rule | region classes extended with `ambiguous_repeat` (v2.1) | `d3-local.json` | pending PA |
| PA-CD-05 | validator independence | superseded by validator v3 (PA-CD-13/14) | `test-d3.txt` | pending PA |
| PA-CD-06 | shared lock | superseded by PA-CD-09 | — | superseded |
| PA-CD-07 | bounded-memory parser | reused; L-4 parse 20.7 / 19.8 MiB | `resources.jsonl` | resolved, pending PA |
| PA-CD-08 | decoder failure cannot PASS | reused for every Q-3 and L-4 comparison | `offline-a1-a2.json`, `bench-l4-summary.json` | resolved, pending PA |
| PA-CD-09 | enforced resource supervisor | reused for all heavy work | `resources.jsonl` | resolved, pending PA |
| PA-CD-10 | strict metadata | reused; A2 independently rejects all 17. **CRC-protected frames: NOT RUN** (no fixture; A2 rejects CRC by design) | `offline-a1-a2.json` | resolved except CRC |
| PA-CD-11 | identity gate: provenance (trusted, pinned manifest; transcript binding) | implemented, 8 tests | `test-d3.txt` | implemented, pending PA |
| PA-CD-12 | identity gate: listening rules (distinct, distributed, ambiguity, offset lock) | implemented, 6 tests | `test-d3.txt` | implemented, pending PA |
| PA-CD-13 | validator: identity allowlist, finite, EOF, markers | implemented, tests pass | `test-d3.txt` | implemented, pending PA |
| PA-CD-14 | validator: structural vs semantic; coverage gaming | implemented; small perfect subset not qualified | `test-d3.txt` | implemented, pending PA |
| PA-CD-15 | browser measurement | same-rate controls, calibration and validation, uncertainty separated, repeats with direction and cold/warm, 2×, drift, strict propagation. **Firefox BLOCKED, WebKit UNVERIFIED, 44.1/8 kHz UNVERIFIED** | `engines/` | partially resolved |
| PA-CD-16 | export hardening | 27/27 (run 2); fixture defect in run 1 disclosed | `export/` | implemented, pending PA |
| PA-CD-17 | resources / cleanup | `safe_cleanup.py`; workspace-only temporary files; kill-safe A2 | §10 | implemented, pending PA |

### 11.2 Carried forward unchanged

- **PA-B1-01, PA-B1-02, PA-B1-03: OPEN.**
- PA-G0-01 incomplete mission · PA-G0-02 missing Genesis diagnostic evidence · PA-G0-03 storage budget assumptions · PA-G0-04 reading-progress reconciliation · PA-G0-05 existing architectural findings: **kept as the PA defined them.**

### 11.3 New this round

- **C3-F1:** A1 Q-10 FAIL is reproducible, and its cause is isolated to retained inner ID3 tags.
- **C3-F2:** retained inner Info frames shift every boundary by one frame.
- **C3-F3:** Firefox audio environment BLOCKED.
- **C3-F4:** WebKit-GTK headless is unsuitable as a timing reference.
- **C3-F5:** cue-level timing does not meet 0.5 s.
- **C3-F6:** four harness defects, all found by my own review and corrected with prior runs preserved:
  - the export throttle fixture;
  - Range small-file expectations;
  - the A2 SIGTERM gap;
  - E3 being a no-op.

## 12. Stop conditions

| Condition | Triggered? |
|---|---|
| Mission-wide: authorization breach, unsafe cleanup, shared resource-safety failure, evidence-integrity failure | **None** |
| Path-level: newly discovered mandatory failure | A1 Q-10 reproduces the C/D-2 stop. A1 packaging is not eligible |
| Path-level: identity changes, invalid validator acceptance, unsafe output, resource violations | None |

## 13. PO decisions requested

1. **D-1 Packaging direction:** accept A2 as the candidate for concatenated assets, conditional on D-2 and D-3, and decide whether a later mission may design its productionization. A1 stays ineligible.
2. **D-2 Firefox evidence:** choose one of:
   - (a) authorize a PulseAudio null sink in a **test-only** container image (new package, one external download);
   - (b) authorize manual or real-device runs;
   - (c) accept Firefox as UNVERIFIED.
3. **D-3 Safari / WebKit evidence:** real Safari/iOS device testing is the meaningful reference. Choose: authorize it, or accept UNVERIFIED.
4. **D-4 44.1 kHz and 8 kHz:** authorize improved instrumentation (an AudioWorklet capture, longer snippets) to bring u below 10 ms, or accept UNVERIFIED for those rates. The criterion stays at 50 ms.
5. **D-5 Q-5:** rule on the proposed disposition in §7.
6. **D-6 Phrase timing:** authorize the bounded B-vs-C pilot (2–3 short local books), or accept the current precision.
7. **D-7 Recording identity:** provide trusted manifests and/or listening sessions for real books. Without them, no real-book semantic qualification is possible.

## 14. Recommended next mission

**C/D-4: cross-engine closure for A2.** Scope depends on D-2, D-3 and D-4:
- Firefox and Safari evidence;
- sub-10 ms calibration at 44.1 and 8 kHz;
- a repeat of the A2 Q-10/Q-11 matrix.

Optionally, the timing pilot if D-6 is authorized. Production packaging, export execution and any sync-map change stay out of scope until PA review.
