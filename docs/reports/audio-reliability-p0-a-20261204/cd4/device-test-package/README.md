# C/D-4 §6: supervised Safari, iOS and native-player test package (operator-executable)

**Status:** prepared, **NOT RUN**. No device was used, and nothing was deployed or exposed to the internet.

**Not authorized:** application changes, a public or internet-exposed test server, device purchases. The PO may not own every device; each row below is optional and reported separately. A missing device is **NOT RUN**, never PASS.

## 1. What this package measures, and what it does not

| Mode | Tool | What it can establish | What it cannot |
|---|---|---|---|
| **Instrumented browser** (macOS Safari, iOS Safari) | `probe.html`: the same in-page measurement as the Playwright harness (AudioWorklet capture, element-clock fit, content located in the reference decode) | decoded-content seek landing, boundaries, 2×, end, duration, with measured uncertainty, like Chromium/Firefox | native-app behaviour; anything if the page cannot capture audio (then BLOCKED) |
| **Manual browser observation** | `manual-observation.html` | coarse: playback resumed at about the expected words; duration shown; end behaviour | **millisecond accuracy, never** |
| **Native player** (iOS Files / Quick Look, Android default file player) | `manual-observation.html` | coarse OS-decoder behaviour (AVFoundation / MediaCodec) | Noetia app behaviour; millisecond accuracy |
| **Noetia native apps** | — | **not covered:** the apps stream through the API from a serving environment, and none is authorized for these test files | — |

## 2. Minimum equipment and actions

| Row | Needs | Operator actions |
|---|---|---|
| S-mac (recommended) | a Mac with Safari, Python 3 (preinstalled), the bundle folder (≈ 65 MB) copied from the development VM | run `python3 -m http.server 8000 --bind 127.0.0.1` in the folder; open `http://localhost:8000/probe.html`; allow auto-play for localhost; press Start (15–25 min); download the JSON; also fill `manual-observation.html` once |
| S-ios (optional) | an iPhone or iPad; a way to reach the bundle **without internet exposure** | needs PO approval of a **LAN-only** temporary server: Mac or VM bound to its private LAN address, firewall closed to everything else, stopped after the session. Without that approval: **NOT RUN** for iOS Safari; do only N-ios |
| N-ios (optional) | iPhone/iPad; copy `filipenses-localdev.A2v2.mp3` and `.A1.mp3` to the Files app (AirDrop or cable) | play in Files; fill `manual-observation.html` (on any computer) |
| N-android (optional) | an Android phone; copy the same two files | play with the default file player; fill the manual form |

**Total minimum:** one Mac, about 45 minutes. Every other row is optional.

## 3. Fixtures (exact hashes)

Full list with SHA-256: [`bundle-manifest.json`](bundle-manifest.json) (audio not in GitHub). Key files:

| File | Role |
|---|---|
| `filipenses-localdev.A2v2.mp3` | A2 v2 candidate (header `LAME-A2v2`), concatenated, 4 chapters, 993.83 s |
| `filipenses-localdev.A1.mp3` | A1 reference (FFmpeg copy), known Chromium Q-10 FAIL |
| `N-…A2v2`, `J-…A2v2` | synthetic MPEG-2 24 kHz / MPEG-1 44.1 kHz candidates |
| `W22a`, `W22b`, `W24a`, `W44a` (PCM WAV) | **calibration** controls: no encoder delay, exact seeking. They measure instrumentation latency only |
| `I`, `S22b`, `S24`, `S24c`, `K`, `S44b` (MP3 single files) | known-good MP3 subjects: reveal engine-wide MP3 seek behaviour (C/D-4 finding C4-F1) |
| `*.served.ref.pcm` | independent reference decodes (source as served) |

**Before starting:** check the folder's hashes against `bundle-manifest.json` (`shasum -a 256 *`). On any mismatch, STOP.

## 4. Seek targets and expected observations (Filipenses)

`bundle-manifest.json → filipenses_targets` lists each seek target, the transcript text around it and the next phrase start. The manual form shows the same list.

**Expected for A2v2:**
- playback resumes inside the listed phrase;
- reported duration ≈ 16:33.8;
- 2× across 280.0 s is smooth, with no repeat;
- playback stops at the end, without a restart.

**For A1:** the same, except duration ≈ 16:33.9; manually, A1 cannot be told apart from A2.

## 5. Evidence forms

- `nem027-probe-results.json` (instrumented): evaluated with `harness/cd4/engines/engine_report.py`, the same rules as the other engines.
- `nem027-manual-observation.json`: tabulated as manual, coarse evidence.
- The operator records the device model, OS version, browser/player version and date in the form.

## 6. STOP conditions

- A hash mismatch.
- Any request to make a server reachable beyond `127.0.0.1` or an approved private LAN address.
- Any login, upload or app installation being needed.
- The probe reports `secure: false` or `BLOCKED` for every file: stop and report. Do not retry repeatedly.
- The device overheats, or battery saver throttles playback: note it and stop.

## 7. Building the bundle (development VM)

```
python3 -I harness/cd4/device/make_device_package.py <harness> /home/carloskfe/nem027-cd/work/engine-staging-cd4 \
  /home/carloskfe/nem027-cd/work/device-bundle-cd4 cd4/device-test-package/bundle-manifest.json transcriptions/filipenses.merged.vtt
```

The bundle stays in the supervised workspace until the operator copies it. It is removed afterwards with the enumerated cleanup (`.bundle-files.json`).
