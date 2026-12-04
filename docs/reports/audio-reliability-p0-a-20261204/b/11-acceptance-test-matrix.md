# NEM-027 Checkpoint B — 11. Proposed acceptance-test matrix

> **Checkpoint B.1 notice (2026-12-04).** changed and new rows are in [`../b1/11`](../b1/11-acceptance-test-matrix.md). The text below is kept unchanged as historical evidence.

**Proposed, not executed** (except where an existing local result is cited). Representative books per brief §9, subject to asset availability: **Filipenses** (ES, short, 4 chapters, F01), **Marianela** (ES, long ~6 h, current pipeline), **Crimen y Castigo** (ES, very long ~21 h), **James** (EN, short, single file, packaging consistent, sync defects), **Acts** (EN, stub text, partial transcript), **The Call of the Wild** (EN, no transcript). Identity cases: **Genesis/Génesis**, **Ephesians/Philippians**. Synthetic fixtures: the A.1/B audio and SQL fixtures.

Environments: **L** local stack + synthetic/local data; **B** Playwright Chromium, Firefox, WebKit-GTK; **S** Safari macOS/iOS (real WebKit/AVFoundation); **N** native Android (ExoPlayer) and iOS (AVPlayer) installed app — **N and S remain pending** (P-5 gate); **P** production read-only (PO-run).

## 1. Media and identity

| ID | Case | Books / fixtures | Env | Acceptance criterion (measurable) | Explicit failure |
|---|---|---|---|---|---|
| AT-M1 | Correct single-file MP3 | James, fixture 01 | L, B | P-1 `consistent`; seeks land ≤ 0.05 s | any clamp or `ended` |
| AT-M2 | Defective concatenated header | Filipenses original, fixture 02 | L, B | P-1 `suspect_packaging_anomaly`; Firefox/WebKit clamp reproduced (negative control) | not detected |
| AT-M3 | Repackaged asset (A2; A1 fallback) | Filipenses, Marianela, Crimen | L, B, S, N | frame-payload sha equal; PCM equal or ≤ 1 frame per boundary; duration = decoded ± 1 frame; seeks at 1 s, 25/50/75 %, each chapter start, `T_max − 5` land ≤ 0.05 s on every engine | any criterion missed on any engine |
| AT-M4 | Chapter transitions (continuous play) | Filipenses 275→285 s, Marianela 3 boundaries | B, S, N | playback crosses; highlight continues; boundary offset vs map ≤ 30 ms | gap > 100 ms, stall, restart |
| AT-M5 | Short / medium / long | James · Filipenses · Marianela · Crimen | B, N | AT-M3 criteria hold at all lengths; memory of player stable | engine failure on long files |
| AT-M6 | Range compatibility | new keys | L, P | 206 + correct Content-Range; 416 beyond EOF | 200 full body or wrong range |
| AT-I1 | Shared key | Genesis/Génesis | L (G0-3 sample) | after repair: distinct asset sha per book; A-2 language check ≥ 0.5 for each | same sha or language mismatch |
| AT-I2 | Wrong/duplicated assignment | Ephesians/Philippians (+ Exodus) | L | each asset duration within 2 % + 30 s of the book's own transcript; first/last phrase anchors found | duration of a multi-book item |
| AT-I3 | Stub text detection | Acts | L | T-1 fails on current data; passes after R-E | stub passes |
| AT-I4 | No transcript | Call of the Wild | L | S2 fails (no words) → `sync=unavailable`; after R-F passes M-* | silent untimed map marked ready |

## 2. Synchronization

| ID | Case | Data | Acceptance | Failure |
|---|---|---|---|---|
| AT-S1 | Correct map | Marianela realigned | S1 ≥ 0.90, S2 ≥ 0.85, S3 median ≥ 0.9, S4 = 0, S5 p95 ≤ 0.3 s, S6 100 %, S7 ≥ 19/20 | any threshold |
| AT-S2 | Defective map detection | current Marianela (73 regressions), James (5/55) | validator rejects; corrected SQL reports regressions/overlaps | accepted |
| AT-S3 | Identity preservation | every realigned map | I-1…I-6 pass; `phraseSetHash` equal | any difference |
| AT-S4 | Dependants unchanged | fixture progress/fragment/club/session references | same text before/after | text changes |
| AT-S5 | Unmatched and non-narrated phrases | fixtures with exceptions, headings | never in `N`; never seek to 0; `not_narrated` vs `alignment_gap` recorded | seek to 0 |

## 3. Client behaviour (web B; mobile N)

| ID | Case | Acceptance | Failure |
|---|---|---|---|
| AT-C1 | Text-only reading | no audio requests; position = reading | audio position overwritten |
| AT-C2 | Audio-only | plays from `playback.audio.url` (never a raw key, F02) | raw key requested |
| AT-C3 | Hybrid highlight | every timed phrase of the sample map highlighted during continuous play (Marianela: 0 never-highlighted, was 102) | any skipped phrase |
| AT-C4 | Select phrase → seek | confirmation rule (`06` §4) passes for 50 random phrases incl. short ones | landing in a neighbour accepted |
| AT-C5 | Select unmatched phrase [D-1] | resolves to preceding narratable phrase, across chapters; first-phrase case per BP-1 | seek to 0 |
| AT-C6 | ±2 narrated phrases [D-2] | ranks over `N`, skip headings/unmatched, cross chapters; beginning/end per BP-2/3 | fixed-time skip; landing on a heading |
| AT-C7 | Speeds 0.75/1/1.25/1.5/2 | rate applied on load and change; highlight correct at each speed (10 phrases each) | rate not applied (F04) |
| AT-C8 | Full timeline | bar = asset duration; no `max(D_rep, T_max)` | bar from last element |
| AT-C9 | Expired URL | force expiry: renewed, resumes at last confirmed position, same rate/play state | restart at 0 / paused |
| AT-C10 | Network interruption | bounded retries then D-6 notice; position kept | infinite retry; position lost |
| AT-C11 | Offline mobile | downloaded book plays offline (local file) or falls back text-only; queued writes replay in order; stale discarded | stale replay overwrites (F11) |
| AT-C12 | Intentional backward navigation | move back 50 phrases → persisted; another device sees the backward position | furthest-wins |
| AT-C13 | Cross-device | device A then B (ordered by intent time), clock skew ±5 min, duplicate `opId`, out-of-order delivery | wrong winner; duplicate applied |
| AT-C14 | Navigation away / session end | web unmount/pagehide and mobile background flush last position (≤ 1 s loss) | last 2 s lost (F09/F10) |
| AT-C15 | Map/asset incompatibility | `sync.compatible=false` ⇒ no hybrid | hybrid offered |
| AT-C16 | Engines | Chromium, Firefox, WebKit-GTK (B); Safari (S); Android, iOS (N) | — |

## 4. Diagnostics regression (already passing locally)

| ID | Result |
|---|---|
| AT-D1 corrected SQL, F01–F12, both schemas | PASS [R] (`evidence/b/sql-qualification/`) |
| AT-D2 corrected P-1, 25 fixtures + R1–R7 + leak scan | PASS [R] (`evidence/b/audio-e2e/`) |
| AT-D3 frame-bounds cases A–D | PASS [R] (`evidence/b/pa-a1-02-frame-bounds.txt`) |

Native-device verification (N) and Safari (S) remain **pending**; no criterion depending on them is claimed.
