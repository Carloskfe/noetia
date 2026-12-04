# Audio Reliability P0 — Checkpoint A: Unified Root-Cause Diagnosis

| | |
|---|---|
| **Mission** | Audio Reliability P0 — Checkpoint A (working label **ARP0-A**). **NEM identifier pending PO assignment** (see §2.4) |
| **Authority** | Product Owner, 2026-12-04 — "Option A explicitly approved"; brief archived verbatim in [`mission-brief.md`](mission-brief.md) |
| **Classification** | DIAGNOSTIC ONLY — no corrective implementation |
| **Status** | **REVIEW** — Checkpoint A complete; STOP for independent Product Architecture review |
| **Baseline examined** | `main` = `8f2f294378a8cdc7472f2849ce533981605fcb01` (fetched 2026-12-04; unchanged since the PA-verified baseline) |
| **Report date** | 2026-12-04 |

Labels used throughout: **[R]** reproduced by an executed harness or measurement in this checkpoint (evidence file cited) · **[C]** established by reading code at `8f2f294` (file:line cited), not executed end-to-end · **[I]** interpretation / hypothesis · **[U]** unverified.

---

## 1. Executive summary

The audio failures have **both shared and platform-specific causes**. Nothing found requires replacing the synchronization architecture (phrase list + timestamps + single full-book audio file). The defects are concentrated in five places:

1. **Media packaging (shared foundation) — CONFIRMED DATA DEFECT [R].** Book audio is produced by **byte-concatenating per-chapter LibriVox MP3s** (`migrate-audio-to-minio.ts:144`, `fix-all-m4b-audio.ts:147`, `fix-pombo-audio.ts`). The representative object examined keeps the **first chapter's `Info` header (280.08 s) on a 993.9 s file**. In real browser engines: **Firefox 148 and WebKit 26.4 report the duration as 280.03 s and clamp every seek beyond it** (Firefox then reports `ended`; WebKit restarts playback at 0). Chromium 147 detects the concatenation and is unaffected. A lossless remux (scratch control) fixes all three engines **without changing the timeline**. Continuous listening across chapter boundaries works everywhere; **seeking** past chapter 1 (phrase selection, resume, scrub) is what breaks. Native iOS/Android behaviour is **unverified**, and whether *production* objects have this shape is **unverified** (PO read-only check P-1 provided).
2. **Mobile audio URL contract — CONFIRMED CODE DEFECT [C].** The mobile reader and live-session screens pass the **raw storage key** `book.audioStreamKey` to expo-av (`ReaderScreen.tsx:125`, `LiveSessionScreen.tsx:41`) instead of the presigned `audioStreamUrl` the API returns. Since the 2026-07-05 MinIO migration those keys are object keys (`books/<slug>-audio.mp3`), not URLs. The cached/offline path never initialises audio at all (`ReaderScreen.tsx:104-111`). Device runtime **unverified**.
3. **Web reader lifecycle — CONFIRMED CODE DEFECTS [R].** Mounting the real reader page (jsdom harness) shows that the `loadedmetadata` handler responsible for **re-applying playback speed and resuming after an expired-URL refresh is never attached** (effect keyed on `[speed]` runs before `<audio>` exists). Saved speed is therefore not applied, and URL-refresh recovery restarts at 0, paused. Books without a sync map get **no media listeners at all**. The last debounced progress save is **dropped on navigation/unmount**.
4. **Synchronization data + resolution — CONFIRMED DATA DEFECT + CONFIRMED CODE DEFECT [R].** Even the current-pipeline map (Marianela, aligned 2026-07-31, coverage 99.95%) has **73 start-time regressions**. 41 of them are 1–2-word phrases anchored to an earlier occurrence (median 3.6 s, up to 66 s). Both clients' resolvers assume sorted start times and stop scanning early, so **102 timed phrases are never highlighted** and 2.5% of sampled positions resolve to a phrase that does not contain the playback time. Older maps (local copies, pre-fix) are far worse (63–73%).
5. **Product-contract mismatches and persistence — CONFIRMED [R]/[C].**
   - Skip controls are **±10 s (web) / ±15 s (mobile)**, not ±2 phrases.
   - **The web speed selector lacks 2×** (a page-local `SPEEDS` shadows the preference list that includes 2).
   - Selecting an **untimed text phrase seeks to 0** (web; mobile also for headings).
   - Mobile **never persists progress during playback**, and **replays stale offline progress** on every reconnection.
   - The backend stores **one last-write-wins `phraseIndex`** for reading and listening, with no ordering or validation.

**Phrase identity:** indices are global, contiguous and equal to array position in every examined map except one index-less author upload. They are **stable only while the text and splitter are unchanged**. Re-ingestion deletes and re-splits the map, and re-sync always re-splits. For two local books, today's splitter would renumber thousands of positions (Salmos: 3,299 of 5,769) under existing progress, fragments and club anchors, with no reconciliation [R].

**Existing automated suites are green** for every area above (api 192/192, web 82/82, mobile 93/93 on the relevant specs). They do not detect these defects.

**Recommended next step (design only, §13):** first, PO-run read-only production checks P-1…P-5 (no writes) to size the packaging and data defects. Then **Checkpoint B-1, client correctness without data/media changes:** mobile URL contract, web listener lifecycle, persistence flush, and a shared logical sync contract implemented twice with common test vectors. Media repackaging (B-2) and alignment/identity work follow, each under separate authorization.

---

## 2. Repository and environment baseline

### 2.1 Source

| Item | Value |
|---|---|
| `main` | `8f2f294378a8cdc7472f2849ce533981605fcb01` — 2026-11-20, "#59 public ecosystem presentation". Equal to the PA-verified baseline; **no material change** |
| Diagnostic worktree | `docs/audio-reliability-p0-a-20261204`, created from `origin/main` at `8f2f294` |
| Test dependencies | `node_modules` reused from an existing local worktree whose package manifests and lockfile are identical to `main` (no install, no new dependency) |

### 2.2 Production version — **not independently known**

- The last successful CD run deployed `8f2f294` (run `44804341215`, 2026-11-20T19:40Z). There have been no pushes to `main` since. **Presumed** production = `8f2f294`.
- **Not verified:**
  - `/api/health` returns only `{status:'ok'}` (`health.controller.ts:9`);
  - the CD log does not print the server's resulting HEAD;
  - DEP-1 W0B recorded a dirty server working tree (file modes).
- **Mobile:** the installed app binary / OTA version in users' hands is unknown (no EAS access in this checkpoint).
- PO check **P-3** (read-only `git -C /opt/noetia rev-parse HEAD`) would settle the web/API version.

### 2.3 Environments used (all local, non-production)

| Environment | Used for | Notes |
|---|---|---|
| Local dev Docker stack (VM) | Read-only `SELECT`s on the dev DB (39 books / 39 sync maps); read-only GET of one MinIO object; presign/Range/expiry probes | **Dev data is stale vs production:** most maps are deprecated `auto`; only 4 are `whisper`. Marianela (aligned **2026-07-31**, coverage 0.9995) is the only map from the current, post-fix pipeline and is used as the primary representative. The local stack runs an older branch, so it was **not** used to exercise application code |
| jsdom harness on `main` sources | Web reader page (10 observations), mobile pure modules + offline sync (5) | Mocked network/router/media element; real component and module code |
| `mcr.microsoft.com/playwright:v1.59.1-noble` (already cached locally), `--network none` | Real Chromium 147 / Firefox 148 / WebKit 26.4 `<audio>` duration, seek and playthrough probes | WebKit here is the Linux/GStreamer port, **not** Safari/AVFoundation |
| Host `ffmpeg`/`ffprobe` | Header inspection, decoded duration, lossless remux control (scratch only) | — |

No production host, database, object, URL or user data was accessed.

### 2.4 Governance references

- **Read:** `docs/engineering-missions/README.md` (lifecycle, authorization levels, ambiguity rule: Escucha Activa / reader / synchronization), `CLAUDE.md`, `docs/sync-procedures.md`, `docs/whisper-sync-troubleshooting.md` §10–§14, issue #71 (mobile defect design), PRs #69/#70/#72.
- **No existing ADR or NEM covers reader audio reliability** on `main`. Reader-adjacent precedents: NEM-025/026 (French; protected systems list Escucha Activa), issue #71 (M-D3).
- **Mission identifier:** NEM IDs have historically been reserved or assigned through a PO record (e.g. NEM-019 via PR #44; NEM-023 via PO-033; NEM-024 via PO-034), and agents must not allocate identifiers autonomously (PO-052 record). `NEM-027` is verified **unused** on all remote branches and in history. **It is not self-assigned here**; the working label is ARP0-A and the PO is asked to assign the identifier (decision D-0).
- **No PO decision record** was created or numbered.

---

## 3. Actual end-to-end architecture (`8f2f294`)

```
TEXT     catalogue.ts → fetch (Gutenberg/Wikisource) → stripHeaders/trimNarrative
         → PhraseSplitterService.split()            phrase-splitter.service.ts
             phrases[i] = {index:i, text, type: text|heading|paragraph-break, startTime:0, endTime:0}
         → stored text (MinIO books/) + untimed sync_maps row (ingestion.service.ts:61,102-105,240-241)

AUDIO    LibriVox/archive.org per-chapter 64 kb MP3s
         → byte-concatenated into ONE object  audio/books/<slug>-audio.mp3
           migrate-audio-to-minio.ts:144 (Buffer.concat → S3 multipart), :204-210 (sets audioStreamKey = object key)
           fix-all-m4b-audio.ts:147, fix-pombo-audio.ts:91 (same pattern)

ALIGN    Whisper (Colab) per-chapter VTT → merge (offset by real chapter durations, §12)
         → seed-sync-whisper → WhisperSyncService.syncBook()  whisper-sync.service.ts:39 (re-splits stored text)
         → alignPhrases()  phrase-aligner.ts (window match; exceptions → start=end=0, exception:true :207-216)
         → sync_maps.phrases jsonb (seconds), syncCoverage   :82-95

DELIVER  GET /books/:id            → {...book, audioStreamUrl (presigned 12 h), audioFileUrl}   books.controller.ts:97-114, :46
         GET /books/:id/sync-map   → whole map; JWT+SubscriptionGuard; Cache-Control private, max-age=3600, swr=86400  :220-227
         GET/POST /books/:id/progress → one int phraseIndex per (user, book)   :266-284
         MinIO (Traefik storage.noetia.app in prod) serves Range requests

WEB      reader/[id]/page.tsx: <audio src=audioStreamUrl preload=metadata> (:688)
         timeupdate → activePhraseForPlayback(t − 0.25 s) (reader-utils.ts:93) → highlight, autoscroll/page flip
         click → seekToPhrase(i) = start + min(0.25, dur/2) (reader-utils.ts:97-101) → seekAndMaybePlay (:341)
         progress: activePhraseIndex → POST after 2 s debounce (:283-299); scroll/paged reading saves (:306-330, :590-606)

MOBILE   ReaderScreen.tsx: audioUrl = book.audioStreamKey (:125)  →  useAudioPlayer (expo-av)
         onPlaybackStatusUpdate → position → findActivePhraseIndex (no offset) (useAudioPlayer.ts:33-41, :92)
         tap → setPositionAsync(startTime) (:151-153); progress only on tap (ReaderScreen.tsx:169-175, :243-250)
         offline: downloadBook stores phrases (no version); cached path skips audio (:104-111); NetInfo replay (useNetworkSync)
```

---

## 4. Shared versus platform-specific findings

| Layer | Findings | Platforms |
|---|---|---|
| **Shared — media** | F01 concatenated MP3 with stale first-chapter header | Web (Firefox/Safari-class engines), mobile native **[U]** |
| **Shared — data** | F13 start-time regressions; F17 identity drift across re-split; F19 index-less maps / no metric recompute on manual upserts | Both |
| **Shared — backend** | F12 single last-write-wins position, no ordering/validation; F18 long client cache of maps; F21 12 h URL without proactive refresh | Both |
| **Duplicated algorithm, divergent behaviour** | F14 resolver assumes sorted starts (both); F15 offset/fallback divergence; F16 duration concealment by last element (both) | Both |
| **Web only** | F04 speed/resume handler never attached; F05 no listeners without a map; F09 progress dropped on unmount; F08 no 2× in selector | Web |
| **Mobile only** | F02 raw storage key as URI; F03 cached path skips audio; F10 no autosave during playback; F11 stale offline replay; F22 no AppState/interruption handling; F23 M-D3 leak (fix on #72) | Mobile |
| **Product contract** | F06 untimed selection → 0; F07 time-based skips | Both |

---

## 5. Phrase identity and synchronization-map analysis (A1, A2)

### 5.1 Phrase identity (A1)

| Question | Finding |
|---|---|
| Where positions are generated | `PhraseSplitterService.split()` assigns `index` sequentially over the **whole book** [C]. The sync map **is** the presentation text: both clients render `syncMap.phrases` and fall back to raw text only without a map (web `page.tsx:168-187`; mobile `ReaderScreen.tsx:127-134`) |
| Unique / global / contiguous | In all 38 indexed local maps: `index == array position`, no duplicates, contiguous across chapters [R] (`evidence/A2-local-syncmap-structural-validation.json`). **Exception:** the author-uploaded "El Líder que No Tenía Cargo" map has **no `index` field on any of its 15 phrases** (SRT path) [R] |
| Headings / separators / unmatched | `heading` and `paragraph-break` entries carry `start=end=0`; alignment exceptions are `type:'text'`, `start=end=0`, `exception:true` (`phrase-aligner.ts:207-216`). Untimed markers and exceptions are distinguishable only by `type`/`exception`; **a valid zero-start first phrase is distinguishable only by `endTime > 0`** [C] |
| Same identity text ↔ map | Yes, by position. Web keys everything by **array position** (`data-phrase-index={i}`, `phraseRefs[i]`); mobile compares **`item.index`** for highlight, fragments and club anchors (`ReaderScreen.tsx:256`, `:206`, `:189`). The two agree only while `index == position`; index-less maps break mobile highlighting [C] |
| Can positions change? | **Yes.** Re-ingestion re-splits and **deletes** the map (`ingestion.service.ts:102-105`, `:240-241`). Re-sync always re-splits the stored text (`whisper-sync.service.ts:39`) [C]. Measured with `main`'s splitter against stored texts [R] (`evidence/A1-phrase-identity-split-stability.jsonl`): Marianela, Lazarillo and El Sombrero are identical. **Salmos: 5,469 vs 5,769 stored, 3,299 positions differ from index 14. Filipenses: 215 vs 223, 91 differ from index 62** |
| Dependents | `reading_progress.phraseIndex`; `fragments.startPhraseIndex/endPhraseIndex` (mobile sets them; web creates text-only fragments); `club_discussions.phraseIndex`; Escucha Juntos sessions; web audio bookmark (in-memory). Shared quotes (`shares`) reference fragments by id/text, not positions [C] |
| Versioning | None. No map version or hash, no reconciliation of dependents on re-split, clients cache maps (F18) |

**Assessment:** the existing model (global positional index) is **sufficient while text and splitter are frozen**. It has a **demonstrated limitation**: any re-ingest, trim change or splitter change silently renumbers. No migration, identifier or versioning was introduced (prohibited).

### 5.2 Map integrity (A2) — structural

Sample: Marianela (long, 6 h, current pipeline); Filipenses (short, 4 chapters; local map is deprecated `auto`); Salmos, Lazarillo, El Sombrero (`whisper`, aligned 2026-05-08, pre-fix — local copies, **production versions differ**). All 39 local maps were validated.

| Check | Marianela (2026-07-31) | Older `whisper` (Salmos / Lazarillo / Sombrero) |
|---|---|---|
| Index unique, contiguous, = position | ✅ | ✅ |
| Units | seconds; last end 21,678.4 s ≈ transcript end 21,684.7 s | seconds |
| Untimed markers = zero-duration | 1,264 markers ✅; **1 untimed text phrase (exception)** | ✅; 0 / 0 / 3 untimed text |
| First timed phrase | idx 0 @ 24.0 s (credits precede) | 2.0 / 9.0 / 14.5 s |
| Negative durations | 0 | **3** (Salmos) |
| **Start-time regressions** | **73** (median 3.9 s, p90 15.4 s, max 66.3 s) | **930 / 247 / 433** (median 22–37 s, max 184 s) |
| Overlaps | 339 (mostly long phrases ending after the next start) | 1,667 / 343 / 531 |
| Gaps > 10 s | 42 | 779 / 221 / 416 |
| Last array element timed | ✅ | ✅ |

Some deprecated `auto` maps end with an untimed element (Cuentos de Amor ends on a heading; Proverbios/Hechos end at 0 s), which defeats `effectiveDuration` (F16). Evidence: `evidence/A2-local-syncmap-structural-validation.json`, `evidence/A2-syncmap-stats-sql-LOCAL-dev.txt`.

### 5.3 Alignment accuracy (A2) — distinct from structure

- **Text vs audio content.** The committed Marianela Whisper transcript is used as the audio proxy (no local Marianela audio). Sampled phrases at the beginning, middle, three chapter transitions and the end have token containment of 0.75–1.00; across every 10th phrase the median is 1.00 and 0% are below 0.5 [R] (`evidence/A2-text-vs-transcript-marianela.txt`).
- **Mis-anchoring.** Of the 73 start-regressed phrases, **41 also have their full text in the transcript at the expected position** (between neighbours). Their stored time is a **mis-anchor to an earlier occurrence**, median **3.6 s early** [R]. These are mostly 1–2-word phrases (e.g. short dialogue turns) inside the aligner's search window. This metric cannot detect such errors by containment alone, so containment scores overstate accuracy for short phrases.
- **Resolver impact.** Both clients' resolvers (`reader-utils.ts:49-60`, `useAudioPlayer.ts:33-41`) break at the first start greater than the current time. Replay over Marianela [R] (`evidence/A2-phrase-resolution-replay.txt`): **102 timed phrases are never highlighted** during continuous playback, and **248 of 10,005 sampled positions (2.5%)** resolve to a phrase that does not contain the time. On the older maps the figures are 1,403/2,237 (Lazarillo) and 5,806/8,006 (Salmos).
- **Direct listening comparison against real audio: BLOCKED.** No local audio exists for any `whisper`-mapped book, and production media access is not authorized.

### 5.4 Chapter-boundary continuity

For Filipenses, the committed merged VTT places chapter starts at 280.99 s and 549.49 s. The decoded per-chapter durations of the local audio give 280.03 s and 548.52 s, so the timeline is continuous and matches the **decoded** full-book timeline [R]. Sync timestamps therefore point beyond the duration that header-trusting players accept (F01).

---

## 6. Media packaging and seekability evidence (A3)

### 6.1 Packaging [R] (`evidence/A3-media-packaging-ffprobe.txt`)

Object `audio/books/filipenses-audio.mp3`, local dev MinIO, 7,955,456 bytes, written by the migration script pattern (multipart ETag `…-1`):

| Property | Value |
|---|---|
| Codec | MPEG-2 Layer III, 22,050 Hz mono, 64 kb/s CBR |
| Structure | **4 ID3v2 tags** (offsets 0 / 2,242,048 / 4,390,912 / 6,094,848), **4 `Info` headers**, 4 ID3v1 tags (one per chapter) |
| Leading `Info` header | 10,722 frames, 2,240,887 bytes → **declares 280.08 s** (28.2% of the object) |
| Fully decoded duration | **993.909 s** |
| ffprobe | "*invalid concatenated file detected – using bitrate for duration*" → 994.28 s (bitrate estimate) |
| Sync map end (committed VTT) | 976.2 s; chapter starts 0 / 280.99 / 549.49 / … |

### 6.2 Browser behaviour [R]

From `evidence/A3-browser-duration-seek-probe.json` and `evidence/A3-browser-boundary-playthrough.json`. Local Range-capable server (206 + `Content-Range`; 34 of 37 requests ranged).

| Engine | Concatenated object: duration / seek to 300, 600, 900, 985 s | Play from 900 s | Playthrough 275→285 s | Lossless remux control |
|---|---|---|---|---|
| Chromium 147 | 994.28 s / all land exactly | plays | crosses boundary | ✅ |
| **Firefox 148** | **280.03 s / all clamp to 280.03** | **`ended` at 280.03** | crosses (duration grows as it plays) | ✅ 993.91 s, all seeks land |
| **WebKit 26.4 (GStreamer)** | **280.03 s / all clamp to 280.03** | **restarts at 0** | crosses | ✅ 993.93 s, all seeks land |

- **Reading:** continuous narration is unaffected. Every **seek** past the first chapter (phrase tap, resume, scrubber, ±10 s, URL-refresh resume) fails on header-trusting decoders.
- **Concealment:** both clients hide the symptom by drawing the scrubber from the sync map (`effectiveDuration`, web `reader-utils.ts:180-183`; mobile `useAudioPlayer.ts:53-56`). Their own code comments acknowledge the header defect.
- **Timeline preserved by remux:** the remux control decodes to the identical 993.909 s, so a lossless remux preserves all sync timestamps [R].

### 6.3 Storage, delivery, expiry [R] (local MinIO; production Traefik path **[U]**)

| Probe | Result |
|---|---|
| `Range: bytes=0-1023` | 206, `Content-Length` 1024, `Content-Range bytes 0-1023/7955456`, `Accept-Ranges: bytes`, `audio/mpeg` |
| Mid / open-ended / suffix ranges | 206 with correct `Content-Range` |
| Beyond EOF | 416 |
| After presign expiry | **403** |

Storage-layer Range handling is correct; **no storage defect reproduced**. Production URLs are presigned for **12 h** (`books.controller.ts:46`). Web refreshes only on `error`, and the resume part of that is broken (F04). Mobile has no refresh at all (F21).

### 6.4 Native mobile — **[U]**

expo-av uses AVPlayer on iOS and ExoPlayer on Android; neither was exercised. The mobile hook's own comment asserts that expo-av under-reports `durationMillis` on these files (`useAudioPlayer.ts:45-52`, commit `df39aba`, 2026-07-13), but no device evidence exists. Safari/iOS behaviour is expected to resemble the header-trusting engines; that is **unverified**.

### 6.5 Production extent — BLOCKED

Production access is required to confirm production objects have the same shape and to count them. This checkpoint provides read-only PO check **P-1**, [`harness/prod-readonly-audio-header-check.js`](harness/prod-readonly-audio-header-check.js): one HEAD plus one 64 KiB ranged GET per object, printing header-declared vs object size and no URLs. It was validated locally (`evidence/A3-audio-header-check-LOCAL-dev.json`).

---

## 7. Backend and persistence analysis (A4)

| Aspect | Behaviour at `8f2f294` |
|---|---|
| Book retrieval | `GET /books/:id` returns the entity plus `textFileUrl` (15 min), `audioFileUrl`/`audioStreamUrl` (presigned 12 h, or passthrough when the key is an http URL) (`books.controller.ts:97-114`). **Raw `audioStreamKey` is also returned** (mobile consumes it — F02) |
| Map delivery | Whole map, `private, max-age=3600, stale-while-revalidate=86400` (`:220-227`); no version/ETag contract |
| Map writes | Admin `POST /sync-map` and `/sync-map/srt` call `SyncMapService.upsert()`, which **does not recompute `syncCoverage`/exceptions/confidence** (`sync-map.service.ts:18-33`); `WhisperSyncService` does (`:79-95`) |
| Access checks | `SubscriptionGuard` (free book → allowed; owned → allowed; else active/trialing/canceling or linked member) on book, sync map and **POST** progress; **GET progress is JWT-only** (`:266-284`) |
| Progress model | `reading_progress(userId, bookId) UNIQUE`, one `phraseIndex int`, `updatedAt` server-side. **Reading and listening positions share this one field** |
| Write semantics | `POST {phraseIndex}`: body **unvalidated** (no DTO); read-then-save upsert (`reading-progress.service.ts:16-24`), **no client timestamp/sequence**, last arrival wins. Concurrent first writes race the unique constraint [C] |
| Writers | Web audio (2 s debounce), web scroll (1.5 s), web paged (1.5 s, `:590-606`), mobile tap (3 s), mobile offline replay. Interleaved writers from several tabs/devices overwrite each other in arrival order |
| Failure handling | All client writes `.catch(() => {})`. No retry and no user signal; mobile writes a local copy that is replayed later (F11) |

Where progress is lost: **before the backend** (web unmount F09; mobile no autosave F10); **overwritten** (stale replay F11; out-of-order last-write-wins F12); **incorrectly restored** (seek to an untimed index / clamped seek past chapter 1 — F06, F01). **Rejected by the backend:** possible after subscription changes (403, silently swallowed) **[I]**.

---

## 8. Web implementation findings (A5)

Verification of the six historical findings against `8f2f294`:

| # | Historical finding | Result | Evidence |
|---|---|---|---|
| 1 | Skips are fixed 10 s | **CONFIRMED** | `page.tsx:729,736` (Solo audio) and `:982,1001` (Escucha Activa panel) |
| 2 | Speed selector lacks 2× | **CONFIRMED** — page-local `const SPEEDS = [0.75, 1, 1.25, 1.5]` (`page.tsx:50`) shadows `reader-preferences.ts:15` (which includes 2) | OBS-W8 rendered buttons `0.75× 1× 1.25× 1.5×` [R] |
| 3 | Untimed phrase selection may seek to 0 | **CONFIRMED for untimed *text* phrases** (exceptions); headings render as non-clickable `<h2>` (`PhraseRenderer.tsx:60-68`) | OBS-W3 seek → 0; OBS-W4 heading → no seek [R] |
| 4 | Duration calculation may conceal bad metadata | **CONFIRMED**, and it fails open when the last element is untimed (F16) | `reader-utils.ts:180-183`; §6.2 |
| 5 | Debounced persistence may lose the latest position | **CONFIRMED** — cleanup clears the timer without flushing; no `pagehide`/`visibilitychange`/beacon | OBS-W7 [R] |
| 6 | URL refresh + async seek races | **CONFIRMED, different root cause:** the resume-after-refresh handler is **never attached** (F04). Rapid selections before metadata queue one `loadedmetadata` handler each, applied in order; last wins and `play()` is called once per handler | OBS-W1, W2, W6 [R] |

Additional web findings [R] (`evidence/A5-web-reader-diagnostic-run.txt`, harness `harness/web-reader-page.arp0.diag.tsx`):

- **F04:** the `loadedmetadata` effect (`page.tsx:134-149`, deps `[speed]`) and the initial rate apply (`:123`) run while the page shows the loading screen, so `<audio>` (`:688`) does not exist yet. With unchanged speed the handler is never registered.
  - OBS-W2: after an `error` the page re-fetches the book (new URL) but **stays at 0, paused**.
  - OBS-W10: saved speed 1.5 is displayed but the element plays at **1.0** until the user taps a speed.
- **F05:** media listeners (`:206-248`, deps `[phrases, bookId]`) attach only because `phrases` changes in the same render that mounts `<audio>`. With **no sync map**, no `timeupdate`/`play`/`pause`/`error` listener is ever attached (OBS-W9).
- **Sequence trace** (tap → target → seek → completion → highlight → persist): `handlePhraseClick` (`:504`) → `seekToPhrase` (start + ≤0.25 s) → `seekAndMaybePlay` sets `currentTime` immediately or on `loadedmetadata`. There is **no `seeking`/`seeked` handling and no operation id**. The highlight follows the next `timeupdate` through the early-break resolver (F14), and persistence is debounced 2 s (F09). On Firefox/WebKit-class engines the seek is silently clamped to ~one chapter (F01). The highlight then reflects the clamped time, while the scrubber shows full-book scale.
- **Mode switching:** `reading` ↔ `escucha-activa` ↔ `audio` keeps one `<audio>` element. Entering listening from reading pauses audio and opens the start-position prompt (`:366-385`, `:430-444`). Scroll and paged reading saves skip untimed phrases (`reader-utils.ts:116-134`, `PagedReader.tsx:85-97`).
- **Autoscroll / page-follow:** keyed on `activePhraseIndex` (`page.tsx:252-256`; `PagedReader` `followActive`), so it inherits F14's never-highlighted phrases.

---

## 9. Mobile implementation findings (A6)

Verification of the six historical findings:

| # | Historical finding | Result | Evidence |
|---|---|---|---|
| 1 | Skips are 15 s | **CONFIRMED** | `useAudioPlayer.ts:139,143`; `AudioPlayerBar.tsx:48,62` |
| 2 | Untimed selection can seek to 0 | **CONFIRMED for headings and exceptions** — headings are tappable (`ReaderScreen.tsx:275-283`, `onPress` at `:278`), `seekToPhrase` uses `startTime ?? 0` (`useAudioPlayer.ts:151-153`) | [C] |
| 3 | Effective duration = max(media, sync) | **CONFIRMED**, uses the **last array element** (`:53-56`) | OBS-M4 [R] |
| 4 | Auto-highlight skips markers; manual selection may not | **CONFIRMED** (`:33-41` vs `ReaderScreen.tsx:243-250`) | OBS-M1, [C] |
| 5 | Automatic progression not persisted | **CONFIRMED** — `trackProgress` is called only from `handlePhrasePress` (`ReaderScreen.tsx:169-175, :243-250`) | [C] |
| 6 | Cached chapter bypasses audio URL init | **CONFIRMED** — early `return` at `:111` before `setAudioUrl` (`:125`) | [C] |

Additional mobile findings:

- **F02 (critical) [C]:** `setAudioUrl(book.audioStreamKey)` (`ReaderScreen.tsx:125`; `LiveSessionScreen.tsx:41`).
  - Written 2026-05-19 (`484e260`), when keys were absolute archive.org URLs. `migrate-audio-to-minio` (2026-07-05, `a22169e`) rewrote keys to MinIO object keys (`migrate-audio-to-minio.ts:204-210`).
  - The API's presigned `audioStreamUrl` is never read on mobile.
  - **Device behaviour [U]**; production key format [U] (P-4).
- **F11 [R]:** `trackProgress` saves local progress with `synced:false` even when the online POST succeeds. `syncOfflineData` replays it on **every** offline→online transition (`useNetworkSync.ts:25-29`), and the API ignores `updatedAt`, so an old position overwrites newer progress (OBS-M5).
- **F15 [R]:** no 0.25 s offset for either highlight or seek (OBS-M2). Before the first timed phrase the resolver returns **0** (often a heading); web returns −1 (OBS-M1).
- **F22 [C]:** no `AppState` handling, no interruption mode in `setAudioModeAsync` (`useAudioPlayer.ts:84-87`), `staysActiveInBackground: true`. Background/foreground and interruption behaviour **[U]**.
- **Offline [C]:** `downloadBook` stores phrases with no version (`offline/book-download.ts:29-57`); a later re-sync never reaches the device copy.
- **PR #72 (M-D3):** fixes the Sound leak when the reader unmounts during `setAudioModeAsync` or `loadAsync` (`useAudioPlayer.ts:76-120` on `main` still leaks). It is **unmerged**, stacked #69 → #70 → #72, awaiting PA. It does not touch F02/F03/F10/F11. Its only overlap with Checkpoint B is `useAudioPlayer.ts`.
- **Mocked vs real:** the mobile suites mock expo-av (`tests/__mocks__/expo-av.ts`). Screen-level rendering is not possible on `main` without `react-test-renderer` (CI-4.0 #69), so screen behaviour here is code-evidenced only.

---

## 10. Diagnostic test matrix (AR-01 … AR-20)

- **Source SHA for all rows:** `8f2f294`.
- **Fixtures:**
  - *W-H* = web jsdom harness, synthetic 7-phrase fixture with heading/exception/chapter-2 phrases;
  - *Media* = Filipenses concatenated object in Chromium/Firefox/WebKit;
  - *M-H* = mobile node harness;
  - *Replay* = Marianela map replay.
- "NOT TESTED" means no executed evidence; the "Code evidence" column states what the code implies.

| ID | Web — status (environment) · observed | Mobile — status · observed | Responsible component |
|---|---|---|---|
| AR-01 | **PASS (media)**: playback from 0 works in all engines; first-phrase seek target 0.25 s (W-H OBS-W5). Full UI not run in a browser | **NOT TESTED**; code: MinIO books cannot load (raw key, F02) | mobile ReaderScreen |
| AR-02 | **FAIL (Replay)**: 102 Marianela phrases never highlighted; 2.5% wrong resolutions | **FAIL (Replay, same algorithm)**; plus no offset (OBS-M2) | aligner data (F13) + resolvers (F14, F15) |
| AR-03 | **PASS (W-H)**: paused tap seeks to start+nudge, no play | **NOT TESTED**; code: seeks to raw `startTime` | — / F15 |
| AR-04 | **PASS (W-H)** with confirm dialog (`pendingJumpIndex`); seek past 280 s **FAIL (Media, Firefox/WebKit)** | **NOT TESTED** | F01 |
| AR-05 | **FAIL (W-H)**: untimed text phrase → seek 0 (OBS-W3); heading → no action (OBS-W4) | **NOT TESTED**; code: heading/exception → seek 0 | F06 |
| AR-06 | **PASS (W-H)**: 0 → 0.25 s | **NOT TESTED**; code: resume-on-load skips `startTime` 0 (`ReaderScreen.tsx:157`), correct by coincidence | — |
| AR-07 | **FAIL (contract)**: ±10 s, not ±2 phrases (code `:729/736/982/1001`) | **FAIL (contract)**: ±15 s (code) | F07 |
| AR-08 | **FAIL (Media)**: seeking into chapter ≥2 clamps on Firefox/WebKit; continuous playback crosses | **NOT TESTED [U]** native | F01 |
| AR-09 | **FAIL (Media)**: Firefox/WebKit clamp at 280 s; Chromium PASS | **NOT TESTED [U]** | F01 |
| AR-10 | **FAIL (Media)**: same; Firefox reports `ended` | **NOT TESTED [U]** | F01 |
| AR-11 | **FAIL (W-H)**: 2× absent; saved rate not applied on load (OBS-W10) | **NOT TESTED**; code: 5 speeds incl. 2× cycle, rate applied via `setRateAsync` | F08, F04 |
| AR-12 | **PASS with caveat (W-H)**: queued seeks apply in order, last wins; multiple `play()` calls; no stale-completion guard | **NOT TESTED** | F04/B-1 design |
| AR-13 | **NOT TESTED** (requires browser playback); code: native element pause/play | **NOT TESTED** | — |
| AR-14 | **FAIL (W-H)**: last ≤2 s position not saved on close (OBS-W7); reopen seeks to saved index (clamped past ch.1 on Firefox/WebKit) | **FAIL (code)**: position saved only on tap | F09, F10, F01 |
| AR-15 | **FAIL (W-H)**: same as AR-14 on reload | **NOT TESTED**; code: same as AR-14; offline replay may restore an older index (OBS-M5) | F09, F10, F11 |
| AR-16 | **NOT TESTED** in browser; code: one element across modes, reading saves skip untimed | **NOT TESTED** | — |
| AR-17 | **FAIL (W-H)**: after `error` the URL is refreshed but position and play state are lost (OBS-W2); expiry → 403 confirmed on storage | **NOT TESTED**; code: no refresh path | F04, F21 |
| AR-18 | **NOT APPLICABLE** (web has no offline cache; map HTTP cache 1 h + 24 h SWR, code) | **FAIL (code)**: cached path never sets audio URL (`:111`); stale map copy | F03, F18 |
| AR-19 | **FAIL (code)**: failures swallowed, no retry/signal | **FAIL (M-H)**: stale queued progress replayed and overwrites (OBS-M5) | F11, F12 |
| AR-20 | **BLOCKED**: needs two authenticated clients on a non-production backend; code: single last-write-wins field, no ordering | **BLOCKED** | F12 |

Instrumentation (§12 of the brief) was captured where feasible:

- **Recorded:** requested index, resolved start/seek target, actual `currentTime` after seek and duration (browser probe), listener registrations, progress POST payloads, playback rate.
- **Not recorded:** current chapter, real-device events and server responses. These need a running client against a non-production backend, not available in this checkpoint.

---

## 11. Root-cause register

Severity reflects user impact if confirmed in production. Effort: S < 1 day, M 1–3 days, L > 3 days (agent effort).

| ID | Class | Sev. | Platforms | Location (`8f2f294`) | Evidence | Root cause / hypothesis | Proposed correction | Scope · deps · regression risk · effort |
|---|---|---|---|---|---|---|---|---|
| **F01** | CONFIRMED DATA DEFECT (prod extent **BLOCKED**) | Critical | Web (Firefox, Safari-class), mobile **[U]** | `migrate-audio-to-minio.ts:144,204-210`; `fix-all-m4b-audio.ts:147`; `fix-pombo-audio.ts:91` | §6.1–6.2 [R] | Byte concatenation keeps the first chapter's `Info`/TOC → header-trusting demuxers cap duration and seeks at chapter 1 | Lossless remux (`-c copy`, single correct header; optionally strip inner ID3/Info); post-concat remux step in the scripts; verification gate (P-1 tool + browser probe) | Offline batch + object replacement (**separately authorized**); timeline proven unchanged; temporary storage ≈ one object; M |
| **F02** | CONFIRMED CODE DEFECT (device **[U]**) | Critical | Mobile (reader + live session) | `ReaderScreen.tsx:125`; `LiveSessionScreen.tsx:41` | [C] + history | Raw storage key used as URI since the 2026-07-05 key migration | Use `audioStreamUrl` (fall back to `audioFileUrl`) | 2 files; needs device test; S |
| **F03** | CONFIRMED CODE DEFECT | High | Mobile | `ReaderScreen.tsx:104-111` | [C] | Cached path returns before audio init | Fetch book metadata (or stored URL) when online; text-only when offline | Small; interacts with #14; S |
| **F04** | CONFIRMED CODE DEFECT | High | Web | `page.tsx:123,134-149,688` | OBS-W1/W2/W10 [R] | Effect runs before `<audio>` mounts; never re-runs | Attach media listeners when the element mounts (callback ref / element-keyed effect) | Contained; S |
| **F05** | CONFIRMED CODE DEFECT | Medium | Web | `page.tsx:206-248` | OBS-W9 [R] | Same timing; masked when `phrases` changes | Same as F04 | S |
| **F06** | CONFIRMED PRODUCT CONTRACT MISMATCH (needs D-1) | High | Both | web `reader-utils.ts:97-101` + `PhraseRenderer.tsx:72-79`; mobile `useAudioPlayer.ts:151-153`, `ReaderScreen.tsx:243-250` | OBS-W3 [R], [C] | Untimed entries resolve to time 0 | Per D-1 (nearest timed neighbour / disable / text-only) | S once decided |
| **F07** | CONFIRMED PRODUCT CONTRACT MISMATCH | Medium | Both | web `page.tsx:729,736,982,1001`; mobile `useAudioPlayer.ts:139,143` | [C] | Time-based skips | ±2 phrases per D-2 | S–M |
| **F08** | CONFIRMED PRODUCT CONTRACT MISMATCH | Low | Web | `page.tsx:50` | OBS-W8 [R] | Page-local list shadows preferences | Use `reader-preferences` `SPEEDS` | S |
| **F09** | CONFIRMED CODE DEFECT | Medium | Web | `page.tsx:283-299` | OBS-W7 [R] | Debounce cleared on unmount, never flushed | Flush on unmount/`pagehide` (keepalive) | S |
| **F10** | CONFIRMED CODE DEFECT | High | Mobile | `ReaderScreen.tsx:169-175,243-250` | [C] | No save on playback progression | Throttled save from active phrase + flush on blur/background | S |
| **F11** | CONFIRMED CODE DEFECT | High | Mobile (+ cross-device) | `ReaderScreen.tsx:169-175`; `offline/sync.ts`; `useNetworkSync.ts:25-29` | OBS-M5 [R] | Local copy always `synced:false`; replay ignores recency | Mark synced on success; ordering guard (needs F12 contract) | S (client) / M with F12 |
| **F12** | EXISTING LIMITATION + CONFIRMED CODE DEFECT (validation/race) | High | Both | `books.controller.ts:266-284`; `reading-progress.service.ts:16-24` | [C] | Single LWW field, no ordering/validation; read-modify-write | DTO validation; atomic upsert; client timestamp/sequence with server monotonic guard (contract change; may need migration — **separate authorization**; D-3, D-4) | M; protected (reading progress) |
| **F13** | CONFIRMED DATA DEFECT (prod extent **[U]**) | High | Both | `phrase-aligner.ts` (search window; short phrases) | §5.2–5.3 [R] | 1–2-word phrases anchored to an earlier occurrence | Monotonic/short-phrase constraint in the aligner; measure prod with P-2 first | Requires re-sync (**prohibited now**); L |
| **F14** | CONFIRMED CODE DEFECT | High | Both (duplicated) | `reader-utils.ts:49-60`; `useAudioPlayer.ts:33-41` | Replay [R] | Early-break scan assumes sorted starts | Resolver robust to unsorted data (containing-interval / sorted index), shared test vectors | S–M; protects against F13 without re-sync |
| **F15** | CONFIRMED CODE DEFECT (inconsistency) | Medium | Mobile vs web | `useAudioPlayer.ts:41,151-153` vs `reader-utils.ts:85-101` | OBS-M1/M2 [R] | Divergent offset/fallback | One logical contract on both | S |
| **F16** | CONFIRMED CODE DEFECT | Medium | Both | `reader-utils.ts:180-183`; `useAudioPlayer.ts:53-56` | OBS-M4 [R]; local maps | Uses last array element; also hides F01 | Max timed end; make the media duration defect visible to diagnostics | S |
| **F17** | CONFIRMED CODE DEFECT / EXISTING LIMITATION | High (latent) | Both | `ingestion.service.ts:102-105,240-241`; `whisper-sync.service.ts:39` | A1 split stability [R] | Re-split renumbers; no reconciliation | Identity-diff gate before any map write; policy per D-5 | Tooling S; reconciliation M–L |
| **F18** | SUSPECTED DEFECT — EVIDENCE INCOMPLETE | Medium | Both | `books.controller.ts:221`; `offline/book-download.ts` | [C] | Cached maps outlive a re-sync | Map version/ETag (future; versioning prohibited now) | M |
| **F19** | CONFIRMED DATA DEFECT (local) / SUSPECTED (prod) | Medium | Both (mobile worst) | `sync-map.service.ts:18-33`; SRT path `books.controller.ts:241-262` | [R] local index-less map | Manual upserts skip metrics; SRT maps lack `index` | Validate/normalize on write | S |
| **F20** | NOT REPRODUCED | — | — | — | §6.3; mobile speeds | Storage Range/Content-Range correct (local); mobile has 2× | — | — |
| **F21** | EXISTING LIMITATION | Medium | Both | `books.controller.ts:46`; web `page.tsx:222-233`; mobile none | Expiry → 403 [R] | 12 h URL; recovery broken (web) / absent (mobile) | Refresh-and-resume using confirmed position | S–M |
| **F22** | SUSPECTED DEFECT — EVIDENCE INCOMPLETE | Medium | Mobile | `useAudioPlayer.ts:84-87` | [C] | No AppState/interruption handling | Device investigation first | Device access needed |
| **F23** | CONFIRMED CODE DEFECT (fix proposed in #72) | Medium | Mobile | `useAudioPlayer.ts:76-120` | #72 tests | Sound created after unmount | Merge path #69 → #70 → #72 (PA/PO) | Already implemented on branch |

**Not equated with every production symptom:** F01, F02, F13 and F22 depend on production data or native runtime evidence (§15).

---

## 12. Existing PR overlap and dependency analysis

| PR | State | Overlap | Consequence for Checkpoint B |
|---|---|---|---|
| **#72** PR-A (M-D3 + M-D6) `395e6e9` | Draft, awaiting PA; base `main` but stacked on #70 → #69 | `useAudioPlayer.ts` lifecycle (F23) | Land #69 → #70 → #72 first (or rebase B-1 on it). B-1 touches the same hook (offset/resolver/seek) |
| **#70** CI-4.1 `9f4a192`, **#69** CI-4.0 `3bc8712` | Draft | Mobile tests; #69 adds `react-test-renderer` (enables screen-level tests of F02/F03/F10) | Recommended prerequisite for screen-level regression tests |
| **#14** Release A `ef51acc` | Draft, stale (early Nov) | `ReaderScreen.tsx` load/cached path, web reader data fetch, `books.controller.ts` | **Conflicts** with F02/F03 and web fetch changes; needs a PO decision on its fate before B-1 |
| **#81 / #88 / #90** (NEM-025 mobile) | Draft | `AudioPlayerBar.tsx`, `LiveSessionScreen.tsx` (i18n strings) | Text-only conflicts with F02 / skip-label changes |
| **#80 / #87** (NEM-025 web) | Draft | `EscuchaJuntosRoom.tsx` i18n; reader page byte-identical to `main` | Low |
| **#25 … #33, #53, #56** | Draft chains | `storage.service.ts` | No overlap with presign TTL unless changed |
| **#64** CI-1 | Draft, PA-accepted | E2E isolation from production | Needed before any reader E2E evidence in CI. Also why this PR does not target `main` (§17) |

No newer work overlapping this investigation was found on any remote branch or PR.

---

## 13. Proposed correction sequence (design only — nothing implemented)

| Step | Content | Data / media change | Authorization needed |
|---|---|---|---|
| **B-0** evidence | PO runs read-only P-1…P-5 (§15); optional device smoke test on an *already installed* build | None | PO execution of read-only checks |
| **B-1** client correctness | F02, F03 (mobile URL contract); F04, F05, F09 (web lifecycle/flush); F10, F11-client (mobile persistence); F14, F15, F16 via one **logical sync contract**, implemented in `services/web/lib/reader-utils.ts` and `services/mobile/src/hooks/useAudioPlayer.ts` with **shared golden test vectors** (no new package or infrastructure); F06, F07, F08 once D-1/D-2 decided; seek coordination (operation id; ignore stale completions) | None | Checkpoint B-1 mission |
| **B-2** media | Repackaging tooling (dry-run, verify via P-1 tool + browser probe), post-concat remux in ingestion scripts; object replacement only in a separately authorized, reversible window (keep originals until verified) | Audio objects | Separate authorization (audio-object replacement prohibited now) |
| **B-3** persistence contract | Validated DTO, atomic upsert, recency guard (client timestamp/sequence); optional split of reading vs listening per D-3 | API contract; possibly migration | Separate authorization (protected: reading progress) |
| **B-4** data | Aligner short-phrase/monotonic fix (F13), identity-diff gate (F17), metric recompute (F19), then re-sync only of books whose identity is unchanged | Sync maps | Separate authorization (re-sync prohibited now) |

**Why this order:** B-1 removes the client defects that make every other problem worse. It needs no data or media change and is fully reversible. Its robust resolver (F14) also neutralizes most of F13's effect **without re-syncing**. B-2 is the largest single lever for Safari/iOS-class players, but touches production objects. B-3 and B-4 touch protected data.

**Common contract (logical, not a library):**
- `resolveActive(t)` = the timed phrase whose interval contains `t − offset`, else the last timed phrase started before it; robust to unsorted starts.
- `seekTarget(i)`: defined only for timed phrases; untimed handled per D-1.
- `step(i, ±2)`: over narratable phrases per D-2, crossing chapters.
- `effectiveDuration` = max(media, max timed end).
- `offset` = one constant on both platforms.

The current web/mobile duplication is small (two ~10-line functions), so two implementations plus shared fixtures avoid new infrastructure.

---

## 14. Product decisions required (options — not decided here)

| ID | Decision | Options and trade-offs |
|---|---|---|
| **D-0** | Mission identifier | Assign NEM-027 (verified unused) or another ID; record Checkpoint A status |
| **D-1** | Selecting an unmatched (untimed) phrase | (a) seek to the nearest preceding timed phrase: continuous, may replay a few seconds; (b) next timed phrase: may skip unheard text; (c) disable selection with a visual cue: honest, adds UI; (d) text-only (no seek) |
| **D-2** | ±2-phrase navigation unit | Count (a) narratable (timed) phrases only — predictable audio jumps — or (b) all text phrases, untimed resolved per D-1. Headings/separators never count. Crossing chapters: allowed, or stop at a boundary? |
| **D-3** | Reading vs listening positions | (a) keep one shared position (today); (b) store separately (contract and possibly schema change); (c) one position plus "last mode" |
| **D-4** | Cross-device recovery | (a) latest client timestamp wins; (b) furthest position wins; (c) ask when they differ. All need ordering metadata (B-3) |
| **D-5** | Sync map changes (re-sync / re-ingest) | (a) forbid writes that change identity unless reconciled; (b) remap positions by text anchoring; (c) reset with notice. Affects progress, fragments and club anchors |
| **D-6** | Unrecoverable media/sync error | (a) automatic text-only fallback with notice; (b) retry/refresh then fallback; (c) hide audio for that book |
| **D-7** | Media repackaging | Approve a B-2 dry run; later a replacement window with originals retained until verified |
| **D-8** | Production read-only checks and device testing | Authorize/perform P-1…P-5; decide whether an installed build may be used for native observations (no EAS/OTA) |
| **D-9** | Fate of #14 (Release A) | Rebase, close or supersede; it conflicts with B-1 in `ReaderScreen.tsx` and the web reader fetch |

---

## 15. Unverified assumptions and blockers

| ID | Item | Blocker / how to close |
|---|---|---|
| P-1 | Production audio objects are concatenated with a stale header (count, share) | Run [`harness/prod-readonly-audio-header-check.js`](harness/prod-readonly-audio-header-check.js) in the prod api container (read-only) |
| P-2 | Production sync maps: regressions/overlaps/untimed/index-less (current maps post 07-31 re-seed) | Run [`harness/prod-readonly-syncmap-stats.sql`](harness/prod-readonly-syncmap-stats.sql) (SELECT-only, no text output) |
| P-3 | Deployed web/API SHA | `git -C /opt/noetia rev-parse HEAD` and `git status --short` |
| P-4 | Production `audioStreamKey` format (object key vs URL) | `SELECT count(*) FILTER (WHERE "audioStreamKey" LIKE 'http%'), count(*) FILTER (WHERE "audioStreamKey" NOT LIKE 'http%') FROM books;` |
| P-5 | Native iOS/Android duration/seek on concatenated MP3; F02 failure mode on device; background/interruptions | Installed build on a device (no EAS/OTA) or separate authorization |
| — | Safari/macOS/iOS `<audio>` behaviour | WebKit-GTK ≠ Safari; needs a real Safari |
| — | Production Traefik Range/`Content-Range` passthrough | Single ranged request against production storage (needs authorization) |
| — | Direct listening comparison text ↔ audio | Production media access |
| — | Full browser end-to-end UI runs (AR-13, AR-16, AR-20) | Running `main` web against a disposable backend; `main`'s CI E2E targets production until #64 |
| — | Local `whisper` maps other than Marianela are pre-fix copies | Production values via P-2 |

---

## 16. Resource and regression risks

- **This checkpoint:** peak ≈ 1.2 GB (one browser container at a time; jest `--runInBand`/`--maxWorkers=2`). One ~8 MB local object read; scratch files only. No paid services.
- **B-2 repackaging:** CPU-light stream copy. I/O ≈ object size per book; temporary storage ≈ one extra object per book while verifying; retain originals until verified (reversible). Must not run during backup windows (DEP-1).
- **Regression hotspots:** the reader page is ~1,200 lines with inline closures, and changing listener lifecycle can affect clubs/Escucha Juntos and tutorials. Mobile `ReaderScreen` overlaps #14 and the NEM-025 stacks. The resolver change alters which phrase is highlighted; mitigate with golden vectors built from the Marianela replay. Persistence changes touch a protected system (reading progress).
- **Coverage gates:** web/mobile coverage gates are red on `main` (pre-existing; not required checks). B-1 should add tests but cannot by itself make the mobile gate green.

---

## 17. Scope compliance confirmation

- **No corrective implementation.** No application source file changed: `git diff 8f2f294 -- services infra .github` is empty on this branch. Diagnostic harnesses live under this report's `harness/` directory (renamed `*.diag.*`, outside every jest `testRegex`) and alter no application behaviour.
- **No production access** of any kind: no SSH, database, object, URL, configuration or user data. **No production writes.**
- **Local dev data:** `SELECT` only; one MinIO GET/HEAD and presign probes against the **local dev** stack; no local writes besides scratch files.
- **No** migration, re-ingestion, Whisper run, sync-map regeneration or persistence, or audio-object replacement. The split-stability check re-split stored text **in memory** for comparison; nothing was written.
- **No new dependency or service.** Reused: an existing local `playwright-core@1.59.1`, the cached Playwright image (`--network none`), host ffmpeg, and existing `node_modules`. No infrastructure change, no recurring expenditure.
- **No CI threshold change**, no test removed, no PR merged/approved, no push to `main`, no deployment, no EAS build or OTA, no payment activation.
- **Draft PR base:** the Draft PR targets a content-free base ref at exactly `8f2f294`, **not `main`**. On `main`, every PR runs `ci.yml`, whose Playwright `baseURL` defaults to **production** (`playwright.config.ts:11`); this was masked only by a browser-install failure (IR-1; fix #64 unmerged). Targeting a non-`main` base avoids any CI traffic to production, following precedent #91–#97. The PR can be retargeted to `main` after #64.
- **Sanitized:** no tokens, signed URLs, private user data or book text in committed files. Evidence contains counts, timings, titles of public-domain books and local-path placeholders.

**STOP — awaiting independent Product Architecture review and explicit Product Owner authorization before Checkpoint B or any corrective implementation.**
