# C/D-5 §6: D-FA-1 one-book acoustic forced-alignment feasibility pilot

**Status:**
- **FA-0 complete:** technically feasible. Accuracy is **UNVERIFIED**.
- **FA-1 prepared:** operator package in [`fa1-package/`](fa1-package/README.md). **STOPPED at the FA-1 operator-evidence gate**, as required.
- **FA-2 NOT RUN:** it requires FA-1 evidence and a preliminary PA/PO review.

This qualifies a **local method on the local Filipenses recording**. It is not a production map, and it does not assume the production recording or phrase set are identical.

## 1. Inputs (verified before any processing)

`evidence/cd5/fa/fa0/input-verification.json`: all three match the approved fixtures.

| Input | Approved identity | Observed |
|---|---|---|
| `inputs/L1/filipenses-localdev.mp3` (993.83 s, 4 segments) | sha256 `c0ddf028…75fc45` (`evidence/cd4/inputs.manifest.json`) | match |
| `transcriptions/filipenses.merged.vtt` | sha256 `b315f842…c3b8bf` | match |
| frozen local phrase set `work/d-phrases/Filipenses.json` (223 phrases, 112 text) | phrase_set_sha256 `6619f4c8…896ac` (`evidence/cd2/d-local.json`) | match |

## 2. Dependency and licensing preflight (§6.2)

### 2.1 Pinned versions and primary sources

| Component | Version | Licence (primary source) | Notes |
|---|---|---|---|
| Montreal Forced Aligner | **3.4.5** (conda-forge, published 2026-11-25) | **MIT**: repository `LICENSE` ("Copyright (c) 2016 Montreal Corpus Tools", MIT grant); conda-forge recipe `license: MIT` | CPU only (Kaldi GMM-HMM) |
| Kaldi (conda-forge) | 5.5.1172 | Apache-2.0 (repodata licence field) | |
| Spanish acoustic model `spanish_mfa` | **v2.0.0a** (release `acoustic-spanish_mfa-v2.0.0a`, 2022-06-03), 91,852,979 bytes, sha256 `e081a65f…2afe8677` | **CC BY 4.0**: full licence text in `mfa-models/acoustic/spanish/mfa/v2.0.0a/LICENSE` (read via the GitHub API) | latest Spanish model; there is no v3. Model card: "Compatible MFA version: v2.0.0"; it ran under 3.4.5 (§3) |
| Spanish dictionary `spanish_mfa` | **v2.0.0a**, 4,643,544 bytes, sha256 `b0d63e1a…986c69236c`, 86,746 words | **CC BY 4.0**: `dictionary/spanish/mfa/v2.0.0a/LICENSE` | |
| Spanish G2P `spanish_latin_america_mfa` | **v2.0.0a**, 5,667,099 bytes, sha256 `bd73f511…62ff0ac96c9` | CC BY 4.0 (model card) | used only for out-of-vocabulary words |
| micromamba (installer) | 2.10.0, 7,317,886 bytes, sha256 `9a979762…fbd07b` | BSD-3-Clause | |

Spanish only: **no English or French model was downloaded**. No secondary aligner was installed.

**Excluded alternative.** The official Docker image `mmcauliffe/montreal-forced-aligner:v3.4.5` is 1,893 MB compressed. That alone exceeds the 1.5 GB download allowance.

### 2.2 Complete dependency set

The dependency set was solved with `--dry-run` before installing (`evidence/cd5/fa/preflight/dryrun-packages.json`): **277 packages, 409 MB**. The install used an explicit lock (every package by URL + SHA-256), so exactly the reviewed set was installed (`explicit.txt`).

| Licence family (from repodata) | Packages |
|---|---|
| Permissive (MIT, BSD, Apache, ISC, Zlib, PSF, PostgreSQL, …) | the large majority (79 MIT, 48 BSD-3, 35 Apache-2.0, …) |
| Weak copyleft (LGPL, MPL) | about 30 (e.g. libsndfile, glib) |
| **Strong copyleft (GPL)** | `ffmpeg` 9.0.0 (GPL-2.0-or-later build with `x264`, `x265`), `sox` (GPL-2.0-only), `mad` (GPL), `readline` (GPL-3.0), `hicolor-icon-theme`; `ld_impl` / `libgcc` toolchain (GPL with GCC runtime exception) |
| Other | libglvnd, Qhull, Ubuntu font, OFL fonts, TCL, EPL-1.0 |

### 2.3 Commercial compatibility of resulting artifacts

The artifact is phrase start/end timestamps. This is an engineering assessment, **not legal advice**.

- **Tools.** The GPL/LGPL components run as local tools in a disposable container.
  - Nothing is distributed, linked into Noetia, or shipped.
  - GPL obligations attach to distribution of the software, not to data it computes.
  - **Not a blocker for this local pilot.**
- **Models (CC BY 4.0).** Commercial use is permitted, with attribution.
  - Whether timestamps computed with a model are "Adapted Material" is not settled. The conservative position: attribute MFA and the `spanish_mfa` models wherever generated maps are documented.
  - **Diligence flag:** the acoustic model card lists GlobalPhone Spanish (Latin American) v3.1 among its training corpora. GlobalPhone is distributed by ELRA under its own licence. The model itself is released under CC BY 4.0 by the MFA project.
- **Recommendation:** a short legal confirmation of model-output use before any **production** use of FA-derived maps (PO decision D5-6). The licensing STOP condition was **not triggered** for the local pilot.

### 2.4 Footprint and environment

| Item | Value |
|---|---|
| Network received (all setup steps, measured from the containers' `/proc/net/dev` plus the binary size) | binary 7.3 MB + repodata 17.5 MB + packages and models 532.4 MB = **≈ 557 MB** (allowance 1.5 GB) |
| Installed storage (`du`, workspace `work/fa-cd5`) | environment + package cache **2.58 GB**; models 102 MB (included); after FA-0 3.23 GB (limit 8 GB) |
| Container image layers | **none new**: the existing `python:3-alpine` (download) and `ubuntu:24.04` (solve, install, alignment) were used |
| Host installation | **none**: everything is under the monitored workspace; no host package, no application dependency |
| Credentials | none passed; containers get only the FA workspace (and the asset read-only for FA-0); `HOME` inside the workspace |
| CPU-only | yes (11th-gen Intel, AVX2; `-j 2`) |
| After setup | FA-0 ran with `--network none` |

**Setup defect, disclosed.** The first solve attempt used Alpine (musl). micromamba 2.10.0 needs the glibc loader, so it failed (rc 127). It was repeated on `ubuntu:24.04` with the same binary, after its recorded SHA-256 was checked (`preflight/attempt1-alpine-musl.console.txt`).

## 3. Speaker and recording assumptions (§6.5)

- **Metadata:** one ID3 tag per chapter track (LibriVox project `filipenses_1611_librivox`, album "Bible (Reina Valera) NT 11: Filipenses", artist "Reina-Valera", LAME 3.99.5). **No reader is named.** LibriVox projects may use a different reader per chapter.
- **Acoustics,** measured on an analysis copy (`speaker-inspection.json`):

  | Segment | Median F0 | IQR | Level | Spectral centroid |
  |---|---|---|---|---|
  | 0 | 211.7 Hz | 186.5–236.1 | −27.0 dBFS | 1,344 Hz |
  | 1 | 215.0 Hz | 186.6–239.4 | −26.6 dBFS | 1,320 Hz |
  | 2 | 217.3 Hz | 189.1–242.1 | −26.1 dBFS | 1,408 Hz |
  | 3 | 220.4 Hz | 191.6–248.1 | −26.6 dBFS | 1,325 Hz |

  These are consistent across segments: no evidence of different readers or recording conditions. This is not proof of a single reader.
- **Decision:** speaker = source segment. **No single-speaker assumption.** If there is one reader, this costs only adaptation data. If there are several, it is the correct grouping. Segment-specific processing is preserved.
- **The source audio is unchanged.** Only local PCM analysis copies were decoded.

## 4. Strategies (§6.4, PA-CD-28)

Both strategies time the **canonical frozen phrase text**, not the ASR transcript. Every word keeps its (phrase index, token position), so results map back to frozen phrase identities. Normalization:
- lowercase;
- verse numbers dropped, since the transcript shows they are never read;
- the 1909 orthography "á" becomes "a".

| | B1: cue-based windows (control) | B2: padded, overlapping windows |
|---|---|---|
| Windows | one per phrase timed by A: [A.start, A.end] (VTT-derived) | per excerpt, two windows (region minus 10 s at one end; 25 s overlap), cut at segment boundaries |
| Text | that phrase | every phrase whose **expected** interval lies inside the window |
| Unmatched by A | no window (cannot be recovered) | expected interval interpolated between neighbours **within the phrase's own chapter segment** (chapter-level anchors; chapter N ↔ segment N−1; title blocks before a heading belong to the next chapter) |
| Edges | none | `<unk>` absorbing tokens for untranscribed edge speech |
| Competing alignments | — | a phrase in both windows keeps **both** estimates; agreement ≤ 0.10 s at start and end, else AMBIGUOUS with no timing selected |
| Text/audio mismatch | forced (control) | title/editorial phrases (non-verse text: website footer "Biblia Reina-Valera, Revisión 1909 : Filipenses 1 - 2 - 3 - 4", title blocks) are **not forced**: replaced by `<unk>` and reported as not aligned |

The VTT boundary is never treated as ground truth.

## 5. FA-0 results (§6.6)

### 5.1 Excerpts and runs

Four excerpts with 39 s cores and 3 s padding: **180 s of distinct audio** (limit 3 minutes):

| Excerpt | Region (s) | Content |
|---|---|---|
| E1 | 257.5–302.5 | segment 1/2 transition, chapter-2 announcement vs stored title/footer text |
| E2 | 891.7–936.7 | previously unmatched narration: from about 13 min the existing transcript repeats the hallucinated line "Carta del Apóstol Pablo a los Filipenses." in place of verses 4:2–4:20, so A leaves phrases 176–214 unmatched |
| E3 | 535.5–580.5 | repeated footer text (A: `ambiguous_repeat`), title block, segment 2/3 transition |
| E4 | 685.3–730.3 | normal prose, fully timed by A |

**Runs.** One attempt per strategy:

`mfa align <corpus> <dict> <acoustic> <out> --g2p_model_path <g2p> --output_format json -j 2 --clean --no_use_postgres --beam 100 --retry_beam 400`

| Measure | B1 | B2 |
|---|---|---|
| Utterances / window audio | 9 / 58.0 s | 6 / 194.5 s (overlap) |
| Exit / usable output | 0 / all utterances | 0 / all utterances |
| Wall clock | 47.5 s | 47.2 s |
| CPU (user + sys) | 34.4 s | 37.2 s |
| Peak child RSS / container peak | 1,450 MiB / 1,703 MiB (both runs, one container) | 1,489 MiB / 1,703 MiB |
| Wall per audio minute | dominated by fixed start-up | ≈ 14.6 s per window-audio minute (includes start-up) |

**Declared limits** (`limits-declared-before-run.json`, written before the run):
- 1,800 s total;
- 2 GiB container memory, without swap;
- 2 workers;
- no network.

**Measured:** 108 s and 1,703 MiB. Temporary disk +654 MB. **No limit approached.**

### 5.2 Validity and identity

- **Mapping:**
  - B1 aligned 9/9 phrases;
  - B2 aligned 12/12 attempted phrases (8 single-window, 4 in two windows that agree);
  - no incomplete token matches.
- **Phrase identity unchanged:** validator v4 `identity_ok` = true, and the phrase-set hash is identical before and after (`6619f4c8…`).
- **No recording identity contradiction:** the inputs verified, and the gate was not involved.
- **Chronological regressions in B2: 0.** Overlapping neighbours: 0.

### 5.3 Method-to-method findings

These are differences between methods, not accuracy. **No ground truth exists until FA-1.** Per-phrase timings are sealed (`evidence/cd5/fa/fa0/sealed/`) so the FA-1 reference stays blind.

| Finding | Evidence |
|---|---|
| **Inherited window bias in B1 (PA-CD-28).** B1's start equals A's start to the millisecond for 5 of 9 phrases (3 of the 7 verse phrases). Its end lies within 0.1 s of the window end for 8 of 9. The aligner cannot move a boundary outside the cue-derived window | sealed results; `B1_minus_A` |
| **B2 is not pinned.** On the 7 phrases both strategies timed: identical within 0.15 s for 4 (start); B2 earlier by 0.43–0.51 s for 2 (160, 162: B1 pinned at A.start); one large difference (130) | sealed results |
| **Previously unmatched narration recovered (candidate).** B2 aligned all 5 attempted phrases of the transcript-hallucination region (200–208), which A could not time. The two windows agree within 0.02 s where both contain a phrase (204, 206). Quality signals are in the normal-prose range (speech log-likelihood −44.6) | sealed results |
| **Failure mode of edge absorption.** In phrase 130, one `<unk>` could not absorb the chapter-3 announcement: B2 stretched the verse over it (start 17.2 s earlier than B1; 11.5 % of its words < 60 ms; speech log-likelihood −52.6). In phrase 60, the right-edge `<unk>` took the last ≈ 2.9 s of the verse (log-likelihood −58.7) | sealed results; `B2-alignment_analysis.csv` |
| **Forced-fit signature of text/audio mismatch.** B1 forced the stored title text onto the spoken announcement (phrases 64, 128): 33 % of words < 60 ms; speech log-likelihood −66.4 / −60.7 | sealed results |
| **Runtime-observable quality separates the problem cases.** Every flagged estimate has log-likelihood < −50 or > 5 % compressed words (60-B2, 64-B1, 128-B1, 130-B2; 202-B2 by compression only, 10 %). Every unflagged estimate lies between −47.0 and −44.0 | sealed results |
| **Not attempted.** 62, 126 (website boilerplate, not narration) and 64, 128 (title blocks narrated as a different announcement): reported as text/audio mismatch candidates, untimed in B2. Their narration status is for the FA-1 operator to establish | `fa0-spec` (sealed) |
| **ffmpeg seek defect (C5-F3).** On this concatenated asset, ffmpeg output seeking lands 576 samples early per preceding inner Info frame. Found while building FA-1; FA-0 used sample-index slicing and is unaffected | `evidence/cd5/fa/fa1-package-v1-defect.txt` |

**FA-0 verdict:**
- **Technical feasibility: PASS.** There is usable output from both strategies within all limits, phrase identity is unchanged, and there is no contradiction.
- **Accuracy and "plausible improvement": UNVERIFIED.** They cannot be established without the independent human reference.
- B2 shows two recoverable failure modes and one clear capability (recovering the transcript-hallucination region). B1 shows the predicted inherited bias.

## 6. FA-1 and FA-2

- **FA-1:** the blind operator package is prepared and verified ([`fa1-package/`](fa1-package/README.md)). It covers 16 phrases, easy and difficult, uses two marking passes so uncertainty is measured, and keeps the aligner timings sealed. **OPERATOR STOP.**
- **FA-2** (full local book) is **not started**. Its conditions (§6.8):
  - the licensing preflight passed (done; production use pending D5-6);
  - the resource gates passed (done);
  - FA-0 produced usable output (done);
  - no phrase identity change (done);
  - no identity contradiction (done);
  - **a plausible improvement on the FA-1 sample** (pending);
  - **preliminary PA/PO review** (pending).
- **Proposed FA-2 design changes,** for review rather than execution:
  - a quality gate (reject an estimate with speech log-likelihood < −50 or > 5 % words < 60 ms; mark it AMBIGUOUS);
  - announcement-aware absorption: several `<unk>` tokens, or a dedicated announcement pass at every chapter start;
  - whole-gap windows for long unmatched regions (176–214), still within the 4 h / 2 GiB limits;
  - validator v5 scope enforcement on the full candidate map.

## 7. Resources and cleanup

See the report §12. The disposable environment (2.58 GB; re-download ≈ 557 MB) **is removed at the end of this mission**. It is not retained without approval (§9 of the brief). It can be re-created exactly from `explicit.txt` and the recorded model hashes. The FA-1 operator package (8 MB) is kept in the workspace for the operator.
