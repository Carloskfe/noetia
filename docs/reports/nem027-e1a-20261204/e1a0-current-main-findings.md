# NEM-027 E-1A · E1A-0: application defects verified against current `main`

**Verified on `main` = `8f2f294378a8cdc7472f2849ce533981605fcb01`.** This is the application branch base, and the same commit the C/D-5 analysis read: PR #98 changed no path outside `docs/`. So no reader, player, progress or sync code has diverged since C/D-5.

**Executable reproductions** (`harness/repro_e1a0.cjs`, output `evidence/e1a0-repro.json`). The script:
- transpiles the **real** `main` modules in memory, using a TypeScript compiler from another local checkout read-only (not a repository dependency);
- evaluates them on a fixture of: a heading, a narrated phrase, **two consecutive unmatched phrases** (exception, 0/0, as the aligner writes them: `services/api/src/ingestion/phrase-aligner.ts:8-14`), a narrated phrase, a chapter heading, and a narrated phrase.

## 1. Findings

| # | C/D-5 claim | Verified on `main`? | Exact location | Reproduction / evidence |
|---|---|---|---|---|
| F-1 | Selecting an unmatched phrase seeks to zero | **YES** (web and mobile) | web `services/web/lib/reader-utils.ts:97-102` `seekToPhrase` (start + nudge, nudge capped at half the duration = 0 for 0/0 phrases), called by `page.tsx:352-355` `seekToIndex` ← `handlePhraseClick` `:504-516`, `handleConfirmJump` `:518-524`, `handleTapToSync` `:412-417`, the resume path `:390-394`; mobile `services/mobile/src/hooks/useAudioPlayer.ts:151-153` `seekToPhrase(phrase)` = `setPositionAsync(startTime × 1000)` ← `ReaderScreen.tsx:243-250` `handlePhrasePress` | R1: web target 0 for both consecutive unmatched phrases; R2: highlight after the seek = −1 (none); R4: mobile 0 ms (from source). D-1 expects the nearest preceding narrated phrase |
| F-2 | Forward/backward controls use **15 s** | **Partly. Correction:** **web uses 10 s**, mobile uses 15 s | web `page.tsx:729`, `:736` (compact bar) and `:982`, `:1001` (full bar): `currentTime ± 10`; mobile `useAudioPlayer.ts:138-145` `skipBack`/`skipForward` ± 15 | source. **C/D-5 stated "±15 s" for web; that was wrong**, and is corrected here. Approved D-2 = ± 2 narrated phrases |
| F-3 | Universal web synchronization offset of 250 ms | **YES** | `reader-utils.ts:85` `PHRASE_SYNC_OFFSET_SECONDS = 0.25`; `:93` `activePhraseForPlayback` = `phraseAt(t − 0.25)`; `:97-102` seek = start + min(0.25, d/2); used by `page.tsx:216` (highlight) and every seek path | R3: targets 10.25 / 20.25 / 30.25. Tests encode it: `services/web/tests/unit/reader/reader-utils.spec.ts:144-200` (`activePhraseForPlayback`, `seekToPhrase` "resolves back to the SAME phrase") |
| F-4 | Different web and native position handling | **YES** | web resolves at `t − 0.25` with `phraseAt` (−1 before the first phrase); mobile `useAudioPlayer.ts:33-41` `findActivePhraseIndex(t)`, no offset, returns 0 (array index 0, often a heading) before the first phrase; web seeks start + 0.25, mobile start + 0 | R5: at 20.1 s web = phrase 1, mobile = phrase 4; R6: at 5 s web −1, mobile 0. Tests: `services/mobile/tests/unit/hooks/useAudioPlayer.spec.ts:13-68` |
| F-5 | Missing seek confirmation | **YES** | web `page.tsx:341-350` `seekAndMaybePlay`: assigns `currentTime` (deferred to `loadedmetadata` if needed), never observes `seeking`/`seeked`; highlight from `timeupdate` `:210-216`; mobile `setPositionAsync` promise only, position from `setOnPlaybackStatusUpdate` `useAudioPlayer.ts:90-95` | source; no test covers confirmation |
| F-6 | Unversioned audio/map association | **YES** | `GET /books/:id/sync-map` `services/api/src/books/books.controller.ts:220-227` with `Cache-Control: private, max-age=3600, stale-while-revalidate=86400`; `sync-map.service.ts:18-34` `upsert` **overwrites the map in place** (no version); the audio URL comes separately from `GET /books/:id` `:97-115` (presigned, `AUDIO_PRESIGN_TTL` = 12 h `:46`); clients fetch them independently (web `page.tsx:166-171`, mobile `ReaderScreen.tsx:115-120`); mobile downloads keep the map indefinitely (`offline/book-download.ts:34-56`, `book-storage.ts`) and, when a downloaded copy exists, the reader uses it **without** fetching the book or an audio URL (`ReaderScreen.tsx:101-111`: no audio for downloaded books today) | source |
| F-7 | Existing reading-progress persistence | **YES** (single register, last writer wins) | `reading_progress.phraseIndex` (`reading-progress.entity.ts`); `POST /books/:id/progress` `books.controller.ts:274-284` → `reading-progress.service.ts:16-24` read-then-save, no ordering, no range validation; web writes from **audio** (`page.tsx:283-298`, debounced on `activePhraseIndex`, which follows `timeupdate` and therefore **unconfirmed seek targets**), **scroll** (`:301-330`) and **paged** mode (`:590-602`) to the same field; mobile `ReaderScreen.tsx:169-174` writes local + server; offline replay `offline/sync.ts:56-69` sends `updatedAt`/`chapterIndex`, which **the server ignores**, so a delayed replay overwrites newer progress | source |

## 2. Additional current-main facts relevant to E-1A

| # | Fact | Location |
|---|---|---|
| X-1 | Saved progress is an index only; it is used directly as an array index against whatever map is current (web `page.tsx:178`, `:393`; mobile `ReaderScreen.tsx:151-162`). There is no phrase-set identity, so a map whose phrase set changed would silently reinterpret saved positions (PA-CD-31) | as listed |
| X-2 | Mobile seek-on-load is skipped when the saved phrase has `startTime` 0 (unmatched phrase or the first phrase), so playback starts at the file start | `ReaderScreen.tsx:151-162` |
| X-3 | Error recovery: an expired presigned URL triggers a book refetch; the position is resumed from `audio.currentTime` at error time, with a 5 s loop guard. This happens even if the error occurred during a seek (then `currentTime` may be the pending target, unconfirmed) | `page.tsx:217-233`, `:131-150` |
| X-4 | The playback rate is re-applied on `loadedmetadata` (a fresh element resets it) | `page.tsx:131-150` |
| X-5 | Mobile seeks clamp to `effectiveDuration` (the sync-map last end, because expo-av under-reports concatenated MP3s) | `useAudioPlayer.ts:43-56`, `:133-136` |

## 3. Differences from the C/D-5 analysis

1. F-2 corrected: web skip = **10 s**, not 15 s.
2. No behavioural difference otherwise. `main` is unchanged since the C/D-5 read.
3. Newly recorded:
   - X-2 (mobile resume skip);
   - X-3 (recovery from a possibly unconfirmed `currentTime`);
   - downloaded books on mobile load no audio (F-6).
