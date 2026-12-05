# NEM-027 Checkpoint B — 1. Consolidated production diagnostic report

> **Checkpoint B.1 notice (2026-12-04).** §1 (P-4 tool identity, P-1 confirmation), §3 and §5 are superseded by [`../b1/02-production-evidence-corrected.md`](../b1/02-production-evidence-corrected.md) (PA-B07). The text below is kept unchanged as historical evidence.

**Evidence labels** (used in every Checkpoint B document):

| Label | Meaning |
|---|---|
| **[OP]** | Operator-reported production result, as given in the PO's Checkpoint B brief §3–§4. **Not reproduced by the agent; no raw production log is held by the agent.** The agent had no production access in any checkpoint |
| **[R]** | Reproduced or measured by the agent on local, non-production data or synthetic fixtures (evidence file cited) |
| **[C]** | Established by reading source at `8f2f294` (path:line or symbol cited) |
| **[D]** | Derived by the agent from [OP] numbers by arithmetic stated in the row (no new production data) |
| **[I]** | Interpretation / hypothesis — needs the verification named |
| **[U]** | Unverified |

Production checkout: `8f2f294378a8cdc7472f2849ce533981605fcb01` [OP]. Last PA-reviewed diagnostic commit: `06bc779` (A.1).

---

## 1. What was executed in production, and with which tool

| Check | Tool actually used [OP] | Qualified specification (A.1) | Reconciliation |
|---|---|---|---|
| **P-3** baseline | Runbook §3 commands | `a1/production-runbook.md` §3 | Matches the runbook intent. Note PA-A1-03: several §3 rows were pipelines without failure propagation; their outputs were consistent with success, but an upstream failure could have produced the same text. Corrected forms: [`diagnostic-followups.md` §3](diagnostic-followups.md#3-pa-a1-03--pipelines-must-propagate-upstream-failures) |
| **P-4** storage contract | Counts of published books by `audioStreamKey` shape | `harness/prod-readonly-storage-key-shape.sql` (qualified) | Counts reported (84 / 81 / 3 / 0) are the quantities the qualified SQL produces. Whether the qualified file or an equivalent inline query was run is not stated in the brief → recorded as **result accepted, tool identity [U]** |
| **P-2** sync integrity | **A simplified structural audit using PostgreSQL `numeric`** [OP] | `harness/prod-readonly-syncmap-stats.sql` (42 compared columns) | **Not the qualified SQL.** The reported quantities map onto a subset of the qualified columns (§3). Columns **not** measured in production: `overlaps`, `overlaps_non_regressive`, `gaps_over_10s`, `max_gap_s`, `zero_duration_text` (unmatched phrases), `first_timed_start_s`, `last_element_timed`, `exception_flagged`, `unsupported_type`, per-map `max_timed_end_s` (except for the books quoted in §4). Using `numeric` instead of `float8` avoided the PA-A1-01 overflow class by construction, but the simplified audit was not itself qualified against the 15 fixtures |
| **P-1** audio packaging | **The checksum-verified A.1 tool** (`prod-readonly-audio-header-check.js`, sha256 `56328eab…f660`) over **all 81 eligible records** in 5 sequential batches (20/20/20/20/1) after a pilot [OP] | A.1 runbook: 3-book sample, then batches of 25 | **Extended inspection:** batch size 20 instead of 25 (smaller, within bounds) and the whole eligible set. Tool identity matches the qualified hash. PA-A1-02 (frame-bounded VBR parsing) can only change a result when the first frame is shorter than the furthest field read (frame + 29 bytes for MPEG-2 mono with CRC; ≤ frame + 54 for MPEG-1 stereo), i.e. frames of ≤ 8 kb/s at ≥ 22 kHz. The one object whose header values were reported is 64 kb/s (Ephesians: 6,904,893 B / 33,040 frames ≈ 209 B per frame [D]). **Confirmation for all 81:** every P-1 output row carries `frame.kbps` and `frame.sampleRate` (tool line 247); if no row has `kbps` ≤ 8, no P-1 result could have been affected. The operator holds those files; the agent does not. The corrected tool is qualified for future runs ([`diagnostic-followups.md` §2](diagnostic-followups.md#2-pa-a1-02--mp3-metadata-parsing-must-stay-inside-the-first-frame)) |
| **P-5** native devices | Not executed [OP] | `a1/production-runbook.md` §6 | Gate remains open |

## 2. P-3 and P-4 [OP]

| Item | Result [OP] | Consequence |
|---|---|---|
| Checkout | `8f2f294` | Production web/API checkout = the reviewed baseline |
| Containers | 12 running | — |
| Storage endpoint | internal alias verified | S-ALT (`c15f3bf`) environment active |
| Release markers | API and web markers present | Running builds contain #59 code; **image→commit provenance still [U]** (no SHA labels) |
| Published books | 84 | — |
| `audioStreamKey` internal object key | **81** | Every audio book is served from MinIO via presign. **F02** (mobile passes `audioStreamKey` itself to expo-av, `ReaderScreen.tsx:125`, `LiveSessionScreen.tsx:41`) therefore affects **every** audio book on mobile if the installed binary/OTA runs `main`'s code. Device behaviour remains [U] (P-5) |
| `audioStreamKey` null | **3** | Titles not reported. Every catalogue entry has a `librivoxAudioUrl` and none is `pendingRights` (`catalogue.ts`, agent scan [R]), so a null key means a **failed or skipped migration** (`migrate-audio-to-minio.ts` "SKIP: no resolvable archive.org source" / archive.org errors) **or an author upload without audio**. Classification needs read-only check P-6 ([`09-library-recovery-runbook.md` §2](09-library-recovery-runbook.md#2-g0--read-only-identity-and-inventory-checks)) |
| Direct HTTP stream URLs | 0 | The `startsWith('http')` passthrough in `books.controller.ts:104-113` is now dead in production data |

## 3. P-2 [OP], mapped to qualified columns

| Reported [OP] | Qualified column(s) | Interpretation |
|---|---|---|
| 84 maps; 248,602 phrase records; largest 11,772; ~24 MB | presize SQL | Cost estimate of the full qualified SQL in production: 248,602 × ~22 µs ≈ **5–6 s** single CPU [D from the B scale probe, 1.4 M elements in 30.6 s, `evidence/b/sql-qualification/run-console.txt`]. Well inside the 60 s statement timeout |
| **82 of 84 maps with timestamp regressions** | `start_regressions > 0` | **Systemic.** Matches the aligner root cause (F31: no monotonic constraint) rather than isolated data accidents. The 2 maps without regressions are not identified [U]; by construction they include maps with < 2 timed phrases (The Call of the Wild has 0 timed; Acts has 2) [D] — so possibly **every** map with ≥ 3 timed phrases regresses |
| Missing / duplicate indices 0; position mismatches 0 | `missing_index`, `dup_index_*`, `index_position_mismatch` | Current positional identity is consistent in all 84 maps. **Not** evidence of historical stability (re-splits renumber silently, F17) |
| Missing/non-numeric timestamps 0; negative/reversed 0 | `st_missing`, `st_malformed`, `negative_duration` | Structurally clean timestamps — the defects are **chronological and semantic**, not malformed values |
| Overlaps, gaps, unmatched phrases | **not measured** | Needed for B4 acceptance baselines. Run the corrected qualified SQL (PA-A1-01 fixed) under G0, read-only |

## 4. P-1 [OP] and derived analysis [D]

Totals [OP]: 81 inspected · **80 `suspect_packaging_anomaly`** · 1 `consistent` (James) · 0 failed / skipped / indeterminate · ~5.09 MiB read · peak RSS 67 MiB. Counts are **book records**; two pairs are known to share or duplicate content (below), so distinct physical objects ≤ 81.

Duration estimate from size: `migrate-audio-to-minio.ts` prefers LibriVox `_64kb.mp3` derivatives (`pickChapterMp3s`, `audio-source-resolver.ts`), and the Ephesians header (33,040 frames, 6,904,893 B → 209 B/frame at 22.05 kHz) confirms 64 kb/s. At 64 kb/s, **seconds ≈ bytes / 8,000** (ID3 overhead < 0.1 %) [D].

| Book | Object bytes [OP] | ≈ audio s at 64 kb/s [D] | Header s [OP] | Map max s [OP] | Committed transcript end [R] | Reading |
|---|---:|---:|---:|---:|---:|---|
| Crimen y Castigo | — | — | 1,453.4 | 76,418.1 | 76,418 (21:13:38) | F01: header covers 1.9 % |
| Filipenses | (local copy 7,955,456) | 994 | 280.1 | 976.2 | 976.2 | F01 — reproduced in A [R] |
| Marianela | — | — | 845.1 | 21,678.4 | 21,684.7 | F01 |
| Don Quijote I | — | — | 420.3 | 33,739.4 | — | F01 |
| James | — | — | 980.9 | 955.1 | 968.2 | Packaging consistent; **5 regressions, 55 overlaps** → F31 independent of F01 |
| **Genesis / Génesis** | 108,039,680 (same key fingerprint `648a6e3d6929`) | **13,505** | 1,721.5 | differ [OP] | ES `genesis.merged.vtt` **13,498.5**; EN `genesis-kjv.merged.vtt` **14,481.6** | Object length and first-file header (1,721.5 s vs ES ch. 1–8 transcript end 1,716.2 s; EN ch. 1–6 ends 1,531.8 s) both match the **Spanish** recording [I-strong]. See F24 |
| **Ephesians / Philippians** | 40,571,876 each (different key fingerprints) | **5,071** | 863.1 each | — | Ephesians 1,465.3; Philippians 1,092.5 | Object is ≈ 3.5× (Eph) / 4.6× (Phil) longer than the book's own narration; first file 863.1 s matches **neither** book's first file (Eph 01 ≈ 696.9 s; Phil 01 ≈ 1,095.5 s) [I-strong]. See F25 |
| **Acts** | 80,518,656 | **10,065** | 1,094.9 | 751.64 | 2,937.5 (3 chapter files) | Header ≈ first chapter file (acts_01 ends 1,083.5 s) → F01 pattern. Text stub (F26) + transcript covers ≈ 29 % of the object (F27) |
| **The Call of the Wild** | 98,058,752 | **12,257** | 1,446.4 | — (0 timed) | none committed | F01 pattern + no transcription (F29) |

## 5. Production resource verification [OP]

| Service | Initial | Final | Limit | Note |
|---|---:|---:|---:|---|
| API | 91.94 MiB | 93.12 MiB | 512 MiB | P-1 peak RSS 67 MiB inside this container → worst observed ≈ 160 MiB (31 %) [D]. Peak **during** batches was not sampled (PA-A1-04, see follow-ups §4) |
| Storage | 162.10 MiB | 163.50 MiB | 256 MiB | **64 % of limit at rest.** Relevant to any future server-side repackaging that streams large objects through MinIO (G-stage design keeps one object in flight) |
| Database | 45.43 MiB | 45.70 MiB | 512 MiB | — |

No production application or content modification was performed [OP]. The agent performed none (no access).

## 6. What production evidence does and does not establish

| Established | Not established |
|---|---|
| Header-declared duration/bytes cover < 95 % of the object for 80/81 records (F01 pattern is systemic) | That those objects **fail to seek** in any specific production client (runtime seekability not tested in production; A reproduced it locally on Firefox/WebKit-GTK with the Filipenses object) |
| All audio is behind internal keys + presigned URLs | Installed mobile app behaviour (P-5) |
| 82/84 maps have start-time regressions | Semantic alignment accuracy; overlaps/gaps counts; which 2 maps are clean |
| Positional indices currently consistent | Historical identity stability; dependants (progress, fragments, clubs) still pointing at the intended text |
| Two content-identity anomalies (shared key; identical metadata) | Which edition is wrong (verification step G0-3); byte identity of Ephesians/Philippians (G0-2) |
