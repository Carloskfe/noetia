# NEM-027 Checkpoint B — 3. Root-cause → source-code traceability matrix

All paths are under `services/` at `8f2f294`. "Commit" = the commit that introduced the cited behaviour where it was identified with `git log` on the cited file, otherwise the file's last change before `8f2f294` (marked *last*). Evidence labels as in [`01-production-diagnostic-report.md`](01-production-diagnostic-report.md). Line numbers were re-checked in Checkpoint B (`grep -n`).

## 1. Content pipeline (shared foundation)

| Finding | Root cause | Path : line / symbol | Commit | Evidence | Workstream → proposed checkpoint |
|---|---|---|---|---|---|
| F01 | Byte concatenation of per-chapter MP3s; first chapter's Xing/Info (frames/bytes) becomes the whole file's header; inner ID3v2/Info/ID3v1 blocks remain | `api/src/ingestion/migrate-audio-to-minio.ts` `multipartUpload` (`Buffer.concat`, :144); also `fix-all-m4b-audio.ts:147`, `fix-pombo-audio.ts:91` | `a22169e` (2026-07-05) | A §6.1–6.2 [R]; P-1 80/81 [OP]; B: stream-copy remux keeps 4 inner ID3v2 + 4 Info blocks while fixing the leading header, PCM sha identical (`10-resource-cost-assessment.md` §1) [R] | B1 → C |
| F24 | Title-derived key with diacritic folding → `Génesis` and `Genesis` collide on `books/genesis-audio.mp3`; overwriting PUT; both rows updated | `api/src/ingestion/audio-source-resolver.ts:53` `minioAudioKey`; `migrate-audio-to-minio.ts:204` (`minioAudioKey(book.title)`), `:210` (`UPDATE books …`) | `a22169e` | [OP] same fingerprint/size/header; catalogue scan (only collision in 83 entries) [R]; duration match to ES transcript [D] | B2 → C (identity), G (repair) |
| F25 | Per-**item** source resolution; all chapter MP3s of a multi-book LibriVox item concatenated | `audio-source-resolver.ts:42` `pickChapterMp3s` (no per-book filter), `:75` `resolveAudioSource`; `catalogue.ts` Ephesians/Philippians share `4-epistles-king-james-version`, Genesis(en)/Exodus share `bible-kjv-01-03-…` | `a22169e`; catalogue `b1feda0` (2026-05-28) | [OP] identical metadata; duration ratios [D]; troubleshooting §12 "bundled-audio books" | B2 → C, G |
| F26 | Wikisource redirect not followed; stub stored as book text | `api/src/ingestion/wikisource-fetcher.service.ts:133` `fetch`, `:177` `listSubpages` (`action=parse` without `redirects=1`), `:166` longer-text choice | `145d294` (2026-06-28, longer-text rule) | public API state 2026-12-04 [R]; 3 phrases [OP] | B8 (ingestion gate) → D/G |
| F27 | Partial transcription committed | `transcriptions/Acts/` (3 files) | `eadf727` / `75f844f` era (*last* VTT commits) | merged end 2,937.5 s vs ≈ 10,065 s [D] | B4 → G |
| F28 | Coverage = aligned / text phrases; gate = coverage ≥ 0.90 | `api/src/ingestion/whisper-sync.service.ts:79`; `api/src/books/books.service.ts:47-53` | `6be3426` (2026-06-27, gate) | Acts 100 % in `docs/sync-procedures.md:291` [C] | B8 → D |
| F29 | Untimed `auto` map created at ingestion; no transcript | `api/src/ingestion/ingestion.service.ts:83-84, :104-105` | `78eb909` (*last*) | [OP]; `docs/sync-procedures.md:139` | B4/B8 → G |
| F30 | Merge offsets from archive.org probes or `last cue + gap`, not from the stored object | `api/src/ingestion/merge-transcriptions.ts:362` (`advance = useAudio ? chapterDurations[i] : last + gapSeconds`), `:387` `fetchChapterDurations` | `27f0434` (2026-07-09), `01d7a21` | Filipenses +0.96 s at ch. 2 (A §5.4) [R] | B4 → D |
| F31 | Independent windowed matching around a proportional estimate; earliest full-score window wins; end not bounded | `api/src/ingestion/phrase-aligner.ts:165` `alignPhrases`, `:196-197` window, `:200-205` scan + early break, `:76` `scoreWindow` (subsequence in 1.5n+5 window), `:233-237` times | `588332e` (2026-05-08), `0239628` (EMA, 2026-06-28), `5700bbe` (matchSpan, 2026-07-31) | 82/84 maps regress [OP]; Marianela 73 regressions, 41 short-phrase mis-anchors [R, A]; James 5/55 [OP] | B4 → D |
| F32 | Re-sync re-splits stored text | `whisper-sync.service.ts:39` (`this.splitter.split(rawText)`), `:82` | `6b28766` (2026-05-08) | code [C]; split-stability evidence A1 [R] | B3/B4 → D |
| F17 | Re-ingestion deletes and recreates the map | `ingestion.service.ts:103-105`, `:241-243` (`syncMapRepo.delete` + create) | `78eb909` (*last*) | A §5.1 [R] | B3 → D |
| F33 | No asset/transcript/map binding | `api/src/books/book.entity.ts:49-52`; `api/src/books/sync-map.entity.ts` (`SyncMap` columns) | — (original schema `1714000000005`) | [C] | B2 → E (schema, needs authorization) |
| F35 | One `exception` flag for "not narrated" and "not found" | `phrase-aligner.ts:209-216` | `fc27009` (2026-05-12) | [C] | B4 → D |
| F19 | Manual upserts bypass metrics | `api/src/books/sync-map.service.ts:18-35` `upsert` | `0f49cb7` (*last*) | A [R] | B8 → D |

## 2. Delivery and clients

| Finding | Root cause | Path : line / symbol | Commit | Evidence | Workstream → checkpoint |
|---|---|---|---|---|---|
| F02 | Mobile uses `book.audioStreamKey` as URI | `mobile/src/screens/reader/ReaderScreen.tsx:125`; `mobile/src/screens/clubs/LiveSessionScreen.tsx:41` | `484e260` (2026-05-19); keys became object keys at `a22169e` | A [C]; P-4 81/81 internal [OP] | B5/B6 → E |
| F03 | Cached path returns before audio init | `ReaderScreen.tsx:104-111` | `e1943a4` (*last*) | A [C] | B6 → E |
| F04/F05 | Media listeners registered before `<audio>` mounts | `web/app/(reader)/reader/[id]/page.tsx:123, :134-149, :206-248, :688` | `e5bdb7d` (*last*) | A OBS-W1/W2/W9/W10 [R] | B6 → E |
| F06 | Untimed phrase → time 0 | web `web/lib/reader-utils.ts:97-101`, `web/components/PhraseRenderer.tsx:72-79`; mobile `mobile/src/hooks/useAudioPlayer.ts:151-153`, `ReaderScreen.tsx:243-250` | `b8f5de3` / `df39aba` (*last*) | A OBS-W3 [R] | B5/B6 → E |
| F07 | ±10 s / ±15 s skips | `page.tsx:729,736,982,1001`; `useAudioPlayer.ts:139,143`; `mobile/src/components/AudioPlayerBar.tsx:48,62` | *last* as above | A [C] | B6 → E |
| F08 | Page-local speeds shadow preferences | `page.tsx:50` vs `web/lib/reader-preferences.ts:15` | `e5bdb7d` (*last*) | A OBS-W8 [R] | B6 → E |
| F09 | Debounce cleared, not flushed | `page.tsx:283-299` | *last* | A OBS-W7 [R] | B7 → E |
| F10 | No autosave during playback | `ReaderScreen.tsx:169-175, :243-250` | *last* | A [C] | B7 → E |
| F11 | Local copy always `synced:false`; replay ignores recency | `ReaderScreen.tsx:169-175`; `mobile/src/offline/sync.ts`; `mobile/src/hooks/useNetworkSync.ts:25-29` | `fae5fc1`, `0970b33` (*last*) | A OBS-M5 [R] | B7 → E |
| F12 | One LWW int, read-modify-write, no DTO | `api/src/books/books.controller.ts:266-284`; `api/src/books/reading-progress.service.ts:16-24` (`upsert`) | `91b6e6f` (2026-04-24) | A [C] | B7 → E (migration + API contract; separate authorization) |
| F14 | Early-break resolver | `web/lib/reader-utils.ts:49-60`; `useAudioPlayer.ts:33-41` | *last* | A replay [R] | B5 → E |
| F15 | Offset/fallback divergence | `useAudioPlayer.ts:41,151-153` vs `reader-utils.ts:85-101` | *last* | A OBS-M1/M2 [R] | B5 → E |
| F16 | Duration = last array element end | `reader-utils.ts:180-183`; `useAudioPlayer.ts:53-56` | *last* | A OBS-M4 [R] | B5 → E |
| F18 | Long map caching, no version | `books.controller.ts:221` (Cache-Control); `mobile/src/offline/book-download.ts:29-57` | *last* | [C] | B5 → E |
| F21 | 12 h URL; refresh broken/absent | `books.controller.ts:46` (`AUDIO_PRESIGN_TTL`), `:104-113`; `page.tsx:222-233` | `e71de10` (*last*) | A expiry → 403 [R] | B5 → E |
| F22 | No AppState/interruption handling | `useAudioPlayer.ts:84-87` | `df39aba` | [C] | B6 → F (device) |
| F23 | Sound created after unmount | `useAudioPlayer.ts:76-120` | `df39aba` | PR #72 tests | B6 → E (via #72, D-9 / G-4) |

## 3. Diagnostics (tools, not product)

| Finding | Path / symbol | Fix commit | Evidence |
|---|---|---|---|
| PA-A1-01 | `harness/prod-readonly-syncmap-stats.sql` CTEs `el`, `ph` | Checkpoint B (this PR) | `evidence/b/sql-qualification/` |
| PA-A1-02 | `harness/prod-readonly-audio-header-check.js` `readVbrHeader` | Checkpoint B | `evidence/b/pa-a1-02-frame-bounds.txt`, `evidence/b/audio-e2e/` |
| PA-A1-03 | `a1/production-runbook.md` rows 2.1, 3.3–3.8, 4.1, 7.1 | Checkpoint B (procedure) | `evidence/b/pa-a1-03-pipefail-demo.txt` |
| PA-A1-05 | `a1/product-contract.md` §2.2 Σ3; `a1/b2-media-dry-run-protocol.md` E5 | Checkpoint B (design) | `evidence/b/pa-a1-05-seek-tolerance-marianela-localdev.txt` |
