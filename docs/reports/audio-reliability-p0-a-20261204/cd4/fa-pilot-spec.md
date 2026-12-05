# D4: bounded acoustic forced-alignment pilot (PREPARATION ONLY, separately authorizable)

**Nothing in this document was executed.** No aligner was installed, no acoustic model downloaded, no audio aligned. C/D-4 §8 prohibits execution; this is the specification of a future mission, NEM-027 D-FA-1.

## 1. Why

- Cue-level estimators did not reach the proposed 0.5 s semantic p95 on any holdout split: best 0.67–0.90 s (C/D-3 §8.4).
- Noetia already has canonical book text, existing transcripts and the recordings.
- Option **B (acoustic forced alignment)** is therefore tried first.
- **C (word-level retranscription)** stays a later fallback.
- **A (current cue-level)** is the comparison baseline.

**No assumption that B reaches 0.5 s.** The pilot measures it.

## 2. Candidate tools

Licence and size facts marked [verify] were found by web search during preparation. They must be re-checked against the primary source (repository LICENSE file / model card) at pilot start.

| Tool | Method | en / es / fr-CA | CPU only | Download | Licence | Maintenance | Long audio | Verdict |
|---|---|---|---|---|---|---|---|---|
| **B1 Montreal Forced Aligner 3.x** | Kaldi GMM-HMM, pronunciation dictionary + G2P for out-of-vocabulary words | english_mfa / spanish_mfa / french_mfa acoustic models and dictionaries | yes | conda environment + Kaldi binaries (several hundred MB, [verify]); acoustic model + dictionary per language, tens of MB ([verify]) | software: MIT per repository ([verify]); models: CC BY 4.0 per model cards ([verify] for each model actually used) | active (3.x releases; used in 2026 literature) | needs segmentation into utterances (cue- or chapter-sized); not one file per audiobook | **Primary** |
| B2 torchaudio MMS_FA / ctc-forced-aligner | wav2vec2 CTC, 1,130 languages | yes (one model) | yes (slow) | PyTorch (CPU wheel, large) + checkpoint | **model CC-BY-NC 4.0** (torchaudio documentation) | active | chunking needed | **Excluded:** the non-commercial licence makes results unusable for production maps |
| B3 WhisperX alignment stage only (no transcription) | language-specific wav2vec2 CTC (torchaudio bundles for en/fr/es, Hugging Face otherwise) | yes | yes (slow) | PyTorch + per-language checkpoint | code BSD-family ([verify]); **each checkpoint has its own licence ([verify]; some VoxPopuli-derived are NC)** | active | chunking | **Secondary**, only if every checkpoint used has a commercial-compatible licence |
| B4 aeneas | TTS (espeak) + DTW | yes (via espeak) | yes | small | **AGPL-3** | releases date from 2016; little recent activity | documented drift on long noisy audio | **Not recommended** |

## 3. Proposed pilot inputs (local only; no production transfer)

| # | Input | Language | Duration | Status |
|---|---|---|---|---|
| 1 | Filipenses: local asset `filipenses-localdev.mp3` (SHA-256 `c0ddf028…75fc45`, 993.83 s, MPEG-2 22.05 kHz mono, 4 segments) + committed transcript `transcriptions/filipenses.merged.vtt` (source SHA-256 `b315f842…c3b8bf`) + local phrase export | es | 16.6 min | **available** (immutable input L1). Also has C/D listening package, header/browser evidence and v1/v2/v2.1 results |
| 2 | One further short Spanish book, e.g. Santiago (v2.1 local evidence exists) | es | to be measured | **not confirmed locally:** local-dev MinIO holds only one MP3 object; other titles exist only as their zipped audio. The PO must provide a local MP3, or authorize use of the existing local zip, before the pilot |
| 3 | One English excerpt (≤ 10 min) | en | ≤ 10 min | **not available locally.** Needs a PO-provided local test asset; no external download is authorized |

Maximum: 3 inputs or bounded excerpts. If inputs 2 and 3 are unavailable, the pilot runs on Filipenses alone and reports language coverage as NOT RUN.

## 4. Method (B1)

1. **Disposable container** on the development VM, internal network after setup. Tool install and model download happen once, are recorded (package and model names, versions, sizes, SHA-256) and are removed afterwards.
2. **Corpus preparation, local only:**
   - Decode the asset to 16 kHz mono WAV working copies inside the supervised workspace. These are analysis copies, never a replacement asset.
   - Cut them into utterances on the committed cue boundaries (or the gate-verified segment boundaries).
   - Pair each utterance with its **canonical book text span** from the v2.1 alignment (so phrase identities are kept), not with the ASR transcript, where v2.1 anchors exist.
   - Spans without anchors are labelled `no_text_anchor` and are not aligned.
3. **Align:** `mfa align <corpus> spanish_mfa spanish_mfa <out> --single_speaker -j 2 --clean` (proposed command; exact flags fixed at pilot start).
4. **Map** word intervals to phrases: phrase start = first word start, end = last word end, keeping the frozen phrase identity. Repeated passages are resolved only within their anchored span. Mismatches (narration ≠ text: announcements, edition differences) are left untimed and classified as in v2.1.
5. **Validate** with validator v4 (structural + semantic). Semantic evaluation only inside the evidence scope (PA-CD-21).

## 5. Independent ground truth

Human, independent of every aligner:
- A stratified sample of **≥ 60 phrase starts and ends per book** (all segments, all thirds; including repeated passages and chapter starts).
- Marked by an operator on the waveform (Audacity label track or equivalent), **±20 ms** reference uncertainty.
- A second operator re-marks 20 %. Inter-rater |Δ| is reported, and the reference uncertainty is taken as max(20 ms, inter-rater p95).
- Markers never see aligner output before marking.
- The listening package (`listening-package/`) establishes recording identity for the sampled regions. Timing ground truth is this separate, finer procedure.

## 6. Metrics (same definitions as C/D-3/C/D-4)

- Start and end error: p50, p95, max (proposal: p95 ≤ 0.5 s, max ≤ 2.0 s). Reported against the reference uncertainty.
- Legitimate coverage: timed narrated phrases / narrated phrases (proposal ≥ 0.90).
- False matches (error > 2 s).
- Chronological regressions (must be 0).
- Repeated-passage behaviour: errors within refrains; ambiguity classes.
- Narration/text mismatch handling: count and classes.
- Existing-reference preservation: phrase identities and the frozen fields are unchanged (validator v4 identity = ACCEPT).
- Compared on the same sample: **A** (v2.1 cue-level E0) vs **B1**. **C** is not run.

## 7. Resource limits (proposed)

| Resource | Limit |
|---|---|
| Model + tool download | ≤ 1.5 GB total (abort if exceeded) |
| Aligner RSS | ≤ 2 GiB (supervisor-enforced, C/D limit) |
| CPU | `-j 2`; ≤ 4 h wall per book |
| Working disk | ≤ 8 GB (C/D limit, including WAV copies) |
| Host gate | `2W + 2 GiB` |
| Network | package and model download only; no audio transfer; production 0 bytes |

## 8. STOP and cleanup

**STOP if:**
- any download exceeds its declared size, or a licence differs from §2;
- RSS > 2 GiB, or disk > 8 GB;
- identity contradiction;
- validator identity REJECT (phrase identity changed);
- any production access is needed.

**Cleanup:** WAV copies, corpora, alignment outputs, conda environment and container are removed through the enumerated safe-cleanup tool. Only sanitized JSON metrics and per-phrase errors (no audio) are committed.

## 9. Authorization needed (separate mission)

- PO authorization for: tool installation, model downloads (B1, and B3 only if licences are verified), local execution on the inputs in §3.
- Providing inputs 2 and 3.
- Human ground-truth effort: about 2–3 operator hours per book (estimate).

**Retranscription (C):** not proposed until the pilot reports. No library-wide retranscription is recommended without pilot evidence.
