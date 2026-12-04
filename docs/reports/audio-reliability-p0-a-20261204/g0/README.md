# NEM-027 — G0 closure: evidence consolidation

| | |
|---|---|
| **Authority** | Product Architecture brief "NEM-027 — G0 Closure and Checkpoint C/D Readiness" (2026-12-04): evidence consolidation and engineering preparation only |
| **G0 execution** | Performed by the **Product Owner under PA supervision**, including temporary sample cleanup. The agent had no production access and ran nothing in production |
| **Diagnostic harness reviewed** | `d9db01ea63b293702f43a7679ccc7dfdfd89dee8` (B.1 head) [OR: harness commit used] |
| **Production checkout at the start of G0** | `8f2f294378a8cdc7472f2849ce533981605fcb01` [OR]. This is the checkout observed **at the start**; it is **not** an independently verified final production state |
| **Status** | Consolidation **in REVIEW**. Checkpoint C/D specifications pending (see §12) |

Labels as in [`../b1/02-production-evidence-corrected.md`](../b1/02-production-evidence-corrected.md) §0: **[OR]** operator-reported · **[PD]** PA-derived or PA-reported · **[AR]** agent-reproduced, including agent arithmetic and independent checks of **public** sources · **[SC]** source/repository verified · **[H]** hypothesis · **[UV]** unverified.

The agent did **not** receive the raw G0 output files. Values below are as given in the PA brief unless marked [AR] or [SC].

## 1. Executed checks vs the B.1 runbook

| B.1 check | Executed? | Result location |
|---|---|---|
| G0-1 null-audio-key books | yes [OR] | §6 |
| G0-2 step 1 inventory | yes, by implication: shared fingerprint reported [OR] | §3, §4 |
| G0-2 step 2a (Ephesians + Philippians walk) | yes [OR] | §4 |
| G0-2 step 2b (Genesis walk, 3 chapters) | **not reported** in the brief [UV]. The Genesis evidence comes from step 1 (shared fingerprint) and one G0-3 sample | §3 |
| G0-2 step 2c (Exodus / other bundled books) | **not reported** [UV] | §4.5 |
| G0-3 human listening | yes, **5 samples** (runbook bound ≤ 12) [OR] | §5 |
| G0-4 storage headroom | yes [OR] | §2 |
| G0-5 phrase dependants | yes [OR]; raw CSV not available to the agent | §7 |
| G0-6 | not executed (as recommended) | — |
| Final resource snapshot | yes [OR] | §8 |

## 2. Production storage (G0-4) and corrected recovery storage

### 2.1 Measurements [OR]

| Quantity | Bytes | Decimal | Binary |
|---|---:|---:|---:|
| Filesystem capacity | 414,921,494,528 | 414.92 GB | 386.43 GiB |
| Used | 237,863,256,064 | 237.86 GB | 221.53 GiB |
| Available | 177,041,461,248 | 177.04 GB | 164.88 GiB |
| Audio storage directory | 13,014,995,149 | 13.01 GB | 12.12 GiB |
| Deduplicated DB-referenced audio inventory [PD] | 13,014,543,419 | 13.01 GB | 12.12 GiB |
| Difference (directory − inventory) | **451,730** | 0.45 MB | — |
| Existing MinIO backups | **6 archives, ≈ 72 GiB combined** | ≈ 77.3 GB | ≈ 12.0 GiB each [AR] |
| Schedule | daily database backups; weekly MinIO backups | | |
| Filesystem layout | **MinIO data and backups share the root filesystem** | | |

### 2.2 Corrections to B.1

| B.1 statement (`../b1/03` §1, §5.2) | Correction |
|---|---|
| "retention `find -mtime +28` (up to 5 archives on disk)"; "≤ 5 × 12.8 ≈ 64 GB" | Retention is **age-based** (`find … -mtime +28`, `infra/server/backup-minio.sh:32` [SC]). It does **not** enforce any archive count. **6 archives exist** [OR]. The count depends on run timing, extra or catch-up archives, and whether pruning ran. Plans must use the **measured** count and size, re-measured before each wave |
| "Whether `/opt/backups` and the MinIO volume share a filesystem is [UV]" | They **share the root filesystem** [OR]. Gate 2 of `../b1/03` §6 is therefore evaluated **once**, on one filesystem |
| Orphaned bytes "`du audio` − 13.12 GB" | The directory exceeds the dedup inventory by 451,730 B [OR]. That is about 5.6 KB per object over 81 records, the order of MinIO per-object metadata [H]. **This does not prove that no orphaned objects exist**: an orphan could be offset by metadata accounting, and `du` totals do not enumerate keys. Orphan enumeration is a separate, unauthorized question |

### 2.3 Recalculated recovery storage (measured inputs) [AR]

Inputs: `S` = 414.92 GB, `F` = 177.04 GB, audio `A_lib` = 13.01 GB, archives on disk `k` = 6 (measured), archive ≈ 12.9 GB.

| Item | Value |
|---|---:|
| Reserve `R_vol = max(10 % × S, 20 GiB)` (B.1 proposal, PO-B1-10 still open) | 41.49 GB |
| Backup amplification per candidate byte: `k` retained archives + 1 being written | ×(6 + 1) = **×7** (B.1 assumed ×6) |
| Gate (one shared filesystem): `F − (A_w + 7 × A_w) ≥ R_vol` → `A_w ≤ (F − R_vol) / 8` | **`A_w ≤ 16.94 GB`** per wave |
| Whole library as one wave (≈ 13.01 GB of candidates) | passes the space gate (13.01 ≤ 16.94). Waves are then limited by **review capacity**, not space |
| Full coexistence, steady state: audio +13.01 GB, archives +7 × 13.01 GB | **+104.1 GB** → free ≈ **72.9 GB**, above `R_vol` |
| Working files | 0 on the server if processing runs off-server (T1/T3); ≈ 4.7–6.0 GB if T2 were ever authorized (`../b1/03` §3.2) |
| Rollback retention | Originals stay until **all** `../b1/05` §4.4 conditions hold. Archives containing coexisting candidates age out only ~28–35 days after retirement, so backup amplification **persists beyond retirement** |
| Daily DB backups | ≈ 12 MB each (`offsite-backups.md:101`) [SC]: negligible |

The space gate must be **re-measured before every wave**, because `k` is not fixed. If `k` reaches 7, the bound becomes `(F − R_vol)/9`. No change to backup policy is proposed or authorized.

**Offsite host:** each new MinIO archive is copied offsite and never pruned [SC `offsite-backups.md:378`]. During coexistence each archive is ≈ 26 GB instead of ≈ 12.9 GB. That host's capacity is [UV] and outside this mission. It is recorded so the PO can plan it.

## 3. Genesis storage identity collision (G0-2, G0-3)

| Book | id | Key fingerprint |
|---|---|---|
| Genesis (en, KJV) | `4ea094e0-c471-44fe-bf15-5330e8c305ed` | `648a6e3d6929` |
| Génesis (es, Reina-Valera) | `097d8212-ce03-4198-804d-4437763ceb31` | `648a6e3d6929` |

Shared object: 108,039,680 bytes [OR]. Root cause in code: `minioAudioKey()` folds accents, so both titles map to one key; the upload overwrites (F24) [SC].

**Listening [OR]:** the sample at byte 0 (240,000 B, sha256 prefix `dc857d835ff959c2`) contains a **Spanish LibriVox introduction**.

**Conclusion:** the **English** Genesis record references an object whose opening is a Spanish LibriVox recording. **The language mismatch is confirmed** for English Genesis [OR]. That the whole object is the Spanish Génesis narration, and that it is synchronised correctly with the Spanish map, is **not yet qualified** [UV]. One opening sample is E4 evidence for language at one point, not full identity (`../b1/08` §3).

### 3.1 English source, independently checked [AR, public sources, 2026-12-04]

Catalogue: `librivoxAudioUrl: 'https://librivox.org/bible-kjv-01-03-genesis-exodus-and-leviticus/'` (`catalogue.ts:948`) [SC]. The public LibriVox page states:

- **"Bible (KJV) 01-03: Genesis, Exodus and Leviticus"**, solo recording by Darren L. Slider, English, catalog date 2009-08-21.
- 24 sections, running time 9:45:08.
- Archive.org item `bible_kjv_01_02_03_0908_librivox`.
- Sections 01–10 are Genesis ("Genesis 1-6" … "Genesis 46-50"), published durations summing to **14,599 s**. Sections 11–18 are Exodus and 19–24 Leviticus.

Repository transcripts [SC]: `transcriptions/Genesis/01…10_genesis.vtt` are English KJV (first cue "CHAPTERS 1-6 from the Holy Bible, King James Version"). Their last-cue ends are 1,531.8 / 1,422.3 / 1,323.8 / 1,329.6 / 1,705.5 / 1,441.5 / 1,370.5 / 1,561.7 / 1,262.8 / 1,514.0 s. Each is 3.2–20.4 s shorter than the published section duration (1,551 / 1,436 / 1,341 / 1,350 / 1,725 / 1,446 / 1,376 / 1,575 / 1,266 / 1,533 s), in the same order [AR]. This is **E3-type supporting evidence** that those transcripts were made from sections 01–10 of that item (closing silence and credits after the last cue explain shorter ends [H]). It is not E4 (no sample of the English recording has been heard).

### 3.2 Recovery strategy (proposal; nothing authorized)

| Step | Action | Authorization |
|---|---|---|
| 1 | **Preserve** the shared object unchanged. It is the candidate Spanish Génesis asset; Génesis keeps pointing at it | none (no change) |
| 2 | Qualify the Spanish identity: E3 of the full object's chapter table vs `genesis.merged.vtt` announcement cues; E4 samples at chapter starts | G0-2b-type walk + samples: a new PO instruction |
| 3 | Recover the English source: the 10 Genesis `_64kb.mp3` files of `bible_kjv_01_02_03_0908_librivox` (**only sections 01–10**, never the whole item, to avoid repeating F25) | **network download** — a separate PO authorization (not authorized now) |
| 4 | Build the English asset per the Checkpoint C method (A1 preferred), under a **content-addressed, book-scoped key** (`audio/books/<bookId>/<sha-prefix>.mp3`, `../b1/05`). It never overwrites and cannot collide by title | G-prep |
| 5 | Qualify the existing English transcripts **before** any retranscription: E2 (per-file payload hash = asset chapter payload), E3 (already supportive, §3.1), E4 samples | C/G-prep |
| 6 | Re-time or validate the English map against the new asset (aligner per D); identity of the phrase list is unchanged (D-5) | D, then G |
| 7 | Activate as **K2** (different recording) only after R1/R2 and with the legacy rule (`../b1/05` §4.3) | G-K2 |
| 8 | Prevention for all ingestion: no title-derived keys; uniqueness check of asset payload per book (A-1') | C/E |

**Interim user impact:** English Genesis currently serves a Spanish recording [OR]. The interim handling is PO-B1-12 / PP-3, now with confirmed evidence.

## 4. Ephesians and Philippians bundled-source defect (G0-2a, G0-3)

| Book | id |
|---|---|
| Ephesians | `8c26de15-8ffd-49fe-90c6-2c2713d5e478` |
| Philippians | `d9bac0ed-849e-45ca-a099-eb22cbd1b8f6` |

### 4.1 Walk results [OR]

Two **separate storage objects** with **matching segmented audio payloads**. Each object:

| Property | Value |
|---|---:|
| Object size | 40,571,876 B |
| Audio frames | 194,124 |
| Audio frame bytes | 40,567,951 |
| Frame-derived duration | 5,070.994 s |
| Aggregate audio hash prefix | `fd4001ed85d8078f` |
| Segments | 6 |
| Format | MPEG-2 Layer III, 22,050 Hz, mono, 64 kb/s |

| Segment | Start byte [OR] | Duration s [OR] |
|---|---:|---:|
| 1 | 0 | 863.086 |
| 2 | 6,905,340 | 602.410 |
| 3 | 11,725,273 | 702.093 |
| 4 | 17,342,672 | 776.333 |
| 5 | 23,553,991 | 1,100.225 |
| 6 | 32,356,446 | 1,026.847 |

Equal payload hashes are E2 evidence: the two objects carry **identical audio frames**, whatever their tags or full-file hashes.

### 4.2 Independent source verification [AR, public sources, 2026-12-04]

Catalogue: both books use `librivoxAudioUrl: 'https://librivox.org/4-epistles-king-james-version/'` (`catalogue.ts:1092, 1104`) [SC]. The public LibriVox page states:

- **"Bible (KJV) NT 09-12: Galatians, Ephesians, Philippians, Colossians"**, English, catalog date 2011-04-22, running time 1:24:29.
- Archive.org item `bible_4epistles_kjv_1104_librivox`.
- Archive.org metadata for that item's `_64kb.mp3` files (`https://archive.org/metadata/bible_4epistles_kjv_1104_librivox/files`, fetched 2026-12-04) gives the sizes in the table below.

| § | Published title | Reader | Published time | Seconds | `_64kb.mp3` size (archive.org) | Cumulative start | Production start [OR] | Frame duration [OR] − published |
|---|---|---|---:|---:|---:|---:|---:|---:|
| 01 | 1 - Galatians 1-3 | Sundiata | 00:14:23 | 863 | 6,905,340 | 0 | 0 | +0.086 |
| 02 | 2 - Galatians 4-6 | Michael Packard | 00:10:02 | 602 | 4,819,933 | 6,905,340 | 6,905,340 | +0.410 |
| 03 | 3 - Ephesians 1-3 | Sundiata | 00:11:42 | 702 | 5,617,399 | 11,725,273 | 11,725,273 | +0.093 |
| 04 | 4 - Ephesians 4-6 | Michael Packard | 00:12:56 | 776 | 6,211,319 | 17,342,672 | 17,342,672 | +0.333 |
| 05 | 5 - Philippians | Sundiata | 00:18:20 | 1,100 | 8,802,455 | 23,553,991 | 23,553,991 | +0.225 |
| 06 | 6 - Colossians | Michael Packard | 00:17:06 | 1,026 | 8,215,430 | 32,356,446 | 32,356,446 | +0.847 |
| | | | 1:24:29 | 5,069 | **40,571,876** | | | |

[AR] **Every production segment start equals the cumulative size of the published files, and their sum equals the production object size exactly (40,571,876 B).** Published times are rounded to whole seconds, which accounts for the differences in the last column.

Conclusion: each production object is the **byte concatenation of all six `_64kb.mp3` files of the 4-epistles item, in published order**. This independently confirms the composition the PA reported (Galatians 1–3, Galatians 4–6, Ephesians 1–3, Ephesians 4–6, Philippians, Colossians) from public catalogue and archive metadata, not from the PA statement alone. It also confirms the F25 root cause: `pickChapterMp3s()` takes every `_64kb.mp3` of the item [SC]. Comparing the per-file payload hashes of the archive.org files with the production segments (E2 to source) would need a network download, which is not authorized.

### 4.3 Listening evidence [OR], with normalized references

| Sample | Operator-reported words (verbatim, as given) | Normalized reference (KJV, for orientation only) |
|---|---|---|
| Segment 1, ≈ 60 s in (start byte 480,000) | "forgive himself for our sins that he might deliver us from this present evil world accordingly with the will of god" | **Galatians 1:4** — "Who gave himself for our sins, that he might deliver us from this present evil world, according to the will of God and our Father" |
| Segment 3, ≈ 60 s in (start byte 12,205,273) | "as he has chosen us and him before the foundation of the world that we should be holly and without blame" | **Ephesians 1:4** — "According as he hath chosen us in him before the foundation of the world, that we should be holy and without blame before him in love" |

The operator's wording is kept as heard, including the ASR-like spellings. The normalized text is reference text, not evidence. Offsets [AR]: 480,000 B ÷ 8,000 B/s = 60 s; 12,205,273 − 11,725,273 = 480,000 B → 60 s into segment 3. Both are consistent with §4.2: segment 1 is Galatians and segment 3 is Ephesians. **User impact:** the Ephesians and Philippians books both currently start with Galatians [OR + AR].

### 4.4 Recovery candidates (not production-ready)

| Book | Segments | Start byte (incl.) | End byte (excl.) | Bytes [AR] | Candidate duration | Published | Existing map max timestamp [OR] |
|---|---|---:|---:|---:|---:|---:|---:|
| Ephesians | 3 + 4 | 11,725,273 | 23,553,991 | 11,828,718 | 1,478.426 s | 1,478 s | 1,458.3 s |
| Philippians | 5 | 23,553,991 | 32,356,446 | 8,802,455 | 1,100.225 s | 1,100 s | 1,087.0 s |

Constraints:
- **A raw byte slice is not a qualified asset.** The slice for Ephesians is two concatenated files: it has its own inner ID3v2/Info at the segment-4 boundary, and its leading Info header describes segment 3 only. That is the F01 defect again. It must be packaged and qualified per Checkpoint C (A1 preferred), and pass Q-1…Q-14.
- **Existing maps are not assumed correct** because durations are similar (E6 only). The maps were timed against the per-book transcripts. Whether those transcripts came from exactly these source files must be verified (E2/E3/E4, `../b1/08` §3) before reuse.
- Both are **K2** activations (different timeline from the currently served object).

### 4.5 Exodus and other bundled items

Genesis-en and Exodus share the KJV item [SC]. Exodus's object was not walked (G0-2c not reported) [UV]. Its composition (sections 11–18 only, or the whole 24-section item) remains open.

## 5. Manual sample evidence (G0-3) [OR]

| Sample | Start byte | Length | SHA-256 prefix |
|---|---:|---:|---|
| Genesis opening | 0 | 240,000 | `dc857d835ff959c2` |
| Ephesians segment 1 opening | 0 | 240,000 | `c771a61e1c069c24` |
| Ephesians segment 3 opening | 11,725,273 | 240,000 | `d3b67872712d80fe` |
| Ephesians segment 1 content | 480,000 | 240,000 | `100c12de7cfab04c` |
| Ephesians segment 3 content | 12,205,273 | 240,000 | `febb8e5311f93a32` |

All five: sizes verified; permissions 600; server-side checksum prefixes matched; extraction commands returned rc=0; SSH host identity verified against the existing trusted production session; temporary samples **deleted** (PO-confirmed). Total extracted: **1,200,000 bytes**. The samples are **not** in the repository and were not requested.

## 6. Missing streaming assets (G0-1) [OR]

| Book | id | `audioStreamKey` | `audioFileKey` | Sync map |
|---|---|---|---|---|
| María | `7abe6c3e-5634-4309-832e-2da3e33e0df8` | NULL | present | present |
| Meditaciones | `1b46af26-082f-4842-a520-58ea59eb3347` | NULL | present | present |
| Rimas | `de05a960-cb44-4613-add4-ed91bd005c13` | NULL | present | present |

All three are Spanish catalogue entries with LibriVox sources (`catalogue.ts:380, 402, 391`) [SC]. They are classified as **missing streaming packaging** (R-G "ingested but not stream-migrated"), **not** as missing original audio. Two things remain [UV]: whether the referenced `audioFileKey` objects exist and are readable, and whether they are complete and recoverable. A reference is not an object. Their sync maps were not timed against a stream asset that exists, so they too need qualification once an asset is built.

## 7. User data preservation (G0-5)

| Quantity | Value | Label |
|---|---|---|
| Reading-progress records | **40** across **25 books** (PA recount) | [PD] |
| Previously reported figure | 41 | [OR], as cited by the PA |
| Out-of-range references (progress, indexed fragments, club anchors, club sessions) | 0 under the executed predicates | [OR] |

**Reconciliation status: not verifiable by the agent.** The raw G0-5 CSV was not provided, so the agent cannot check 40 vs 41 against the per-book rows. The PA recount (40 / 25) is recorded as the working figure. Explanations to check against the raw rows are [H]: a per-book total summed twice, a header line counted, or a book filtered by `isPublished` in one count and not the other. **Request:** the sanitized `g0-5.csv` (counts only) so the arithmetic can be verified and recorded [AR].

Scope of the result: the query covered `reading_progress`, indexed `fragments`, `club_discussions` and `club_sessions` for published books with maps, under the predicates `index ≥ phrase records or < 0` (sessions: `end > phrase records`). It does **not** cover:
- offline positions on devices;
- positions held by incompatible or old clients;
- unpublished books;
- references without phrase indices;
- future audio positions.

It is **not** proof that no other references exist. Preservation obligations are unchanged: phrase identities, highlights/fragments, reading progress, audio progress, club anchors and sessions, shares and any research references (none exist today [SC, `../b/07` §2]) are kept (D-5).

## 8. Final production resource snapshot [OR]

| Container | Final | Limit |
|---|---:|---:|
| API | 90.28 MiB | 512 MiB |
| Storage | 160.7 MiB | 256 MiB |
| Database | 42.34 MiB | 512 MiB |

All final values were below the established thresholds. **Continuous peak container memory was not recorded**, so the absence of a threshold violation during the checks **is not independently established**. The AWS SDK Node.js 20 support warning stays a **separate maintenance item (M-1)**, outside this mission.

## 9. Updated status of earlier findings

| Item | Before G0 | After G0 |
|---|---|---|
| BL-1 which Genesis record is wrong | inferred | **English record carries Spanish audio: confirmed** [OR]; full Spanish identity [UV] |
| BL-2 Eph/Phil identical audio frames | unknown | **confirmed** (payload hash) [OR]; composition independently verified [AR] |
| BL-4 storage | unknown | measured (§2); gate recalculated |
| F24 | code defect + inference | confirmed in data (shared object, Spanish opening) |
| F25 | code defect + inference | confirmed for Ephesians/Philippians (whole 6-file item); Exodus [UV] |
| F34 (3 null keys) | open | classified: streaming packaging missing; source availability [UV] |
| Diagnostic bounds | B.1 runbook | respected as reported (5 samples ≤ 12; 1.2 MB extracted); continuous memory not sampled (§8) |

## 10. Outstanding PA findings on B.1 (tracked, none closed)

| ID | Scope (per PA) | Status | Notes for the follow-up |
|---|---|---|---|
| **PA-B1-01** Position persistence | independent ordering of reading vs audio; delayed **valid** writes; superseded candidates; candidate revision checks; ownership transitions; offline replay | **OPEN** | The B.1 model keeps one session/sequence per record for both kinds. The PA asks for independent reading/audio ordering, revision checks on candidates, and treatment of delayed writes that are still valid (e.g. after a takeover). Conflict-resolution UX (PD-1…PD-6) stays with the PO and is not settled here |
| **PA-B1-02** Compatibility and rollback | enforceable legacy-client compatibility; unavailable sync; versioned asset delivery; rollback; reference-safe retirement | **OPEN** | B.1's L3 mitigation relied on a new `sync: unavailable` signal. The PA notes that **old clients do not understand new fields**, so enforcement must work through what legacy clients already consume (e.g. the unversioned map and URL responses the server chooses), not through new fields |
| **PA-B1-03** Diagnostic bounds and recovery classification | reconcile G0 results; keep harness limits and unverified source availability visible | **IN PROGRESS** with this document | G0-2b/2c not executed, continuous memory not sampled, source objects for María/Meditaciones/Rimas unverified, Exodus open, G0-5 arithmetic pending the raw CSV |

## 11. Recovery classification after G0 (proposal)

| Class | Books | Basis |
|---|---|---|
| R-C shared key, wrong language | Genesis (en) | §3 [OR] |
| R-C preserve + qualify | Génesis (es) | §3 [UV identity] |
| R-D bundled item, split from the existing object (no network) | Ephesians (segments 3–4), Philippians (segment 5) | §4 [OR + AR] |
| R-D suspected | Exodus | §4.5 [UV] |
| R-G stream packaging missing | María, Meditaciones, Rimas | §6 [OR]; source objects [UV] |
| R-A / R-B | remaining audio books, per B | unchanged |
| R-E / R-F | Acts / The Call of the Wild | unchanged |

## 12. Pending

The Checkpoint C and Checkpoint D execution specifications (brief §11 onward) are not in this document. The brief received by the agent ends partway through §11, at the first bullet ("Existing production audio as immutable input."). The C/D specifications will be prepared once the remainder of the brief is available.
