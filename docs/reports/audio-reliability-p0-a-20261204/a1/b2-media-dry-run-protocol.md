# NEM-027 — Future B-2 media repackaging dry run: acceptance protocol (PA-A05)

> **DESIGN ONLY. Not authorized for execution.**
> - D-7 approves the *direction*: a controlled dry run at a later checkpoint.
> - Execution needs its own PO instruction.
> - Replacing any production object needs a **further, separate** authorization after the dry run has been verified.
> - No Whisper rerun, no sync-map regeneration, no library-wide re-encode.

## 1. Objective and principle

Show, for a representative sample, that a **lossless repackaging** (stream copy into one correctly-headed MP3 stream) produces media that:
1. decodes to the same audio;
2. keeps the same timeline, so every sync timestamp stays valid without touching the map (a D-5 timestamp-preserving change of the *media*, not the map);
3. is seekable from beginning to end in real players.

Preliminary evidence:
- one local object (Filipenses) remuxed with identical decoded duration 993.909 s;
- all seeks landing on Chromium, Firefox and WebKit-GTK (Checkpoint A §6.2);
- A.1 fixture `03b` classified `consistent` by the qualified P-1 tool.

**One book is not qualification for the library** (PA-A05). This protocol defines what is.

## 2. Inputs and preconditions

| # | Precondition |
|---|---|
| P1 | P-1 executed (§5 of the runbook). The **candidate list** = objects classified `suspect_packaging_anomaly`. The P-1 report is attached |
| P2 | P-2 executed: `max_timed_end_s` per book is known |
| P3 | Dry-run authorization names the sample, the temporary storage location and the time window |
| P4 | Originals are read through a **read-only** credential, or the internal client in read-only mode. Outputs go to a **separate temporary prefix/bucket** (e.g. `audio-dryrun/`), never to `audio/` |
| P5 | Window outside CD deploys and the offsite-backup run (DEP-1) |

## 3. Sample (minimum)

At least **8 books**, chosen from the P-1/P-2 outputs to cover:

| Dimension | Required coverage |
|---|---|
| Length | ≥ 2 short (< 30 min), ≥ 2 long (> 6 h), rest medium |
| Chapters | ≥ 2 books with ≥ 20 chapters; ≥ 1 with 2–5 chapters |
| Encoding | Every distinct `(MPEG version, sample rate, channel mode, CBR/VBR, bitrate)` combination found by P-1 among suspects (LibriVox 64 kb/s 22.05 kHz mono CBR expected to dominate) |
| Packaging | Concatenated with stale Info (main case); any `indeterminate` objects P-1 found with `no_xing_info_vbri_header` (control); ≥ 1 already-`consistent` object (negative control: repackaging must be a no-op in effect) |
| Sync | ≥ 3 books with `whisper` maps (current pipeline) so timestamp preservation is measured against real maps |
| Language | ES and EN |

## 4. Procedure per book (dry run; nothing replaces originals)

1. **Fetch** the original to temporary local storage on the dry-run host. Record size, sha256, ETag.
2. **Repackage** losslessly: `ffmpeg -i original.mp3 -map 0:a -c copy -write_xing 1 -id3v2_version 3 out.mp3`. Keep no inner ID3/Info frames in the audio stream if the muxer passes them; record the exact command and ffmpeg version.
3. **Measure** both files (§5 criteria).
4. **Browser probe** (A `audio-probe.mjs` / `boundary-probe.mjs`, `--network none`) on both files.
5. **Upload** the candidate only to the temporary prefix. **Do not change** `books.audioStreamKey`.
6. **Real-device and Safari checks** against the temporary object, via a short-lived presigned URL, on the operator's devices (§5 E7).
7. **Record** the result row; delete local temporaries at the end.

## 5. Acceptance criteria (all must pass per book)

| ID | Criterion | Method | Pass threshold |
|---|---|---|---|
| E1 | **Decoded duration** equal | `ffmpeg -i X -f null -` `out_time` for original vs candidate | \|Δ\| ≤ 1 frame (26 ms at 22.05 kHz MPEG-2; 26.1 ms MPEG-1) |
| E2 | **Audio content equivalence** | Decode both to PCM. Compare sample-exact hashes, or, if the encoder delay/priming differs, align by cross-correlation and compare | Identical PCM, **or** identical after a constant offset ≤ 1 frame with max abs difference 0 |
| E3 | **Header correctness** | Qualified P-1 tool against the temporary object | `consistent`, declared share 0.95–1.02, declared seconds within 1 s of E1 |
| E4 | **Chapter-boundary timing** | Per chapter boundary: decoded time of the boundary in the original (sum of decoded chapter durations, A §5.4 method) vs candidate (silence/energy detection or frame index) | Every boundary \|Δ\| ≤ 50 ms |
| E5 | **Seek: beginning, middle, end** | Browser probe seeks to 1 s, 25 %, 50 %, 75 %, `T_max` − 5 s, and the start of 3 chapters ≥ 2 | `currentTime` lands within 0.25 s on Chromium, Firefox, WebKit-GTK; no `ended`, no restart at 0 |
| E6 | **Sync timestamp preservation** | For ≥ 20 stored phrase timestamps per book (start, middle, end, 3 chapter transitions), compare a spectral fingerprint of the 2 s window at that timestamp in original vs candidate. No Whisper, no map change. E2 implies this; E6 checks it directly at the timestamps users seek to | Windows match at the same timestamps (best-match offset ≤ 50 ms) |
| E7 | **Real Safari and native devices** (where available) | macOS/iOS Safari `<audio>` + installed app on iOS (AVPlayer) and Android (ExoPlayer): duration shown, seek past chapter 2, play from 90 % | Seeks land; duration correct. **If no device is available, record "NOT VERIFIED" — it is not a pass** |
| E8 | **Range/delivery** | Ranged GET via the temporary presigned URL through the public storage path | 206 with correct `Content-Range` |
| E9 | **Size sanity** | Candidate size vs original | Within ±1 % (header/tag differences only) |

Library-level acceptance requires:
- all sample books pass E1–E6, E8 and E9;
- E7 passes on at least one Safari-class engine and one native platform, or is explicitly accepted as unverified by the PO;
- **zero** unexplained deviations.

## 6. Storage, rollback and safety

| Topic | Requirement |
|---|---|
| Temporary storage | ≈ size of the sample (each candidate ≈ original size). Library-wide, a later run would need ≈ the total audio size free while originals are retained |
| Originals | **Never modified or deleted** in the dry run. In a later replacement, originals are retained (renamed or versioned) until post-replacement verification passes, with a written retention period |
| Rollback | Dry run: delete the temporary prefix. Later replacement: restore by pointing `audioStreamKey` back, or by restoring the original object. Rehearsed on one book first |
| Writes | Dry run writes only to the temporary prefix; **no DB writes**. A later replacement would change objects and possibly `audioStreamKey`, which is protected data and needs separate authorization |
| Caching | Presigned URLs are 12 h, and clients cache URLs (web refreshes on error). A replacement plan must account for in-flight sessions holding old URLs |
| Resources | Stream copy is CPU-light. I/O ≈ 2 × object size per book. Run sequentially |

## 7. Report

One row per book:

| Column group | Columns |
|---|---|
| Object | id, title, original sha256, candidate sha256, sizes |
| Results | E1–E9 values and pass/fail, ffmpeg version, command |
| Evidence | browser engine versions, device list |

Plus a library-level recommendation for PA/PO. Labels follow the reporting protocol ([R]/[O]).
