# NEM-027 — Checkpoint C execution specification: local audio qualification

> **C/D-1 (2026-12-04): local portions AUTHORIZED and executed under Mission C/D-1** (results: [`../cd1/README.md`](../cd1/README.md)). This specification was corrected for PA-CD-01, -02, -03 and -06 before execution (§6.0). Production fixtures P1/P2 remain **NOT AUTHORIZED** (transfer budget: 0 bytes).
>
> Original status: **PREPARED, NOT EXECUTED.** Checkpoint C runs only on an explicit PO instruction naming it (PO-B1-07). **Production transfers** of fixture objects need a **separate** PO authorization per tier (§3.3). Nothing here modifies production data or storage, re-encodes for production, retranscribes, or changes application code.

Builds on [`../b1/07-media-packaging-qualification-protocol.md`](../b1/07-media-packaging-qualification-protocol.md) (Q-1…Q-14, decision rule) and [`../b1/05`](../b1/05-asset-map-activation-compatibility.md) §4.3 (K0–K3). Uses G0 evidence ([`../g0/README.md`](../g0/README.md)). Labels as in `../b1/02` §0.

## 1. Objective and exit

Select, by evidence, the **simplest maintainable packaging method** that passes every mandatory criterion, and classify each candidate asset **K0–K3**. Exit deliverables (§9) go to PA review. C does **not** produce production-ready assets, and nothing it produces is uploaded.

## 2. Immutable inputs

| Rule | Implementation |
|---|---|
| Production-derived objects are **read-only inputs** | stored under `$C_ROOT/inputs/` with mode 0444, and the directory 0555 after verification |
| Identity pinned at intake | `sha256` and size recorded in `inputs.manifest.json` and checked against the operator's server-side sha256 before any use. **STOP** on mismatch |
| Re-verified before every stage | each stage starts with `sha256sum -c inputs.sha256`. **STOP** on any difference |
| Outputs never overwrite inputs | outputs under `$C_ROOT/candidates/<alt>/<fixture>/`; tools refuse an output path equal to or inside `inputs/` |
| No audio in the repository | evidence = manifests, hashes, JSON/CSV results, logs. `$C_ROOT` is outside the repository (e.g. `/home/<user>/nem027-c/`) |

## 3. Fixtures

### 3.1 Local fixtures (no production transfer)

| ID | Fixture | Source | Size | Justification |
|---|---|---|---:|---|
| L-1 | Filipenses (local dev object) | local MinIO, read-only `mc cat`; sha256 `c0ddf028…` [AR] | 7,955,456 B | reproduced F01; A1 baseline exists (Checkpoint A); 4 chapters, walker boundaries within 0.1 s of decoded [AR] |
| L-2 | Synthetic identity fixtures A–I | `../harness/b1/qualification/identity/make-fixtures.sh` | < 1 MB | tags vs payload, ID3v1, junk, large ID3v2, truncated tail, mixed sample rates |
| L-3 | **New** synthetic negatives | to be written in C | < 5 MB | `main_data_begin > 0` after a removed block (Q-6 negative); CRC-protected frames; MPEG-1 44.1 kHz stereo; free-format frame (must reject); 24 kHz chapter (P-1 reported 192-byte frames [PD]) |
| L-4 | **Synthetic large object** | byte concatenation of L-1 chapter files repeated to ≈ 640 MB, built locally | ≈ 640 MB | Q-13 resource ceiling at the size of the largest production object (636.9 MB [PD]) **without transferring it** |

### 3.2 Production fixtures (transfer required)

| ID | Book / object | Bytes | Tier | Justification |
|---|---|---:|---|---|
| P1-a | **Ephesians object** (`8c26de15-…`); Philippians' object carries identical audio frames [OR], so one copy covers both | 40,571,876 [OR] | **1 (required)** | Book isolation from a bundled source: the segment table equals the 6 archive.org files byte-exactly [AR]. Ephesians needs a 2-file join (segments 3+4); Philippians is one file (segment 5). Q-6 at real boundaries |
| P1-b | **Marianela** | 173,724,702 [PD] | **1 (required)** | Long real single-book object; pilot book for G; local map and transcript exist for D; current map fails M-7 locally [AR] |
| P1-c | **James** | [UV] (≈ 7.7 MB at 64 kb/s for ≈ 968 s [H]) | **1 (required)** | The only `consistent` P-1 record [OR]: a negative control (a correct object must come out timeline-identical) |
| P2-a | Genesis/Génesis shared object | 108,039,680 [OR] | 2 (only if needed) | Spanish preservation packaging; the remaining segments' structure (E3) for Génesis |
| P2-b | Don Quijote — Vol. II | 636,932,545 [PD] | 2 (only if L-4 is judged insufficient) | real largest object |
| P2-c | One 24 kHz object (identified from the operator's P-1 output) | [UV] | 2 (only if L-3 24 kHz is judged insufficient) | real second sample rate |

**Transfer budget:** Tier 1 ≈ **222 MB** (40.6 + 173.7 + ≈ 7.7). Tiers 1 + 2 ≤ ≈ **970 MB** + the 24 kHz object. At 50 Mbit/s, Tier 1 takes ≈ 36 s per direction [AR]. Downloads only, no uploads.

### 3.3 Production transfer procedure (requirements; mechanism to be qualified before use)

The B.1 identity tool's `--emit` is capped at 524,288 B by design and **must not** be raised for this. A whole-object export mechanism is **not yet specified or qualified**. C-0 (§5) proposes it for PA qualification. Requirements:

| Requirement | Detail |
|---|---|
| Authorization | PO instruction naming the tier and the objects; one object per command; operator-executed (the agent has no production access) |
| Read-only | storage GET only; no listing of other keys; no keys or URLs printed or logged |
| Not in the API container for processing | export is a streaming copy only. No decoding or repackaging on the server |
| Integrity | server-side `sha256sum` before transfer; host-side after; both recorded; **STOP** on mismatch |
| Handling | host directory mode 0700, files 0444; never committed; never shared outside the processing host |
| Cleanup | deleted at C closure (§7). The PO confirms deletion of server-side temporary copies, as in G0 |
| Exit codes | single-line commands, `set -o pipefail`, `rc` echoed (`../b1/09` §2) |

## 4. Alternatives under test

| Alt | Method | Role in C | Command / scope |
|---|---|---|---|
| **A1** | FFmpeg lossless stream copy | **Initial control and preferred candidate**, run on every fixture | Single object: `ffmpeg -nostdin -hide_banner -i IN -map 0:a:0 -c:a copy -map_metadata -1 -id3v2_version 0 -write_xing 1 OUT`. Book isolation: concat demuxer (`-f concat -safe 0 -i list.txt -c:a copy …`) over **exact byte-range slices** of the selected segments. The exact flags and ffmpeg version (local 8.0.1) are frozen in the C manifest |
| **A2** | Custom frame-level repackager (experimental) | **Comparison only**, harness code, never production | Built **only if** A1 fails a mandatory criterion on any fixture/engine, **or** if the PA requires an unconditional comparison. Scope: L-1, P1-a, P1-b. Same Q-criteria |
| **A3** | Re-encoding | **Exceptional fallback**; not run in C unless both A1 and A2 fail a mandatory criterion | requires written justification and a PO decision before any run |

### 4.1 Source selection and book isolation

| Book | Selection [evidence] | Candidate construction |
|---|---|---|
| Ephesians | segments 3 + 4 of P1-a: bytes [11,725,273, 23,553,991) = archive.org files `4epistles_3_kjv_64kb.mp3` + `4epistles_4_kjv_64kb.mp3` by size [AR] | slice each segment exactly at the walker boundaries → join with A1 concat → one header for the book. **A raw combined slice is not accepted** (it would carry segment 3's Info header: F01 again) |
| Philippians | segment 5: [23,553,991, 32,356,446) = `4epistles_5_kjv_64kb.mp3` by size [AR] | single-file slice. Its own leading Info header is expected to describe it fully [H]; verify with the P-1 parser, then A1 anyway for uniformity |
| Marianela, James, Filipenses | whole object (single book) | A1 on the whole object |
| Genesis (P2-a, if transferred) | whole object = Spanish Génesis candidate; English Genesis is **not** built in C (needs the network source, separate authorization) | A1 |

Isolation checks for each candidate:
- (a) segment count equals the selected source files;
- (b) the first audio frame of each kept segment has `main_data_begin = 0`, or its reservoir lies inside kept frames (Q-6);
- (c) the candidate's per-segment payload hashes equal the source segments' payload hashes (Q-2);
- (d) no frame from an unselected segment is present.

## 5. Stages

| Stage | Content | Inputs | Output | Writes |
|---|---|---|---|---|
| **C-0** | Preparation: freeze ffmpeg/browser versions; write the L-3 fixtures; propose the whole-object export procedure (§3.3) for PA qualification; dry-run the stages on L-1/L-2 | local | `c-manifest.json`, export-procedure proposal | local only |
| **C-1** | Intake of authorized production fixtures: verify hashes; set immutable modes | P1 (P2 if authorized) | `inputs.manifest.json` | local only |
| **C-2** | Walk every input (identity walker, local mode): chapter table, params, `main_data_begin`, inner blocks, payload hashes | inputs | `walk/<fixture>.json` | local |
| **C-3** | A1 candidates per §4/§4.1 | inputs | `candidates/A1/…` | local |
| **C-4** | (conditional) A2 prototype and candidates | inputs | `candidates/A2/…` | local |
| **C-5** | Offline criteria: Q-1, Q-2, Q-3, Q-5, Q-6, Q-7, Q-8, Q-9 (ffmpeg + walker) | candidates | `results/offline.csv` | local |
| **C-6** | Engine criteria: serve inputs and candidates from a **local** MinIO (Docker, internal network); Q-4, Q-10, Q-11, Q-12 on Chromium, Firefox, WebKit-GTK, **one engine at a time** | candidates | `results/engines.csv` | local |
| **C-7** | Narration identity (§6.4): E3 of each candidate's segment table vs the committed per-book transcripts; **E4 human listening on local copies** at ≥ 3 points per book | candidates, `transcriptions/` | `results/identity.csv`, listening forms | local |
| **C-8** | Resources (Q-13) on L-4 (+ P2-b if authorized); determinism and failure injection (Q-14) | L-4, L-3 | `results/resources.csv` | local |
| **C-9** | Classification K0–K3 per candidate; selection per the decision rule; report | all | C report | repo (docs, evidence only) |

## 6. Criteria details for this checkpoint

### 6.0 Corrections frozen before C/D-1 execution (PA-CD-01, -02, -03, -06)

| Finding | Correction (binding for C/D-1) |
|---|---|
| PA-CD-01 | Samples per frame come from the actual MPEG version and layer: Layer III **1152** (MPEG-1) / **576** (MPEG-2, MPEG-2.5). Seven quantities are recorded **separately** and compared only where their semantics agree: physical MPEG frames (incl. Info/Xing frames), audio-payload frames, Xing-declared frames and bytes, header-declared duration, decoded sample count per decoder, encoder delay, end padding. §6.1 replaces the earlier "all within 1 frame" rule |
| PA-CD-02 | The Xing TOC is approximate by design. No rule requires a TOC entry to land within one frame of its proportional byte position. Validated: header structure, declared counts per their semantics, TOC bounds and monotonicity, decoder interpretation (engine duration), **actual seek landing accuracy and decoded-content identity at the destination**. The last two remain mandatory (Q-10) |
| PA-CD-03 | Narration identity uses the three-state gate VERIFIED / UNVERIFIED / CONTRADICTED (`../d/README.md` §3). Duration and text containment are supporting only. Local real assets without recording-specific evidence are **UNVERIFIED**: usable for structural experiments, never labelled semantically qualified |
| PA-CD-06 | Every heavy step (decode, remux, large fixture generation, browser engine, benchmark) runs through `../harness/cd/run-heavy.sh`: exclusive lock, host gate, measured CPU/elapsed/peak RSS/disk delta. One browser engine at a time |

Result states: **PASS · FAIL · NOT RUN · NOT APPLICABLE · BLOCKED**. Unexecuted tests are never PASS. An expected rejection of a deliberately invalid fixture is a PASS of the rejection test, not an A1 failure. If A1 fails a mandatory criterion on a valid fixture: preserve the evidence and **STOP for PA review** before any A2 work (C/D-1 §4).

### 6.1 Duration and seek metadata (Q-1) — corrected (PA-CD-01, PA-CD-02)

| Quantity | Definition | Expected relation (mandatory) |
|---|---|---|
| `Nphys` | physical MPEG frames, including the leading Xing/Info frame and inner Info frames | informational |
| `Naudio` | audio-payload frames (Info/Xing frames excluded) | candidate `Naudio` = source `Naudio` (A1 is a stream copy) |
| `Xframes`, `Xbytes` | Xing/Info declared counts | `Xframes` = candidate `Naudio` ± 1 (encoders differ on whether the Info frame is counted); `Xbytes` = candidate file bytes − leading ID3v2, ± one frame length |
| `Dhdr` | header-declared duration = `Xframes × spf / sr` | `|Dhdr − Naudio × spf / sr| ≤ 1 frame` |
| `Sdec` | decoded samples, per decoder | ffmpeg: `Sdec = Naudio × spf − delay − padding` when gapless trimming applies, else `Naudio × spf` (± 1 frame); recorded per decoder, **not** forced equal across decoders |
| `delay`, `padding` | LAME tag encoder delay / end padding | Q-5 |
| TOC | Xing TOC (100 entries) | present; bytes 0–255 non-decreasing; first entry 0. **No per-entry position rule** (PA-CD-02) |

The P-1 parser must classify the candidate as `consistent`. Seek landing accuracy and decoded content at the destination are mandatory under Q-10.

### 6.2 Decoder behaviour and segment boundaries (Q-4, Q-9, Q-11)

- Per engine: decoded duration, seek landings at each segment start + 0.5 s, and continuous play across every boundary at 1× and 2×.
- Boundary offset vs the walker's cumulative frame time is reported in samples per boundary.
- Accuracy `A` per engine feeds `L_min` (`../b1/06` §2).

### 6.3 Encoder delay and padding (Q-5)

- LAME tag delay/padding of the first selected segment vs the candidate's leading tag.
- Decode the first and last 2 s with gapless handling on and off.
- Inner segments' delay/padding stay in-stream (not trimmed by decoders mid-stream). They are recorded per boundary, not "corrected".

### 6.4 Audio payload and narration identity

- **Payload (Q-2):** per-segment and total payload hashes of the candidate equal those of the selected source segments.
- **Narration (C-7), three-state gate (PA-CD-03):**
  - E3: candidate segment durations vs committed transcripts. Repository evidence [SC] already shows `Ephesians/01_ephesians.vtt` (first cue "CHAPTERS ONE THROUGH THREE OF EPHESIANS") ends 5.2 s before segment 3; `02_ephesians.vtt` ends 10.0 s before segment 4; `Philippians/01_philippians.vtt` ends 4.7 s before segment 5.
  - E4: human listening on the local copy at the start, middle and end of each candidate, compared with the transcript words at the same asset time.
  - **No ASR** (not approved).
  - Gate result is VERIFIED only with positive recording-specific evidence (provenance with hashes, or offset-locked spoken-content evidence sufficient for the scope). Duration similarity and transcript endings are supporting only. Sparse listening never proves complete timestamp accuracy.

### 6.5 Timeline preservation and K classification

| Class | Rule in C |
|---|---|
| K0 timeline-preserving | Q-2 equal **and** Q-4 within the per-boundary tolerance on **all** in-scope engines. Until Safari/native (F) are measured: **K0-provisional** |
| K1 map re-timing only | not produced by C (D's output on an unchanged asset) |
| K2 different timeline | any book-isolation candidate (Ephesians, Philippians), any candidate failing Q-4, any re-sourced asset |
| K3 identity change | not produced by C |

### 6.6 Acceptance

Q-1…Q-14 as defined in `../b1/07` §3, mandatory unless marked informational. Plus isolation checks (a)–(d) in §4.1, and E3 + E4 agreement for each book candidate. **A candidate passes only if every mandatory criterion passes on every in-scope engine.**

## 7. Resource, transfer and cleanup bounds

| Resource | Bound | Basis |
|---|---|---|
| Host | dev VM: 6 vCPU, 7.2 GiB RAM, 36.0 GB free (2026-12-04) [AR] | memory note: one heavy job at a time |
| RAM | ffmpeg ≈ 60 MB [AR]; walker ≤ 80 MiB [AR]; **one browser engine at a time** (≈ 1–1.5 GB [H]); local MinIO ≤ 256 MiB container limit | |
| Disk | inputs ≤ 0.23 GB (Tier 1) / ≤ 1.0 GB (Tier 2) + L-4 0.64 GB + candidates ≤ 2 × inputs → **≤ 6 GB** working set; host gate `2W + 2 GiB` (`../b1/03` §3.2) checked before C-3 | |
| CPU | ≈ minutes per fixture (decode 0.67 ms per audio second [AR]); Q-13 records actual values | |
| Transfer | Tier 1 ≈ 222 MB, downloads only; Tier 2 only if authorized | §3.2 |
| Duration | wall-clock cap per stage 2 h; total C ≤ 3 working days of agent time [H] | |
| Cleanup | at closure: delete `inputs/`, `candidates/`, L-4; record `sha256` + deletion confirmation in the evidence; PO confirms server-side temporary copies are deleted | |

## 8. STOP conditions (report and wait; do not work around)

1. Any input hash mismatch, at intake or before any stage.
2. Any attempt to write inside `inputs/`, or any tool writing outside `$C_ROOT` except evidence.
3. Q-6 violation (bit-reservoir dependency across a removed block) on a real fixture.
4. Non-deterministic output (Q-14) or a crash/OOM on L-4.
5. A1 fails a mandatory criterion → STOP before C-4 and report, unless the PA has already required the A2 comparison.
6. Both A1 and A2 fail → STOP. A3 needs a written justification and a PO decision.
7. E3 or E4 contradicts the expected composition (e.g. segment 3 is not Ephesians), or narration language ≠ book language.
8. Host free disk below the gate, or memory pressure (an oomd warning).
9. Any need for production access, network audio sources, ASR, or uploads.
10. Completion of C-9 → STOP for PA review.

## 9. Deliverables of C (for PA review)

- Selected method with the decision-rule evidence.
- Per-fixture × per-engine result tables for Q-1…Q-14.
- K classification per candidate (K0-provisional / K2).
- Engine accuracy `A`.
- Measured resources replacing the `../b1/03` extrapolations.
- Isolation and identity results for Ephesians/Philippians (and Génesis if P2-a).
- Export-procedure qualification record.
- Cleanup confirmation.
- Harness code (A2 only if triggered) with tests.

## 10. Required authorizations

| Item | Authorization |
|---|---|
| Run C (local stages C-0, C-2…C-9 on local fixtures) | PO instruction naming Checkpoint C (PO-B1-07) |
| Whole-object export procedure | PA qualification (C-0 output) |
| Tier 1 transfer (P1-a, P1-b, P1-c) | PO instruction naming the objects |
| Tier 2 transfer (each of P2-a, P2-b, P2-c) | separate PO instruction, on PA recommendation after Tier 1 |
| A2 prototype | PA requirement or STOP-5 outcome |
| A3 | written justification + PO decision |

## 11. Parallelism

C runs in parallel with D (`../d/README.md`). D does not need C's outputs for its local stages. D's validation of maps against **candidate** assets (D-6) consumes C's chapter tables and candidates.
