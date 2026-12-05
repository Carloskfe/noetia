# C/D-6 §7: conditional FA-2 execution proposal (NOT authorized; nothing installed, downloaded or executed)

**Preconditions (all required):**
- FA-1 operator evidence;
- independent FA-1 review;
- a separate PA/PO authorization (D5-5);
- a production licensing review, if any result is meant for production (D5-6).

The environment was removed in C/D-5. It would be re-created exactly from `evidence/cd5/fa/preflight/explicit.txt` and the recorded model hashes (download about 557 MB, within the 1.5 GB allowance). **This needs that authorization.**

## 1. Scope

One local book: `filipenses-localdev.mp3`, with the inputs verified as in FA-0.
- Output: a **candidate local map** for evaluation only.
- No sync-map replacement.
- No production use.
- The frozen phrase set and identities are unchanged.

## 2. Method changes from FA-0 (motivated by FA-0 findings; to be justified against FA-1)

| # | Change | Motivation |
|---|---|---|
| 1 | **Announcement-aware segmentation:** at every chapter start, a dedicated announcement window (from the segment start to the first verse's expected start) is aligned with **several** `<unk>` tokens (or a short generic announcement token sequence), never with verse text | FA-0 phrase 130: one `<unk>` could not absorb the chapter-3 announcement |
| 2 | **Padded acoustic windows** as B2 (cut at segment boundaries, one speaker per segment, no single-speaker assumption), with edge padding of ≥ 3 s **and** at least one full phrase of context on each side | FA-0 phrase 60: the right-edge `<unk>` swallowed the verse end |
| 3 | **Explicit competing-alignment handling:** every phrase appears in ≥ 2 overlapping windows; it is accepted only if the estimates agree within a tolerance **justified from FA-1's measured reference uncertainty**; otherwise AMBIGUOUS (no timing) | FA-0 two-window agreement worked (≤ 0.02 s) on 4 phrases |
| 4 | **Previously unmatched long regions** (176–214; transcript hallucination): whole-region windows between reliable anchors, chunked with overlap, within resource limits | FA-0 recovered 200–208 inside 45 s windows |
| 5 | **Confidence measurements** per estimate: speech log-likelihood, phone-duration deviation, share of words < 60 ms, edge distance, two-window agreement | FA-0 signals separated problem cases |
| 6 | **Rejection rules:** the FA-0 thresholds (log-likelihood < −50, > 5 % words < 60 ms) are **provisional and not assumed valid in general**. FA-2 adopts rules only after FA-1 shows how the flags relate to measured errors (`fa1_evaluate_v2.py` `quality_flag_assessment`); thresholds are fixed **before** running FA-2 and recorded with their justification | brief §7 |
| 7 | **Phrase identity preservation:** tokens keep (phrase index, position); a candidate map = frozen phrases + timings only; validator v5 recursive identity + phrase-set hash; any change → STOP | as in FA-0 |
| 8 | **Mismatch candidates** (title/editorial non-verse phrases) are never forced; they stay untimed unless the operator evidence shows they are narrated | FA-0 |

## 3. Resource limits (declared before running)

| Resource | Limit |
|---|---|
| Wall clock | ≤ 4 h for the book (expected about 10–20 min from FA-0 throughput); **stop at 1 h** if under 50 % done |
| Memory | ≤ 2 GiB container (swap off); `-j 2` |
| Storage | ≤ 8 GB experimental total (environment 2.6 GB + PCM copies + outputs) |
| Network | none after setup; setup downloads ≤ 1.5 GB (expected about 557 MB) |
| Host gate | `2W + 2 GiB` |
| Concurrency | one heavy job across E-1A and C/D |
| Paid services | zero |

## 4. Evaluation and stop conditions

**Evaluation:**
- against the FA-1 reference phrases, using the same evaluator;
- plus validator v5 structural checks on the full candidate map;
- the 60-phrase inventory, only if separately commissioned;
- whole-book p95 is **not** claimed from 16 phrases.

**STOP on:**
- a licensing change;
- download or resource limits exceeded;
- identity change;
- an identity contradiction;
- no usable output;
- quality flags failing to separate errors on FA-1, in which case the rejection rules are not adopted.
