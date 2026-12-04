# NEM-027 Checkpoint B.1 — 7. Comparative media-packaging qualification protocol (PA-B05)

> **C/D-1 notice (2026-12-04).** Q-1 and the TOC rule of this protocol are corrected by [`../c/README.md`](../c/README.md) §6.0–§6.1 (PA-CD-01, PA-CD-02): samples per frame by MPEG version, separate duration semantics, no per-entry TOC position rule. The text below is kept unchanged.

**Status: PROTOCOL FOR CHECKPOINT C. Not authorized to run; no repackager is implemented.** It **supersedes** the selection of the frame-level repackager in `../b/04-corrective-architecture.md` §2.2 and `../b/05-alternatives-tradeoffs.md` §1 ("A2 selected, A1 fallback"). **No permanent implementation is selected in B.1.** Labels as in `02` §0.

## 1. Reclassified alternatives

| ID | Alternative | Class in B.1 | Basis |
|---|---|---|---|
| **A1** | FFmpeg lossless stream copy (`ffmpeg -i in.mp3 -map 0:a -c copy -map_metadata -1 -write_xing 1 out.mp3`; exact flags fixed and recorded in C) | **Preferred initial control and candidate** | Filipenses: leading header corrected; decoded PCM identical under ffmpeg (PCM sha `77ddac4b…` both) [AR, `../b/10` §1]; durations and seeks correct on Firefox and WebKit-GTK [AR, A §6.2]. Inner chapter ID3v2 and Info blocks remain (4 + 4) [AR] |
| **A2** | Custom frame-level repackaging (keep audio frames byte-identical, drop inner tags/Info frames, write one Xing/Info + LAME header with seek TOC) | **Experimental candidate** | Not implemented. Possible benefits (deterministic removal of inner non-audio frames; chapter table) are hypotheses [H] until Q-1…Q-14 show them. **The chapter table does not require A2**: the B.1 identity walker already produces exact chapter boundaries read-only (`../evidence/b1/identity-e2e/`, Filipenses 4 chapters [AR]) |
| **A3** | Full re-encoding | **Exceptional fallback**, only with separate written justification and PO approval | Changes samples and encoder delay; all timestamps would need re-alignment; generational loss |
| — | HLS / new delivery infrastructure | **Not justified by current evidence** | No evidence that a correctly packaged single MP3 fails on any engine; adds a delivery path |
| — | Client workarounds only | Rejected (unchanged) | Hides the defect |

**Decision rule (C exit):** choose the **simplest maintainable** alternative that passes **every mandatory criterion** (§3) on every engine in scope. If A1 passes, A1 is selected and A2 is not built for production. A2 is selected only if A1 fails a mandatory criterion that A2 passes. If neither passes, A3 is brought to the PO with the failure evidence. The selection is a C deliverable for PA review, not a B.1 decision.

## 2. Two different properties

| Property | Definition | How measured |
|---|---|---|
| **Lossless audio-frame preservation** | The sequence of MPEG audio frames (header + side info + main data bytes) in the candidate equals that of the original, after removing non-audio blocks (ID3v2, ID3v1, Xing/Info/VBRI frames, junk) | Frame-payload SHA-256 per chapter and total (the B.1 walker's `payloadSha256_16` method, extended to full hashes) |
| **Timeline preservation** | For a given decoder, every audio sample of the original appears at the **same decoded sample index** in the candidate | Per-decoder PCM comparison with segmented digests and boundary alignment (Q-4) |

Lossless frames do **not** imply timeline preservation. A decoder may (a) decode an inner Info frame as ~26 ms of silence in the original but not in the candidate (or the reverse), (b) apply gapless trimming differently depending on the leading LAME header (encoder delay/padding), (c) resynchronise differently over junk or ID3 blocks. **Removing inner metadata frames is not assumed to preserve any decoder's timeline**; Q-4 measures it per decoder.

## 3. Criteria

Mandatory (M) criteria must pass for selection; Informational (I) ones are recorded.

| ID | Criterion | Method | Pass threshold | M/I |
|---|---|---|---|---|
| Q-1 | **Full duration** | Header-declared duration (Xing frames × spf / sr) vs full-decode sample count (ffmpeg) vs frame count of the original's audio frames | all three within 1 frame (26.1 ms at 22.05 kHz MPEG-2) | M |
| Q-2 | **Audio-frame equivalence** | Per-chapter and total frame-payload SHA-256, original vs candidate | equal | M (for A1/A2; not applicable to A3) |
| Q-3 | **Decoded PCM equivalence (ffmpeg reference)** | Full decode to s16; per-second SHA-256 digests + total | equal, **or** differences only as whole frames at recorded chapter boundaries, each explained in the manifest | M |
| Q-4 | **Timeline preservation per decoder** | For each decoder in §4: decode or capture the original and candidate. Align at each chapter boundary ± 5 s by cross-correlation of the decoded signal; report offset in samples at every boundary and at the end | ffmpeg: 0 samples; browsers: ≤ 1 frame per boundary, **not cumulative beyond 1 frame overall**, or else the candidate is K2 (`05` §4.3) | M (for K0 classification) |
| Q-5 | **Encoder delay and padding** | Read the LAME tag of the original's first chapter and of the candidate; decode the first and last 2 s with a gapless-aware decoder (ffmpeg with and without `-flags2 +skip_manual`) | Leading delay and trailing padding of the candidate equal the original's first-chapter delay and last-chapter padding; inner chapters' delay/padding unchanged in the stream | M |
| Q-6 | **Bit-reservoir dependencies** | For every frame **removed** or **adjacent to a removed block**: `main_data_begin` of the following audio frame must be 0, or its back-reference must lie entirely in audio frames that are kept in order | 0 violations. The B.1 walker records `firstMainDataBegin` per chapter: all four Filipenses chapters and all synthetic fixtures show 0 [AR] | M |
| Q-7 | **Mixed MPEG parameters** | Walk: set of (version, sample rate, channel mode) per chapter | Single set → proceed; mixed set → **reject** the object for A1/A2 (no silent resampling) and report | M |
| Q-8 | **Inner metadata frames and tags** | Count inner ID3v2, ID3v1, Info/Xing/VBRI, APE, junk bytes in the candidate | A1: recorded (expected to remain); A2: 0. Neither passes or fails on this alone; Q-4 and Q-10 decide whether they matter | I |
| Q-9 | **Chapter-boundary identification** | Walker boundary table (byte, frame index, sample offset) vs decoded per-chapter durations; per-engine landing accuracy `A` (input to `06` `L_min`) | boundaries within 1 frame of decoded positions; `A` ≤ 0.05 s on every engine | M |
| Q-10 | **Seek accuracy** | Browser/native probes: seek to 1 s, 25/50/75 %, each chapter start + 0.5 s, `T_max − 5 s`; compare `currentTime` and decoded content (fingerprint of 1 s around the landing) with the expected position | landing ≤ 0.05 s and content matches, on every engine | M |
| Q-11 | **Continuous playback** | Play across ≥ 3 chapter boundaries (and the whole of one short book) at 1× and 2× | no stall, gap > 100 ms, restart, or duration change; `ended` only at the true end | M |
| Q-12 | **HTTP Range** | Against the uploaded candidate key (local MinIO in C; production read-only at G validation): 206, `Content-Range`, 416 beyond EOF, multi-segment seeks | as A §6.3 | M |
| Q-13 | **Resources** | `/usr/bin/time -v` and `df` sampling per run on the largest object (Don Quijote II, 636.9 MB) | peak RSS ≤ 256 MiB; temp disk ≤ `W` of `03` §3.1; CPU recorded and compared with `03` §2 | M (bounded) / I (values) |
| Q-14 | **Determinism and failure handling** | Run twice → identical candidate sha; injected corrupt region, truncated tail, mixed parameters, free-format frame | identical output; tool **rejects** and leaves the original untouched on every injected defect | M |

## 4. Decoders and engines

| Engine | Environment | In C? |
|---|---|---|
| ffmpeg (libavcodec mp3float) | dev VM | yes (reference) |
| Chromium (FFmpeg-based demuxer) | Playwright | yes |
| Firefox (own MP3 demuxer, header-trusting) | Playwright | yes |
| WebKit-GTK (GStreamer) | Playwright | yes, but **not** a substitute for Safari |
| Safari macOS / iOS (AVFoundation) | real devices | **F** (pending; BL-3) |
| Android ExoPlayer (expo-av), iOS AVPlayer (expo-av) | installed test builds | **F** (P-5 class, separate approval) |

K0 classification (`05` §4.3) requires Q-4 on **all** engines, including those in F. Until F runs, a candidate is at most **K0-provisional**, and activation waits for F.

## 5. Corpus

| Item | Why |
|---|---|
| Filipenses (local dev object, sha `c0ddf028…`, 4 chapters) | reproduced F01; A1 baseline exists |
| Marianela, Crimen y Castigo, Don Quijote II (largest), one 24 kHz object | long objects, both sample rates seen in P-1 [PD]; resource ceiling. **Need operator-provided copies** (local dev has only Filipenses [AR]); transfer per `03` §4 |
| James (packaging consistent) | negative control: candidate must equal the original's timeline exactly |
| Synthetic fixtures (`../harness/b1/qualification/identity/make-fixtures.sh` + A.1 fixtures) | inner tags, ID3v1, junk, large ID3, truncated tail, mixed sample rates, same-audio-different-tags |
| New synthetic fixtures for C | a chapter whose first audio frame has `main_data_begin > 0` after a removed block (Q-6 negative); CRC-protected frames; MPEG-1 44.1 kHz stereo; free-format frame (reject) |

## 6. Procedure (per object, per alternative)

1. Record input sha, size, walker output (chapters, params, `main_data_begin`, inner blocks).
2. Produce the candidate (A1 with fixed flags; A2 only if built for comparison in C).
3. Q-1, Q-2, Q-3, Q-5, Q-6, Q-7, Q-8, Q-9 offline (ffmpeg + walker).
4. Serve both from a local MinIO; Q-10, Q-11, Q-12 on Playwright engines; Q-4 per engine.
5. Q-13 sampling throughout; Q-14 with injected variants.
6. Write a per-object result row: pass/fail per criterion, measured values, engine versions, tool versions, hashes.
7. **STOP** criteria: any Q-6 violation, any non-deterministic output, any crash or OOM on the largest object → report before continuing.

## 7. Outputs of Checkpoint C (for PA review)

Selected alternative with the decision-rule evidence; per-object result table; the compatibility class each candidate earns (K0-provisional / K2); measured `A` per engine (for `06` `L_min`); resource measurements replacing the extrapolations in `03` §2; the tool (if any) with unit tests under the mirrored `tests/unit/` path. **No production object is touched in C.**
