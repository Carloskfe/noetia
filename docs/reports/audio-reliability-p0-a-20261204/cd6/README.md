# NEM-027 — Mission C/D-6: Qualification Closure and Operator Support

**Status:** REVIEW. All available local work is complete. **STOPPED at the operator-evidence gate.**
- Executed under PO Option A (2026-12-04) from PA-reviewed HEAD `7829e41`. PR #98 stays **Draft**.
- No application source change, production access, FA-2, retranscription, merge or deployment.
- **No operator task was performed or simulated.** Every operator form input in tests is labelled synthetic and discarded.
- No PA acceptance is claimed.

## 0. Summary

1. **Targeted Firefox qualification** (D5-2).
   - The test-only sink image was recreated **entirely from the local build cache: 0 bytes downloaded** (budget 3 MB).
   - The packages are identical to C/D-4 (`pulseaudio`, `pulseaudio-utils`, `libpulse0` 1:16.1+dfsg1-2ubuntu10.1; 9 packages / 2,186 kB originally).
   - One run of Firefox 148.0.2 on the C/D-5 matched-control fixtures (re-staged byte-identical). Calibration PASS at 8 / 22.05 / 24 / 44.1 kHz (u ≤ 6.6 ms).
   - **Q-10U** (absolute, unchanged rule): Filipenses 22.05 kHz **PASS** (29.2 ms), J 44.1 kHz PASS, N 24 kHz PASS, **L 8 kHz FAIL** (74.7 ms).
   - **Q-10E** (new finding **C6-F1**): Firefox is also bimodal, about 0 near a file start and about +1 frame (+24…+28 ms) elsewhere.
   - **Q-10P:** 18 of 21 pairs neutral (≤ 71 samples); 3 Filipenses pairs at +1 frame, **all in the same direction**, all at junction positions (2 s after a segment boundary). They are not assumed independent of packaging (§2.3). 8 kHz: 1 neutral, **2 FAIL** in opposite directions (preserved).
2. **A2 classification** unchanged: conditional candidate for supported concatenated recordings; K0-provisional for local Filipenses only. 8 kHz is **not supported**: it fails on both engines, for candidate and control alike.
3. **Listening package:** re-verified 12/12 sample-exact; the offline form works with no network requests; expected words are concealed.
   - E11 is kept as a **negative-control diagnostic**.
   - A separately labelled, sealed **canonical-text reference** was added (sha256 `0996a77e…5fada07`).
   - The evaluator reports recording identity, transcript accuracy, canonical correspondence and timestamp accuracy separately.
4. **FA-1 package:** re-verified (4 WAV + form; sealed FA-0 commitment intact; no candidate timing in the form; the form's lock/pass behaviour checked offline).
   - On review the C/D-5 evaluator had **5 gaps**, corrected in `fa1_evaluate_v2.py` **before** any operator data. 7/7 logic tests pass on synthetic inputs.
5. **Prepared:** the conditional FA-2 proposal, device readiness, and the export review index (full source SHA-256 `95479b6a…ba03e`).

## 1. Recorded D5 dispositions

| ID | Disposition | C/D-6 action |
|---|---|---|
| D5-1 | conditionally accept the Q-10P criterion within tested rate/engine classes; preserve 8 kHz failures | applied to Firefox; 8 kHz FAILs preserved |
| D5-2 | one targeted Firefox run + minimal test-only sink download | done; **0 bytes downloaded** (cache) |
| D5-3 | application correction separately under E-1A | E-1A Draft PR #99 (architecture gate); nothing of it here |
| D5-4 | LAN-only iOS deferred | deferred; NOT RUN |
| D5-5 | FA-2 blocked until independent FA-1 review | blocked; proposal only |
| D5-6 | local FA experimentation accepted; production licensing review pending | recorded |
| D5-7 | preserve E11 as transcript-defect diagnostic + separate canonical reference | done (§3) |
| D5-8 | export r4 final review pending; production gate closed | review index (§6) |
| D5-9 | record the transcript defect without retranscription or map replacement | recorded (C5-F2 unchanged) |

## 2. Targeted Firefox Q-10P qualification

**Evidence:** `evidence/cd6/firefox/`, containing:
- `sink-image-rebuild.txt`;
- `firefox.json`, `firefox.report.{json,txt}`;
- `firefox.q10-layers.{json,txt}`;
- `q10p-match.json`.

### 2.1 Environment

- Rebuilt from the unchanged C/D-4 Dockerfile (sha256 `e470a758…`). Every layer came from the BuildKit cache: **0 bytes** downloaded this time.
- Package identities and versions were read from the image: equal to C/D-4. The original fetch was 2,186 kB from archive.ubuntu.com, which `/pkg-install.log` inside the image records.
- Incremental footprint over the Playwright base: 10.4 MB + 20.5 kB.
- The image was **removed** after the run. Retention was unnecessary because a rebuild costs 0 bytes while the build cache exists.
- Run: 1,390 s, container peak 1,074 MiB.

### 2.2 Results (Firefox 148.0.2)

**Calibration** (PCM WAV), validation PASS at every rate:

| Rate | Latency | u |
|---|---|---|
| 8 kHz | +22.0 ms | 6.6 ms |
| 22.05 kHz | +23.2 ms | 3.8 ms |
| 24 kHz | +23.2 ms | 5.7 ms |
| 44.1 kHz | +23.6 ms | 3.3 ms |

| Layer | 22.05 kHz (Filipenses) | 24 kHz (N) | 44.1 kHz (J) | 8 kHz (L) |
|---|---|---|---|---|
| **Q-10E** (controls) | +24.8 ms median; about 0 at 2 s into a file, +25…+28 ms elsewhere | +23.9 ms | +25.5 ms | bimodal: about 0 / +73 ms (one 8 kHz frame) |
| **Q-10P** (proposed rule, D5-1) | 12/12 PASS; 9 neutral (≤ 56 samples); **3 at +570 / +594 / +617 samples (+1 frame), candidate worse, all at T = boundary + 2 s** | 2/2 PASS, neutral | 4/4 PASS, neutral (≤ 71 samples) | 1 PASS (neutral); **2 FAIL**: −586 and +600 samples (opposite directions) |
| **Q-10U** (absolute, unchanged) | **PASS** (max 29.2 ms) | PASS (26.9 ms) | PASS (27.3 ms) | **FAIL** (74.7 ms) |

**Chromium for comparison** (C/D-5, unchanged): Q-10U Filipenses FAIL (51.1 ms); Q-10P PASS at 22.05 / 24 / 44.1 kHz; 8 kHz 2 FAIL.

### 2.3 Interpretation (no assumption of packaging independence)

- **C6-F1.** Firefox, like Chromium (C5-F1), lands in one of two modes. Here the mode is about 0 when the target is about 2 s into a file and about +1 frame elsewhere. This refines C4-F2: the earlier +25 ms reading was measured away from file starts.
- **The three non-neutral Filipenses pairs** are exactly the pairs where the control target sits 2 s into its own file, while the candidate target sits 282 / 550 / 763 s into the concatenated file.
  - The difference is consistent (+1 frame, candidate worse).
  - It follows file position, which **the packaging changes**. So it is **recorded as position-dependent and packaging-correlated, not dismissed as pure engine behaviour**.
  - It stays within the conditional criterion (|P| + u_P ≤ 33 ms) and within Q-10U (all candidate errors ≤ 29.2 ms).
- **8 kHz:** both FAILs are one 8 kHz frame, in opposite directions. **8 kHz is not supported**, even though the control fails similarly.
- **Q-10U on Firefox passes at 22.05 kHz** while it fails on Chromium. The end-to-end player requirement is therefore engine-specific (input to the E-1A engine-model work; no compensation is introduced).

## 3. Listening package and E11 protocol

| Check (`evidence/cd6/listening-package-verification.txt`, `form-checks/`) | Result |
|---|---|
| Asset identity | sha256 `c0ddf028…` = manifest |
| Every WAV exists; exact sample ranges vs a fresh full decode | **12/12 identical** (110,250 samples each) |
| File hashes, package listing, form hash | all match the manifest; no extra files |
| Offline form functionality (Chromium, `file://`, no network) | 12/12 hash verification; play + Space mark (asset time = file start + playback time); JSON download with 12 responses; **0 external requests** |
| Concealment | no expected cue text in the form (the only matching word, "todos", is the instruction "Selecciona **todos** los archivos") |
| Sealed transcript reference | unchanged (`6a183a2f…`) |

**E11 protocol (D5-7):**
- The transcript reference stays as a **negative control**: a mismatch there is expected.
- New sealed **canonical-text reference**: `evidence/cd6/e11-canonical-reference.SEALED.json`, sha256 `0996a77e49f3c36b4e5eba3f06c9fd63e6523937b03d9a475830c47285fada07`.
  - Six candidate chapter-4 phrases (190–200), located by chapter-anchored interpolation (a coarse locator, not an aligner result), plus a chapter-4 fallback.
  - Built by `harness/cd6/make_e11_canonical_reference.py`.
- `harness/cd6/listening_evaluate.py` separates four layers:
  1. recording identity: gate v5; at most VERIFIED_SAMPLED_REGIONS;
  2. transcript accuracy;
  3. canonical correspondence (E11);
  4. timestamp accuracy: not established.
- **E11 outcomes:**
  - `transcript_defect_recording_consistent_with_canonical_text`;
  - `unresolved_neither_reference_heard` (investigate; **not** proof of substitution);
  - `unexpected_transcript_match`.
- **Transcript binding.** The committed transcript is one merged file (exact sha `b315f842…`). The gate's per-segment transcripts are derived deterministically, and both digests are reported.

**Operator instruction and form path:** [`operator-instructions.md`](operator-instructions.md) §1. Form: `/home/carloskfe/nem027-cd/work/listening-package-v2-cd5/listening-form-v2.html`.

## 4. FA-1 package, evaluator review, operator gate

| Check (`evidence/cd6/operator-packages-verification.txt`, `form-checks/`) | Result |
|---|---|
| 4 WAV files (hash, 992,250 samples, 22.05 kHz), form, file listing | all match |
| 16 phrases in the manifest | yes |
| Sealed FA-0 results vs the commitment in the manifest | **unchanged** |
| Candidate timings in the form | none |
| Offline form behaviour | 16 rows; **Lock pass 1 empties and hides the fields**; pass 2 is independent; JSON with both passes; 0 external requests |

**Evaluator review** (corrected before any interpretation; `harness/cd6/fa1_evaluate_v2.py`; the C/D-5 version is unchanged):

| # | Gap in the C/D-5 evaluator | Correction |
|---|---|---|
| D1 | no package-identity check | form version, phrase list and files must equal the package manifest |
| D2 | no completeness or range validation | both passes complete; narrated rows need 0 ≤ start < end ≤ 45 s and uncertainty ≥ 0; otherwise REFUSED with reasons |
| D3 | methods compared on different subsets | metrics also on the **identical** phrase set timed by A, B1 and B2 |
| D4 | no announcement-absorption assessment | errors tabulated against the sealed FA-0 quality flags per method |
| D5 | fixed 0.5 s recovery threshold | max(0.5 s proposal, reference uncertainty), reported per phrase |

Tests: `harness/cd6/test_cd6.py` **7/7** (synthetic inputs only).

**FA-1 evaluation: NOT RUN.** No operator evidence was received. **This is the operator-evidence STOP.**

Operator instructions: [`operator-instructions.md`](operator-instructions.md) §2. Form: `/home/carloskfe/nem027-cd/work/fa1-package-cd5/fa1-form.html`.

## 5. Conditional FA-2 proposal and device readiness

- **FA-2:** [`fa2-proposal.md`](fa2-proposal.md).
  - Announcement-aware segmentation; padded, overlapping windows; competing-estimate acceptance tied to the FA-1 reference uncertainty; whole-region windows for 176–214.
  - Confidence measures; rejection rules fixed only after FA-1 (the FA-0 thresholds are **not** assumed valid); phrase identity preservation; complete resource limits.
  - Nothing installed, downloaded or executed.
- **Devices:** [`operator-instructions.md`](operator-instructions.md) §3.
  - The bundle is re-verified: 46 files + 5 pages match.
  - Rows: Safari macOS (instrumented), Safari iOS (deferred, D5-4), Android and iOS native playback (manual only).
  - Each row is optional; every row is **NOT RUN**.

## 6. Export review index

See [`export-review-index.md`](export-review-index.md). Full source SHA-256: `95479b6af6c4a5ee70801c86492a2d0c8e871c962b6f9969a922a5ddc91ba03e`.

The index maps every requested review item to its line and its evidence. There was no development, because no new safety issue was found. The production gate stays closed.

## 7. Resources and cleanup

`evidence/cd6/resources.jsonl` (one heavy job at a time; one browser engine at a time):

| Job | Elapsed | Peak | Workdir growth |
|---|---|---|---|
| Q-10P re-staging | 11 s | 139 MiB process | 133 MB (removed) |
| Firefox run | 1,390 s | container 1,074 MiB | 0 |
| Form check (Chromium, offline) | 8.6 s | container 320 MiB | 0 |
| Evaluator tests | 0.2 s | 8 MiB | 0 |

**Limits respected:**
- downloads **0 bytes** (budget 3 MB);
- no acoustic model;
- zero production or external audio transfer;
- zero paid services.

**Cleanup** (`evidence/cd6/cleanup.txt`):
- staging removed (52 enumerated files + directory);
- test-only image removed;
- no Docker objects left.

**Kept for operators:** the listening package (2.6 MB), the FA-1 package (7.6 MB), the device bundle (107 MB).

## 8. Findings register

| ID | State after C/D-6 |
|---|---|
| PA-CD-01 … 14, 16 … 23 | unchanged from C/D-5 (see `cd5/README.md` §10) |
| PA-CD-15 browser measurement | Firefox re-validated (calibration PASS, 4 rates); WebKit discontinued |
| PA-CD-24 … 26 | implemented (C/D-5), pending PA |
| PA-CD-27 export r4 | review index; final independent review pending (D5-8) |
| PA-CD-28 alignment bias | FA-0 evidence; accuracy pending FA-1 (operator gate) |
| PA-CD-29 … 33 | application architecture: **E-1A** (Draft PR #99), not here |
| PA-B1-01 / 02 | open until independent acceptance of the E-1A evidence |
| PA-B1-03 | **open** |
| PA-G0-01 … 05 | original identifiers preserved |

**New:**
- **C6-F1:** Firefox MP3 landing is bimodal (about 0 near a file start, +1 frame elsewhere). It refines C4-F2.
- **C6-F2:** the Firefox Q-10P +1-frame pairs are packaging-correlated, through file position.
- **C6-F3:** the C/D-5 FA-1 evaluator had five gaps, corrected before use.

## 9. Changed-file inventory and commits

All paths are under `docs/reports/audio-reliability-p0-a-20261204/`. Nothing earlier is modified.

| Category | Files |
|---|---|
| Documents | `cd6/README.md`, `cd6/operator-instructions.md`, `cd6/fa2-proposal.md`, `cd6/export-review-index.md` |
| Harness | `harness/cd6/run-engine.sh` (copy of the C/D-4 runner, image and container names only), `make_e11_canonical_reference.py`, `listening_evaluate.py`, `fa1_evaluate_v2.py`, `test_cd6.py`, `form_check.mjs` |
| Evidence | `evidence/cd6/firefox/*`, `e11-canonical-reference.SEALED.json`, `listening-package-verification.txt`, `operator-packages-verification.txt`, `form-checks/{form-check-summary.json, form-check.console.txt}`, `test-cd6.txt`, `resources.jsonl`, `cleanup.txt` |

The commit is listed in the PR comment, because a commit cannot contain its own SHA.

**Test results:**
- `test_cd6.py`: 7/7.
- Firefox calibration: PASS at 4 rates.
- Form checks: PASS.

## 10. Operator-evidence gate (STOP)

**Pending operator actions:**
1. The listening session.
2. The FA-1 two-pass marking.
3. The optional device rows.

**After operator evidence:**
- run `listening_evaluate.py` and `fa1_evaluate_v2.py`;
- report under the separate layers and sample-level limits;
- FA-2 still needs its own authorization.
