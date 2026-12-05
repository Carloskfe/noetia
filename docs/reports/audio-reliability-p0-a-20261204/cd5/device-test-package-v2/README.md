# C/D-5 C5-3: available-device operator package v2 (supervised). **NOT RUN**

**Status:** prepared, **NOT RUN**.
- Nothing was deployed, exposed or installed, and no application change was made.
- The PO may not have every device. Each row is optional and reported separately. A missing device is **NOT RUN**, never PASS.
- Headless WebKit is not a substitute (D4-5).

**Supersedes** the C/D-4 bundle content (`cd4/device-test-package/`, kept as history). The bundle now carries the Q-10P matched controls, so Safari evidence can be split into Q-10E, Q-10P and Q-10U ([`../q10-layers.md`](../q10-layers.md)).

## 1. Evidence types (never mixed)

| Type | Tool | Can establish | Cannot establish |
|---|---|---|---|
| **Instrumented browser** (Safari macOS / iOS) | `probe.html`: the same in-page measurement as the Playwright harness (AudioWorklet capture, element-clock fit, decoded-content location, WAV calibration) | Q-10E (absolute, calibrated), Q-10P (candidate − matched control), Q-10U; boundaries, 2×, end, with measured uncertainty | anything if capture is unavailable (BLOCKED); native-app behaviour |
| **Manual browser observation** | `manual-observation.html` | coarse: resumes at about the expected words; duration shown; end behaviour | **millisecond accuracy, never** |
| **Native player** (iOS Files / Quick Look; Android default player) | `manual-observation.html` | coarse OS-decoder behaviour | Noetia app behaviour; millisecond accuracy |
| **Noetia apps** | — | not covered (they stream from a serving environment; none is authorized) | — |

## 2. Priority and equipment

| Priority | Row | Needs (no purchases) | Delivery |
|---|---|---|---|
| 1 | **S-mac** Safari on macOS | a Mac the PO already has; Python 3 (preinstalled) | copy the bundle (≈ 107 MB) by local means; `python3 -m http.server 8000 --bind 127.0.0.1` in the folder; open `http://localhost:8000/probe.html`; allow auto-play for localhost; press Start (≈ 25–40 min); download the JSON; fill `manual-observation.html` once |
| 2 | **S-ios** Safari on iOS | an iPhone/iPad and the Mac above | **only with the reviewed LAN-only configuration (§3) and explicit operator + PO authorization before any listener is opened.** Without it: NOT RUN |
| 3 | **N-android** default player | an Android phone the PO has | copy `filipenses-localdev.A2v2.mp3` by cable; play; manual form |
| 4 | **N-ios** Files / Quick Look | an iPhone/iPad | AirDrop or cable; play; manual form |

**Minimum:** one Mac for about 1 hour. Everything else is optional.

## 3. LAN-only configuration (for review; DO NOT open a listener without authorization)

| Control | Required setting |
|---|---|
| Network | a private home/office Wi-Fi the operator controls (WPA2/3). **Never** public, guest or hotel networks |
| Host | the Mac, serving the bundle folder only |
| Bind | the Mac's private address only: `python3 -m http.server 8000 --bind <192.168.x.y or 10.x.y.z>` (never `0.0.0.0`, never a public address) |
| Path | the bundle is placed in a randomly named subfolder (e.g. `openssl rand -hex 8`); the iPad opens `http://<private-ip>:8000/<random>/probe.html` |
| Firewall | macOS Application Firewall on. Allow incoming connections for the Python process only for the session, and confirm that no router port-forwarding exists for port 8000 |
| Duration | the server runs only during the session (≤ 2 h), is stopped with Ctrl-C immediately afterwards, and the allowance is removed |
| Content | test fixtures only (local Filipenses and synthetic audio); no credentials, no app, no user data |
| Logging | the terminal log of `http.server` (request lines) is kept as evidence; any request from an unknown address leads to STOP |

**Secure-context note.** AudioWorklet requires a secure context. `http://<private-ip>` is not one, so the instrumented probe will likely report BLOCKED on iOS. In that case only the manual iOS observation is valid. **No certificate setup or public tunnel is proposed.**

## 4. Fixtures

[`bundle-manifest.json`](bundle-manifest.json) lists all 46 media and reference files with SHA-256, plus the generated pages. The operator checks `shasum -a 256 *` against it. **Any mismatch: STOP.**

| Group | Files |
|---|---|
| Candidates (A2 v2, `LAME-A2v2`) | Filipenses (MPEG-2 22.05 kHz), J (MPEG-1 44.1 kHz), N (MPEG-2 24 kHz), L (MPEG-2.5 8 kHz) |
| Matched controls | `<source>.seg<k>.ctrlA2v2.mp3`: segment k's original bytes repacked by the same A2 v2 code (same frames, same header semantics); offsets in `q10p-match.json` |
| Calibration | `W08a/b`, `W22a/b`, `W24a/b`, `W44a/b` (PCM WAV) |
| References | `*.ref.pcm` / `*.served.ref.pcm` (independent decodes) |

**Manual seek targets (Filipenses).** These are in `bundle-manifest.json → filipenses_targets`. **Warning:** listed cue texts in segment 4 between about 780 s and 958 s are known transcript hallucinations (FA-0). Expect narration that differs from the listed text there; that is not a device fault.

## 5. Evidence forms and evaluation

- `nem027-probe-results.json` is evaluated with `harness/cd4/engines/engine_report.py` (unchanged rules), then `harness/cd5/engines/q10_layers.py` for Q-10E/P/U.
- `nem027-manual-observation.json` is tabulated as manual, coarse evidence.
- The operator records the device model, OS version, browser or player version, and the date.

## 6. STOP conditions

- A hash mismatch.
- Any need to bind beyond `127.0.0.1` without the §3 authorization.
- Any login, upload, app installation or public exposure being needed.
- The probe reports `secure: false` or BLOCKED for every file: stop, record it, do not retry.
- Overheating or battery-saver throttling.
- Any request from an unknown address during a LAN session.
