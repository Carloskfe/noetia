# C/D-6 addendum: listening-session result (first real operator submission)

**Submission:** `~/Downloads/nem027-listening-responses.json` (original sha256 `10e9e7f8…40a8`), dated 2026-12-04.
- Desktop Firefox 160, PC.
- Committed as `evidence/cd6/listening-session/responses.redacted.json`. The listener's name is replaced by a role label; every other field is unchanged and the original hash is recorded.

**Evaluated with** `harness/cd6/listening_evaluate_v2.py`. Output: `evidence/cd6/listening-session/evaluation.json`.

## Evaluator correction before interpretation

Reviewing this first real submission showed that v1 would have fed **marks pressed after playback had ended** into the identity rule as first-word onsets.

v2 accepts a mark only inside the excerpt audio (start − 0.75 s ≤ mark < end). Invalid or missing marks are excluded from the timing-based identity rule and are **never replaced by an assumed onset**. The words are still evaluated. Test added; `test_cd6.py` is 8/8. v1 is unchanged.

## Result by layer

| Layer | Result |
|---|---|
| Package and reference identity | asset `c0ddf028…`, sealed transcript reference `6a183a2f…`, canonical reference `0996a77e…`: all match; 12/12 responses present |
| First-word marks | **0 valid**: 9 missing; 3 (E02, E06, E09) exactly at the file end (start + 5.000 s), i.e. the key was pressed after playback finished |
| 1. Recording identity (gate v5, C/D-3 rules) | **UNVERIFIED.** The approved rule needs at least 3 valid timed checkpoints per segment; no valid marks exist. No contradiction |
| 2. Transcript accuracy (words) | **11/11 non-E11 excerpts match** the committed transcript (LCS 0.70–1.00; threshold 0.6) across all four segments |
| 3. Canonical correspondence (E11) | transcript LCS **0.0** (the known hallucinated cue: expected). Canonical LCS **0.556**, best phrase 192, below the pre-set 0.6 threshold, so the pre-registered classification is **`unresolved_neither_reference_heard`**: investigate, **not** evidence that the recording is wrong |
| 4. Timestamp accuracy | not established (as designed) |

**Post-hoc diagnostic** (labelled; it does not change the classification; `evidence/cd6/listening-session/e11-posthoc-diagnostic.txt`):
- Adjacent canonical phrase pairs do not score higher: best (190, 192) = 0.556.
- 5 of 9 heard words appear in order in canonical phrase 192, inside the interpolated chapter-4 window.
- Hypothesis, not a finding: the narration's wording differs from the stored 1909 text, for example a different Reina-Valera revision.

## What this establishes

- **Strong word-level agreement** between the recording and the committed transcript at 11 sampled regions.
- **No recording-identity verification.** The approved sampled-identity rule is timing-based, and this session has no valid marks.
- **E11** remains a transcript-defect diagnostic with partial canonical correspondence.

## Operator follow-up (proposal; nothing changed)

Repeat the session marking each first word **during** playback: press Space while the excerpt is playing, not after it ends. The heard words need not be re-typed if the PO prefers; the evaluator accepts a second submission.

**Proposed form improvement (not built):**
- warn when a mark lands after the excerpt end;
- require a mark before the next excerpt.

Building it would change the package hash and needs agreement.
