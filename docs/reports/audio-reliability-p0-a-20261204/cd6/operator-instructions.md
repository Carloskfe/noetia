# C/D-6: operator instructions (listening, FA-1, devices). **Operator-evidence gate: NOT RUN**

No observation has been made or simulated. Each package was re-verified in C/D-6:
- `evidence/cd6/listening-package-verification.txt`;
- `evidence/cd6/operator-packages-verification.txt`;
- the offline form behaviour check, `evidence/cd6/form-checks/`.

## 1. Listening session (12 excerpts, about 20 minutes)

**Form:** `/home/carloskfe/nem027-cd/work/listening-package-v2-cd5/listening-form-v2.html`

**Instruction (one step).** Open the form in any browser, select all 12 `listen-E*.wav` files from the same folder, and wait for "12/12 archivos verificados". Then, for each excerpt:
- press **Reproducir**;
- tap the **space bar** at the first word you hear;
- type the words you hear before looking at anything else.

Finally press **Descargar JSON** and return `nem027-listening-responses.json`. Do not open any file under `evidence/`.

**E11 protocol (D5-7).** E11 sits where the committed transcript is a known hallucination. **Type what you hear, as for every other excerpt.**
- E11 is kept as a **negative-control diagnostic**.
- It is evaluated against the sealed transcript reference (expected to mismatch) **and** against a separate, sealed **canonical-text** reference (`evidence/cd6/e11-canonical-reference.SEALED.json`, sha256 `0996a77e…5fada07`).
- A transcript mismatch at E11 is **never** treated by itself as proof that the recording is wrong.
- Evaluation (`harness/cd6/listening_evaluate.py`) reports four separate layers:
  1. recording identity: at most VERIFIED_SAMPLED_REGIONS;
  2. transcript accuracy;
  3. canonical-text correspondence;
  4. timestamp accuracy: **not established**.

## 2. FA-1 timing reference (16 phrases, two passes, about 60–90 minutes)

**Form:** `/home/carloskfe/nem027-cd/work/fa1-package-cd5/fa1-form.html`. Audio: `fa1-E1.wav` … `fa1-E4.wav` in the same folder.

**Instruction.** Follow `cd5/fa1-package/README.md` §3:
- mark the onset of each phrase's first spoken word and the offset of its last word (seconds within the file);
- give an honest uncertainty;
- choose a situation instead of guessing when the narration differs;
- **Lock pass 1**, re-mark everything in pass 2, then download `nem027-fa1-reference.json`.

Do not open `evidence/cd5/fa/fa0/sealed/`.

**On submission, the agent will:**
1. Verify the package identity, completeness and timing ranges (`harness/cd6/fa1_evaluate_v2.py`, which refuses invalid input with reasons).
2. Preserve both passes.
3. Compute the reference uncertainty.
4. List inconsistent classifications.
5. Compare A, B1 and B2 on each method's own coverage and on the identical phrase set.
6. Report false timings, recovered previously unmatched phrases and the quality-flag assessment (announcement absorption).

Results are sample-level only. FA-2 stays blocked.

## 3. Devices (bundle `/home/carloskfe/nem027-cd/work/device-bundle-cd5/`, 107 MB; 46 files + 5 pages verified)

**Rules for every row:**
- Each row is optional; a missing device is **NOT RUN**.
- No purchases.
- No public exposure.
- Instrumented and manual evidence are kept apart. Manual observation never establishes millisecond accuracy.

| Row | Equipment required | Evidence type | Delivery | State |
|---|---|---|---|---|
| **Safari macOS** (priority 1) | a Mac with Safari (current macOS) and the preinstalled Python 3; headphones or speakers; about 1 h | **instrumented** (`probe.html`, AudioWorklet; localhost is a secure context) + one manual form | copy the bundle locally; `python3 -m http.server 8000 --bind 127.0.0.1`; open `http://localhost:8000/probe.html`; allow auto-play for localhost; Start; download `nem027-probe-results.json` | NOT RUN |
| **Safari iOS** | an iPhone/iPad **and** the Mac above on a private network | instrumented only if a secure context is available (unlikely over plain-HTTP LAN), otherwise **manual** | **deferred (D5-4):** needs the reviewed LAN-only configuration (`cd5/device-test-package-v2/README.md` §3) and explicit operator + PO authorization before any listener is opened | NOT RUN (deferred) |
| **Android native playback** | an Android phone with its default audio player; a USB cable | **manual** only (`manual-observation.html` filled on any computer) | copy `filipenses-localdev.A2v2.mp3` by cable; play; check seek targets, duration and end behaviour | NOT RUN |
| **iOS native playback** (Files / Quick Look) | an iPhone/iPad; AirDrop or cable | **manual** only | AirDrop or cable copy of the same file; play in Files | NOT RUN |

**STOP conditions** (all rows):
- a hash mismatch;
- any login, upload or installation being needed;
- any request to bind beyond `127.0.0.1` without the §3 authorization;
- the probe reports BLOCKED for every file;
- overheating.
