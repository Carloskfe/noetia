# NEM-027 Mission E-1A-R2: targeted seek architecture corrections. **STOP for independent PA architecture review**

**Status**
- PA-E1A-10…13 and DEP-1 are resolved in **versioned successor** reference models and specifications.
- The E-1A and E-1A-R1 reports, models, tests and evidence are **unchanged** (historical).
- **The seek-controller implementation gate stays CLOSED.**
- PR #99 stays **Draft**.
- No application service change, database access, migration, production or staging access, compensation activation, merge or deployment.

Reference-model PASS = **structural evidence only** (fake engine, in-memory persistence).

**Authority:** PO Option A, 2026-12-05. **Branch:** `nem027/e1a-player-correction`. **Reviewed HEAD:** `95e1c8d044daefcd1b9fdcfafb914e6a5dd01004`; verified as the live head before work began.

## 1. Deliverables index

| # | Deliverable | Location |
|---|---|---|
| 1 | PO decision register (PD-1…PD-6, P-A…P-E, UX-5 extent) | [`decisions-register-v2.md`](decisions-register-v2.md) |
| 2 | Findings-resolution register (PA-E1A-10…13, DEP-1, R2-F1…F8, §8 review) | [`findings-resolution.md`](findings-resolution.md) |
| 3 | Corrected reference models | `harness/qualification.py`, `harness/bundle_relation.py`, `harness/seek_controller_v3.py`, `harness/position_model_v4.py`, `harness/navigation_v3.py`, `harness/compatibility_v3.py` |
| 4 | Exact qualification-binding contract | [`specs/qualification-binding.md`](specs/qualification-binding.md) |
| 5 | Exact bundle-relation contract | [`specs/bundle-relation.md`](specs/bundle-relation.md) |
| 6 | Continuous-playback state specification | [`specs/continuous-playback.md`](specs/continuous-playback.md) |
| 7 | Media ownership and disposal specification | [`specs/media-ownership.md`](specs/media-ownership.md) |
| 8 | Updated position and integer contracts | [`contracts-v4.md`](contracts-v4.md) |
| 9 | Independent tests and evidence | `harness/test_r2.py`, `harness/mutation_check_r2.py`, `harness/r1_defect_demonstration.py`, `harness/replay_after_purge_demo.py`, `evidence/` |
| 10 | E-1B-P1 dependency register | [`e1b-p1-dependency-register.md`](e1b-p1-dependency-register.md) |
| 11 | Changed-file inventory and SHAs | §4 |
| 12 | Recommendation for individual implementation gates | §5 |

## 2. Results (local; `python3 -I`, Python 3.14.4)

| Suite | Result | Evidence |
|---|---|---|
| **R2 adversarial** (`test_r2.py`) | **83/83 pass** | `evidence/test-r2.txt` |
| R2 first run | **80/83**: 3 failures, all **test-authoring errors**, not model defects. Two backward-step expectations were mis-derived (narrated order [2,4,5,6] gives 6→4 and 5→2). Two mapping-output fixtures called `float()`, which does not exist in the empty sandbox builtins, so they exercised `execution_error` instead of output validation. Fixed in the tests; the models are unchanged. | `evidence/test-r2-first-run.txt` |
| **R2 targeted mutation check** | **33/33 killed** (PA-10: 6, PA-11: 5, PA-12 + PD-5: 6, PA-13: 4, P-E: 2, DEP-1: 6, idempotency: 1, PD-6: 1, navigation/UX-7: 2) | `evidence/mutation-check-r2.txt` |
| Historical E-1A (`test_e1a.py`) | **53/53** (re-run, unchanged) | `evidence/regression-test-e1a.txt` |
| Historical E-1A-R1 (`test_r1.py`) | **54/54** (re-run, unchanged) | `evidence/regression-test-r1.txt` |
| Historical mutation cases (R1) | **12/12 killed** (re-run, unchanged) | `evidence/regression-mutation-check-r1.txt` |
| PA findings reproduced on the unchanged R1 models | **6/6** (PA-10, 11, 12, 13, DEP-1, R2-F2) | `evidence/r1-defect-demonstration.txt` |
| Replay after a reconciliation purge (E-1B-P0 claim check) | resurrects a resolved candidate; no overwrite | `evidence/replay-after-purge.txt` |

**Resources** (`evidence/resources.jsonl`):

| Run | Wall time | Peak RSS |
|---|---|---|
| R2 suite | 0.27 s | 28 MiB |
| R2 mutation run | 9.4 s | 30 MiB |
| R1 mutation run | 5.6 s | 26 MiB |

There were no services, containers or network access.

## 3. Summary of corrections

**PA-E1A-10** (`specs/qualification-binding.md`)
- PA approves an immutable **identity digest**, never an evidence hash.
- The source and params digests are recomputed on every call, and the function is compiled from the verified bytes.
- Engine, version, asset class, sample rate, context, rate and scope must match. The output is bounded.
- The approved set is **empty**: no compensation model exists or is activated.

**PA-E1A-11** (`specs/bundle-relation.md`)
- A relation is bound to the **directed full-descriptor pair**, the translation implementation, params, mapping digest and scope.
- Reversed, reused, altered or missing relations → `RECONCILIATION_REQUIRED`, with the historical reference preserved and no seek.
- Mapped targets must be narrated phrases, so there is never a 0 s guess.

**PA-E1A-12** (`specs/continuous-playback.md`)
- A fresh source plays, highlights (UX-7) and persists **without a synthetic seek**.
- Five layers are separate: readiness, engine position, seek confirmation, accuracy, persistence eligibility.
- Continuous observations never confirm a pending seek.
- With sync unavailable, progress is audio-only with null phrase fields, and PD-5 holds.

**PA-E1A-13** (`specs/media-ownership.md`)
- A single authoritative player, released in order: listener → pause → src removal + load → epoch.
- Epoch-guarded callbacks; destroy; recovery bound.
- Logical guarantees are separated from real-engine resource release, which still needs qualification.

**DEP-1** (`contracts-v4.md` X-1/X-2)
- 0…2,147,483,647 with strict typing.
- Every counter's exhaustion is specified and tested: maximum, final legal increment, overflow attempt, invalid types and recovery.
- No wrap or reuse.
- A client sequence reset never cures server exhaustion.
- Revision comparison is structured, with no sums.

## 4. Changed files and commits

All files are new, under `docs/reports/nem027-e1a-20261204/r2/`. **No earlier file is modified, and no `services/` file is touched.**

| Commit | Content |
|---|---|
| `c42f03394b720b1a3a076f42868e93d9683413d5` | `harness/{qualification, bundle_relation, seek_controller_v3, position_model_v4, navigation_v3, compatibility_v3, test_r2, mutation_check_r2, r1_defect_demonstration}.py`, `vectors/e1an-upstream-resolution.json` (verbatim from E-1A-N `a891a61`, sha256 `7c401cb4…f8991`), `evidence/*` (8 files) |
| *(this commit; SHA in the PR comment)* | `README.md`, `decisions-register-v2.md`, `findings-resolution.md`, `contracts-v4.md`, `e1b-p1-dependency-register.md`, `specs/{qualification-binding, bundle-relation, continuous-playback, media-ownership}.md`, `harness/replay_after_purge_demo.py`, `evidence/replay-after-purge.txt` |

## 5. Recommendation for subsequent individual implementation gates (for PA/PO; nothing is released here)

| Gate | Recommendation | Conditions |
|---|---|---|
| **E-1A-N navigation integration** (PR #101 component into the readers) | **ready for a separate integration mission** after PA accepts E-1A-N | Q-N1; mode mapping; UX-7 mobile fix; branch on outcome `kind` before any seek |
| **Seek controller, client-side** (v3: continuous playback, ownership/disposal, P-E, identity mappings only, relation-gated restore) | **ready to be scoped as its own mission after PA accepts R2**; the implementation gate stays closed until then | Q-R2-1/2/3 answered; an instrumented real-engine harness for disposal and seek events (Chromium, Firefox, WebKit, expo-av); UX-4 step T-1 only; UX-2 notice via the 4-file i18n rule; no qualification identity approved |
| Confirmed-only client writes through the existing progress endpoint | **ready** (no schema) | unchanged from R1; adopt the v3 eligibility rules |
| Engine compensation models | **NOT releasable** | needs reviewed identity digests (FA-1, Q-10E evidence) and a separate PA/PO approval |
| Compatibility no-schema subset (descriptors, computed identities) | ready after PA acceptance | relation approval needs D-P1-3 |
| Persistence v4 server, candidates, reconcile | **NOT releasable** | E-1B-P1 coordination on D-P1-1…8; E-1B-I1 migration; retention decision D-P1-6 |
| K2 / K3 activation, `enforce` | **blocked** | PD-6 separate PO authorization; adoption evidence |

## 6. Mandatory STOP

PR #99 stays open and draft.

**Coordination items to STOP on:** D-P1-1, -2, -3, -4, -6, -7 and -8 with E-1B-P1. That mission does not yet exist, and nothing in E-1B was changed.

**Awaiting:**
- independent PA architecture review;
- answers to Q-R2-1…3 and D-P1-5.
