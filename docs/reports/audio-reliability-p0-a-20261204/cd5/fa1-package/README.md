# FA-1: blind human timing reference (operator package). **OPERATOR STOP: human input required**

**Status:** prepared and verified, **NOT RUN**. The forced-alignment path stops here (C/D-5 §6.7–6.8). FA-2 requires this evidence and a preliminary PA/PO review.

## 1. What the operator does

Marks where the narrator says 16 phrases of the local Filipenses recording. No aligner timing is shown, before or during the work.

| Item | Value |
|---|---|
| Audio | 4 WAV excerpts, 45 s each (`fa1-E1.wav` … `fa1-E4.wav`), 22.05 kHz mono PCM |
| Location | the development VM at `/home/carloskfe/nem027-cd/work/fa1-package-cd5/` (local only; audio is not in GitHub). The operator copies the folder (8 MB) by local means only, with no upload and no internet exposure |
| Form | `fa1-form.html`: opens offline in any browser; no network use |
| Tool | Audacity (any recent version) or an equivalent waveform/spectrogram editor the operator already has. No installation is required by this mission |
| Time | about 60–90 minutes (two passes) |
| Output | `nem027-fa1-reference.json` (downloaded by the form), returned to the PR or handed to the agent |

**Timeline.** Each excerpt is cut by sample index from one full decode of the immutable asset.
- That decode honours the gapless trim, i.e. it is on the source-as-served timeline.
- **Asset time = region start (`package-manifest.json`) + time in the file, exactly.**
- Verified sample by sample: `evidence/cd5/fa/fa1-package-v2-verification.txt`.
- An earlier build cut with ffmpeg seeking was off by up to 78 ms. It was found before use, removed and documented: `evidence/cd5/fa/fa1-package-v1-defect.txt`.

## 2. Phrases (16)

`package-manifest.json → phrases` lists the phrase index, excerpt file and canonical text:

| Excerpt | Phrases | Why chosen |
|---|---|---|
| E1 (257.5–302.5 s) | 60, 62, 64 | segment 1/2 transition; chapter-2 announcement vs the stored footer/title text (62 is website boilerplate, 64 a title block) |
| E2 (891.7–936.7 s) | 200, 202, 204, 206, 208 | previously unmatched narration: the existing transcript repeats a hallucinated line in place of these verses |
| E3 (535.5–580.5 s) | 126, 128, 130 | repeated footer text (126), title block (128), first verse of chapter 3 after the announcement (130); segment 2/3 transition |
| E4 (685.3–730.3 s) | 156, 158, 160, 162, 164 | normal prose (easy) |

Both easy and difficult passages are included on purpose.

## 3. Instructions

1. **Check the hashes.**
   - Run `sha256sum` on every file and compare with `package-manifest.json`.
   - **Any mismatch: STOP.**
2. **Do not open sealed material.** Do not open `evidence/cd5/fa/fa0/sealed/`, or any FA-0 result, before submitting the form.
3. **For each phrase, open its excerpt in the editor.** Use the spectrogram view and zoom in until about 0.1 s per division is visible.
4. **Start and end:**
   - Start = the onset of the first **spoken** word of the phrase text. The verse number at the start of the stored text is never read.
   - End = the offset of its last word.
   - Write both in seconds **within the file**, with 3 decimals.
5. **Uncertainty.** Enter your honest uncertainty (± s) for each phrase. Do not assume 20 ms precision. Fast speech, breaths and reverberation make boundaries uncertain.
6. **If the narrator says something different** (an announcement such as "Filipenses, capítulo 2. Carta del Apóstol Pablo…", or another edition's wording), or nothing for that phrase, choose the matching situation and leave the times empty. Use "ambiguous" when you cannot decide. Never guess times.
7. **Pass 1, then lock.** Complete pass 1, then press **Lock pass 1**. The values are hidden.
8. **Pass 2.** Mark everything again from scratch, without looking at pass 1, ideally after a break. Then press **Download JSON**.
9. **Record your details** in the form: name or role, tool and version, headphones or speakers, and the date.

## 4. How the agent evaluates the reference (after submission)

**Command:** `harness/cd5/fa/fa1_evaluate.py <operator.json> <sealed fa0-spec> <sealed fa0-results> <out.json>`. Its logic is tested on synthetic input in `test_fa1_evaluate.py`.

**Reference values:**
- the mean of the two passes;
- measured uncertainty = |pass 1 − pass 2| / 2;
- the reported uncertainty is max(stated, measured).

**Excluded:** phrases whose situation differs between the passes, plus "ambiguous" phrases.

**What is compared:** A (v2.1), B1 and B2, measured on:
- start and end errors (p50, p95, max) with n;
- coverage;
- false timings (a method timing a phrase the operator says is not narrated);
- errors beyond the reference uncertainty;
- previously unmatched phrases recovered within 0.5 s.

**Limits of the result:**
- 16 phrases cannot establish a whole-book p95. The distribution-free bound needs n ≥ 59, so it is reported as NOT ESTIMABLE.
- No library-wide extrapolation.
- The 0.5 s / 2.0 s targets are proposals, used for comparison only.

## 5. STOP conditions

- A hash mismatch.
- Any request to upload audio, install software the operator does not already have, or expose a server.
- The operator sees aligner output before submitting: the reference is then no longer blind. Report it; the package must be rebuilt with different phrases.
