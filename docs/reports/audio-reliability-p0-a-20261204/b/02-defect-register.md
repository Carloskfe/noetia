# NEM-027 Checkpoint B — 2. Updated defect register and severity assessment

Labels as in [`01-production-diagnostic-report.md`](01-production-diagnostic-report.md). Severity = user impact if the defect manifests: **Critical** (core reading/listening unusable or wrong content), **High** (frequent wrong behaviour or progress loss), **Medium**, **Low**. Source references are at `8f2f294` unless stated. Full source traceability: [`03-traceability-matrix.md`](03-traceability-matrix.md).

## 1. Checkpoint A findings — status after production evidence

| ID | Short title | A status | Checkpoint B status | Sev. | Change in evidence |
|---|---|---|---|---|---|
| F01 | Concatenated MP3 keeps first chapter's Info header | Confirmed data defect (local); prod extent blocked | **CONFIRMED SYSTEMIC PACKAGING ANOMALY** — 80 / 81 records `suspect_packaging_anomaly` [OP]. Runtime seek failure confirmed locally on Firefox/WebKit-GTK [R, A §6.2]; **not independently confirmed in production clients** | Critical | P-1 [OP] |
| F02 | Mobile plays the raw storage key | Confirmed code defect; device [U] | **CONFIRMED CODE DEFECT + PRODUCTION DATA PRECONDITION MET** — 81/81 audio books have internal keys, 0 URLs [OP]. Device behaviour still [U] (P-5) | Critical | P-4 [OP] |
| F03 | Mobile cached path skips audio init | Confirmed code | unchanged | High | — |
| F04 | Web speed/resume handler never attached | Confirmed [R] | unchanged | High | — |
| F05 | Web: no media listeners without a map | Confirmed [R] | unchanged; relevance ↑ for books whose map is unusable (Call of the Wild, Acts) | Medium | — |
| F06 | Untimed selection seeks to 0 | Contract mismatch | **D-1 APPROVED** → design in `06-playback-contract.md` §4 | High | PO D-1 |
| F07 | Time-based skips | Contract mismatch | **D-2 APPROVED** → design §4 | Medium | PO D-2 |
| F08 | Web lacks 2× | Contract mismatch | unchanged | Low | — |
| F09 | Web drops last debounced save | Confirmed [R] | unchanged | Medium | — |
| F10 | Mobile never autosaves during playback | Confirmed code | unchanged | High | — |
| F11 | Mobile replays stale offline progress | Confirmed [R] | unchanged | High | — |
| F12 | Single last-write-wins position | Limitation + defect | **D-3/D-4 APPROVED** → design in `06-playback-contract.md` §6 | High | PO D-3, D-4 |
| F13 | Start-time regressions in maps | Confirmed data defect (local) | **CONFIRMED SYSTEMIC** — 82 / 84 maps [OP]; root cause in code = **F31** | High | P-2 [OP] |
| F14 | Resolvers assume sorted starts | Confirmed [R] | unchanged; impact ↑ (82 maps affected) | High | P-2 [OP] |
| F15 | Offset/fallback divergence web vs mobile | Confirmed [R] | unchanged | Medium | — |
| F16 | Duration from last array element | Confirmed [R] | unchanged | Medium | — |
| F17 | Re-split renumbers phrases | Confirmed [R] | unchanged; **current** prod indices consistent [OP] — no evidence of past drift either way | High (latent) | P-2 [OP] |
| F18 | Cached maps outlive re-sync | Suspected | unchanged; becomes **High** once timestamp corrections are deployed (G stage) | Medium→High | — |
| F19 | Manual upserts skip metrics; SRT maps lack index | Confirmed (local) | prod: 0 missing indices [OP] → index-less maps **not present** in production | Low | P-2 [OP] |
| F20 | Storage Range handling | Not reproduced | unchanged (no defect) | — | — |
| F21 | 12 h URL; refresh broken/absent | Limitation | unchanged | Medium | — |
| F22 | Mobile AppState/interruptions | Suspected | unchanged (P-5) | Medium | — |
| F23 | Mobile Sound leak after unmount | Confirmed; fix on #72 | unchanged | Medium | — |

## 2. New findings (Checkpoint B)

| ID | Class | Sev. | Title | Evidence | Root cause (summary) |
|---|---|---|---|---|---|
| **F24** | CONFIRMED CODE DEFECT; content effect [I-strong] | **Critical** | **Accent-folding key collision: Génesis (es) and Genesis (en) share one audio object** | Same key fingerprint `648a6e3d6929`, same size/header [OP]; catalogue has both titles (`catalogue.ts`, entries "Génesis" es and "Genesis" en) [C]; `minioAudioKey()` strips diacritics (`audio-source-resolver.ts`, `.normalize('NFD').replace(/[̀-ͯ]/g,'')`) so both map to `books/genesis-audio.mp3` [C, reproduced by agent scan R]; upload is an overwriting PUT (`multipartUpload` in `migrate-audio-to-minio.ts`) and `UPDATE books SET "audioStreamKey"` for each book [C]. Object length ≈ 13,505 s and first-file header 1,721.5 s match the **Spanish** recording (ES transcript 13,498.5 s; ch. 1–8 1,716.2 s) and not the English one (14,481.6 s; ch. 1–6 1,531.8 s) [D/R] | Deterministic title-derived keys with lossy normalization; no uniqueness check; no content identity check. **Which edition is wrong is not assumed**: the size/duration evidence points to the English record carrying Spanish audio, to be confirmed by G0-3 (decoded-duration + language check) before any change |
| **F25** | CONFIRMED CODE DEFECT; content effect [I-strong] | **Critical** | **Whole multi-book LibriVox item stored as one book's audio (Ephesians, Philippians; suspected Exodus and other shared items)** | Ephesians and Philippians both use `https://librivox.org/4-epistles-king-james-version/`; Genesis (en) and Exodus share `…/bible-kjv-01-03-genesis-exodus-and-leviticus/` (`catalogue.ts`) [C, agent scan R]. `pickChapterMp3s()` takes **every** `_64kb.mp3` in the item with no per-book filter [C]. Eph/Phil objects: identical size/frames/bytes [OP], ≈ 5,071 s vs 1,465 s / 1,092 s of narration for the book itself; first file 863.1 s matches neither book's first file [D/R]. `docs/whisper-sync-troubleshooting.md` §12 already lists these as "bundled-audio books" for merge purposes, but the stored objects were never filtered | Source resolution is per LibriVox **item**, not per book; no expected-duration or content check. Byte identity of Eph/Phil objects is **not** established (G0-2) |
| **F26** | CONFIRMED DATA DEFECT; root cause [R] (current public source state) | **High** | **Acts (KJV) text is a Wikisource redirect stub** | Map: 3 phrase records, 2 timed, max 751.64 s [OP]. The configured page `Bible (King James)/Acts` is today a redirect ("Redirect to: Bible (King James)/Acts of the Apostles", public Wikisource API, fetched 2026-12-04, 8 words) [R]. `WikisourceFetcherService.fetch()` calls `action=parse` without `redirects=1` and keeps the longer of subpages/single page (`wikisource-fetcher.service.ts:133-170`) — a redirect page has no subpages and ≈ 8 words, so the stub is stored [C]. Whether the page was already a redirect at ingestion time (2026-05-28, `b1feda0`) is [U] | Redirects not followed; **no minimum-text / expected-length check** at ingestion |
| **F27** | CONFIRMED DATA GAP [R] | **High** | **Acts transcript covers only the first 3 chapter files** | `transcriptions/Acts/` has `acts_01..03_kjv.vtt`; merged end 2,937.5 s (48:57) vs ≈ 10,065 s object [D] | Partial Colab run committed (`75f844f`/`eadf727` era); no completeness check transcript-vs-audio |
| **F28** | CONFIRMED CODE DEFECT (gate semantics) | **High** | **Quality gate measures alignment coverage, not completeness** | `syncCoverage = aligned / total text phrases` (`whisper-sync.service.ts:79`); discovery gate `syncCoverage >= 0.90` (`books.service.ts:47-53`). Acts reports **100 %** with 2 aligned phrases (`docs/sync-procedures.md:291`) [C] | One-directional metric: a tiny text that aligns perfectly passes. Needs bidirectional coverage (text→audio **and** audio→text) and identity checks (F24/F25 also pass today) |
| **F29** | CONFIRMED DATA STATE | **High** | **The Call of the Wild has no transcription; untimed `auto` map; published** | 1,478 phrases, 0 timed, `auto` [OP]; no committed VTT (`docs/sync-procedures.md:139,153,284`) [C]. Hidden from listings by the ≥ 90 % gate (NULL coverage) but `isPublished` and reachable by id (`findOne` has no gate, `books.controller.ts:99`) [C] | Ingestion creates untimed maps (`ingestion.service.ts:83,104`); transcription never run. Product exposure by direct link / library / progress is [U] |
| **F30** | CONFIRMED DATA DEFECT (local) [R]; prod extent [U] | **Medium** | **Chapter offsets in merged transcripts do not come from the stored object** | Filipenses merged chapter starts 280.99 / 549.49 s vs decoded per-chapter boundaries of the stored object 280.03 / 548.52 s (A §5.4) [R]: +0.96 s from chapter 2 on. `mergeVttDirectory()` offsets by archive.org-probed durations (`fetchChapterDurations`, `27f0434`) or last-cue + 2 s gap (`merge-transcriptions.ts:362`) [C] | The timeline reference is a different set of files (archive.org derivatives) or a heuristic. Fix: derive offsets from **our** object's chapter boundaries (frame walk; `04-corrective-architecture.md` §2.3) |
| **F31** | CONFIRMED CODE DEFECT (algorithm) | **High** | **Aligner places phrases independently; no chronological constraint** | `alignPhrases()` (`phrase-aligner.ts:165-260`): search window `expectedIdx ± MAX_DRIFT(150)` around a proportional estimate (`:196-197`), **not** after the previous match's end; first maximum wins with early exit at score 1 (`:200-205`) so a 1–2-token phrase matches its **earliest** occurrence in the 300-word window; `endTime` = last matched token, never bounded by the next phrase (`:233-237`). Effects: regressions (82/84 maps [OP]; Marianela 73, 41 mis-anchors of short phrases [R, A §5.3]), overlaps (James 55 [OP]; Marianela 339 [R]) | Independent windowed matching; scoring has no context; no monotonic or non-overlap constraint |
| **F32** | CONFIRMED CODE DEFECT | **High** | **Re-sync re-splits text instead of re-timing existing phrases** | `WhisperSyncService.syncBook()` re-splits stored text every run (`whisper-sync.service.ts:39`) and overwrites `phrases` (`:82`) [C]. With F17 this makes every timestamp correction an identity risk | Timestamp and identity changes are one operation |
| **F33** | CONFIRMED DESIGN GAP | **High** | **No binding between book, audio asset, transcript and map version** | `Book` has only `audioStreamKey`/`audioFileKey` strings (`book.entity.ts:49-52`); `SyncMap` has no audio-asset, transcript or version reference (`sync-map.entity.ts`) [C] | A map timed against one recording is served with another (F24, F25) and nothing can detect it |
| **F34** | OPEN — classification needed | Medium | **3 published books with null `audioStreamKey`** | [OP]; catalogue scan: all 83 entries have a LibriVox URL, none pending rights [R] | Failed/skipped migration or author uploads without audio. Read-only check P-6 (`09-library-recovery-runbook.md` §2) |
| **F35** | CONFIRMED CODE DEFECT | Medium | **Exceptions and unaligned text are indistinguishable from "not narrated" at runtime** | `exception: true` + `0/0` for both "content not read aloud" (glossary) and "aligner failed" (`phrase-aligner.ts:209-216`) [C] | One flag for two meanings. Matters for D-1 (both resolve backward) and for acceptance metrics (B4) |

## 3. Side findings outside NEM-027 scope (recorded, not acted on)

| ID | Finding | Evidence | Note |
|---|---|---|---|
| X-B1 | Persona computation queries snake_case columns that do not exist (`rp.phrase_index`, `sm.book_id`, `rp.user_id`) | `persona-computer.service.ts:242-249`; local schema has `"phraseIndex"`, `"bookId"`, `"userId"` (local dev `information_schema`, read-only) [R] | The persona "completed book" signal would error at runtime. Belongs to the persona pipeline owner; separate mission |
| X-B2 (= A.1 X-5) | Node.js 20 vs AWS SDK v3 support window (Node ≥ 22 from January 2027) | A.1 R-13 | **Separate maintenance item**, outside NEM-027 |

## 4. Severity summary

| Severity | Findings |
|---|---|
| Critical | F01, F02, F24, F25 |
| High | F03, F04, F06, F10, F11, F12, F13, F14, F17, F26, F27, F28, F29, F31, F32, F33 |
| Medium | F05, F07, F09, F15, F16, F18, F21, F22, F23, F30, F34, F35 |
| Low | F08, F19 |
