# NEM-027 — Mission C/D-5: Packaging Qualification, Seek Architecture and Forced-Alignment Pilot

**Status:** REVIEW. Stopped for independent PA review.
- Executed under PO Option A (2026-12-04) from PA-reviewed HEAD `ba7a366`.
- PR #98 stays **Draft**.
- Nothing was merged, deployed or activated. There was no production or staging access, and no application change.

**No PA acceptance is claimed.** C/D-5 is **not** an application implementation and **not** a production qualification.

States used: PASS, FAIL, UNVERIFIED, NOT RUN, NOT APPLICABLE, BLOCKED.

## 0. Summary

1. **Q-10 is split into three layers** ([`q10-layers.md`](q10-layers.md)).
   - **Q-10P** (packaging-induced error vs matched controls): the control is the same audio frames with the same `LAME-A2v2` header semantics, located by exact sample comparison.
   - **Q-10E** (engine behaviour): absolute, WAV-calibrated.
   - **Q-10U** (end-to-end user accuracy): unchanged 50 ms / 10 ms rule; no relaxation, no relabelling.
2. **Chromium matched-control evidence:**
   - **Q-10E:** the MP3 landing error is **bimodal**, ≈ −1,105 or ≈ −529 samples (one frame apart), depending on position. Untouched-frame controls show it identically. **C5-F1**, refining C4-F1.
   - **Q-10P:** 21 pairs. 13 are neutral (≤ 18 samples); 8 differ by exactly ± one frame, in **both** directions (candidate better in 4, worse in 4).
     - Proposed rule: **PASS 18/18** at 22.05 / 24 / 44.1 kHz.
     - 8 kHz: 1 PASS, 2 FAIL. One frame there is 72 ms, and one of the two FAILs has the candidate better than its control.
   - **Q-10U** (unchanged): Filipenses 22.05 kHz **FAIL** (51.1 ms); J and N PASS; L 8 kHz FAIL.
   - **A packaging-relative PASS does not imply an end-to-end PASS:** the 22.05 kHz problem belongs to the player.
3. **Firefox Q-10P: BLOCKED (authorization).** The C/D-4 test image was removed. The cache-only rebuild failed safely with no download, and C/D-5 does not re-authorize the package download.
4. **Seek-controller architecture** (design only; [`seek-controller-architecture.md`](seek-controller-architecture.md)).
   - Current app: a universal 0.25 s offset (web only); no seek confirmation; **unmatched phrases seek to 0, contradicting approved D-1**; persistence by `phraseIndex` only.
   - Proposal: five distinct positions (P4, effective content, is laboratory-only); an interface, state machine and invariants; correction mechanisms **evaluated, not selected**; 15 design cases; 12 test vectors; PA-B1-01/02 integration.
5. **PA-CD-24/25/26** (D v5, 29/29 tests).
   - An internally inconsistent trusted record is now CONTRADICTED.
   - The validator binds the complete reviewed manifest, recomputing the scope from raw evidence.
   - Ground truth is reported in five separate layers. Unannotated phrases are never treated as non-narrated, and a 60-phrase sample is never a complete inventory.
6. **PA-CD-27: export revision 4.**
   - Explicit, fail-closed configuration, validated before any client module loads.
   - Unit 47/47. Refusal cases 39/39 with **0** PostgreSQL connections and **0** S3 requests. The C/D-3 Y suite 27/27. Leak scan PASS.
   - Revised preflight instructions prepared; preflight not authorized.
7. **D-FA-1, forced alignment** ([`forced-alignment.md`](forced-alignment.md)).
   - **Preflight passed:** MFA 3.4.5 (MIT); Spanish models v2.0.0a (CC BY 4.0, licence files read); 277-package dependency set with licences; about 557 MB downloaded of 1.5 GB; no new image layers.
   - **FA-0:** technically feasible (usable output, phrase identity unchanged, 0 regressions, 108 s, 1.7 GiB). Accuracy **UNVERIFIED**.
   - **B1** shows the inherited cue-window bias (PA-CD-28).
   - **B2** recovers a transcript-hallucination region but has edge-absorption failure modes, which runtime quality signals flag.
   - **STOPPED at the FA-1 operator gate.** FA-2 is not started.
8. **Listening package v2.** The C/D-4 form seeked inside the original concatenated MP3, whose browser seeks are unusable (C5-F4). v2 delivers sample-exact WAV excerpts with the same excerpts and the same sealed reference. E11 lies on a known transcript hallucination (D5-7).
9. **Device package v2:** Safari/iOS/native with Q-10P matched controls, priority order, and a LAN-only configuration for review. **NOT RUN.**
10. **New findings:**
    - **C5-F1:** bimodal Chromium offset.
    - **C5-F2:** the committed Filipenses transcript hallucinates in chapter 4.
    - **C5-F3:** ffmpeg output seeking lands 576 samples early per inner Info frame.
    - **C5-F4:** the C/D-4 listening delivery was invalid.
    - **C5-F5:** the application seeks to 0 for unmatched phrases.

## 1. Recorded PA/PO dispositions (D4-1 … D4-8)

| ID | Disposition (as recorded by the brief) | C/D-5 action |
|---|---|---|
| D4-1 | separate packaging-induced seek accuracy from absolute end-to-end player accuracy | Q-10P/E/U spec + Chromium evidence (§3) |
| D4-2 | **conditionally** accept `LAME-A2v2` as the compatibility marker | used for candidates **and** matched controls; not a claim of LAME encoding |
| D4-3 | accept K0-provisional for the tested A2 v2 Filipenses candidate only | preserved; no other asset classified |
| D4-4 | prepare and support supervised execution on available operator devices | device package v2 (§7) |
| D4-5 | discontinue headless WebKit-GTK investigation | not run |
| D4-6 | authorize the bounded one-book forced-alignment feasibility pilot | executed to the FA-1 gate (§5) |
| D4-7 | authorize the prepared local listening session and evidence-backed provenance verification | package v2 verified; session NOT RUN (operator) |
| D4-8 | correct export credential handling and qualify locally; production preflight unauthorized | export r4 (§6) |

These dispositions do not establish production readiness.

## 2. Changed-file inventory and commits

All paths are relative to `docs/reports/audio-reliability-p0-a-20261204/`. C/D-1 … C/D-4 reports, code and evidence are **unchanged**.

| Commit | Content |
|---|---|
| `c057155` | `harness/cd5/d/`: identity gate v5, ground-truth inventory, validator v5, tests; `evidence/cd5/test-d5.txt`, `regression-test-d4.txt` |
| `66ab699` | `harness/cd5/export/`: export r4, unit tests, Z refusal suite, run script; `cd5/export-r4.md`; `evidence/cd5/export/` |
| `7ff7b99` | `harness/cd5/fa/`: preflight, install, FA-0 prepare/align/map, FA-1 package, evaluator + tests; `cd5/forced-alignment.md`, `cd5/fa1-package/`; `evidence/cd5/fa/` (per-phrase timings sealed) |
| `2371026` | `cd5/seek-controller-architecture.md`; `harness/cd5/engines/prepare_staging_q10p.py`; Firefox cache-rebuild evidence |
| `85928f0` | `harness/cd5/listening/`, `cd5/listening-package-v2/`; `harness/cd5/device/`, `cd5/device-test-package-v2/`; `harness/cd5/engines/q10_layers.py` |
| `9edd5bf` | `cd5/q10-layers.md`; `evidence/cd5/engines/q10p/`; `harness/cd5/safe_cleanup_list.py` + self-test |
| *(this commit)* | this report; cleanup evidence; staging listing fix |

**Not committed:** audio, credentials, database dumps, private storage URLs.
- Operator packages stay local: `work/fa1-package-cd5` (7.6 MB), `work/listening-package-v2-cd5` (2.6 MB), `work/device-bundle-cd5` (107 MB).
- Only their hash manifests are committed.

## 3. Checkpoint C: packaging qualification

### 3.1 C5-1: layers

The specification, control matching and full tables are in [`q10-layers.md`](q10-layers.md).

### 3.2 C5-2: conditional A2 v2 acceptance

**Retained, all unchanged from C/D-4:**
- A2 v2 code: full payload preservation, complete PCM equivalence, strict metadata, reservoir safety, immutable source, bounded memory, no-clobber publication, determinism;
- timeline classification (K0-provisional for Filipenses only);
- the large benchmark is **not** repeated, since the implementation is unchanged;
- CRC-protected and unsupported assets stay excluded.

**New C/D-5 evidence (targeted only):**
- The matched controls are produced by the same A2 v2 code from byte slices of the immutable sources.
- Payload digests are asserted equal to the source segments.
- Their decodes agree sample-exactly with the candidates' (11/11 segments).
- The C/D-4 header marker behaves identically on candidate and control.

**Classification:** A2 v2 remains the **preferred conditional packaging candidate** for supported concatenated assets.
- Q-10P PASS at 22.05 / 24 / 44.1 kHz on Chromium.
- 8 kHz Q-10P FAIL ×2, an engine frame quantum in both directions.
- Firefox BLOCKED; Safari NOT RUN.
- K2 candidates still require independently qualified replacement timelines and maps.

### 3.3 C5-3: available devices

See [`device-test-package-v2/`](device-test-package-v2/README.md). **NOT RUN.** No device was assumed or purchased, and headless WebKit was not substituted.

## 4. Seek-controller architecture (design only)

See [`seek-controller-architecture.md`](seek-controller-architecture.md).

**Key constraints:**
- Canonical timestamps are never changed for engine behaviour.
- No universal 1,105-sample compensation, and C5-F1 shows it would be wrong half the time.
- `currentTime` and `seeked` are not proof of content position.
- P4 (effective content) is laboratory-only.
- Unapproved boundary behaviour (P-NAV-1…4, degraded-sync UX) stays a proposal.

## 5. D-FA-1: forced-alignment pilot

See [`forced-alignment.md`](forced-alignment.md):
- preflight and licensing (§2);
- speaker assumptions (§3: speaker = segment; acoustics consistent across segments; no single-speaker assumption);
- B1/B2 strategies and PA-CD-28 (§4);
- FA-0 results (§5);
- FA-1/FA-2 gates (§6).

**FA-1 operator package:** [`fa1-package/`](fa1-package/README.md). **OPERATOR STOP.**

## 6. PA-CD-24 … 28

| ID | Requirement | Implementation | Tests / evidence | State |
|---|---|---|---|---|
| **PA-CD-24** | inconsistent trusted provenance must not verify | gate v5 classifies a record as absent / untrusted / invalid / **inconsistent** / consistent. An exact match with a different canonical digest under the same parser is self-contradictory → CONTRADICTED. Parser or rules mismatch → UNVERIFIED (v4 let the exact digest decide). Contradictory duplicate entries → CONTRADICTED; identical duplicates or malformed → invalid → UNVERIFIED | 11 tests (exact≠canonical; canonical-only; parser; rules; 7 malformed/missing cases; segment substitution and reordering; transcript substitution; asset substitution; contradictory entries; untrusted); the v4 defect reproduced | implemented, pending PA |
| **PA-CD-25** | complete semantic identity binding | validator v5 recomputes the scope with gate v5 from **raw evidence** (no caller scope); the manifest must be complete and well-formed (asset digest + version, ordered segment identities and payloads, exact + canonical transcript digests, parser, rules digest, timeline digest, phrase-set digest, evidence state + origin) and equal to the observations | 9 tests (each substitution; segment order; version; reuse on another phrase set or timeline; 7 malformed manifests; label-only; precomputed scope refused) | implemented, pending PA |
| **PA-CD-26** | ground-truth completeness | `ground_truth.py`: layers L1 identity / L2 sampled timing / L3 structure / L4 coverage / L5 semantic. Complete vs sampled inventory; unannotated ≠ non-narrated; non-narrated needs permitted evidence; selection method declared; representativeness and omitted classes flagged; distribution-free p95 bound (not estimable for n < 59) | 10 tests (provenance ≠ ground truth; 60-sample claimed complete; small sample; unannotated; absence-derived non-narrated; wrong non-narrated label surfaced; selective sampling; omitted difficult; independence and binding; complete inventory; quantile bound); v4 defect reproduced (42 unannotated phrases counted as false timings) | implemented, pending PA |
| **PA-CD-27** | export credential hardening | export r4 (sha256 `95479b6a…ba03e`): no fallbacks, 10 required variables, known defaults refused, validation before client modules load, names only in refusals | unit 47/47 (fails on r3); Z 39/39 with 0 DB connections and 0 S3 requests; Y 27/27; leak scan PASS; enumerated cleanup | implemented, pending PA; preflight NOT authorized |
| **PA-CD-28** | avoid inherited alignment bias | B1 (cue windows, control) vs B2 (padded, overlapping, chapter-anchored windows, competing estimates kept, mismatch candidates not forced) | FA-0: B1 start pinned to the cue-derived window start for 5/9 phrases; B2 recovered 5 phrases A could not time; two B2 failure modes found and flagged | evidence produced; accuracy UNVERIFIED until FA-1 |

## 7. Human listening, provenance and devices

| Item | State |
|---|---|
| Listening package v2 ([`listening-package-v2/`](listening-package-v2/README.md)) | prepared and verified (12/12 excerpts sample-exact; sealed reference unchanged); session **NOT RUN**; D5-7 open (E11) |
| Provenance verification | no evidence was supplied; **no provenance claimed**. `VERIFIED_PROVENANCE` requires a pinned, consistent trusted record (gate v5) |
| Device package v2 ([`device-test-package-v2/`](device-test-package-v2/README.md)) | prepared; **NOT RUN** |

## 8. Resources and cleanup

All heavy work ran under the supervisor (`evidence/cd5/resources.jsonl`), one heavy job at a time, one browser engine.

| Job | Elapsed | Peak | Workdir growth |
|---|---|---|---|
| export r4 qualification | 74 s | 33 MiB process | 718 MB (636 MB export, removed) |
| FA solve (attempt 2) / install | 33 s / 82 s | container 328 / 332 MiB | 16 MB / 2.58 GB real (4.03 GB counted with hard links) |
| FA-0 (declared limit 1,800 s, 2 GiB, 2 workers, no network) | 108 s | **container 1,703 MiB** | 654 MB |
| Q-10P staging | 9.5 s | 123 MiB process | 134 MB |
| Chromium Q-10P run (one engine) | 1,320 s | container 745 MiB | 114 MB |

**Limits respected:**
- packaging ≤ 256 MiB;
- aligner ≤ 2 GiB (1,703 MiB peak) with 2 workers;
- working storage ≤ 8 GB (peak about 3.4 GB);
- host gate checked at every start;
- downloads about 557 MB ≤ 1.5 GB;
- zero production transfer, zero external audio, zero paid services.

**Image layers:** no new image remains. The only attempted image build (the Firefox sink, cache-only) failed before any download.

**Cleanup** (enumerated, validated; `evidence/cd5/cleanup-*.txt`):

| Item | Action |
|---|---|
| FA workspace `work/fa-cd5` | **removed**: 66,337 files + 4,640 links + 8,153 directories; list sha256 `f8151d85…`; dry run matched. **Not retained:** no approval was requested; re-creatable from `explicit.txt` + model hashes (re-download about 557 MB) |
| Export workspace | removed by its run |
| Q-10P staging | removed via its 51-entry `staged-files.json` (evidence keeps only the tail of the listing), plus 1 file the list missed (`staged-media-hashes.json`, removed by name; script fixed); directory removal proves completeness |
| C/D-4 device bundle | removed; superseded by v2 |
| FA-1 package v1 (defective) | removed; documented |
| Containers, networks, images | none left |
| **Kept for operators** | FA-1 package (7.6 MB), listening v2 (2.6 MB), device bundle v2 (107 MB) |

**Disclosed process events:**
- the micromamba musl failure (rc 127);
- a refused Docker Hub lookup for the non-existent sink tag;
- a cleanup self-test refused by the automatic permission check (it used a system-file symlink), re-run reduced inside the workspace;
- two own test-design defects in this round (FA-1 package v1; staging listing gap), both fixed with evidence.

## 9. Test results

| Suite | Result |
|---|---|
| D v5 (`harness/cd5/d/test_d5.py`) | **29/29** |
| D v4 regression | 29/29 |
| Export r4 unit (`test_config.js`) | 47/47 |
| Export r4 Z refusals (`check_z.py`) | 39/39 |
| Export r4 Y suite (C/D-3 checker) | 27/27; leak scan PASS |
| FA-1 evaluator logic (`test_fa1_evaluate.py`) | 3/3 (synthetic input only) |
| List cleanup self-test | PASS |
| Chromium Q-10 calibration | PASS at 4 rates |

## 10. Findings and dependency register

### 10.1 PA-CD-01 … 28 (proposals; none self-accepted)

| ID | Subject | State after C/D-5 |
|---|---|---|
| PA-CD-01 | spf / duration semantics | resolved, pending PA (unchanged) |
| PA-CD-02 | TOC / functional seek | split into Q-10P/E/U; Q-10E C5-F1; open on the player side |
| PA-CD-03 | identity gate leniency | superseded by gate v5 |
| PA-CD-04 | 98 % retranscription rule | pending PA (unchanged) |
| PA-CD-05 | validator independence | superseded by validator v5 |
| PA-CD-06 | shared lock | superseded |
| PA-CD-07 | bounded-memory parser | resolved, pending PA |
| PA-CD-08 | decoder failure cannot PASS | resolved, pending PA |
| PA-CD-09 | enforced resource supervisor | resolved, pending PA (used for all C/D-5 heavy work) |
| PA-CD-10 | strict metadata | resolved except CRC (unchanged) |
| PA-CD-11 | provenance | gate v5 (consistent-record requirement); no provenance evidence supplied |
| PA-CD-12 | listening evidence | package v2; session NOT RUN; D5-7 |
| PA-CD-13 | identity validation | validator v5 complete binding |
| PA-CD-14 | semantic validation and coverage | layered ground truth (PA-CD-26) |
| PA-CD-15 | browser measurement | Chromium re-validated; Firefox BLOCKED in C/D-5; WebKit discontinued |
| PA-CD-16 | export hardening | superseded by PA-CD-27 (r4) |
| PA-CD-17 | resources / cleanup | extended with list cleanup for large trees |
| PA-CD-18 | A2 safe paths | implemented, pending PA (unchanged) |
| PA-CD-19 | generated header | conditionally accepted (D4-2) |
| PA-CD-20 | reservoir | implemented, pending PA (unchanged) |
| PA-CD-21 | scoped identity | carried into gate v5 |
| PA-CD-22 | exact + canonical transcript identity | carried into gate v5 (rules digest added) |
| PA-CD-23 | recursive identity; navigation vectors | carried into validator v5 |
| PA-CD-24 | inconsistent trusted provenance | implemented, pending PA |
| PA-CD-25 | complete identity binding | implemented, pending PA |
| PA-CD-26 | ground-truth completeness | implemented, pending PA |
| PA-CD-27 | export credential hardening | implemented, pending PA |
| PA-CD-28 | inherited alignment bias | FA-0 evidence; accuracy pending FA-1 |

### 10.2 Carried forward unchanged

- **PA-B1-01, PA-B1-02, PA-B1-03: OPEN.** PA-B1-01/02 integration is proposed in the seek-controller design §7.
- PA-G0-01 incomplete mission · PA-G0-02 missing Genesis diagnostic evidence · PA-G0-03 storage budget assumptions · PA-G0-04 reading-progress reconciliation · PA-G0-05 existing architectural findings: **original identifiers preserved.**

### 10.3 Categories

- **Approved decisions** (recorded, not made here): D4-1 … D4-8; D-1, D-2.
- **Conditional architectural directions:** A2 v2 as the conditional candidate; the `LAME-A2v2` marker; the seek controller with qualified engine models.
- **Proposed policies:** the Q-10P rule; P-NAV-1…4; degraded-sync UX; the FA-2 quality gate; the revised export preflight; the LAN-only device configuration.
- **Experimental results:** Q-10E/P/U Chromium; FA-0.
- **Unverified conditions:** FA accuracy; Firefox Q-10P; Safari/iOS/native; listening identity; provenance.
- **STOP gates:** the FA-1 operator gate; FA-2 needs PA/PO review; the export preflight is unauthorized; device LAN sessions need authorization.

### 10.4 New findings

| ID | Finding | Evidence |
|---|---|---|
| C5-F1 | Chromium MP3 landing error is bimodal (−1,105 / −529 samples), position-dependent, present on untouched-frame controls | `q10-layers.md` §3.2 |
| C5-F2 | the committed Filipenses transcript repeats a hallucinated line in place of verses 4:2–4:20 (≈ 13:00–15:58), which explains A's unmatched run 176–214 | `forced-alignment.md` §5 |
| C5-F3 | ffmpeg output seeking on concatenated assets lands 576 samples early per preceding inner Info frame | `evidence/cd5/fa/fa1-package-v1-defect.txt` |
| C5-F4 | the C/D-4 listening form relied on browser seeks in the original concatenated MP3 (invalid); v2 fixes delivery | `listening-package-v2/README.md` |
| C5-F5 | the application seeks to 0 when an unmatched phrase is selected (contradicts approved D-1); the universal 0.25 s offset is web-only | `seek-controller-architecture.md` §1 |

## 11. STOP conditions

| Condition | Triggered? |
|---|---|
| Mission-wide: authorization breach, unsafe cleanup, shared resource-safety failure, evidence-integrity failure | **None** |
| Licensing incompatibility / download budget / resource limit | none (production-use legal flag recorded, D5-6) |
| Source identity change / recording identity contradiction / phrase identity mutation | none (inputs verified; identity unchanged) |
| Need for additional unauthorized inputs or services | **Firefox path: yes**, a package download would be needed → BLOCKED; FA-1 needs human input → **operator STOP** |
| Unreliable measurement instrumentation | none for Chromium (calibration PASS) |

## 12. Pending operator actions and PO decisions

**Operator actions:**
1. **FA-1 reference:** mark 16 phrases in two passes ([`fa1-package/`](fa1-package/README.md)). This is the gate for FA-2.
2. **Listening session:** 12 excerpts ([`listening-package-v2/`](listening-package-v2/README.md)), after D5-7.
3. **Safari macOS instrumented run** (device package v2, priority 1); optional native rows.

**PO decisions:**
- **D5-1 Q-10P rule:** accept the proposed rule, or compare per engine mode (C5-F1). Decide how 8 kHz frame-quantum FAILs in both directions are treated.
- **D5-2 Firefox:** re-authorize the 2.2 MB test-only PulseAudio package download for one Q-10P run, or accept Firefox Q-10P = BLOCKED.
- **D5-3 Player direction:** authorize a separate implementation mission for the seek controller (design §9). Decide the fate of the universal 0.25 s offset and the degraded-sync UX. Note the D-1 defect (C5-F5).
- **D5-4 LAN-only iOS session:** approve or decline the §3 configuration in device package v2.
- **D5-5 FA-2:** after FA-1 evidence and PA review, authorize the full-local-book run with the proposed quality gate. Optionally allow retaining the disposable environment between stages (about 2.6 GB) to avoid re-downloading 557 MB.
- **D5-6 Legal:** confirm production use of maps derived with CC BY 4.0 models (attribution; GlobalPhone training-data flag) and GPL tool use, before any production use.
- **D5-7 Listening E11:** choose (a) run as is, (b) canonical-text replacement checkpoint, or (c) defer segment 4.
- **D5-8 Export:** PA review of r4 and the revised preflight. The preflight stays unauthorized until instructed.
- **D5-9 Transcript defect (C5-F2):** record it; any correction needs separate authorization, since retranscription is not authorized.

## 13. Recommended next mission

**After the operator evidence:**
- C/D-6 FA-1 evaluation;
- a conditional FA-2 for Filipenses (with the quality gate and announcement-aware windows);
- Safari Q-10 from the device run;
- a Firefox Q-10P run if D5-2 is authorized.

**Separately:** a player seek-controller implementation mission (D5-3), with laboratory qualification of engine models (Q-10E per engine, version and rate) as a prerequisite.

Production packaging, export execution and sync-map changes remain out of scope.
