# NEM-027 C/D-2 — Revised Q-1 and Q-5 specifications

The original C/D-1 criteria and FAIL results are preserved unchanged in `../c/README.md` §6.1, `../cd1/README.md` §2 and `../evidence/cd/c/a1-offline.json`. This document records the PA rulings of Mission C/D-2 and the corrected criteria. Labels as in `../b1/02` §0.

## 1. Q-1 — duration semantics (PA ruling: the original criterion compared quantities with different semantics)

### 1.1 Quantities (recorded separately for source and candidate)

| Symbol | Quantity | How measured |
|---|---|---|
| `Nphys` | physical MPEG frames: audio frames + every Xing/Info/VBRI frame | strict streaming parser (`../harness/cd2/mpeg_stream.py`) |
| `Naudio` | audio-payload frames (metadata frames excluded) | same |
| `Nlead` | leading metadata frames (0 or 1: the first frame of the object when it carries Xing/Info/VBRI) | same |
| `Ninner` | internal metadata frames (Xing/Info/VBRI frames after the first audio frame; e.g. retained chapter Info frames) | `Ninfo − Nlead` |
| `Xframes`, `Xbytes` | header-declared frame and byte counts (leading header) | same |
| `Dheader` | `Xframes × spf / sr`; `spf` from the actual version and layer (Layer III: MPEG-1 1152, MPEG-2/2.5 576) | derived |
| `Dframes` | `Naudio × spf / sr` (frame-derived audio duration) | derived |
| `Sdec` | decoded samples, per decoder, with and without gapless trimming | ffmpeg `-flags2 +skip_manual` on/off; browser engines separately |
| `delay`, `padding` | LAME-tag encoder delay / end padding | parser |
| `Dplay` | decoder-reported playback duration | engine `audio.duration`; `ffprobe format=duration` |

### 1.2 Counting conventions per header type (observed on the tested encoders; not assumed universal)

| Header type (identified by the LAME-extension encoder string) | `Xframes` convention | `Xbytes` convention | Evidence |
|---|---|---|---|
| **FFmpeg-written Xing/Info** (`Lavf`/`Lavc`; every A1 candidate) | `Xframes = Nphys − 1`: all physical frames after the leading header, **including retained internal Info frames** | `Xbytes = file bytes − leading ID3v2` | all 13 accepted A1 candidates [AR] `../evidence/cd2/a1-offline-v2.json` |
| **LAME-written Info** (`LAME…`; LibriVox chapter files) | `Xframes = Naudio` of its own chapter (the Info frame itself is not counted) | chapter bytes after its ID3v2 | B.1 identity walker on Filipenses and synthetic chapters: per-chapter Info count = counted audio frames [AR] |
| VBRI (Fraunhofer) | not observed locally | — | **NOT APPLICABLE** (no fixture); an input with VBRI is classified unsupported until a fixture exists |
| Unknown/absent LAME extension | no convention → `header_type_supported = false` | — | Q-1 **FAIL** (fail closed) |

### 1.3 Corrected Q-1 (structural; mandatory)

All must hold:
1. The header type is supported (§1.2).
2. `Xframes` equals its type's convention.
3. `Xbytes` equals its type's convention.
4. The TOC is present, has 100 entries, entry 0 = 0 and is non-decreasing. **No per-entry position rule** (PA-CD-02).
5. `Naudio(candidate) = Naudio(source)`.
6. The header-versus-audio difference is fully explained: `Xframes − Naudio = Ninner` for FFmpeg headers, `0` for LAME headers. The resulting `Dheader − Dframes = Ninner × spf/sr` is **recorded** (Filipenses A1: 3 × 26.1 ms = 78.4 ms).

A structurally consistent header is **not** proof of correct playback duration or timeline preservation. Those are judged functionally: decoded samples (Q-3/Q-5), engine duration, seek landing and content (Q-10), and continuous playback (Q-11).

**Re-evaluation:** corrected Q-1 = **PASS** on all 13 valid fixtures (C/D-1: FAIL on 6 of 13 under the original rule; that result stands as history).

## 2. Q-5 — encoder delay and padding (PA ruling: unresolved; measure effects; no metadata patching)

### 2.1 Distinction

- **Source-as-served timeline:** the decoded timeline of the object currently in storage (concatenated chapters, decoded as one stream).
- **Reconstructed independent chapter timeline:** each original chapter decoded separately, with its own gapless trimming, then laid end to end.

**They are not equivalent.** Measured on synthetic chapter sets, where the independent chapter files exist [AR]:

| Fixture | Chapter-start offset, served − independent (samples) | Total samples, served vs independent |
|---|---|---|
| J (MPEG-1 44.1 kHz, 3 chapters) | 0 / 299 / 2,009 (up to 45.6 ms) | 603,695 vs 599,760 |
| L (MPEG-2.5 8 kHz, 2 chapters) | 0 / 367 (45.9 ms) | 73,775 vs 72,000 |
| N (MPEG-2 24 kHz, 2 chapters) | 0 / 239 (10.0 ms) | 181,487 vs 180,000 |

### 2.2 Measured effects of the existing FFmpeg output (A1 candidates)

| # | Effect | ffmpeg 8.0.1 [AR] | Chromium 147 (A1 Filipenses) [AR] | Firefox / WebKit-GTK |
|---|---|---|---|---|
| 1 | Decoder-reported duration | `ffprobe` 993.933 s (= header-derived) | `audio.duration` 993.933 s; reference decode 993.831 s → **+0.102 s** (inner Info frames + untrimmed padding); original: +0.446 s | NOT RUN |
| 2 | Decoded sample count | source = candidate on every fixture (Filipenses 21,913,967) | — | NOT RUN |
| 3 | Content alignment at the beginning | identical PCM | +0.044 s vs control calibration (within 0.05) | NOT RUN |
| 4 | Alignment around each chapter boundary | identical PCM (0 samples) | content advance = captured advance: shift 0.000 / 0.006 / 0.000 s at the 3 boundaries | NOT RUN |
| 5 | Alignment near the end | identical PCM | seek to end − 3 s: content error −0.058 s | NOT RUN |
| 6 | End-of-stream | final padding not trimmed on source or candidate (identical) | `ended` at 993.933 s, no premature end, no restart; original: no `ended` within 8 s past the reference end | NOT RUN |
| 7 | Accumulated drift | 0 | 0 across boundaries during continuous play; seek landings vary ±0.13 s **non-cumulatively** (see Q-10) | NOT RUN |
| 8 | Gapless handling | trims 1,105 start samples (576 encoder delay + 529 decoder delay) on source and candidate. Trims end padding only on single files (source and candidate keep it: I 765, K 1,134, M 1,026); on concatenations neither source nor candidate trims end padding | not separately measurable with the current instrumentation | NOT RUN |

**Interpretation, for the PA's final Q-5 disposition:**
- Under ffmpeg, the candidate preserves the **source-as-served** timeline exactly, including the untrimmed final padding.
- It does **not** reconstruct the independent chapter timelines, and neither does the source.
- Writing padding 0 has no measured effect on decoded content under ffmpeg. Its effect in Firefox, WebKit, Safari and native players is unmeasured.

No metadata was patched.

## 3. Q-10 (newly discovered mandatory failure, C/D-2)

Chromium, A1 Filipenses (22.05 kHz, 3 retained inner chapter blocks):
- **5 of 8 seeks land 0.052–0.131 s from the reported position** (`currentTime` reports the exact target; content located at 0.97–1.0 correlation; latency calibrated on the same-rate single-file control, which is stable to 1 ms).
- **Q-10 FAIL.**

A1 J (MPEG-1 44.1 kHz) passes 7/7 (max 0.032 s). Single-file controls pass.

The cause is a hypothesis [H]: seek-position estimation over a stream whose byte-to-time mapping includes retained inner ID3v2/ID3v1/Info blocks. This is consistent with the J result (smaller relative tag size at 128 kb/s), but not proven.

The affected path (A1 browser qualification, the L-4 A1 benchmark, Firefox and WebKit runs) is **STOPPED** per §6.5.
