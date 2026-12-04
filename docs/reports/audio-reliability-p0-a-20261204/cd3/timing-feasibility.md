# NEM-027 C/D-3 — Phrase-timing precision: cost and feasibility comparison (D3-4)

**Comparison only. Nothing in rows B and C was executed** (forced alignment and retranscription are prohibited in C/D-3). Measured results for row A are in `README.md` §5.3 and `../evidence/cd3/d3-experiments.json`.

| | A. Cue-level refinement (existing VTTs) | B. Local acoustic forced alignment | C. Word-level retranscription |
|---|---|---|---|
| What it uses | committed cue-level VTTs (start/end per cue + text); punctuation; phrase/cue edges | the audio + the canonical text (or transcript) | the audio; ASR with word timestamps (e.g. Whisper `word_timestamps`) |
| What it can recover | word positions **inside** a cue, estimated from text features (characters, syllables, punctuation); exact times only where a phrase boundary coincides with a cue edge | per-word acoustic boundaries (typically tens of ms) | per-word times from the ASR's own alignment (accuracy model-dependent; verification still needed) |
| What it cannot recover | where pauses fall inside a cue, speaking-rate changes within a cue, word durations that text features do not predict | — (limited by text/audio mismatch: announcements, edition differences) | — (new ASR errors; must be re-verified against the recording) |
| Recording identity | unchanged requirement: the transcript must be VERIFIED for the asset | the alignment is computed on the asset itself (identity of the audio is direct), but text↔audio correspondence must still pass the gate | new transcripts are produced from the asset itself; their provenance can be recorded with hashes at creation (E1) |
| New dependencies | none (harness code) | yes: an aligner (e.g. aeneas, Montreal Forced Aligner, wav2vec2-based), acoustic models per language (es/en/fr-CA) | none new to the repository if the existing Colab notebook is used; a model download |
| Compute (library ≈ 452 h of audio [PD]) | negligible (seconds per book) | CPU-hours per audio-hour (order of 0.1–1× real time per tool, **unmeasured here** [H]) on the processing host; memory per long book unmeasured | GPU-hours on the free Colab T4 used before (`scripts/whisper-colab.ipynb`); order of 0.1–0.3× real time per audio-hour [H] → tens of GPU-hours; operator time to run batches |
| Cost | none | none in money; significant engineering + qualification; per-language model management | free tier (quota limits); operator time; re-verification of every new transcript |
| Risk | precision ceiling for cue-interior boundaries | new runtime dependency outside the current stack; model quality for Spanish/French; long-file memory | ASR drift and hallucination; full re-validation; it **replaces** existing verified-or-not transcripts |
| Authorization | within C/D scope | separate PO authorization + dependency review | separate PO authorization (retranscription) |

**Recommendation (for the PO, not a decision):**
1. Use A wherever it meets the target on **holdout** data (see the measured results).
2. If A does not meet the 0.5 s proposal on holdouts, the next bounded step is a **small B-vs-C pilot**: 2–3 short local books, measured against the same synthetic and human-listening references, before any library-scale choice. The pilot needs its own authorization.
3. Real-book semantic qualification stays blocked until recording identity is VERIFIED and independent timing evidence exists, whatever timing method is chosen.
