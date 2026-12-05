# NEM-027 Checkpoint B — 7. Canonical phrase-identity preservation strategy

**Rule [D-5]:** identity-changing sync-map updates are prohibited unless affected references are reconciled; timestamp-only corrections are distinct and must not re-split or renumber.

## 1. What "phrase identity" is today [C]

The sync map **is** the presentation text: both clients render `sync_maps.phrases` (web `page.tsx:168-187`, mobile `ReaderScreen.tsx:127-134`). A phrase is identified by its **position** (`index`, equal to array position in all 84 production maps [OP P-2]). There is no phrase id, hash or map version (F33).

## 2. Dependants (complete inventory at `8f2f294`)

| Dependant | Storage | Reference | Path |
|---|---|---|---|
| Reading progress | `reading_progress."phraseIndex"` | position | `books/reading-progress.entity.ts`, `reading-progress.service.ts:16-24` |
| Last audio position (future D-3) | — | position (+ seconds) | `06` §6 |
| Highlights / fragments | `fragments."startPhraseIndex"`, `"endPhraseIndex"` (nullable since migration 011) + text | position range | `fragments/fragment.entity.ts`; migrations `…0006`, `…0011` |
| Notes | none separate: notes are part of fragments | — | — |
| Bookmarks | no server-side bookmark entity; web audio bookmark is in memory only | — | A §5.1 |
| Club discussions | `club_discussions."phraseIndex"` (+ index `idx_club_discussions_phrase`) | position | `clubs/club-discussion.entity.ts`; migration `…0050` |
| Club sessions (Escucha Juntos) | `club_sessions."startPhraseIndex"`, `"endPhraseIndex"` (CHECK end > start) | position range | `clubs/club-session.entity.ts`; migration `…0052` |
| Shared passages | `shares.fragmentId` + stored text; no phrase index | indirect (via fragment) | `sharing/share.entity.ts`; migration `…0065` |
| Research references | **none found** (no citation/research entity; `grep` over `api/src`) | — | — |
| Reading stats | `reading_stats."phrasesRead"` counts only | none | `stats/stats.service.ts` |
| Persona "completed" signal | progress ÷ map length (query currently broken, X-B1) | position ratio | `personas/persona-computer.service.ts:242-249` |
| Offline mobile copies | phrases array on device, no version | position | `mobile/src/offline/book-download.ts:29-57` |
| Shared links into the reader | `/s/<id>` → book CTA (not a phrase) | none | CLAUDE.md sharing |

## 3. Invariants for any map update

Let `old` = the active phrases array, `new` = the candidate.

| ID | Invariant | Check |
|---|---|---|
| I-1 | `new.length == old.length` | count |
| I-2 | for every i: `new[i].index == old[i].index`, `new[i].type == old[i].type` (absent ≡ text), `new[i].text == old[i].text` (byte-equal) | per element |
| I-3 | `phraseSetHash(new) == phraseSetHash(old)`, where `phraseSetHash = sha256(JSON of [[index, type, text], …])` | hash; recorded in the map manifest |
| I-4 | only `startTime`, `endTime`, `exception` may differ; no new keys except documented metadata | key-set diff |
| I-5 | `index == position` for all elements (already true in prod) | per element |
| I-6 | headings and paragraph breaks keep `0/0` | per element |

Any violation ⇒ the update is an **identity change** ⇒ rejected by the tool; needs a separate reconciliation design and explicit PO approval.

## 4. Fencing the paths that change identity today

| Path | Current behaviour | Required change (Checkpoint D) |
|---|---|---|
| `WhisperSyncService.syncBook()` re-splits text (`whisper-sync.service.ts:39`) | new phrases each run (F32) | aligner v2 consumes the **existing** `sync_maps.phrases`; re-split only in an explicit, separately authorized identity operation |
| Re-ingestion deletes and recreates maps (`ingestion.service.ts:103-105, :241-243`) | renumbers (F17) | refuse when a map exists and dependants exist; requires reconciliation mode |
| Admin `POST /sync-map`, `/sync-map/srt` → `SyncMapService.upsert` (`sync-map.service.ts:18-35`) | replaces phrases, no checks (F19) | run I-1…I-6 when a map exists; identity changes need an explicit flag + PO-approved reconciliation |
| `scripts/reseed-sync.sh`, `seed-resync.ts`, `seed-reingest-text.ts` | wrappers over the above | inherit the checks |

## 5. Regression tests (to be written in Checkpoint D, mirrored under `tests/unit/`)

| Test | Proves |
|---|---|
| Timestamp-only update of a fixture map passes I-1…I-6 | the tool accepts legitimate corrections |
| Any text/type/index/length change is rejected (one test per field) | the fence works |
| Aligner v2 output on a frozen fixture has `phraseSetHash` equal to its input | the aligner cannot alter identity |
| Golden: Marianela local map → realigned → identical identity, S4 = 0 | real-size proof |
| Dependants fixture: progress 120, fragment 30–34, club anchor 77, session 10–20 resolve to the same text before/after a timestamp correction | dependants unaffected |
| Upsert with a different `phraseSetHash` and no reconciliation flag → 409 | API fence |

## 6. When identity must change (not authorized)

Cases: Acts (F26: the stored text is a stub — the real text must be ingested, creating new phrases) and any book whose text is wrong. Because Acts has only 3 phrases, its dependants are likely few; P-7 (read-only counts of dependants per book) sizes them. The reconciliation design (map old positions to new positions by text alignment; move or flag dependants; user notice) is a **separate design for PO approval**, listed in `13`.
