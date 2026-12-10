# NEM-027 Mission E-1A: bounded application correction. **Architecture gate (STOP for PA review)**

**Status:** E1A-0 and E1A-1/2 delivered.
- **No application service code is changed.**
- The mission stops at the E1A architecture gate, as §6 of the brief requires.
- The implementation of §7 needs an explicit PA/PO release of this gate. It is **not** self-authorized.

There is no merge, deployment, production or staging access, activation, migration, database mutation or new dependency.

## 1. Isolation (deliverable 1)

| Item | Value |
|---|---|
| Current `main` HEAD | `8f2f294378a8cdc7472f2849ce533981605fcb01` |
| Diagnostic PR #98 HEAD | `7829e4153480b7c8d53551391e93b7bc1bc581ef` (stays Draft; not merged here) |
| Application branch | `nem027/e1a-player-correction`, based on `main` @ `8f2f294` |
| Draft application PR | **#99** (base `main`) |
| Worktree | `/home/carloskfe/Noetia-e1a` (separate from the diagnostic worktree `Noetia-arp0`) |
| Divergence affecting reader, player, progress or sync | **none**: `main` is the diagnostic base, and PR #98 changed no path outside `docs/` (verified with `git diff --name-only`) |
| Cross-branch hygiene | nothing from PR #98 is merged or copied. The supervisor script of PR #98 was **executed** from its worktree for the shared lock and resource log; no file came from there. B.1/C/D-5 documents are referenced by path |

## 2. E1A-0: verified current-main findings (deliverable 2)

See [`e1a0-current-main-findings.md`](e1a0-current-main-findings.md). Executable reproductions on the real modules: [`evidence/e1a0-repro.json`](evidence/e1a0-repro.json).

| Finding | Verified |
|---|---|
| F-1 unmatched phrase → seek 0 (web **and** mobile) | YES |
| F-2 skip interval | **corrected**: web **10 s**, mobile 15 s (C/D-5 said 15 s for web) |
| F-3 universal 0.25 s web offset | YES |
| F-4 different web/mobile position handling | YES (R5, R6) |
| F-5 no seek confirmation | YES |
| F-6 unversioned audio/map association | YES (map overwritten in place; independent caching) |
| F-7 progress persistence | YES (single last-writer-wins register; fed by unconfirmed seek targets; offline replay overwrites newer progress) |

**New on `main`:**
- X-2: mobile skips the resume seek for a 0-start phrase.
- X-3: error recovery from a possibly unconfirmed `currentTime`.
- Downloaded books on mobile load no audio.

## 3. Corrected specifications (deliverables 3, 4, 6)

| Topic | Document | Reference model | Tests |
|---|---|---|---|
| PA-CD-29 event correlation, PA-CD-30 command vs observation, PA-CD-31 phrase-set resume, PA-CD-32 degraded policy, PA-CD-33 recovery | [`specs/seek-controller-v2.md`](specs/seek-controller-v2.md) | `harness/seek_controller.py` | `SeekCorrelation`, `CommandObservation`, `PhraseSetResume`, `Degraded`, `Recovery`, `RatesEofNetwork` |
| PA-B1-01 persistence | [`specs/persistence-v2.md`](specs/persistence-v2.md) | `harness/position_model_v2.py` | `Persistence` (16 tests incl. 100-schedule property check) |
| PA-B1-02 compatibility, rollback, retirement | [`specs/compatibility-contract.md`](specs/compatibility-contract.md) | `harness/compatibility.py` | `Compatibility` (8 tests incl. legacy-client cache simulation) |
| D-1 / D-2 navigation | `specs/seek-controller-v2.md` §7 | `harness/navigation.py` + hand-authored `navigation_vectors.json` | `Navigation` |

**Key corrections:**
- **PA-CD-29:** correlation by instance, source generation (per-load source token), latest command, observed `seeking`, `seeking == false` at `seeked`, and landing within EPS. Closures are not proof. Two commands within EPS are indistinguishable by design, so an older request can never overwrite the latest position.
- **PA-CD-30:** two separately qualified, context-keyed mappings (post-seek, continuous, startup, rate change, reload), never assumed to be inverses. The effective decoded position is absent at runtime.
- **PA-CD-31:** no reuse of an index across phrase sets. Incompatible references are preserved, and a qualified mapping or reconciliation is required. Legacy unbound records are flagged (UX-3).
- **PA-CD-32:** temporary (pending, unconfirmed, buffering) freezes the highlight on the last legitimate estimate and suppresses persistence. Persistent unavailability means audio-only with no fabricated sync. No new permanent UX.
- **PA-CD-33:** recovery from the latest legitimate position per state. The original seek is never replayed after the user advanced. Recovery is a new request; stale source events are dropped; attempts are bounded.
- **PA-B1-01:** independent reading/audio streams (B.1 dropped delayed valid audio writes); candidate identity with revision; phrase-set binding; per-stream offline replay.
- **PA-B1-02:** enforcement only through what legacy clients already consume (audio bundle choice, map present/absent). A naive K2 switch is shown to break legacy clients, while the drained plan does not. K2/K3 remain blocked. Reference-safe retirement and rollback are specified.

## 4. Tests (deliverables 5, 10)

`harness/test_e1a.py`: **53/53 OK** (`evidence/test-e1a.txt`, supervised run in `evidence/resources.jsonl`).

**Coverage of §8 of the brief:**

| Area | Tests |
|---|---|
| Navigation | unmatched selection, consecutive unmatched, chapter boundaries, two-narrated navigation |
| Seeks and events | intentional backward movement, rapid seeks, stale and duplicated events, source replacement, network interruption, rates (all five), near-EOF |
| Persistence | reading/audio ordering, offline replay, ownership and revision conflicts |
| Compatibility | incompatible phrase sets, legacy clients, audio/map mismatch, rollback |

These are **fake-engine structural tests**. Decoded-content qualification is laboratory work (C/D-4/C/D-5) and is not claimed.

**Own defects found while testing, both fixed before commit:**
- the first run had three failures;
- one was a **model defect**: during a pending seek, the highlight fell back to the older seek confirmation instead of the latest continuous estimate;
- two were **test-design errors**: an estimate compared off its sampling instant, and a fault delay that never reached the mid-flight case.

## 5. Unresolved UX decisions (deliverable 7)

See [`ux-decisions.md`](ux-decisions.md):
- U-1…U-4: navigation edge cases;
- UX-1/UX-2: temporary and persistent degraded sync;
- UX-3: legacy progress without phrase-set identity;
- UX-4: the 0.25 s offset;
- UX-5: B.1 PD-1…PD-6;
- UX-6: bundle change in a session;
- UX-7: highlight before the first narrated phrase;
- UX-8: D-2 replacing or adding to the time-skip buttons.

## 6. Implementation inventory, resources, migration (deliverables 8, 9)

**Inventory** ([`implementation-inventory.md`](implementation-inventory.md)): the exact files per work item, with the 0.25 s offset evidence and the transition T-1…T-3.

**No-schema items:**
- shared navigation;
- the seek controller;
- confirmed-only client writes;
- computed compatibility identities and a bundle descriptor.

**STOPPED (schema needed):**
- persistence v2 server (PA-B1-01);
- the full compatibility history, legacy phases, retirement and rollback (PA-B1-02).

These are covered by the bounded [`migration-proposal.md`](migration-proposal.md), which is additive only and needs separate authorization.

**Dependencies:** none new. Python standard library for the models; existing TypeScript/jest for the future application work.

**Resources:** the reference tests take 0.13 s with peak RSS under 25 MiB. No heavy work and no production access.

## 7. Commits

| Commit | Content |
|---|---|
| `f3c6985` | E1A-0 findings + reproductions |
| `7567e00` | reference models and tests |
| *(this commit)* | specifications, UX decisions, migration proposal, implementation inventory, this report |

## 8. Gate

**STOP for independent PA review.**

To release §7, the PA/PO needs to:
1. accept or correct PA-CD-29…33 and the PA-B1-01/02 resolutions;
2. decide U-1…U-4 and UX-1…UX-8, or explicitly defer them;
3. decide the migration proposal: authorize a separate migration mission, or keep persistence and the full compatibility contract stopped;
4. confirm the approval status of the bounded recovery policy (B.1 PP-1/BP-10).

- PA-B1-03 stays **OPEN**.
- FA-2, production audio recovery and engine compensation remain **blocked**.
- K2 activation remains **blocked**.
