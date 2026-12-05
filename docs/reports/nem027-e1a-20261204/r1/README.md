# NEM-027 Mission E-1A-R1: architecture gate corrections. **STOP at the independent PA architecture gate**

**Status:** PA-E1A-01…09 resolved in **versioned successor** reference models and specifications.
- E-1A reports, models, tests and evidence are **unchanged** (historical).
- The **implementation gate stays CLOSED.**
- No application service change, migration, database mutation, production or staging access, merge, deployment or activation. PR #99 stays **Draft**.

Reference-model PASS = **structural evidence only** (fake engine, in-memory persistence). It does not establish real-browser or database correctness.

## 1. Deliverables index

| # | Deliverable | Location |
|---|---|---|
| 1 | Consolidated correction report | this file |
| 2 | Approved product-decision register (with undefined-interaction proposals P-A…P-E) | [`decisions-register.md`](decisions-register.md) |
| 3 | Corrected persistence reference model | `harness/position_model_v3.py` |
| 4 | Corrected compatibility reference model | `harness/compatibility_v2.py` |
| 5 | Corrected seek-controller reference model | `harness/seek_controller_v2.py` (+ §4 below) |
| 6 | Independent navigation vectors | `harness/navigation_vectors_v2.json` (+ `navigation_v2.py`) |
| 7 | Adversarial and regression test results | `evidence/test-r1.txt` (54/54), `evidence/regression-test-e1a.txt` (53/53), `evidence/mutation-check.txt` (12/12 mutants killed) |
| 8 | Updated migration requirements | [`migration-requirements-v2.md`](migration-requirements-v2.md) |
| 9 | Remaining UX-5 decisions | [`ux5-open-questions.md`](ux5-open-questions.md) |
| 10 | Findings and dependency register | §5 |
| 11 | Changed-file inventory and commits | §6 |
| 12 | Gate recommendation per item | §7 |
| — | Versioned contracts for E-1B-P0 (position, candidate, offline reconciliation, bundle compatibility, DB invariants) | [`contracts-v3.md`](contracts-v3.md) |

## 2. Persistence (PA-E1A-01 … 04)

| Finding | Correction (`position_model_v3.py`) | Tests |
|---|---|---|
| **01** a delayed write of a superseded session could replace a newer candidate | slots per (device, **stream**); logical key `(gen, ordinal, seq)` from server generations and validated sequences, never arrival or device time; replacement only by a strictly greater key; clearing only by an applied write of the **same stream** | newer-then-delayed-older; duplicate superseded write; reading update keeps the unresolved audio candidate; three sessions of one device; backward candidate movement; replacement during reconciliation |
| **02** offline reconcile not fully validated | exact fields; ids; integers; streams; positions (exact keys, phrase set, index range, known bundle, finite seconds ≤ qualified duration) validated **before** any change. APPLY only if generation unchanged ∧ the same owner ∧ stream revision = base; otherwise a candidate; malformed or forged → REJECT (nothing stored); payload-digest idempotency (`REJECTED_PAYLOAD_MISMATCH`) | 13 rejection cases; apply/conflict conditions; duplicate vs changed-payload retry; independent streams; phrase-set mismatch |
| **03** generation/sequence validation | exact `gen` equality for owner writes; future → REJECTED; strict integers (`type is int`, 0…2⁵³−1, seq ≥ 1; booleans, floats, strings, ∞ rejected); exhaustion → `CLAIM_REQUIRED`; restart = new instance + claim | invalid values ×7 for both seq and gen; exhaustion, restart, renewal |
| **04** candidate revision restarted after deletion (ABA) | never-reset `next_candidate_id`; per-candidate `rev`; resolve requires (id, rev, viewed record revision); `CANDIDATE_GONE` for removed ids; invalid choice → INVALID (no implicit dismissal) | the exact five-step ABA scenario; invalid choices; legacy/offline candidates get fresh ids |

**Randomized:** 150 seeds × 80 operations mixing claims (stale and fresh), new instances, offline reconciles, delayed and retried sequences, all write kinds. Assertions on every step:
- non-owner writes never apply;
- single-stream writes never touch the other stream;
- a surviving candidate's logical key never decreases;
- the invariants hold.

## 3. Compatibility (PA-E1A-05)

**Correction of E-1A.** The E-1A K2 "drain" plan (map absent 25 h, then audio, then map) is **withdrawn**. Elapsed TTL is not proof. On `main`, the web reader keeps its phrases in memory for the life of the tab and, on a media error, re-fetches only the book (`page.tsx:166-190`, `:217-233`). A long-lived tab can therefore pair new audio with an old map.

The adversarial model `compatibility_v2.py` covers tabs open for 1 h to 7 days, buffered media, expired-URL range errors and re-fetches. The web reader registers no service worker; mobile downloads keep maps without audio.

| Strategy | Incoherent pairings (300 long-lived tabs, 10 days) |
|---|---|
| TTL drain (E-1A, withdrawn) | **2,371** |
| naive atomic K2 switch | 3,262 |
| withhold the new asset from legacy requests (legacy-compatible immutable bundle) | **0** |
| enforce: refuse legacy access to the K2 book (PO policy) | **0** (279 legacy sessions refused) |
| atomic K0 / K1 | **0** |

**Safe alternatives evaluated:**
- explicit protocol-version enforcement (`enforce`);
- coherent bundle-addressed assets and maps for protocol-2 clients;
- legacy-compatible immutable bundles (`withhold`);
- controlled session invalidation (**not enforceable** for media already buffered, so not relied on);
- withholding incompatible assets from legacy clients;
- reference-safe retirement with **no TTL argument**;
- activation only after enforceable conditions.

**K2 and K3 remain blocked.**

## 4. Seek controller (PA-E1A-06 … 09)

| Finding | Correction (`seek_controller_v2.py`) |
|---|---|
| **06** the fake element attached historical source tokens to events | events carry only `target` and `type`; `currentSrc` read during dispatch returns the **current** source. Provenance = **element identity**: every source and every reload uses a **new element instance** (lifecycle isolation), and events from replaced elements are dropped. An in-place src change on one element (legacy path) → `UNATTRIBUTABLE`, nothing confirmed. Confirmation = qualifying `seeked` **plus a settle window** with no new `seeking` and a consistent observation. Requests within 2·EPS of a pending one → provenance `ambiguous`: confirmed by stable observation only, never "attributed". Closures, URLs and request generations are not proof |
| **07** bundle change reused the old timestamp | restore only through `same`, `qualified_same_timeline` (reviewed evidence + timeline match) or `qualified_mapping` (reviewed evidence + mapped phrase); any other case, including an invalid or non-finite translation → `RECONCILIATION_REQUIRED`: no seek, no index reuse, the saved reference kept as `historical_reference` |
| **08** source replacement left state behind | `load()` invalidates the pending and confirmed seek, the estimate, highlight and persistence eligibility, the event generation (new element), the engine-model selection, and buffering/recovery state; restoration waits for the new element's `loadedmetadata` and an established relation; requests during `LOADING` are refused |
| **09** unqualified mappings could execute | `ModelRegistry`: a model applies only if its `evidence_sha256` is in the reviewed allowlist **and** engine, version range, header class, sample rate, context and rate match; outputs must be finite, within [0, duration] and within the model's declared correction bound. Otherwise identity / `unqualified` (or `unqualified(rejected_output)`). The state (engine-reported confirmation) is reported separately from `accuracy` |

**Guarantees vs assumptions:**
- **Runtime-observable:** element identity; the `seeking` flag; `currentTime`; the absence of `seeking` during the settle window.
- **Assumption, stated:** engines keep `seeking == true` during a seek (HTML spec). If one does not, the settle window still prevents confirming a position that later moves.
- **Not claimed:** real-browser correctness. That needs the instrumented harness on each engine.

**Consistency review, all covered by tests:**
- confirmed-only persistence;
- buffering bound;
- audio-only persistence when sync is unavailable;
- recovery exhaustion → `PLAYBACK_FAILED`;
- readiness before restore;
- all five rates (others rejected);
- near-EOF clamp;
- pending timeout → one re-issue → `SEEK_UNCONFIRMED`;
- backward seeks.

The randomized controller test (60 seeds) checks:
- no persistence while a seek is pending;
- no highlight in LOADING, RECONCILIATION_REQUIRED, UNATTRIBUTABLE or PLAYBACK_FAILED;
- confirmed request numbers are monotonic: no older request is confirmed after a newer one.

The 250 ms web offset stays a migration concern (UX-4, T-1). No compensation value is introduced.

## 5. Findings and dependency register

| ID | State after R1 |
|---|---|
| PA-E1A-01 … 09 | corrected in reference models, pending PA review |
| PA-CD-29 … 33 | superseded by PA-E1A-06 … 09 + the controller v2 spec (pending PA) |
| PA-B1-01 | contract v3 published; **open** until independent acceptance; implementation needs E-1B-P0 migration |
| PA-B1-02 | compatibility contract v2 published (no TTL drain); **open** until independent acceptance |
| PA-B1-03 | **open** (unchanged) |
| UX-5 | **not decided** (`ux5-open-questions.md`) |
| P-A … P-E | proposals for PO (undefined interactions) |

**New:**
- **R1-F1:** the E-1A K2 drain plan was unsafe under long-lived sessions (withdrawn).
- **R1-F2:** the web media-error path keeps an old in-memory map with a new audio URL (`page.tsx:217-233`). It is a compatibility hazard on `main` today if any K2 change were made.
- **R1-F3:** mobile currently highlights index 0 before the first narrated phrase, which conflicts with UX-7 (an implementation item).

**Dependency:** E-1B-P0 consumes `contracts-v3.md`. No E-1B-P0 branch exists yet (checked 2026-12-05). Any contract change requested by E-1B-P0 → record it and STOP for coordination.

## 6. Changed files and commits

All files are new, under `docs/reports/nem027-e1a-20261204/r1/`. No earlier file is modified, and no `services/` file is touched.

| Commit | Content |
|---|---|
| `ea2fde8` | `harness/{navigation_v2.py, navigation_vectors_v2.json, position_model_v3.py, compatibility_v2.py, seek_controller_v2.py, test_r1.py, mutation_check.py}`, `evidence/{test-r1.txt, regression-test-e1a.txt, mutation-check.txt, resources.jsonl}` |
| *(this commit)* | `README.md`, `decisions-register.md`, `contracts-v3.md`, `migration-requirements-v2.md`, `ux5-open-questions.md` |

**Test results:**

| Suite | Result | Time |
|---|---|---|
| R1 (`test_r1.py`) | **54/54** | 0.52 s |
| Historical E-1A (`test_e1a.py`) | **53/53** | unchanged |
| Mutation check | **12/12** killed | — |

The R1 suite passed on its first run. The mutation check was added to show that the tests detect the defects they target.

## 7. Recommendation for individual implementation-gate release (for PA/PO; nothing is released here)

| Item | Recommendation | Conditions |
|---|---|---|
| Shared navigation (D-1, D-2, U-1…U-4, UX-7, UX-8) | **release-ready after PA acceptance of R1** | PO decides P-A…P-E, or accepts the proposed defaults; mobile UX-7 fix included |
| Seek controller (client-side; identity mappings only; lifecycle isolation; settle confirmation; reconciliation states) | **release-ready after PA acceptance** | UX-2 notice copy through the 4-file i18n rule; UX-4 step T-1 only (no value change); per-engine instrumented verification in implementation |
| Confirmed-only client writes through the existing progress endpoint | **release-ready** (no schema) | still the single-register server; improves F-7 without the v3 contract |
| Compatibility no-schema subset (computed identities, bundle descriptor; legacy serving unchanged = withhold by default) | **release-ready after PA acceptance** | no K2/K3 activation |
| Persistence v3 server, candidates, reconcile | **NOT releasable** | needs the E-1B-P0 migration and UX-5 decisions |
| Full compatibility history, retirement, enforce mode | **NOT releasable** | needs the migration and the UX5-7 enforcement policy |
| Engine compensation models | **NOT releasable** | needs reviewed qualification evidence per engine, version and rate |

**STOP:** PR #99 stays Draft. Waiting for the independent PA architecture gate.
