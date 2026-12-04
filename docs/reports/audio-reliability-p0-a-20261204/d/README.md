# NEM-027 — Checkpoint D execution specification: independent synchronization qualification

> **PREPARED, NOT EXECUTED. NOT AUTHORIZED.** Checkpoint D runs only on an explicit PO instruction naming it (PO-B1-08). D is local: committed transcripts, local dev maps, synthetic fixtures. It does **not** replace any production map, run Whisper or any ASR, download audio, change application code, or migrate data. Boundary behaviours that the PO has not approved stay **proposals**.

Builds on [`../b/04`](../b/04-corrective-architecture.md) §4 (aligner design), [`../b/07`](../b/07-phrase-identity-strategy.md) (identity invariants I-1…I-6), [`../b1/06`](../b1/06-seek-confirmation-spec.md) (resolver, M-7), [`../b1/08`](../b1/08-audio-identity-verification.md) (E1–E7), PO decisions D-1/D-2/D-5. Labels as in `../b1/02` §0.

## 1. Objective and exit

Show, on representative and adversarial cases, that a proposed aligner (v2) produces maps that are:
- **chronological** by construction;
- **semantically correct** (the highlighted phrase is the one being narrated);
- **reachable** (M-7);
- **identity-preserving** (frozen phrase list).

The maps must be checked by a validator that is **independent of the aligner**, and must beat the current aligner (v1, `phrase-aligner.ts`) on every book. D produces tooling, local candidate maps and a report. No map leaves the local environment.

## 2. Inputs

| Input | Source | Note |
|---|---|---|
| Frozen canonical phrase lists | **local dev** `sync_maps.phrases` (read-only export) | Production phrase lists may differ from local ones. D proves the method on local lists. For G, candidate maps must be built against the **production** phrase list (read-only export, separate authorization at G-prep), with `phraseSetHash` equality checked (I-3) |
| Transcripts | committed `transcriptions/<Book>/*.vtt` and `*.merged.vtt` [SC] | reused; never regenerated in D |
| Asset chapter tables | walker output: local Filipenses [AR]; Ephesians/Philippians segment table [OR, G0-2a]; Génesis first 3 segments [OR, G0-2b]; C's walks of P1 fixtures once available | offsets come from **our** asset (F30), not archive.org probes or gap heuristics |
| Baseline aligner v1 | `services/api/src/ingestion/phrase-aligner.ts` at `8f2f294` [SC] | run unchanged in a harness, never modified in D |
| Shared resolver | `../harness/b1/seek_model.py` (reference) | used by the validator for M-7 and seek checks |

## 3. Transcription-to-audio identity gate (runs before alignment)

A transcript is used for a book's map only if it is **verified for the asset** the map will be timed against (`../b1/08` §3):

| Level | Check in D | Data |
|---|---|---|
| E3 | per-file transcript ends vs asset segment durations, in order, one-to-one; each end ≤ segment duration and within 30 s of it (trailing silence and credits) | walker tables + VTTs |
| E5 | canonical text ↔ transcript token containment in sampled windows ≥ 0.5 | phrase list + VTT |
| E4 | carried from G0 (Genesis opening, Eph/Phil segments 1 and 3 [OR]) and C-7 local listening. **D adds no listening of its own** | C-7 forms |
| E2 | only where per-file source audio is available (C) | — |

Current repository evidence [SC + OR]:

| Book | Transcript files | Ends vs segments | Status before D |
|---|---|---|---|
| Ephesians | `01_ephesians.vtt` ("CHAPTERS ONE THROUGH THREE OF EPHESIANS"), `02_ephesians.vtt` | 696.9 / 766.4 s vs segments 3/4: 702.1 / 776.3 s | E3 supportive |
| Philippians | `01_philippians.vtt` | 1,095.5 s vs segment 5: 1,100.2 s | E3 supportive |
| Génesis (es) | `genesis.merged.vtt` only | section announcements at 1,722.62 / 3,478.76 s vs walker 1,721.52 / 3,477.60 s (+1.1 s) | E3 partial (3 of n segments) |
| Genesis (en) | `Genesis/01…10_genesis.vtt` | 3.2–20.4 s shorter than published KJV sections 01–10 | E3 vs **public** durations only; no asset exists yet |
| Filipenses | `Filipenses/*.vtt` | merged offsets +0.96 s vs decoded (F30, A §5.4) | E3 measurable locally |

**Gate failure** (E3 or E5 fails, or E4 contradicts) → the book is excluded from alignment and listed under "retranscription conditions" (§9).

## 4. Proposed aligner v2 (method under test)

Unchanged in principle from `../b/04` §4.2, made concrete for qualification:

1. **Frozen token stream**: narratable phrases (D-1 definition: type text, not heading/separator) in canonical order, tokenised with the existing normalisation. Phrase identity is never changed.
2. **Transcript timeline from our asset**: per-file VTTs offset by the asset's segment start times (walker), never by archive.org probes or "+2 s gaps" (F30).
3. **Segment pairing**: transcript file *k* ↔ asset segment *k* (verified by the §3 gate). The text side is segmented by headings where they correspond; otherwise the whole book is one segment, with segment boundaries as soft anchors.
4. **Anchors**: n-grams (n ≥ 4) **unique** in both the text segment and the transcript segment. Keep the **longest increasing subsequence** of anchor pairs. This monotone backbone guarantees chronology without sorting or clamping.
5. **Gap filling**: banded edit-distance alignment between consecutive anchors. Band = local length difference + margin; fuzzy token match with digit normalisation and an ASR-spelling allowance.
6. **Repeated-phrase disambiguation**: a phrase whose tokens occur several times (refrains, e.g. the repeated half-verse of Psalm 136; repeated lines in poetry) is **never matched in isolation**. It receives the position the monotone path assigns between its neighbours. If the path does not determine it (a refrain inside an unanchored gap longer than the band), the phrase is marked `alignment_gap`, not guessed.
7. **Timing**: `start` = first aligned transcript word; `end` = last aligned word. **No post-hoc sorting, clamping or stretching** (AT-S7).
8. **Unmatched classification** (metadata only, schema unchanged): `not_narrated` (a text region with no transcript counterpart, e.g. apparatus) vs `alignment_gap` (inside a matched region). Both remain `exception: true, 0/0` in the map.

## 5. Approved and proposed runtime rules exercised by the validator

| Rule | Status | Use in D |
|---|---|---|
| D-1 unmatched selection → preceding narratable phrase in canonical order, across chapters; never seek to 0 because of 0/0 | **APPROVED** | validator: every unmatched phrase resolves to an earlier narratable phrase |
| D-2 ±2 narrated phrases, canonical order, skipping headings/separators/unmatched, across chapters | **APPROVED** | validator: navigation vectors over `N` |
| D-5 timestamp-only corrections; no re-split or renumbering | **APPROVED** | identity invariants I-1…I-6 |
| BP-1 (no preceding narratable phrase), BP-2/BP-3 (beginning/end ±2), BP-8 (shared δ), BP-10 (invalid sync) | **PROPOSALS** | parameterised. The validator reports results under the proposed values and **does not** treat them as decided |
| M-7 reachability, `L_min` = 0.10 s | proposal (PO-B1-06) | blocking in D's acceptance, with the measured exception list reported separately |

## 6. Stages

| Stage | Content | Needs C? | Output |
|---|---|---|---|
| D-0 | Freeze inputs: export local phrase lists (`../harness/b1/export-local-map-timings.sql` + text, read-only); hash with `phraseSetHash`; collect transcripts and walker tables | no | `d-inputs.manifest.json` |
| D-1 | Independent validator (separate code path from the aligner; imports only the shared resolver): S1–S6, S8, M-6', M-7, I-1…I-6, D-1/D-2 vectors, AT-S7 diff | no | validator + unit tests |
| D-2 | Baseline: run v1 unchanged on each case → v1 maps; validate | no | `baseline/` metrics |
| D-3 | Implement v2 in the harness (not `services/`); unit tests for each §4 step | no | v2 + tests |
| D-4 | v2 on all cases → candidate maps; validate | no for local assets; **yes** for Eph/Phil/Génesis offsets from C walks if more than G0 tables are needed | `candidates/` metrics |
| D-5 | Adversarial suite (§7.2) on v1 and v2 | no | adversarial results |
| D-6 | Validation against **candidate assets** from C (segment tables of K2 candidates, e.g. the Ephesians join) | **yes** | per-book readiness |
| D-7 | S7 human spot checks (20 phrases per pilot book) on local audio copies; benchmark | C copies for P1 books | report → STOP |

**Permitted parallel work:** D-0…D-5 alongside all of C. D-6/D-7 after C-3/C-7 for the books concerned. Nothing in D waits for G0 beyond what G0 already delivered.

## 7. Cases

### 7.1 Representative (local data available) [AR]

| Case | Why |
|---|---|
| Marianela (es, 3,473 records, whisper) | long; local map: 7 OBSCURED, 33 B-rule false confirmations, regressions/overlaps (F31) |
| Crimen y Castigo (es, 7,834 records) | very long; 137 SUB_RESOLUTION phrases; scale benchmark |
| Filipenses (es, 223) | short; F30 offset +0.96 s; walker table local |
| Santiago (es, 236) | short; currently clean locally (control) |
| Salmos (es, 5,769, whisper) | **repeated refrains** (repeated-phrase disambiguation on real data) |
| Ephesians / Philippians (en) | transcript reuse onto K2 isolation candidates; G0 segment tables; local phrase lists only if the local DB holds them, otherwise synthetic text from the stored text (no production export in D) |
| Génesis (es, 3,275) | merged transcript with section announcements; first 3 segments' structure [OR] |

### 7.2 Adversarial (synthetic, generated from real transcripts)

| ID | Construction | Expected v2 behaviour |
|---|---|---|
| ADV-1 | Repeated refrain ×26 with short verse text between (Psalm 136 pattern) | every refrain instance timed between its neighbours; zero regressions; no refrain matched to another instance |
| ADV-2 | 1–2-token phrases repeated nearby ("Sí.", "Y dijo:") | positioned by path; no earliest-occurrence mis-anchors |
| ADV-3 | Transcript missing one chapter file | phrases of that chapter = `alignment_gap`/`not_narrated`; S2/S6 flag the gap; the book fails acceptance (retranscription condition) |
| ADV-4 | Extra announcement/credits not in the text | not aligned to text; S2 excludes announcements; no false phrase timings |
| ADV-5 | Text passages absent from the narration (edition/apparatus) | `not_narrated`; neighbours keep correct times |
| ADV-6 | Two transcript files swapped (wrong order) | §3 gate fails (E3 order), or anchors' LIS rejects → book excluded, not mis-timed |
| ADV-7 | Transcript of a **different recording** of the same text (Genesis-en transcript vs the Spanish object; or a time-shifted copy) | §3 gate fails; never aligned |
| ADV-8 | Whisper word-time overlaps and zero-length words | reported (residual ASR overlap), not edited; M-7 reports any resulting unreachable phrase |
| ADV-9 | Very short narrated phrases (< 0.10 s word spans) | listed as SUB_RESOLUTION; not stretched; fed to PO-B1-06 |
| ADV-10 | Phrase list perturbed (one text changed, one element removed) | identity invariants fail → candidate rejected (I-1…I-6) |

## 8. Objective acceptance criteria (per book; thresholds are proposals, PO-B9 / PO-B1-06)

| ID | Criterion | Threshold |
|---|---|---|
| I-1…I-6 / S8 | identity invariants; `phraseSetHash` equal | **must pass** |
| S4 | start-time regressions among timed phrases | **0** |
| M-7 | every narratable phrase REACHABLE (`L_min` 0.10 s) | all, or a PO-approved exception list |
| S1 | text→audio token coverage | ≥ 0.90 |
| S2 | audio→text word coverage (excluding announcements) | ≥ 0.85 |
| S3 | phrase containment (phrases ≥ 3 tokens) | median ≥ 0.9; ≤ 2 % below 0.5 |
| S5 | anchor residual p95 | ≤ 0.3 s |
| S6 | first narratable phrase of each asset segment within its first 30 s of non-announcement audio | 100 % |
| S7 | human spot check, 20 stratified phrases | ≥ 19/20 |
| D-1/D-2 vectors | unmatched resolution and ±2 navigation | all pass |
| AT-S7 | stored candidate = aligner output (no post-processing) | diff = 0 |
| v1 vs v2 | v2 ≥ v1 on S1, S2, S3, S5, S6 and strictly better where v1 fails S4 or M-7 | per book |
| Adversarial | ADV-1…ADV-10 behave as specified | all |
| Resources | aligner peak RSS ≤ 2 GiB; Crimen y Castigo ≤ 10 min CPU on the dev VM | measured |

## 9. Conditions requiring retranscription (D only reports them; any transcription needs separate authorization)

1. The §3 identity gate fails: the transcript belongs to another recording or edition, or its order or segments do not match the asset.
2. Transcript coverage of the asset is below 98 % of its duration: missing files (e.g. Acts chapters 4+), partial runs.
3. No transcript exists (The Call of the Wild).
4. A newly built asset has no verified transcript, and E2 to the source files cannot be established. English Genesis is expected to reuse `Genesis/01…10` **if** C/E2 or E3 + E4 verify them on the new asset.
5. S2 < 0.85 after identity has been verified **and** the cause is ASR quality (not the text edition). An edition mismatch is a text problem, not a retranscription case.

## 10. Reference preservation

- Phrase identity frozen: no re-split, renumber or re-ingest (D-5).
- Candidate maps differ from the source maps only in `startTime`, `endTime` and `exception`.
- The existing references are verified to resolve to the same text before and after:
  - reading progress (40 records across 25 books in production [PD]);
  - fragments;
  - club anchors and sessions;
  - shares (via fragments).

  D uses fixture references plus local rows.
- No audio positions exist today; the future `audio.seconds` mapping by phrase is exercised by the validator (`../b1/05` §8).
- No production map is written. Activation belongs to G and follows R1/R2 (`../b1/10`).

## 11. Bounds

| Resource | Bound |
|---|---|
| Data | local only; no network; no production export in D |
| CPU/RAM | one case at a time; aligner ≤ 2 GiB RSS; dev VM memory rule (one heavy job, `jest --maxWorkers=2` for repo tests) |
| Disk | < 2 GB (maps, transcripts, results) |
| Duration | wall-clock cap 2 h per case run; total D ≤ 5 working days of agent time [H] |
| Code location | harness under `docs/reports/…/harness/d/` during qualification. Promotion into `services/api/src/ingestion/` with mirrored unit tests (CLAUDE.md) needs a separate implementation authorization |

## 12. STOP conditions

1. Any identity invariant violation produced by v2 (an aligner defect) → stop and report.
2. v2 worse than v1 on any representative book for any criterion where v1 passes.
3. Any adversarial case where v2 guesses (times a refrain or a phrase from another chapter) instead of marking it unmatched.
4. The §3 gate fails for a pilot book (Marianela, Filipenses, Santiago) → stop; report as a retranscription condition.
5. M-7 cannot be met without timestamp manipulation on a representative book → stop; PO-B1-06 decision needed.
6. Any need for production data, network audio, ASR or listening beyond C-7.
7. Memory pressure on the dev VM, or a run exceeding its cap.
8. Completion of D-7 → STOP for PA review.

## 13. Required authorizations

| Item | Authorization |
|---|---|
| Run D (local) | PO instruction naming Checkpoint D (PO-B1-08) |
| D-6/D-7 on C fixtures | C authorized and its Tier-1 inputs present |
| Production phrase-list export (needed for G, not D) | separate PO instruction (read-only) |
| Any retranscription | separate PO authorization per book |
| Promotion of v2 or the validator into application code | separate implementation authorization |
