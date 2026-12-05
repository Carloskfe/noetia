# PA-CD-19: A2 generated Xing/Info + LAME-layout header, compatibility assessment

**Evidence:**
- `../evidence/cd4/offline-a1-a2v2.json` (`header_study`)
- `../evidence/cd4/header-markers.json`
- browser rows: `../evidence/cd4/engines/*.report.json`
- code: `../harness/cd4/a2_repack.py` (`HEADERS`, `build_info`, `read_lame_ext`)

**Decoders measured locally:**
- **FFmpeg 8.0.1:** libavformat `mp3dec` plus libavcodec. Chromium's media pipeline also uses FFmpeg.
- **GStreamer 1.28.2:** `mpegaudioparse` plus `avdec_mp3`. WebKit-GTK plays media through GStreamer.
- **Chromium 147, Firefox 148, WebKit-GTK (Playwright build):** see §5.

A2 never re-encodes. Every variant below has the same audio frames, byte for byte (payload SHA-256 identical to the source's).

## 1. What A2 writes (v2)

The header is one leading frame. The frame header uses the stream's own MPEG version, sample rate and channel mode, with the smallest bitrate index whose frame can hold the tag, no CRC and no padding bit. Its side info is all zero, so `main_data_begin` = 0 and the frame carries no audio.

| Field | Value | Required for correct interpretation? |
|---|---|---|
| Tag `Info` (CBR) / `Xing` (VBR) | by the audio's bitrate set | **Required.** Decoders identify the metadata frame by this tag and do not play it as audio |
| Flags | `0x0F` (frames, bytes, TOC, quality) | Required for the fields that follow |
| Frames | number of audio frames (the Info frame is not counted, LAME convention) | **Required.** Duration = frames × samples per frame (minus delay/padding when honoured) |
| Bytes | Info frame + audio frames (= file size) | Required by TOC-based seeking (byte position = TOC/256 × bytes) |
| TOC | 100 entries; entry 0 = 0; entry i = 256 × offset of the frame at i % of the duration / bytes | Used for seeking by decoders that seek through the TOC (VBR). For CBR, several decoders compute positions arithmetically. Measured: browsers seek correctly on A2 (§5) |
| Quality | 0 (unknown) | Optional |
| **LAME-layout extension, version string (9 bytes)** | see §3 | **Determines whether delay/padding are honoured** (§2) |
| Tag revision / VBR method | 0 / 1 (CBR) or 0 (unknown) | Optional |
| Lowpass, replay gain, flags, ATH | 0 | Optional (not used for timing) |
| Bitrate | kbps (CBR) / 0 | Optional |
| **Encoder delay / end padding** (12 + 12 bits) | delay = the source's first-segment delay; padding = the source lead header's padding only when that header describes the whole stream, else 0 (source-as-served end behaviour) | **Required for gapless timing**, when the version string is accepted |
| Music length | Info frame + audio frames | Optional (written correctly) |
| Music CRC | CRC-16 (0x8005 reflected, initial value 0) of all audio frames | Optional; no measured decoder validates it |
| Tag CRC | CRC-16 of the frame bytes preceding the CRC field | Optional; **no measured decoder validates it** (§2). Convention verified against a real LAME 3.99r tag (Filipenses source: stored 0x43BF = computed 0x43BF). FFmpeg's own writer uses a different coverage for mono / MPEG-2 frames (A1 tags do not match), which also shows the CRC is not checked on read |

## 2. Decoder behaviour by header variant (identical audio frames)

The values are differences from the source as served. They are the same on all 6 study inputs (Filipenses, I, J, N, L, S24c); single files additionally show the untrimmed end padding.

| Variant | Version string | FFmpeg samples | FFmpeg start offset | GStreamer samples / duration |
|---|---|---|---|---|
| lame-compat | `LAME3.100` | **= source** | **0** | gapless (= ffmpeg); duration = reference |
| lame-nocrc | `LAME3.100`, tag CRC = 0 | = source | 0 | gapless; duration = reference |
| **lame-marker-a2** | `LAME-A2v2` | **= source** | **0** | gapless; duration = reference |
| lame-marker-blank | `LAME` + 5 NUL bytes | = source | 0 | gapless; duration = reference |
| honest | `NEM27A2v2` | **+1,105** (+1,341 / +1,248 on single files) | **+1,105** (576 encoder delay + 529 decoder delay not removed) | every frame decoded; duration +1 frame-equivalent |
| xing-only | (no extension) | +1,105 | +1,105 | every frame decoded |
| A1 (FFmpeg, reference) | `Lavf…` | = source | 0 | **GStreamer ignores `Lavf`:** every frame decoded |

**Findings:**
1. **Encoder identification influences gapless handling.** Both decoder families honour delay and padding only when the version string starts with `LAME`. FFmpeg also accepts `Lavf`/`Lavc` (A1); GStreamer did not. Without an accepted prefix, playback starts 1,105 samples early, about 50 ms at 22.05 kHz, which is the size of the effects Q-10 is meant to catch.
2. **The version digits are not needed.** `LAME` followed by NUL padding or by `-A2v2` behaves exactly like `LAME3.100` in both decoders.
3. **Integrity fields are not enforced.** A tag CRC of 0 gives identical behaviour. A2 still writes correct CRCs (LAME convention) and verifies them before publication.

## 3. Recommendation (for PA)

- **Do not write `LAME3.100`.** It claims a specific encoder version that did not produce the file. It was the C/D-3 behaviour; the `lame-compat` variant is kept for comparison only.
- **Use `LAME-A2v2` (variant `lame-marker-a2`) as a documented compatibility marker.**
  - The first 4 bytes, `LAME`, are the **tag-layout identifier** that both decoder families need before they read the delay/padding fields.
  - The remaining 5 bytes identify A2 version 2, not any LAME release.
  - The A2 output's provenance (source digest, method, version) belongs in the qualification record, not in this field.
- **Alternative:** if PA considers any use of `LAME` unacceptable, the `honest` header is the only option. It is **not** timeline-preserving: +1,105 samples at the start in FFmpeg and GStreamer. Using it would require PA to accept a start shift, which this assessment does not recommend.
- The choice is subject to the cross-engine results in §5 and to Safari / native evidence (`device-test-package/`). Apple's decoders were **not measured**.

## 4. Limits

- Only the decoders listed above were measured. CoreAudio/AVFoundation (Safari, iOS), Android MediaCodec/ExoPlayer and the Firefox MP3 demuxer's LAME handling are reported in §5 or in the device package. None is assumed.
- No claim is made about LAME-tag fields that no measured decoder reads (replay gain, ATH, preset).

## 5. Browser behaviour (instrumentation v5b)

**Source:** `../evidence/cd4/engines/<engine>.report.json`. WAV calibration was valid at every rate. Error = landed − requested.

| File / variant | Chromium 147 duration Δ | Chromium beginning | Chromium seek error (median, range) | Firefox 148 duration Δ | Firefox beginning | Firefox seek error (median, range) |
|---|---|---|---|---|---|---|
| Filipenses `LAME-A2v2` | +0.024 s | PASS | −0.050 (−0.050…−0.024) | 0.000 | PASS | +0.026 (+0.022…+0.030) |
| Filipenses `LAME3.100` | +0.024 s | PASS | −0.050 (−0.051…−0.023) | 0.000 | PASS | +0.026 (+0.024…+0.030) |
| Filipenses `NEM27A2v2` (honest) | **+0.050 s** | UNVERIFIED (at threshold) | −0.050 (−0.051…−0.023) | +0.026 | PASS | **0.000** (−0.029…+0.005) |
| I `LAME-A2v2` | 0.000 | PASS | −0.051 | 0.000 | PASS | +0.025 |
| I `NEM27A2v2` (honest) | +0.061 | PASS | −0.050 | +0.037 | PASS | −0.001 |
| I control (original LAME tag) | 0.000 | PASS | −0.051 | 0.000 | PASS | +0.026 |

**Findings:**
1. **`LAME-A2v2` is indistinguishable from `LAME3.100` in both browsers:** same duration, same beginning, and seek errors within u.
2. **Chromium.** The honest header is not honoured: duration is one delay-equivalent longer, which matches FFmpeg (§2). Chromium's seek error (−1,105 samples) is the same for every header and for untouched controls: an engine behaviour (report C4-F1), not a header effect.
3. **Firefox.**
   - With LAME-style headers, its seeks land ≈ +25 ms late, the same as on the untouched LAME-tagged controls.
   - With the honest header, they land at ≈ 0 and the duration is +26 ms.
   - So Firefox reads the gapless fields and applies them differently at time 0 and at seeks. The mechanism is not established.
4. **The recommendation in §3 is unchanged.** `LAME-A2v2` keeps the source-as-served timeline at the start and in duration on FFmpeg, GStreamer, Chromium and Firefox. The honest header would shift the start by +1,105 samples in FFmpeg, GStreamer and Chromium.

**Not measured:** Safari, iOS and native players (`device-test-package/`). WebKit-GTK: path stopped (report §5.5).
