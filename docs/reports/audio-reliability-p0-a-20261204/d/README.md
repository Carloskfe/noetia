# NEM-027 — Checkpoint D execution specification: independent synchronization qualification

> **C/D-1 (2026-12-04): D-0…D-5 AUTHORIZED and executed locally under Mission C/D-1** (results: [`../cd1/README.md`](../cd1/README.md)). Corrected for PA-CD-03, -04 and -05 before execution (§3, §8, §9 below). D-6/D-7 on production-derived assets remain **BLOCKED**.
>
> Original status: **PREPARED, NOT EXECUTED.** Checkpoint D runs only on an explicit PO instruction naming it (PO-B1-08). D is local: committed transcripts, local dev maps, synthetic fixtures. It does **not** replace any production map, run Whisper or any ASR, download audio, change application code, or migrate data. Boundary behaviours that the PO has not approved stay **proposals**.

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

## 3. Transcription-to-audio identity gate — three states (corrected, PA-CD-03)

| State | Condition |
|---|---|
| **CONTRADICTED** | Any positive contrary evidence: segment count or order incompatible with the asset; transcript cues beyond a segment's audio duration; offset-locked spoken content that does not match the transcript at the same asset time; language mismatch |
| **VERIFIED** | Positive, recording-specific evidence, and no contradiction. Either (a) a trustworthy **provenance chain** linking the transcript to this recording, with content hashes (transcript produced from source files whose payload hashes equal the asset's segments); or (b) **offset-locked spoken-content and timing evidence** sufficient for the qualification scope: ≥ 3 checkpoints per segment, spread over the segment, each matching transcript words at the same asset time within ±1.0 s (synthetic fixtures: independently generated ground truth) |
| **UNVERIFIED** | Everything else, including "no contradiction found" |

Duration similarity, transcript endings and canonical text containment are **supporting evidence only**: recorded, never sufficient. Sparse listening (e.g. two G0 samples) counts toward (b) only at the checkpoints actually heard. It never proves complete timestamp accuracy.

**Use rule:** only VERIFIED transcripts may produce maps labelled *semantically qualified*. UNVERIFIED real assets may be used for **structural** experiments (chronology, reachability, identity preservation), labelled as such. CONTRADICTED transcripts are excluded.

Adversarial fixtures required (D-5): the same text narrated with different internal timing but the **same total duration** (must be CONTRADICTED or UNVERIFIED, never VERIFIED); a transcript of another recording; swapped files; a missing file.

Status of real assets entering C/D-1 (before any new evidence):

| Asset | Evidence held | Gate |
|---|---|---|
| Filipenses (local) | transcripts in repo; no provenance hashes; no offset-locked listening by the agent | **UNVERIFIED** → structural only |
| Marianela, Crimen y Castigo, Santiago, Salmos (local maps; no local audio) | transcripts only | **UNVERIFIED** → structural only |
| Ephesians, Philippians, Génesis | G0 samples [OR] at 2–3 points; no local audio | UNVERIFIED (blocked for D-6) |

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

## 8. Objective acceptance criteria (corrected, PA-CD-05; thresholds are proposals, PO-B9 / PO-B1-06)

**Hard gates (must pass; coverage never compensates):**

| Gate | Rule |
|---|---|
| Identity | frozen phrase-set hash identical before/after; I-1…I-6; **zero** unauthorized identity changes |
| Chronology | **zero** start-time regressions among timed phrases |
| Semantic (where ground truth exists) | phrase start error vs independent ground truth: p95 ≤ 0.5 s, max ≤ 2.0 s for every timed phrase (proposal) |
| Reachability | M-7: every timed narratable phrase REACHABLE (`L_min` 0.10 s proposal), or reported per PO-B1-06 |
| Approved rules | D-1 resolution and D-2 navigation vectors pass |
| No post-processing | stored candidate = aligner output |

**Directional metrics (reported, compared with v1):** higher legitimate coverage (S1, S2) is better; lower residual error (S5, ground-truth error) is better; S3 containment higher is better. A candidate with **lower coverage because it refused ambiguous matches** (`alignment_gap`) is **not** automatically a regression: the trade-off is reported per book. A map with high coverage but wrong timing **fails** the semantic gate regardless of coverage.

The validator is a separate implementation (own tokenizer, own resolver use via the shared reference only, ground truth from the fixture generator, never from the aligner), and must **reject** every deliberately incorrect map in the adversarial suite (§7.2 + C/D-1 corrupted maps).

## 9. Retranscription criteria (corrected, PA-CD-04; D only reports, any transcription needs separate PO authorization)

The unconditional "coverage < 98 % of the asset duration" rule is **withdrawn**: a final cue that precedes the audio end is normal (silence, credits). Each uncovered asset region is classified with its evidence:

| Class | Evidence | Retranscription? |
|---|---|---|
| Silence | no transcript words; region short or at segment edges | no |
| Introduction / chapter announcement / credits | LibriVox announcement patterns at segment starts/ends; region bounded | no |
| Editorial material in the text, not narrated | `not_narrated` text region with no transcript counterpart | no (text-side) |
| **Missing narratable content** | canonical text exists for the region, no transcript words for an extended span **inside** a segment (> 30 s proposal) | candidate for retranscription of that region, after identity is VERIFIED |
| **Incomplete transcription** | transcript file missing for an asset segment, or ends far before narration ends (with narrated text expected after it) | yes, for the missing segment(s) |
| **Wrong recording** | gate CONTRADICTED | yes, unless the correct recording's transcript exists |
| **Wrong edition** | text ↔ transcript divergence with VERIFIED recording | no (text problem; separate decision) |
| **Poor transcription quality** | VERIFIED identity, S3/S5 failing because of ASR errors on narrated text | possibly; reported with measured error |

The report lists missing narratable regions per book with their evidence; it never recommends retranscription on the final-cue position alone.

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
