# NEM-027 Checkpoint B.1 — 2. Corrected production evidence report (PA-B07)

**Supersedes** [`../b/01-production-diagnostic-report.md`](../b/01-production-diagnostic-report.md) §1, §3, §5 and the P-1 confirmation text in §1. That file stays unchanged as the historical record of what Checkpoint B claimed.

## 0. Evidence labels (used in every B.1 document)

| Label | Meaning |
|---|---|
| **[OR]** Operator-reported | Production result reported by the PO/PA operator. The agent has not received or processed the raw output files. The agent has **no production access** in any checkpoint |
| **[PD]** PA-derived | Value computed by the PA from operator outputs and given in the B.1 brief (§3, §9) |
| **[AR]** Agent-reproduced | Measured or computed by the agent on local, non-production data or synthetic fixtures, **or** arithmetic done by the agent on labelled inputs (the row states the formula and the inputs keep their own labels). Evidence file cited |
| **[SC]** Source-code verified | Read in source at `8f2f294` (path:line or symbol cited) |
| **[H]** Hypothesis | Interpretation; names the verification that would settle it |
| **[UV]** Unverified | Not measured by anyone so far |

Checkpoint B labels map as follows: [OP] → [OR]; [R] → [AR]; [C] → [SC]; [I] → [H]; [U] → [UV]; [D] → [AR] (agent arithmetic). No Checkpoint B number changes class by this relabelling, except those corrected below.

## 1. What was executed in production, and with which procedure

| Check | Procedure actually executed | Qualified specification | Status in B.1 |
|---|---|---|---|
| **P-3** baseline | A.1 runbook §3 commands [OR] | `a1/production-runbook.md` §3 | Unchanged from B. Results consistent with success; several rows were pipelines without failure propagation (PA-A1-03). Not re-run |
| **P-4** storage contract | **A simplified read-only SQL query classifying published books by `audioStreamKey` shape** [OR, PA-B07] | `harness/prod-readonly-storage-key-shape.sql` (not executed) | **Corrected.** Checkpoint B recorded the tool identity as unknown. The executed procedure was the simplified query; the **full qualified storage-key diagnostic was not executed**. Results (84 published / 81 object keys / 3 null / 0 URLs) are the simplified query's counts [OR]. The qualified SQL also classifies `audioFileKey`, URL host class, extension class and `has_sync_map`; **those breakdowns are unavailable** |
| **P-2** sync integrity | **A simplified structural audit in PostgreSQL `numeric`** [OR] | `harness/prod-readonly-syncmap-stats.sql` (42 columns, not executed) | **Corrected.** §3 lists exactly what the simplified audit measured, per PA-B07 |
| **P-1** audio packaging | A.1 tool, sha256 `56328eab…f660` (the A.1-qualified version, **not** the PA-A1-02-corrected version) over all 81 eligible records, batches 20/20/20/20/1 after a pilot [OR] | A.1 runbook §5 | **Corrected** confirmation wording, §4 |
| **P-5** native devices | Not executed [OR] | A.1 runbook §6 | Open |

## 2. P-3 and P-4 results [OR]

| Item | Result | Consequence |
|---|---|---|
| Production checkout | `8f2f294` [OR] | Same as the reviewed baseline. Image→commit provenance remains evidence-only (no SHA labels) [SC: Dockerfiles set none] |
| Containers | 12 running [OR] | — |
| Published books | 84 [OR] | — |
| `audioStreamKey` = internal object key | 81 [OR] | Every audio book is presigned from MinIO. F02 (mobile passes the raw key to the player, `ReaderScreen.tsx:125`) [SC] would affect all 81 on any installed build running `main`'s code. Device behaviour [UV] (P-5) |
| `audioStreamKey` NULL | 3 [OR] | Titles not reported → G0-1 (B.1) |
| Direct HTTP stream URLs | 0 [OR] | The `startsWith('http')` branch in `books.controller.ts:104-113` [SC] has no production data |
| `audioFileKey` shapes, `has_sync_map` split | **unavailable** | Not part of the simplified query. Not needed for any B.1 decision except G0-1, which reads them for the 3 null-key books only |

## 3. P-2 — simplified audit: available vs unavailable measurements

### 3.1 Measured by the simplified audit [OR, PA-B07]

| Measurement | Production result |
|---|---|
| Maps; phrase records; largest map | 84 maps; 248,602 records; largest 11,772 [OR] |
| Positive-duration timed phrases (per map) | measured [OR] (per-map values held by the operator) |
| Timestamp regressions | **82 of 84 maps** have ≥ 1 [OR] |
| **Adjacent** timed-interval overlaps (consecutive timed phrases in array order) | measured [OR]; e.g. James 55 [OR] |
| Maximum timed end per map | measured [OR] |
| Missing indices · duplicate indices · position mismatches | 0 · 0 · 0 [OR] |
| Missing or non-numeric timestamps | 0 [OR] |
| Negative or reversed intervals | 0 [OR] |

### 3.2 The two maps without timestamp regressions [OR, PA-B07]

| Map | Phrase records | Timed phrases | Regressions | Adjacent overlaps | Classification |
|---|---:|---:|---:|---:|---|
| **Acts** | 3 | 2 | 0 | 0 | **Not a healthy synchronized audiobook.** Text is a 3-record stub (F26); the transcript covers ≈ 29 % of the object (F27); "no regressions" is trivially true with 2 timed phrases |
| **The Call of the Wild** | 1,478 | 0 | 0 | 0 | **Not synchronized at all.** No timed phrase exists, so no regression or overlap can exist (F29) |

Correction of Checkpoint B §3: B said the two clean maps were "not identified [U]" and inferred that they had < 2 timed phrases. They are now identified [OR]. The inference held, and its conclusion stands with evidence: **every map with ≥ 3 timed phrases has at least one timestamp regression** [AR: 84 − 2 = 82 maps with regressions, and both exceptions have ≤ 2 timed phrases].

### 3.3 Not measured (unavailable)

| Qualified metric | Status | Note |
|---|---|---|
| `overlaps` (all pairs, start-sorted), `overlaps_non_regressive` | **unavailable** | The simplified "adjacent overlap" count compares consecutive elements **in array order**. It differs from the qualified metric and from the B.1 effective-interval analysis (`06` §3), which works on start-sorted intervals. The two must not be compared or substituted |
| `gaps_over_10s`, `max_gap_s` | unavailable | — |
| Unmatched phrases (`zero_duration_text`), `exception_flagged`, `unsupported_type` | unavailable | — |
| `first_timed_start_s`, `last_element_timed` | unavailable | — |
| Obscured / sub-resolution phrases (new B.1 metric, `06` §3) | unavailable everywhere in production | Measured only on local dev maps [AR] |

Whether any of these are needed before Checkpoint D is decided in the G0 runbook (G0-6 is **conditional**, `09` §8).

## 4. P-1 — corrected statement

Results [OR]: 81 inspected; 80 `suspect_packaging_anomaly`; 1 `consistent` (James); 0 failed, skipped or indeterminate; ≈ 5.09 MiB read; tool peak RSS 67 MiB.

**First-frame characteristics across the audit, reviewed by the PA** [PD from OR outputs]: initial bitrate 64 kb/s; MPEG Layer III; successor frame confirmed; Info metadata headers; initial frame sizes ≈ 192–209 bytes.

[AR: arithmetic] An MPEG-2 Layer III frame is `72 × bitrate / sampleRate` bytes (+1 when padded): 64 kb/s at 22.05 kHz → 208–209 B; at 24 kHz → 192 B. So the reported sizes indicate MPEG-2 Layer III at 22.05 kHz and 24 kHz, both 64 kb/s.

**Conclusion (analytical, not a re-measurement).** The PA-A1-02 defect needs a first frame shorter than the furthest Xing/Info field read (≤ frame + 29 bytes for MPEG-2 mono with CRC), i.e. ≤ 8 kb/s frames. Frames of 192–209 B are far larger, so the short-frame boundary defect is **unlikely to invalidate** the reported byte-count anomalies [PD]. This is **not** equivalent to an independent raw-byte inspection or to running the corrected parser in production. **No repeat of the 81 inspections is proposed** (PA-B07).

Correction of Checkpoint B §1: B asked the operator to confirm "no row with kbps ≤ 8" from their files. The PA's review of the frame characteristics supplies that analysis [PD]; the open request is withdrawn.

## 5. Production object sizes now available [PD]

| Quantity | Value [PD] | Agent arithmetic [AR] |
|---|---:|---|
| Audio-enabled book records / distinct book ids | 81 / 81 | — |
| Total referenced audio bytes | 13,122,583,099 | 13.12 GB = 12.22 GiB |
| Total after deduplicating observed **key fingerprints** | 13,014,543,419 | 13.01 GB = 12.12 GiB. Difference = **108,039,680 B, exactly the size of the Genesis/Génesis shared object** reported in B [OR]. This is consistent with that pair being the only key-fingerprint duplicate [H; the per-fingerprint grouping is G0-2 step 1]. Ephesians and Philippians (distinct keys, identical metadata [OR]) are counted twice. **This is not a verified unique-content total** (PA-B01) |
| Largest object: Don Quijote — Vol. II | 636,932,545 | 607.4 MiB; ≈ 79,617 s ≈ 22.1 h at 64 kb/s |
| Crimen y Castigo | 612,097,686 | ≈ 76,512 s at 64 kb/s vs map max end 76,418.1 s [OR] (0.12 % apart) |
| Marianela | 173,724,702 | ≈ 21,716 s vs committed transcript end 21,684.7 s [AR] (0.14 % apart) |

The last two rows support the `seconds ≈ bytes / 8,000` estimator for these 64 kb/s objects [AR]. The estimator is used only for sizing; duration as identity evidence is ruled out in `08`.

## 6. Production resource evidence — corrected

| Container | Before | After | Limit | Source |
|---|---:|---:|---:|---|
| API | 91.94 MiB | 93.12 MiB | 512 MiB | [OR] |
| Storage | 162.10 MiB | 163.50 MiB | 256 MiB | [OR] |
| Database | 45.43 MiB | 45.70 MiB | 512 MiB | [OR] |
| P-1 tool process peak RSS | 67 MiB | — | heap cap 96 MiB | [OR] |

**Correction of Checkpoint B §5 and `diagnostic-followups.md` §4.** Checkpoint B wrote "worst observed ≈ 160 MiB (31 %)". That figure is an **arithmetic upper-bound scenario** (baseline container memory + process peak RSS), **not a directly observed peak**. **Transient in-container memory and CPU during the production batches were not measured** [UV]. Only the before/after samples above were observed [OR]. The in-run sampler gate for any future in-container diagnostic (`diagnostic-followups.md` §4) stays mandatory and is built into the G0 runbook (`09` §2).

## 7. What production evidence does and does not establish (revised)

| Established | Not established |
|---|---|
| Leading header covers < 95 % of the object for 80 / 81 records [OR] | Runtime seek failure in any production client [UV] (reproduced locally only, A §6.2 [AR]) |
| All 81 audio books are internal keys served by presign [OR] | Installed mobile behaviour [UV] (P-5) |
| Every map with ≥ 3 timed phrases has ≥ 1 timestamp regression [OR → AR] | Full overlap, gap and unmatched metrics; obscured-phrase counts [UV] |
| Current positional indices are consistent [OR] | Historical identity stability; dependants per book [UV] → G0-5 |
| One shared key (Genesis/Génesis); one identical-metadata pair with distinct keys (Ephesians/Philippians) [OR] | Which Genesis record is wrong; whether Eph/Phil objects carry identical audio frames [UV] → G0-2, G0-3 |
| Library size 13.12 GB referenced, largest object 636.9 MB [PD] | Unique-content total; storage-volume free space; orphaned objects [UV] → G0-4 |
