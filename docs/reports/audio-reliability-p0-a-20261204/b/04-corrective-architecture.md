# NEM-027 Checkpoint B — 4. Corrective architecture specification

> **Checkpoint B.1 notice (2026-12-04).** §2.2 (repackager selection) is superseded by [`../b1/07`](../b1/07-media-packaging-qualification-protocol.md) (PA-B05); §3.3 identity checks by [`../b1/08`](../b1/08-audio-identity-verification.md) (PA-B06). The text below is kept unchanged as historical evidence.

**Status: PROPOSED.** Nothing here is implemented or authorized. Product rules come from PO decisions D-0…D-9 (`docs/engineering-missions/IN-PROGRESS/PO-APPROVAL-NEM-027-2026-12-04.md`); open boundary items stay **proposals** (BP-1…BP-10, [`13-risks-blockers-decisions.md`](13-risks-blockers-decisions.md)). Alternatives and rejected options: [`05-alternatives-tradeoffs.md`](05-alternatives-tradeoffs.md).

## 0. Principles

1. **Fix the content foundation first, then make clients honest about it.** Media packaging (F01), wrong assets (F24, F25) and alignment (F31) are data/pipeline defects. No client computation can repair them; clients must detect and degrade safely (D-6).
2. **Identity is immutable; time is correctable.** Phrase identity (index, text, type, order) is frozen once published (D-5). Corrections change only `startTime` / `endTime` / unmatched status.
3. **Bind everything to content, not names.** Audio assets are identified by content hash; a map records the asset and transcript it was timed against (fixes F24/F25/F33 class).
4. **Reuse before regenerate.** Existing recordings (our MinIO objects) and committed Whisper transcripts (1,743 files in `transcriptions/`) are the inputs. Whisper only where no usable transcript exists (Call of the Wild; Acts chapters 4+).
5. **Offline, sequential, restartable, reversible.** One book at a time; originals kept until the corrected pair is verified and accepted; activation is a pointer change.
6. **One resolution algorithm.** One specification and one source module for time↔phrase resolution and navigation, used by both clients (§5).

## 1. Target data flow

```
                ┌────────────── existing inputs (reused) ───────────────┐
 stored text ──►│ canonical phrases = CURRENT sync_maps.phrases (frozen) │
 MinIO object ─►│ audio object (concatenated chapters)                  │
 transcripts ──►│ per-chapter VTTs in transcriptions/<Book>/            │
                └───────────────┬───────────────────────────────────────┘
                                ▼
 [A] asset builder (B1)   frame walk → chapter boundaries + audio-frame stream
                          → repackaged object (single correct Xing/Info+LAME, seek TOC)
                          → asset manifest {sha256, bytes, frames, decodedDuration,
                             chapterBoundaries[], sourceKey, sourceSha256, toolVersion}
                                ▼
 [B] identity check (B2)  manifest vs book record: language, expected duration,
                          transcript coverage, uniqueness across books
                                ▼
 [C] transcript re-merge  per-chapter VTTs offset by the asset's OWN chapter
     (B4)                 boundaries (not archive.org probes, not gaps)
                                ▼
 [D] aligner v2 (B4)      monotonic, contextual alignment of the FROZEN phrase list
                          → new timestamps only (+ unmatched/not-narrated status)
                                ▼
 [E] validation gate (B8) identity invariants, structure, chronology, semantic and
                          bidirectional coverage, media checks, browser probes
                                ▼
 [F] activation           new object key + new map version; pointer swap; old kept
                                ▼
 API playback contract (B5) → web / mobile (B6) → position persistence (B7)
```

## 2. B1 — Audio ingestion and packaging

### 2.1 Current paths and root cause [C]

| Step | Path | Behaviour |
|---|---|---|
| Acquire | `migrate-audio-to-minio.ts` `resolveChapters` → `audio-source-resolver.ts` `resolveAudioSource`, `archiveIdFromLibrivoxHtml` | archive.org item id from an existing key or the **first** archive.org link on the LibriVox page |
| Select | `pickChapterMp3s` | every `_64kb.mp3` of the item, sorted by first digit run (`sortByChapterNumber`) |
| Assemble | `multipartUpload` | `Buffer.concat` of whole chapter files into 10 MB parts → one object; no re-encode, no remux |
| Store | `minioAudioKey(title)` → `books/<slug>-audio.mp3`; `UPDATE books SET "audioStreamKey"` | overwrite-on-collision; DB pointer = key |
| Legacy | `fix-all-m4b-audio.ts:147`, `fix-pombo-audio.ts:91`, `seed-audio*.ts` | same concatenation pattern / external URLs |

**Root cause of the incomplete metadata:** each LibriVox chapter MP3 starts with its own ID3v2 tag and a LAME `Info` frame giving **that chapter's** frame and byte counts. Byte concatenation leaves the first chapter's Info frame as the first frame of the whole object. Header-trusting demuxers (Firefox, WebKit-GTK, A §6.2 [R]; Safari/AVFoundation and native players [U]) take the duration and seek map from it, so they cap duration at chapter 1 and clamp seeks. Inner ID3v2, Info and ID3v1 blocks stay in the stream (4 of each in Filipenses [R]). P-1 found this shape in 80/81 records [OP].

### 2.2 Selected design — frame-accurate lossless repackager [PROPOSED]

An offline tool (location: `services/api/src/ingestion/` beside the other ingestion scripts; Checkpoint C) that, for one object:

1. **Streams** the stored object once (no full-object buffer; bounded memory, §7) and walks it **frame by frame**: ID3v2 (synchsafe size validated), MPEG audio frames (header validated and confirmed by a consistent successor, as the qualified P-1 parser does), LAME/Xing/Info frames, ID3v1 `TAG` blocks, junk.
2. Records **chapter boundaries** = positions where an ID3v2 tag and/or Info frame starts a new chapter, as `{frameIndex, sampleOffset, byteOffset}`, plus each chapter's LAME encoder delay/padding when present.
3. Writes a new object containing **only the audio frames, byte-identical and in order**, preceded by **one** new Xing/Info + LAME frame with: total frames, total bytes, a 100-entry seek TOC, and the first chapter's encoder delay. Inner chapter Info frames, ID3v2 and ID3v1 blocks are dropped (they carry no audio).
4. Produces the **asset manifest** (JSON): `sha256` (new object), `bytes`, `frames`, `sampleRate`, `channels`, `bitrateMode`, `decodedDurationSeconds` (§2.4), `chapterBoundaries[]`, `innerEncoderDelays[]`, `sourceKey`, `sourceSha256`, `toolVersion`, `createdAt`.

**Why frame-level and not only `ffmpeg -c copy`** (details in `05` §1): the stream-copy remux fixes the leading header and keeps PCM identical under ffmpeg (sha `77ddac4b…` both, [R]), but it **keeps the inner chapter Info frames and ID3 blocks** (4 + 4 still present [R]). Whether every player skips those identically (ffmpeg does; others may decode an Info frame as ~26 ms of silence) is exactly the "do not assume stream copy preserves the timeline" risk. The frame walker removes them deterministically and **also yields the exact chapter boundaries** needed by B4 (§4.3). `ffmpeg -c copy` stays the **qualified fallback** (A proved it on three engines).

### 2.3 Chapter boundaries and encoder delay

| Quantity | Treatment |
|---|---|
| Inner Info frame at each boundary (one MPEG frame, no audio) | Removed. Timeline effect: 0 for decoders that already skip it; −1 frame (26.1 ms at 22.05 kHz MPEG-2) per boundary for decoders that played it as silence. Measured per engine in Checkpoint C (criterion C-E4) |
| Encoder delay/padding of chapters 2…n | Not trimmed by any decoder today mid-stream (no gapless metadata applies there); unchanged by repackaging; recorded in the manifest |
| Encoder delay of chapter 1 | Copied into the new LAME header so gapless-aware decoders trim exactly as before |
| Sync timeline | Defined as the **decoded sample timeline of the repackaged asset** (§2.4). Maps are re-timed against it (B4), so any per-boundary difference is absorbed by construction instead of assumed away |

### 2.4 Independent decoded-duration verification and audio equivalence

| Check | Method | Acceptance |
|---|---|---|
| Decoded duration | Full decode of the **new** object with ffmpeg (`-f null`), count samples | `|frames × spf / sr − decoded| ≤ 1 frame`; header-declared duration within one frame of decoded |
| Audio equivalence | (a) **frame-payload identity**: sha256 over the concatenated audio-frame bytes of the source (after removing non-audio blocks) = sha256 over the new object's audio frames; (b) **PCM identity**: sha256 of decoded PCM of source and new object | (a) must be equal (it is the lossless proof); (b) equal, or different **only** by whole removed Info frames at the recorded boundaries (≤ 1 frame each, explained by the manifest) |
| Header correctness | Qualified P-1 parser on the new object | `consistent`, declared share 0.95–1.02 |
| Seekability | Browser probes (Chromium, Firefox, WebKit-GTK; Safari and native at F) at 1 s, 25/50/75 %, last chapter start, `T_max − 5 s` | Landing within one frame + 0.05 s (`diagnostic-followups.md` §5) |
| HTTP Range | Range/206/Content-Range/416 probes against MinIO with the new key | As A §6.3 |

### 2.5 Failure handling and rejection

The tool **rejects** (writes nothing, leaves the original untouched) when: the walk finds an unparseable region > 1 frame that is not ID3/TAG/junk-between-chapters; mixed sample rates or MPEG versions; frame-payload identity fails; decoded duration differs from the frame count by > 1 frame; free-format frames; the object is not MPEG Layer III. Rejected books keep their current asset and fall under D-6 at runtime.

### 2.6 Ingestion of new audio (prevention)

- Replace `minioAudioKey(title)` with **content-addressed, book-scoped keys**: `audio/books/<bookId>/<sha256-prefix-16>.mp3` (no title, no collision; a new version never overwrites the old one).
- Assemble by **frame-level concatenation** (the same walker) instead of `Buffer.concat`, so new objects are born with a correct header, and run the B8 gate before activation.
- Per-book chapter selection for multi-book items (§3.3).

## 3. B2 — Audio identity and provenance

### 3.1 Relationship model [PROPOSED]

| Entity (logical) | Identified by | Holds |
|---|---|---|
| Book | `books.id` | title, language, edition (collection + source text id), `audioStreamKey` (active asset pointer, existing column) |
| Edition / text source | catalogue `source` + `gutenbergId` / `wikisourceTitle(s)` | stored text `textFileKey` |
| Narration source | LibriVox project URL + archive.org item id + **selected chapter file list** | — |
| Audio asset | `sha256` of the object | manifest (§2.2) + `language`, `narrationSource`, `bookId` |
| Transcript artifact | path + git blob sha of `transcriptions/<Book>/*.vtt` and merged file | language detected, duration covered |
| Sync-map version | `mapVersion` (monotonic per book) | `phraseSetHash` (B3), `audioAssetSha256`, `transcriptSha`, `alignerVersion`, metrics |

### 3.2 Where the relationship is stored

| Option | Schema change | Delivers | Recommendation |
|---|---|---|---|
| **P-A Manifests in storage** (`audio/books/<bookId>/<sha>.manifest.json`, `…/maps/<mapVersion>.manifest.json`) + existing `audioStreamKey` as the active pointer | **None** | Provenance, rollback, validation inputs. The API cannot cheaply serve duration without reading the manifest | **Checkpoints C, D, G** (recovery tooling needs no schema) |
| **P-B Additive columns/table** (`audio_assets` table; `sync_maps.audioAssetSha256`, `mapVersion`, `phraseSetHash`) | Additive migration | API serves `durationSeconds`, compatibility (B5), ETag/version (F18) | **Checkpoint E**, only with PA review and separate PO authorization (D-5/D-3 context: protected reader data) |

Justification for P-B (submitted, not decided): F24/F25/F33 show that the **absence of a binding** is the root cause of contamination, and the B5 contract needs `durationSeconds` and a map↔asset compatibility signal per request. Without P-B the API would read a manifest per book request (one small storage GET, cacheable) — viable but weaker.

### 3.3 How wrong assignments enter today, and the preventive validation

| Entry path [C] | Example | Prevention |
|---|---|---|
| Lossy title→key mapping (`minioAudioKey`) | F24 Génesis/Genesis | Content-addressed book-scoped keys; **uniqueness check**: no two books may point to the same asset sha unless declared (PO policy for genuine shared recordings) |
| Multi-book source item, no file filter (`pickChapterMp3s`) | F25 Ephesians/Philippians, Genesis(en)/Exodus | Chapter files selected per book: by filename pattern + ID3 title, **confirmed by transcript content** (first and last chapter files must match the book's first/last canonical phrases) |
| First archive.org link on a LibriVox page (`archiveIdFromLibrivoxHtml`) | none observed | Record the item id in the manifest; reviewer confirmation for new books |
| Map timed against a different recording than the stored object | F25 maps (timed against Ephesians-only files) | Map version carries `audioAssetSha256`; validation re-times or rejects when the asset changes |

**Identity/language validation (per asset, no Whisper):**
1. **Expected-duration check:** decoded duration vs the book's own transcript end (committed VTT) within 2 % + 30 s; vs other books' transcripts to detect swaps.
2. **Language check:** compare the book's canonical text with the transcript **for the same asset** (token containment in sampled windows at 10/50/90 %): Spanish text vs English transcript scores near 0. The transcript must be the one produced from this asset (or its chapter files, verified by duration).
3. **Content identity across books:** sha256 of audio-frame payload (§2.4) — equal hashes for two books = same recording (Eph/Phil verification G0-2).
4. **First/last phrase anchor:** first and last 3 narratable phrases found in the first/last 5 % of the transcript.

## 4. B4 — Synchronization algorithm

### 4.1 Causes in the current implementation [C, R]

| Symptom | Cause (`phrase-aligner.ts`) |
|---|---|
| Timestamp regressions (82/84 maps [OP]) | Search window `expectedIdx ± 150` words around a **proportional estimate** (`:196-197`), independent of where the previous phrase matched; nothing forbids matching before it |
| Incorrect short-phrase matches | `scoreWindow` (`:76`) = fraction of phrase tokens found as a subsequence in a 1.5n+5 window; a 1–2-token phrase scores 1.0 at **any** occurrence, and the scan keeps the **earliest** maximum (`:200-205`) — Marianela: 41 of 73 regressions are such mis-anchors [R, A §5.3] |
| Overlapping intervals (James 55 [OP], Marianela 339 [R]) | `endTime` = end of the last matched token in the window (`:233-237`), never bounded by the next phrase's start; windows of consecutive phrases overlap |
| Unmatched phrases | `best.score < 0.20` → `exception:true`, 0/0 (`:209-216`); also caused by text/audio divergence (edition, apparatus) and by F26-type stubs; "not narrated" and "not found" share one flag (F35) |
| Incorrect chapter-boundary alignment | Merged transcript offsets not from the stored object (F30, `merge-transcriptions.ts:362`); proportional estimate ignores chapter structure; LibriVox chapter announcements partly stripped by heuristics (`stripAnnouncement`) |
| Timed phrases never highlighted (102 in Marianela [R]) | Client resolvers break at the first start > t (F14) **plus** regressions (F31) |

### 4.2 Selected design — anchored monotonic sequence alignment [PROPOSED]

Align the **frozen canonical token stream** (narratable phrases in canonical order, tokenized with the existing `normalizeWord`/`tokenize`) to the **transcript word stream** as one ordered sequence problem, chapter by chapter:

1. **Chapter segmentation.** Transcript side: the asset's chapter boundaries (§2.3) applied to the per-chapter VTTs → per-chapter word lists on the asset timeline. Text side: canonical `heading` phrases and chapter structure. Pairing is validated by anchor density; when headings and audio chapters do not correspond 1:1 (LibriVox groups chapters, e.g. "Capítulos 1 al 8 de Génesis"), the whole book is one segment with chapter boundaries used as soft anchors.
2. **Anchors.** Token n-grams (n ≥ 4) that are **unique** in both the text segment and the transcript segment. Keep the **longest increasing subsequence** of anchor pairs (monotone in both streams). This is what guarantees chronology — no sorting, no clamping.
3. **Gap filling.** Between consecutive anchors, a **banded edit-distance alignment** (Needleman–Wunsch with match/substitute/insert/delete costs; fuzzy match via the existing normalization, digit-dropping, and a small edit-distance allowance for ASR spelling). Band = local length difference + margin; memory O(band × gap length).
4. **Phrase timing.** `startTime` = start of the first aligned transcript word of the phrase; `endTime` = end of its last aligned word. Because transcript words are ordered and the alignment is monotone, `start_i ≤ start_{i+1}` holds by construction, and `end_i ≤ start_{i+1}` whenever Whisper word times themselves are non-overlapping (residual word-time overlaps from the ASR are reported, not edited).
5. **Unmatched classification** (fixes F35 without changing identity): a phrase with no aligned words is `exception:true` (as today — schema unchanged) and the map version metadata records the reason class per phrase: `not_narrated` (inside a text region with no transcript counterpart, e.g. apparatus) vs `alignment_gap` (inside a matched region). D-1 treats both as unmatched (resolves backward); acceptance metrics treat them differently.
6. **Short phrases** are never matched in isolation: they are positioned by the alignment path between their neighbours, which removes the "earliest occurrence" class (41 Marianela mis-anchors).

**Reuse of existing transcripts:** the aligner consumes the committed per-chapter VTTs. Re-merging with the asset's own chapter boundaries removes F30 without Whisper. Whisper is needed only where transcript coverage of the asset is incomplete (Acts, F27) or absent (Call of the Wild, F29), or where validation shows the transcript belongs to another recording (F25 books, after asset correction).

### 4.3 Semantic acceptance criteria (not merely structural)

Per map version, computed by the validator (B8) against the same asset and transcript:

| Metric | Definition | Proposed threshold |
|---|---|---|
| S1 text→audio coverage | narratable tokens aligned / narratable tokens | ≥ 0.90 (current gate's intent, token-based) |
| **S2 audio→text coverage** | transcript words aligned / transcript words (excluding announcements) | ≥ 0.85 — catches stubs (Acts: 2 phrases vs 2,937 s of words) and wrong assets |
| S3 phrase containment | for phrases with ≥ 3 tokens: fraction of their tokens present in the transcript words inside `[start, end]` | median ≥ 0.9; ≤ 2 % of phrases below 0.5 |
| S4 local order | start-time regressions among timed phrases | **0** (guaranteed by construction; a non-zero value is a defect in the aligner, not a tolerance) |
| S5 anchor residual | for anchors, |phrase start − anchor word start| | p95 ≤ 0.3 s |
| S6 chapter boundary | first narratable phrase of each audio chapter starts within the chapter's first 30 s of non-announcement audio | 100 % of chapters |
| S7 independent spot check | stratified 20 phrases per book (beginning, each chapter transition, end, 5 short phrases): listen at the phrase start | ≥ 19/20 correct (human check, recorded) |
| S8 identity invariants | B3 checks | must pass (blocking) |

The thresholds are engineering proposals for PA review. Whether a book that fails S1/S2 is hidden, shown text-only, or shown with audio-only is **product policy → PO** (B8).

## 5. B5/B6 — Shared playback contract and client behaviour

Specified in [`06-playback-contract.md`](06-playback-contract.md). Architecture decisions:
- **Backend** owns: authorization, URL issuance and renewal, asset identity and duration (from manifest / P-B), map version and asset↔map compatibility, capability state (B8), position ordering (B7).
- **Clients** own: media element / player lifecycle, seek execution and confirmation, highlight, navigation UI, local persistence queue.
- **Shared logic** (time→phrase, phrase→time, ±2 navigation, seek confirmation, playable horizon) lives in **one TypeScript source module** `reading-sync` with shared golden vectors. Because production images build from per-service contexts (`docker-compose.server.yml:40` api, `:107` web) a workspace package would need build-infrastructure changes; the proposal is a **vendored, byte-identical copy** in `services/web/lib/reading-sync/` and `services/mobile/src/reading-sync/`, with a unit test in each service that checks the copy's hash against a shared golden-vector file. (Alternative: workspace package after an infra mission; see `05` §5.)

## 6. B7 — Position persistence

Specified in `06-playback-contract.md` §6: two logical positions (D-3), intent-ordered writes with idempotency (D-4; mechanism = BP-9, PO decision), flush on navigation/background, offline queue with ordering metadata. Requires an additive migration and an API contract change → **separate authorization** (protected reader data).

## 7. B8 — Content activation and validation

Specified in [`08-content-validation-activation.md`](08-content-validation-activation.md): per-book capability states (text / audio / sync), independent validators, activation by pointer swap, quarantine, safe fallback. Publication and availability policy for partial capability is **submitted to the PO**.

## 8. B3 — Canonical phrase identity

Specified in [`07-phrase-identity-strategy.md`](07-phrase-identity-strategy.md): the published phrase list is the identity; timestamp-only map updates verified by `phraseSetHash` and per-element invariants; re-split and re-ingest paths fenced.
