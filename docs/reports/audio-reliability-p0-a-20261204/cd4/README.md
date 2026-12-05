# NEM-027 — Mission C/D-4: Cross-Engine Qualification and Timing Pilot Readiness

**Status:** REVIEW. Executed under the PO authorization of 2026-12-04 (Option A), from PA-reviewed HEAD `32e43fd`. PR #98 stays **Draft**. Nothing was merged, deployed, or run against production or staging.

**No PA acceptance is claimed.** Every disposition below is a proposal awaiting independent PA review.

States used: PASS, FAIL, UNVERIFIED, NOT RUN, NOT APPLICABLE, BLOCKED.

## 0. Summary

1. **C4-F1 (new, engine-level): Chromium lands every mid-file MP3 seek about 1,105 samples early, on every MP3, including untouched single-file controls.**
   - The offset is independent of packaging: A1, A2 v2 and the original single files all show it.
   - It is ≈ 50 ms at 22.05 kHz, 47 ms at 24 kHz, 25 ms at 44.1 kHz and 140 ms at 8 kHz.
   - Against the unchanged 50 ms criterion:
     - **8 kHz: FAIL on every MP3.**
     - **22.05 kHz: FAIL or UNVERIFIED on every MP3**, controls included; Filipenses A2 v2 is 50.1–50.4 ms with u = 0.4 ms.
     - **24 and 44.1 kHz: PASS.**
   - The C/D-3 "A2 passes Chromium Q-10" result came from MP3-relative calibration, which absorbed this offset. In absolute terms it does not hold. §5.3.
2. **Instrumentation C4-2 is valid on Chromium and Firefox at all four rates.**
   - The PCM WAV calibration controls pass validation at 8, 22.05, 24 and 44.1 kHz on both engines.
   - u ≤ 3.8 ms (Chromium) and ≤ 5.3 ms (Firefox), under the 10 ms gate.
3. **Firefox (C4-1) now produces evidence.** It runs through a test-only PulseAudio null-sink image, using the authorized minimal package download: 9 packages, 2,186 kB, from archive.ubuntu.com.
   - **A2 v2 on Firefox:**
     - every measured seek on Filipenses lands +22…+30 ms → PASS;
     - the 1 s target is UNVERIFIED (content not located), so the file stays UNVERIFIED;
     - duration exact, 2× continuous across the boundary, end correct;
     - J and N A2 v2: PASS;
     - **8 kHz: FAIL**, as for the untouched 8 kHz controls (≈ +75 ms).
4. **WebKit-GTK: path STOPPED after bounded remediation (§11).**
   - The autoplay block was fixed with a trusted-click unlock.
   - Cold seeks measure, but every warm seek times out.
   - WebKit-GTK provides no evidence. It is not a substitute for Safari in any case.
5. **A1 stays ineligible.**
   - Chromium Filipenses Q-10 FAIL (181 ms) and duration +102 ms.
   - Firefox Filipenses Q-10 FAIL (83 ms).
   - Firefox J A1: continuity broken at 3.42 s.
6. **A2 v2 hardening (PA-CD-18/20) is implemented and adversarially tested.**
   - 18/18 tests pass.
   - The offline matrix passes on all 21 valid inputs for both methods. All 17 invalid inputs are rejected by the pre-check **and** by A2 itself. No discrepancies; inputs unchanged.
7. **Header (PA-CD-19).**
   - A2 no longer writes `LAME3.100`.
   - The `LAME-A2v2` compatibility marker behaves identically to `LAME3.100` in FFmpeg, GStreamer, Chromium and Firefox.
   - The honest header shifts the start by +1,105 samples in FFmpeg and Chromium.
   - Firefox shows a header-dependent ≈ 26 ms seek offset; mechanism not established.
   - See [`header-assessment.md`](header-assessment.md).
8. **Q-5.** Recommended classification for A2 v2 Filipenses: **K0-provisional**. That is the maximum allowed before Safari and native-device evidence. §7.
9. **D items PA-CD-21/22/23** are implemented with 29 passing tests. Navigation is checked against hand-authored known-answer vectors. Unapproved boundary behaviour stays a proposal (P-NAV-1…4).
10. **The packages are prepared and NOT RUN:** device (§6), forced-alignment pilot (§8), listening and provenance (§9), export readiness (§10). The production gate stays **closed**.

**Overall A2 v2 classification: UNVERIFIED.** No candidate-caused FAIL on 22.05/24/44.1 kHz content. The 8 kHz and 22.05 kHz Q-10 outcomes are determined by engine behaviour that also affects untouched MP3 files.

**PO decision D4-1 is needed:** how Q-10 should treat engine-wide MP3 seek offsets (§13).

## 1. Changed-file inventory

All paths are relative to `docs/reports/audio-reliability-p0-a-20261204/`. C/D-1…3 files are unchanged.

**Commits:**

| SHA | Content |
|---|---|
| `646dbdd` | A2 v2 (safe paths, reservoir, header variants), its tests, safe cleanup, offline qualification, header study |
| `d02304c` | identity gate v4, transcript identity, validator v4, navigation vectors, tests |
| `1d41901` | listening, device, forced-alignment pilot, provenance and export-readiness packages |
| `4daef1e` | browser harness v5b, sink image definition, Chromium/Firefox/Range evidence, WebKit stop |
| `0a1c277` | consolidated report, header assessment §5, verification-failure test, L-4 benchmark, cleanup evidence |
| *(following commit)* | mission record and report SHA references |

**Files:**

| Path | Purpose |
|---|---|
| `harness/cd4/a2_repack.py` | A2 v2: PA-CD-18 safe paths and publication, PA-CD-20 reservoir checks, PA-CD-19 header variants |
| `harness/cd4/test_a2v2.py` | 18 adversarial tests: paths, aliasing, clobbering, verification before publication, reservoir, header |
| `harness/cd4/safe_cleanup.py` | enumerated cleanup (`link:`, `dir:` entries; the whole list is validated first) |
| `harness/cd4/qualify_cd4.py`, `header_markers.py` | offline A1/A2 v2 Q matrix; header-variant study |
| `harness/cd4/bench_l4.sh` | Q-13 L-4 benchmark for A2 v2 |
| `harness/cd4/d/transcript_identity.py` | PA-CD-22 exact and canonical transcript identity |
| `harness/cd4/d/identity_gate_v4.py` | PA-CD-21 scoped recording identity |
| `harness/cd4/d/validator_v4.py`, `navigation_vectors.json`, `test_d4.py` | PA-CD-23 recursive identity, navigation vectors; 29 tests |
| `harness/cd4/engines/` | v5b instrumentation (`engines.mjs`, `capture-worklet.js`), staging, runner, report, Range, sink image, probes |
| `harness/cd4/device/`, `harness/cd4/listening/` | package generators and form templates |
| `cd4/header-assessment.md` | PA-CD-19 |
| `cd4/device-test-package/` | §6 operator package (README, bundle manifest with hashes) |
| `cd4/listening-package/` | §9 listening package (excerpts, form). The expected reference is sealed in `evidence/cd4/` |
| `cd4/fa-pilot-spec.md`, `cd4/provenance-spec.md`, `cd4/export-readiness.md` | §8, §9, §10 |
| `evidence/cd4/` | inputs manifest, resource log, test outputs, offline runs, engine evidence (incl. superseded runs), L-4 summary, cleanup listings |

No application source, migration, infrastructure or configuration file was changed.

## 2. Inputs

`evidence/cd4/inputs.manifest.json` lists 37 local inputs with SHA-256: L1 to L7. L6 adds extra single-file controls (S22c, S24c, S44c, S08c). L7 adds PCM WAV calibration controls, which are decodes of the synthetic controls, two per rate.

No external audio was downloaded. Audio is not committed to GitHub.

## 3. A2 v2 hardening

### 3.1 PA-CD-18: safe paths and publication

| Requirement | Implementation | Test |
|---|---|---|
| validated absolute paths; workspace containment; no symlink escapes | `check_paths`: absolute, `realpath` inside the workspace, no symlink at any component, `O_NOFOLLOW` | `test_relative_and_unnormalised`, `test_symlink_source_and_destination_dir` |
| distinct source and destination; no output in immutable directories | equal real paths rejected; `IMMUTABLE_ROOTS` (inputs, both repositories) refused | `test_identical_paths`, `test_destination_in_immutable_or_outside_workspace` |
| exclusive temporary file, no-clobber publication, existing destination rejected | tmp file `O_CREAT|O_EXCL|O_NOFOLLOW`, mode 0600; publication with `os.link` (fails if the destination exists), then unlink of the tmp file | `test_existing_destination_never_overwritten`, `test_preexisting_temporary_path`, `test_destination_appearing_before_publication` |
| inode / hard-link aliasing | source and destination identity compared by (dev, inode); a hard link to the source as destination is rejected | `test_hardlinked_source` |
| complete verification before publication | the tmp file is re-parsed: frame count, payload digest, parameters, single Info frame, header counts, delay/padding, tag CRC | `test_corrupted_temporary_never_published` (one byte flipped in the complete tmp file just before verification → rejected on the payload digest, nothing published, tmp removed); `test_valid_publication` |
| source identity across passes | (dev, ino, size, mtime_ns, ctime_ns, sha256) before pass 1, before pass 2 and before publication | `test_source_change_between_passes` |
| kill safety | SIGTERM/SIGINT → SystemExit → tmp file removed; no partial destination | `test_interrupted_write_leaves_nothing`; L-4 kill test (§5.6.1) |

**Result:** `evidence/cd4/test-a2v2.txt`, **18 tests OK** (run 6).
- Run 1 had two test-design errors, found and fixed; it is preserved as `test-a2v2.run1-test-defects.txt`.
- The A2 safety check also refused the first offline run, whose candidates lay outside the workspace. That run is preserved as `offline-a1-a2v2.run1-workspace-refused.*`, and the run was moved into the workspace.

### 3.2 PA-CD-20: reservoir

- **First frame:** `main_data_begin` > 0 is rejected.
- **Invalid references:** any `main_data_begin` larger than the bytes available is rejected.
- **Removed metadata followed by dependent frames:** any reservoir dependency that crosses a removed block is rejected.
- **Valid segment starts** (`main_data_begin` = 0 after a removed block) are accepted. These are the negative and positive fixtures in `test_a2v2.py`.
- **CRC-protected frames remain unsupported.** They are rejected by design. No CRC fixture is qualified.

### 3.3 Offline matrix (Q-1, 2, 3, 6, 8, 9, 14, P-1)

From `evidence/cd4/offline-a1-a2v2.json` (run 3):

| Check | A1 | A2 v2 |
|---|---|---|
| Q-1 header ↔ frames | PASS 21/21 | PASS 21/21 |
| Q-2 payload identity | PASS 21/21 | PASS 21/21 |
| Q-3 complete PCM vs source-as-served | PASS 21/21 | PASS 21/21 |
| Q-5 | MEASURED 21/21 | MEASURED 21/21 |
| Q-6 reservoir at segment starts | PASS 21/21 | PASS 21/21 |
| Q-8 retained metadata | INFO: inner ID3 and Info kept (Filipenses: 3 inner Info, 2,418 ID3 bytes) | INFO: none retained |
| Q-9 boundaries | PASS 21/21 | PASS 21/21 |
| Q-14 determinism | PASS 21/21 | PASS 21/21 |
| P-1 | PASS 21/21 | PASS 21/21 |
| Invalid inputs (17) | rejected by the pre-check | rejected by the pre-check **and** by A2's own validation |

Inputs were unchanged after the run. The staged browser candidates are byte-identical to these offline outputs.

## 4. Generated header (PA-CD-19)

See [`header-assessment.md`](header-assessment.md).

**Recommendation:** use `LAME-A2v2`. `LAME` is the tag-layout identifier that FFmpeg and GStreamer require before they read delay/padding. The remaining bytes identify A2, not a LAME release. A2 never claims LAME encoding in its provenance record.

**Browser evidence (§5 of the assessment):**
- Chromium and Firefox treat `LAME-A2v2` and `LAME3.100` identically: same duration and same seek errors within u.
- The honest header (`NEM27A2v2`) is not timeline-preserving in Chromium: duration +50 ms, and the beginning is UNVERIFIED at the threshold.
- Firefox is the exception: with the honest header its seeks land ≈ 0 ms, against ≈ +26 ms with LAME-style headers, and its duration is +26 ms.

## 5. Browser qualification

### 5.1 C4-1: Firefox audio environment

1. **Local capabilities first.** The Playwright v1.59.1 image has `libasound2` and `libpulse0` but no sound server. An ALSA `null` device did not work for Firefox (`probe-alsa-null.txt`).
2. **Authorized exception.** The test-only image `nem027-cd4-pw-sink:test` = Playwright v1.59.1 + `pulseaudio`, `pulseaudio-utils` and dependencies.
   - 9 packages: `pulseaudio 1:16.1+dfsg1-2ubuntu10.1`, plus the list in `sink-image-packages.txt`.
   - Download 2,186 kB from archive.ubuntu.com (Ubuntu noble archive); +8.9 MB installed.
   - Build log: `sink-image-build.log`.
   - The container runs a user-level PulseAudio with `module-null-sink`.
   - Not privileged; no host audio service touched; no credentials given to the download.
   - It is not an application dependency.
3. **Result.** Firefox plays and captures through the AudioWorklet (`probe-pulse-null.txt`).
   - Measured clock rate: Firefox 0.998–0.999, WebKit 1.0004.
   - Chromium ran slowed under pulse (0.61×), so Chromium uses the plain image (no sink needed).
4. **Footprint.** The test environment's dependency footprint is recorded separately in `sink-image-install-summary.txt`. The image is removed at cleanup (§12).

### 5.2 C4-2: instrumentation v5b

| Aspect | Implementation |
|---|---|
| Capture | AudioWorklet `nem027-cap`; every block carries its absolute frame index (no timer-based capture) |
| Element clock | (ctx.currentTime, element.currentTime) pairs every 15 ms; least-squares fit; RMS recorded (`fitRmsMaxS`) |
| Seek landing | delta = located decoded content position − fitted element time at the same capture frame, located by correlation against the independent reference decode |
| Calibration | **PCM WAV controls** (no encoder delay, no gapless logic, exact seeking), 2 per rate at 8, 22.05, 24 and 44.1 kHz. They measure instrumentation latency only. Validation: control medians agree within u, u ≤ 10 ms |
| Uncertainty | u = per-rate dispersion of the WAV seeks; per-target dispersion is reported separately |
| Repeats | per target: cold (fresh element) + forward, backward, forward again (warm) |
| Content | decoded content located against the reference; "not located" = UNVERIFIED, never PASS or FAIL |
| Drift | absolute error after each boundary, plus the boundary shift (before/after difference) |
| 2× | starting 2 s before a boundary, content located across the crossing |
| Beginning / end | calibrated start error; `ended` event and position |

**Margin rule (unchanged criterion):**
- **PASS** iff max|err| + u ≤ 50 ms, u ≤ 10 ms, and every repeat is usable.
- **FAIL** iff |err| − u > 50 ms with a validated calibration.
- Otherwise **UNVERIFIED**.

**Superseded and disclosed runs** (preserved under `evidence/cd4/engines/`):
- `smoke-v5-onset-superseded/`: the onset method followed the onset delay, so it was invalid.
- `superseded-full-run-mp3-calibration/`: started with MP3 controls as calibration, which absorbs the engine MP3 offset. It was stopped and replaced by WAV calibration.
- `smoke-chromium` exit hang: the proxy kept connections open; stopped and recorded in `resources.jsonl`.

**Calibration, full runs:**

| Engine | 8 kHz | 22.05 kHz | 24 kHz | 44.1 kHz |
|---|---|---|---|---|
| Chromium 147.0.7727.15 | +7.1 ms, u 3.8, PASS | +1.6 ms, u 0.4, PASS | +1.3 ms, u 0.6, PASS | +0.4 ms, u 0.3, PASS |
| Firefox 148.0.2 | +22.2 ms, u 4.3, PASS | +22.9 ms, u 5.1, PASS | +22.4 ms, u 4.0, PASS | +23.7 ms, u 5.3, PASS |
| WebKit-GTK | NOT RUN (path stopped, §5.5) | | | |

**Seeks on every WAV control:** max error ≤ 3.8 ms on Chromium and ≤ 5.3 ms on Firefox → Q-10 PASS.

**2×-content limit.** On some short controls (W08b, W24a, W44b; S44b, S24, S08c) the 2× content was not located. Those rows are UNVERIFIED, as an instrumentation limit, never PASS.

### 5.3 C4-F1: engine-wide MP3 seek offsets (absolute)

Median seek error on untouched single-file MP3 controls, error = landed − requested:

| Rate | Chromium | Samples | Firefox |
|---|---|---|---|
| 8 kHz (S08, S08c) | −104 / −141 ms | ≈ 1,120 | +35 ms median, max +75 ms |
| 22.05 kHz (I, S22b, S22c) | −50 … −51 ms | ≈ 1,105–1,125 | +22 … +27 ms |
| 24 kHz (S24, S24c) | −47 ms | ≈ 1,125 | +26 ms |
| 44.1 kHz (K, S44b, S44c) | −25 ms | ≈ 1,105 | +25 ms |

**Chromium.** Seeks land a constant ≈ 1,105 samples early, which matches encoder delay 576 + decoder delay 529.
- Playback from the start is correct: the beginning error is ≈ 0, so the gapless trim is honoured at time 0.
- The trim is not applied to the seek position.
- The same offset appears on A1, A2 v2 (every header) and the controls. **It is not caused by packaging.**

**Firefox.** Seeks on files whose header Firefox honours as gapless land ≈ +25 ms late at every rate.
- At 8 kHz that is one frame (576 samples ≈ 72 ms) at some targets.
- With the honest header, Firefox lands at ≈ 0.
- The mechanism is not determined, and this report does not claim one.

**Consequence for Q-10.** At 22.05 kHz, the rate of most Noetia audiobooks, no MP3 can pass Chromium Q-10 by margin, whatever the packaging. At 8 kHz every MP3 fails on both engines.
- Any fix lies in the application: for example, seek compensation in the player, or chapter-start metadata.
- That is outside this mission and needs PO decision D4-1.

### 5.4 Results per file (Q-10, Q-11, duration, boundaries)

Reports: `evidence/cd4/engines/chromium.report.{json,txt}`, `firefox.report.{json,txt}`. Error = landed − requested, in seconds.

**Concatenated candidates:**

| File | Chromium Q-10 (worst) | Chromium Q-11 | Chromium duration Δ | Firefox Q-10 (worst) | Firefox Q-11 | Firefox duration Δ |
|---|---|---|---|---|---|---|
| Filipenses A2 v2 (`LAME-A2v2`) | **UNVERIFIED** (0.0504; 5 targets within u of 50 ms, 3 PASS) | PASS | +0.024 | **UNVERIFIED** (1 s target content not located; other 7 PASS, ≤ 0.030) | PASS | 0.000 |
| Filipenses A2 v2 `lame-compat` | FAIL (0.0506 at 549 s) | UNVERIFIED | +0.024 | UNVERIFIED (1 s target) | PASS | 0.000 |
| Filipenses A2 v2 `honest` | FAIL (0.0506) | UNVERIFIED | +0.050 | PASS (0.029) | PASS | +0.026 |
| Filipenses A1 | **FAIL** (0.181) | FAIL | +0.102 | **FAIL** (0.083) | UNVERIFIED | +0.105 |
| Filipenses original (as served) | UNVERIFIED (content not located: different timeline) | FAIL | +0.446 | UNVERIFIED | FAIL | −713.8 (reported duration wrong) |
| J 44.1 kHz A2 v2 | PASS (0.026) | PASS | +0.012 | PASS (0.029) | PASS | 0.000 |
| J 44.1 kHz A1 | FAIL (0.0515) | PASS | +0.064 | FAIL (continuity broken at 3.42 s) | PASS | +0.065 |
| N 24 kHz A2 v2 | PASS (0.047) | PASS | +0.022 | PASS (0.029) | PASS | 0.000 |
| N 24 kHz A1 | FAIL (0.071) | PASS | +0.046 | PASS (0.027) | PASS | +0.048 |
| L 8 kHz A2 v2 | FAIL (0.141) | FAIL | +0.066 | FAIL (0.077) | PASS | 0.000 |
| L 8 kHz A1 | FAIL (0.140) | FAIL | +0.138 | FAIL (0.148) | FAIL | +0.144 |

**Absolute drift after each boundary (A2 v2 Filipenses):**
- Chromium: −0.050, −0.050, −0.024. The −24 ms in the last chapter is reproducible across all three header variants. It reflects that chapter's source encoding and stays inside C4-F1.
- Firefox: +0.026, +0.026, +0.026.
- **Boundary shifts are 0 on both engines.** There is no cumulative drift.

**2× across the boundary:**
- PASS for every A2 v2 and A1 concatenated file on both engines.
- The C/D-3 Chromium "2× crossing not demonstrated" is resolved.

**End behaviour:** PASS for every candidate.
- The original Filipenses ends wrongly on both engines; that is the known C/D-2 defect of the asset as served.

### 5.5 WebKit-GTK: path STOPPED

| Step | Result |
|---|---|
| Smoke (v5b) | `play()` rejected with `NotAllowedError` (autoplay policy); no measurement |
| Remediation 1 | diagnosis: `playRejectionNames` recorded, confirming autoplay |
| Remediation 2 | trusted-click unlock: playback works; cold seeks measure (WAV latency ≈ −1.16 s, spread 6 ms); **every warm seek on a played element times out** (no `seeked` within 10 s); `AbortError` × 5 |

**Decision:** `PATH_STOPPED_AFTER_BOUNDED_REMEDIATION` (resources.jsonl), as §11 of the brief requires. No further long runs. WebKit-GTK Q-10/Q-11: **NOT RUN** after the stop. Smoke evidence: `smoke/`, `smoke-wav/`, `webkit-remediation/`.

WebKit-GTK is not Safari. Safari remains covered only by the device package.

### 5.6 Q-12 Range and Q-13 L-4

**Q-12 HTTP Range** (`range.json`): **PASS** for all 5 A2 v2 files.

**Q-13 L-4** (`evidence/cd4/bench-l4-a2v2-summary.json`, Filipenses ×80, 636 MB): **PASS**, §5.6.1.

#### 5.6.1 L-4 benchmark

| Measure | A2 v2 (C/D-4) | A2 (C/D-3, for comparison) |
|---|---|---|
| Input | Filipenses ×80, 636,436,480 bytes | same |
| Repack elapsed / peak RSS | **82.0 s / 22.1 MiB** | 43.4 s / 23.0 MiB |
| Output | 636,083,782 bytes; 3,043,760 audio frames + 1 Info frame (182 bytes); `LAME-A2v2`, delay 576, padding 0; tag CRC verified | — |
| Verification before publication | yes (`verified_before_publication: true`) | no |
| Parse (bounded memory) | 14.6 s / 19.8 MiB, 0 errors | 19.8 MiB |
| Complete PCM vs source | **PASS**: 1,753,204,655 = 1,753,204,655 samples, identical (222.5 s, tree RSS 82 MiB) | PASS |
| Determinism | PASS (second run byte-identical) | PASS |
| No-clobber | PASS: rerun onto the existing output → rc 3, "destination exists", file unchanged | — |
| Kill in write phase | SIGTERM with 50,577,622 tmp bytes written → exit 143; **no tmp, no output left** | PASS |
| Cleanup | enumerated, rc 0 (`bench-l4-a2v2-cleanup.txt`) | — |

**Q-13 A2 v2: PASS.** It is slower than C/D-3 (82 s vs 43 s) because A2 v2 re-hashes the source between passes and re-parses the whole output before publication. Memory stays flat.

## 6. Q-1 … Q-14 cross-engine matrix (candidate classes)

Separation: **E** = engine or instrumentation limit, **U** = unsupported format, **C** = candidate failure.

| Check | A1 (FFmpeg stream copy) | A2 v2 (`LAME-A2v2`) |
|---|---|---|
| Q-1, Q-2, Q-3, Q-6, Q-9, Q-14, P-1 (offline) | PASS 21/21 | PASS 21/21 |
| Q-4 boundary content | FFmpeg PASS; Chromium shift 0; Firefox shift −26 ms at every boundary (consistent with the retained inner Info frames, C3-F2) **C** | FFmpeg PASS; Chromium shift 0; Firefox shift 0 |
| Q-5 | §7: not K0 (duration +102 ms) | §7: **K0-provisional** |
| Q-7 parameters | PASS (mixed parameters rejected) | PASS (rejected by pre-check and A2) |
| Q-8 metadata | INFO: inner ID3/Info retained | INFO: none |
| **Q-10 seek** | Chromium **FAIL** (all rates) **C** + **E**; Firefox **FAIL** (Filipenses, J, 8 kHz) **C** | Chromium: 44.1/24 kHz PASS; 22.05 kHz UNVERIFIED (Filipenses) **E** (C4-F1); 8 kHz FAIL **E** (controls fail identically). Firefox: 44.1/24 kHz PASS; 22.05 kHz UNVERIFIED (Filipenses: one target not located) **E**, PASS (I); 8 kHz FAIL **E**. WebKit NOT RUN (stopped) |
| Q-11 continuous / 2× / end | Chromium FAIL (Filipenses, L); Firefox UNVERIFIED (Filipenses), FAIL (L) | Chromium PASS (Filipenses, J, N), FAIL (L 8 kHz) **E**; Firefox PASS (all 4) |
| Q-12 Range | PASS (C/D-3) | PASS (5/5) |
| Q-13 L-4 | PASS (C/D-3) | PASS (82 s, 22.1 MiB, PCM identical, deterministic, no-clobber, kill-safe) |
| Unsupported | CRC-protected frames **U**; mixed parameters **U** | CRC-protected frames **U**; mixed parameters **U** |
| **Overall** | **FAIL** (candidate Q-10, Q-4 on Firefox) | **UNVERIFIED**: no candidate failure; Q-10 bounded by engine behaviour (C4-F1); Safari/native NOT RUN |

## 7. Q-5 disposition recommendation (for PA)

**Contract (as conditionally accepted):** K0 = packaging reproduces the **source-as-served** decoded timeline.

**Evidence for A2 v2 Filipenses:**
- **FFmpeg:** complete PCM identical to the source as served (Q-3, 21,913,967 samples).
- **GStreamer:** gapless; duration = reference.
- **Chromium:** beginning PASS; duration +24 ms (one frame); boundary shifts 0.
- **Firefox:** beginning PASS; duration exact; boundary shifts 0.
- Seek offsets come from the engine (C4-F1), not from the timeline: the untouched controls show the same.

**Recommendation:**
1. **A2 v2 Filipenses: K0-provisional.** This is the maximum before Safari and native-device evidence, as the brief requires. It is not a universal Q-5 PASS.
2. **A1: not K0.** Duration +102/+105 ms, and the inner Info frames shift each boundary on Firefox.
3. **K2 (Ephesians/Philippians):** **NOT RUN.** An independently established replacement timeline is needed, and none exists locally. No classification is proposed.
4. Promotion from K0-provisional to K0 requires the device package (§6), at minimum Safari macOS instrumented, plus a PA decision on C4-F1.

## 8. D: recording identity, transcript identity, validator

### 8.1 PA-CD-21: scoped recording identity (`identity_gate_v4.py`)

**Scope states:**
- `UNVERIFIED`
- `CONTRADICTED`
- `VERIFIED_SAMPLED_REGIONS`, with exact time ranges per segment
- `VERIFIED_PROVENANCE`, from a trusted, pinned record

**Every scope is bound to:**
- the asset payload SHA-256;
- the transcript's canonical SHA-256;
- the segment identity;
- the time ranges;
- the origin (listening / trusted record);
- the uncertainty.

`timestamp_accuracy_established` is always false.

**Validator v4 enforces the scope:**
- a scope bound to a different asset or transcript is rejected;
- `VERIFIED_SAMPLED_REGIONS` gives at most the verdict **"SAMPLED REGIONS ONLY"**, never QUALIFIED;
- `CONTRADICTED` blocks qualification.

### 8.2 PA-CD-22: transcript identity (`transcript_identity.py`)

- Exact SHA-256 of the transcript bytes, and the canonical SHA-256 under `nem027-vtt-parser/1`.
- **Canonicalization rules (`CANONICAL_RULES`):**
  - UTF-8 decode with the BOM removed; line endings normalised;
  - the WEBVTT header and NOTE/STYLE/REGION blocks ignored; cue identifiers and cue settings ignored;
  - timestamps → integer milliseconds (round half up on any 4th+ fractional digit);
  - cue text lines joined with one space, internal whitespace collapsed, Unicode NFC;
  - cues kept in file order; the canonical form is a compact JSON array of `[start_ms, end_ms, text]`.
- **Tests:**
  - formatting changes (CRLF, extra blank lines, identifiers) → same canonical, different exact digest;
  - a sub-precision timestamp change → same canonical;
  - a ≥ 1 ms change or a text substitution → different canonical;
  - a different parser version → identities not comparable.
- A rounding defect in the test renderer was found and fixed (integer arithmetic).

### 8.3 PA-CD-23: recursive identity and navigation (`validator_v4.py`)

**Identity comparison:**
- `strict_diff` / `identity_ok`: recursive and type-sensitive (`1` ≠ `1.0` ≠ `True`), lists compared in order.
- M-7 is retained, and structural validation stays separate from semantic validation.

**Known-answer navigation vectors** (`navigation_vectors.json`) are hand-authored, independently of the navigator code. They cover:
- chapter transitions;
- consecutive unmatched phrases;
- headings and separators;
- repeated passages;
- both directions;
- beginning and end boundaries (F1, F2, F2 with an unreachable start).

D-1 and D-2 behaviour is validated against them. Unapproved boundary behaviour stays a **proposal** (P-NAV-1…4; P-NAV-3 is positional from non-narrated phrases).

**Result:** `evidence/cd4/test-d4.txt`, 29 tests OK.

## 9. Device, forced-alignment, listening and provenance packages

| Package | Location | State |
|---|---|---|
| Safari/iOS/native operator package (§6 of the brief) | [`device-test-package/`](device-test-package/README.md): hashes, delivery, expected observations, seek targets, speed and end checks, forms, STOP conditions, equipment inventory; instrumented vs manual vs native separated; manual is never millisecond evidence | prepared, **NOT RUN** |
| Forced-alignment pilot (§8 of the brief) | [`fa-pilot-spec.md`](fa-pilot-spec.md): MFA primary, WhisperX secondary, MMS_FA excluded (CC-BY-NC licence), aeneas not recommended (AGPL); Filipenses only available locally (Santiago and an English input: not available); exact commands, model sizes, ≤ 2 GiB, ground-truth method and metrics; separately authorizable mission | prepared, **NOT RUN**; no aligner installed, no model downloaded |
| Listening package (§9) | [`listening-package/`](listening-package/): 12 excerpts of ≈ 4 s (3 per segment) for Filipenses A2 v2, asset hash, segment identity, ranges, first-word timing method, form; expected words sealed in `evidence/cd4/listening-expected-reference.sealed.json` (sha256 `6a183a2f…bd97f`), not shown to the listener | prepared, **NOT RUN** |
| Provenance manifest specification | [`provenance-spec.md`](provenance-spec.md); no provenance invented | prepared |

## 10. Export readiness

See [`export-readiness.md`](export-readiness.md): final local review of the export tool (sha `4771512c…aa390`) and a proposed bounded, plan-only production preflight.

**Open item R-1:** a default-credential fallback (`minioadmin`) in the tool must be removed before any production use.

**The gate stays closed.**

## 11. Resources and authorization

**Heavy work.** All heavy work ran under `harness/cd2/supervise.py`, one job at a time, with one browser engine at a time (`evidence/cd4/resources.jsonl`).

| Job | Elapsed | Peak process RSS | Peak container | Workdir growth |
|---|---|---|---|---|
| L-4 PCM compare | 222.5 s | 54.8 MiB (tree 82 MiB) | — | 0 |
| Chromium full suite | 2,723 s | 33 MiB (driver) | 961 MiB | 0 |
| Firefox full suite | 2,795 s | 33 MiB | 1,444 MiB | 0 |
| Offline A1/A2 v2 (run 3) | 74 s | 54 MiB | — | 54 MB |
| L-4 A2 v2 repack | 82 s | 22.1 MiB | — | 636 MB |
| L-4 parse | 14.6 s | 19.8 MiB | — | 0 |

**Limits respected:**
- packaging ≤ 256 MiB RSS (max 22.1 MiB);
- working storage ≤ 8 GB;
- host gate `2W + 2 GiB` checked at every start;
- zero paid services, zero production transfer, zero external audio transfer.

**One authorized package download:** §5.1. No aligner was installed and no model was downloaded.

**Stop records:**
- `cd4-smoke-chromium` (exit hang, fixed);
- `cd4-engine-chromium` (superseded by WAV calibration);
- `cd4-engine-webkit` (path stopped).

## 12. Cleanup

Every removal used `harness/cd4/safe_cleanup.py` with an enumerated, pre-validated list. No deletion-safety warning was bypassed. Listings are in `evidence/cd4/*cleanup*.txt`.

| Item | Action | Evidence |
|---|---|---|
| A2 test workspace `work/a2v2-tests` | removed by the suite's `tearDownModule` (every run) | `test-a2v2*.txt` |
| L-4 bench `work/bench-l4-cd4` (7 files, 1.27 GB) | removed | `bench-l4-a2v2-cleanup.txt` |
| Engine staging v1 | removed before v2 | `engine-staging-v1-cleanup.txt` |
| Engine staging v2 `work/engine-staging-cd4` (57 files + dir) and candidates `work/candidates-cd4` (66 files + 4 dirs) | removed: 123 files, 5 dirs, rc 0 | `cd4-final-cleanup.txt` |
| Header-study candidates (run 2) | removed | `candidates-run2-cleanup.txt` |
| Test-only image `nem027-cd4-pw-sink:test` (sha256:284d4fbb…, 3.42 GB) | `docker rmi`; no nem027-cd4 image, container or network remains | `sink-image-removal.txt` |
| **Device bundle `work/device-bundle-cd4` (27 files, 63 MB)** | **retained** for the operator (§9, D4-4); removal list `.bundle-files.json` ready | `device-test-package/bundle-manifest.json` |
| Pre-existing C/D-1…3 workspace folders, `work/adversarial-metadata` | unchanged | — |

The Playwright base image was pre-existing and is unchanged.

## 13. Findings and dependency register

### 13.1 PA-CD-01 … 23 (proposals; none self-accepted)

| ID | Subject | C/D-4 disposition | Evidence | State |
|---|---|---|---|---|
| PA-CD-01 | spf / duration semantics | Q-1 PASS 21/21 for both methods | `offline-a1-a2v2.json` | resolved, pending PA |
| PA-CD-02 | TOC / functional seek | measured in absolute terms; A1 FAIL; A2 v2 bounded by C4-F1 | `engines/*.report.json` | open on C4-F1 |
| PA-CD-03 | identity gate leniency | superseded by gate v4 (PA-CD-21) | `test-d4.txt` | pending PA |
| PA-CD-04 | 98 % retranscription rule | unchanged since C/D-3 | `../cd3/` | pending PA |
| PA-CD-05 | validator independence | superseded by validator v4 (PA-CD-23) | `test-d4.txt` | pending PA |
| PA-CD-06 | shared lock | superseded by PA-CD-09 | — | superseded |
| PA-CD-07 | bounded-memory parser | L-4 parse 19.8 MiB | `resources.jsonl` | resolved, pending PA |
| PA-CD-08 | decoder failure cannot PASS | reused for Q-3 and L-4 | `offline-a1-a2v2.json` | resolved, pending PA |
| PA-CD-09 | enforced resource supervisor | all heavy work supervised | `resources.jsonl` | resolved, pending PA |
| PA-CD-10 | strict metadata | 17 invalid inputs rejected by both layers; CRC frames unsupported (NOT RUN) | `offline-a1-a2v2.json` | resolved except CRC |
| PA-CD-11 | provenance | gate v4 trusted-record scope (`VERIFIED_PROVENANCE`); provenance spec | `test-d4.txt`, `provenance-spec.md` | implemented, pending PA |
| PA-CD-12 | listening evidence | gate v4 listening scope (`VERIFIED_SAMPLED_REGIONS`); listening package prepared | `test-d4.txt`, `listening-package/` | implemented; sessions NOT RUN |
| PA-CD-13 | identity validation | validator v4 binding + recursive identity | `test-d4.txt` | implemented, pending PA |
| PA-CD-14 | semantic validation and coverage | structural vs semantic kept; sampled scope never QUALIFIED | `test-d4.txt` | implemented, pending PA |
| PA-CD-15 | browser measurement | v5b: WAV calibration valid at 4 rates on 2 engines; WebKit stopped | `engines/` | resolved for Chromium/Firefox; WebKit NOT RUN |
| PA-CD-16 | export hardening | unchanged; readiness review in `export-readiness.md` (R-1 open) | `export-readiness.md` | pending PA |
| PA-CD-17 | resources / cleanup | extended `safe_cleanup.py` | §11, §12 | implemented, pending PA |
| PA-CD-18 | A2 safe paths and publication | implemented, 18 tests; L-4 no-clobber and kill PASS | `test-a2v2.txt` | implemented, pending PA |
| PA-CD-19 | generated header | `LAME-A2v2` marker; assessment with decoder and browser evidence | `header-assessment.md` | recommendation, pending PA |
| PA-CD-20 | reservoir | first frame, invalid references, cross-removed dependencies; CRC unsupported | `test-a2v2.txt` | implemented, pending PA |
| PA-CD-21 | scoped recording identity | gate v4 + validator enforcement | `test-d4.txt` | implemented, pending PA |
| PA-CD-22 | exact + canonical transcript identity | implemented with parser version and rules | `test-d4.txt` | implemented, pending PA |
| PA-CD-23 | recursive identity; navigation vectors | implemented; P-NAV-1…4 proposals | `test-d4.txt` | implemented, pending PA |

### 13.2 Carried forward unchanged

- **PA-B1-01, PA-B1-02, PA-B1-03: OPEN.**
- PA-G0-01 incomplete mission · PA-G0-02 missing Genesis diagnostic evidence · PA-G0-03 storage budget assumptions · PA-G0-04 reading-progress reconciliation · PA-G0-05 existing architectural findings: **kept with their original identifiers.**

### 13.3 New this round

- **C4-F1:** Chromium lands mid-file MP3 seeks ≈ 1,105 samples early on every MP3 (§5.3).
- **C4-F2:** Firefox lands ≈ +25 ms late on MP3s with honoured gapless headers; ≈ 0 with the honest header.
- **C4-F3:** 8 kHz MP3 fails Q-10 on both engines regardless of packaging.
- **C4-F4:** WebKit-GTK warm seeks time out after the autoplay unlock: path stopped.
- **C4-F5:** the C/D-3 Chromium A2 Q-10 PASS was relative to MP3 controls and is superseded by the absolute result.
- **C4-F6: own defects found and corrected, earlier runs preserved:**
  - v5 onset method;
  - smoke exit hang;
  - MP3-control calibration;
  - offline run 1 outside the workspace;
  - test-a2v2 run 1 test-design errors;
  - the verification-failure test (runs 4 and 5: the corruption was injected where the write buffer overwrote it; moved to just before verification, run 6 OK);
  - `render_vtt` rounding.

### 13.4 Dependencies

**Promotion of A2 v2 beyond UNVERIFIED depends on:**
- D4-1 (the Q-10 treatment of engine offsets);
- device evidence (§6);
- PA review of PA-CD-18…20.

**Real-book semantic qualification depends on:**
- listening sessions or trusted provenance (D-7);
- the forced-alignment pilot authorization.

## 14. Stop conditions

| Condition | Triggered? |
|---|---|
| Mission-wide: authorization breach, unsafe cleanup, shared resource-safety failure, evidence-integrity failure | **None** |
| Path: insufficient measurement validity | **WebKit-GTK: yes → path stopped** after bounded remediation |
| Path: newly discovered mandatory failure | C4-F1 / C4-F3 are engine-level. They were reported, not worked around. A1 remains ineligible |
| Path: identity contradictions, unsafe output, resource violations | None |

## 15. PO decisions requested

1. **D4-1 Q-10 and engine MP3 offsets (C4-F1/F3).** Choose one:
   - (a) keep Q-10 absolute: no 22.05 kHz or 8 kHz MP3 can pass on Chromium, so a separately authorized player-side seek compensation mission is needed;
   - (b) evaluate packaging Q-10 relative to same-engine untouched MP3 controls, with the absolute offset tracked as an application finding;
   - (c) other.
2. **D4-2 Header.** Accept `LAME-A2v2` as A2's compatibility marker, or require the honest header and accept its +1,105-sample start shift.
3. **D4-3 Q-5.** Rule on K0-provisional for A2 v2 Filipenses (§7).
4. **D4-4 Device evidence.** Authorize execution of the device package (macOS Safari minimum). iOS Safari needs a LAN-only server approval, or iOS stays NOT RUN.
5. **D4-5 WebKit-GTK.** Accept NOT RUN (recommended), or authorize a further bounded investigation.
6. **D4-6 Forced-alignment pilot.** Authorize the separate mission in `fa-pilot-spec.md` (package installs and model download within its stated limits), or defer it.
7. **D4-7 Listening and provenance.** Schedule the 12-excerpt Filipenses session, and provide trusted manifests where available.
8. **D4-8 Export.** Authorize fixing R-1 and the plan-only preflight, or keep the gate closed (the current state).

## 16. Recommended next mission

**C/D-5, depending on D4-1:**
- (a) a player-side seek compensation design, specification only, with an application change under its own mission;
- (b) closing A2 v2 qualification with relative Q-10.

**In either case:**
- device-package execution;
- the listening session.

**Optionally:** the forced-alignment pilot (D4-6).

Production packaging, export execution and any sync-map change remain out of scope.
