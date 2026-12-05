# NEM-027 E-1A-N: Shared Phrase Navigation — completion report

**Status: REVIEW (STOP).**
- Local implementation qualification is complete.
- Draft PR stays open and draft.
- The component is not imported by any reader path. Nothing merged, deployed or activated.
- Independent PA review is required before any further action.

## 0. Summary

**Component.** One pure, deterministic phrase-navigation module, `phrase-navigation.ts`. It exists byte-identically at:
- `services/web/lib/phrase-navigation.ts`
- `services/mobile/src/lib/phrase-navigation.ts`

A parity test in both suites keeps the two copies identical.

**What it does.**
- Classifies phrases as narrated, unmatched or structural.
- Resolves phrase selection (D-1, U-1, U-4).
- Computes the ±2-narrated-phrase step (D-2, U-2, U-3, P-A…P-D).
- Reports control availability (P-B, P-D, UX-8).
- Returns targets carrying canonical identity: array position, the phrase's own `index`, and its own `startTime`. It never performs media operations.

**Qualification.**
- 209 tests per copy; all pass.
- 100% statements, branches, functions and lines on the module.
- Every hand-authored vector matched on the first run. No expected value was changed after the implementation existed.
- 7/7 mutants killed.
- Full web suite: 620/620. Full mobile suite: 388/388.
- Both type-checks pass, lint is clean, and the web production build passes.

**One interpretation needs PA confirmation: Q-N1** (`requirements.md` §6).

## 1. Recorded approval and requirements

See [`requirements.md`](requirements.md). It records:
- PO approval (Option A, 2026-12-05);
- preserved decisions D-1…D-6;
- U-1…U-4, UX-7, UX-8 and P-A…P-D, each with its encoded rule;
- P-E, recorded as a seek-controller dependency and **not implemented**;
- the narrated / unmatched / structural definitions;
- interpretation Q-N1.

## 2. Baseline, branch and isolation

| Item | Verified value |
|---|---|
| `origin/main` | `8f2f294378a8cdc7472f2849ce533981605fcb01`, equal to the reference main |
| PR #98 head | `99817f147720de9b9952b545bea09cab148551d8` (base `docs/audio-reliability-p0-a-base-20261204`), draft, open; untouched |
| PR #99 head | `95e1c8d044daefcd1b9fdcfafb914e6a5dd01004`, equal to the architecture reference; draft, open; untouched |
| PR #100 head | `1d0f8053b32185c9f7fe11002dec06162a9f4aa7` (base PR #99), draft, open; untouched |
| Divergence | none |
| Branch | `nem027/e1a-navigation`, created at `8f2f294` |
| PR base | `nem027/e1a-navigation-base`, a new branch pinned at `8f2f294`. See the isolation note below. |
| PR #99 inputs | consumed by exact commit: the vector files were copied byte-for-byte from `95e1c8d`. Blob ids and sha256 values are in §5.1; the suites re-verify the sha256 on every run. |

**Isolation.**
- `ci.yml` runs only on `pull_request` targeting `main`, and its E2E job targets the production URL (IR-1 finding; fix pending in #64). A PR into `main` would therefore run tests against production.
- So the PR targets an isolated base branch at the same commit, following the PR #98 pattern. Opening the PR triggers no workflow.
- `cd.yml` runs only on push to `main`.

## 3. Implementation inventory (current code, inspected at `8f2f294`)

| Surface | Current behaviour | E-1A-N change |
|---|---|---|
| `web/lib/reader-utils.ts` `phraseAt` / `activePhraseForPlayback` / `seekToPhrase` | Narration is inferred from `endTime > startTime`. Returns −1 before the first timed phrase. `seekToPhrase` adds the 250 ms nudge and returns `0` for an out-of-range index. | none |
| `web/app/(reader)/reader/[id]/page.tsx` | `seekToIndex`, `handlePhraseClick`, `handleConfirmJump`, `handleTapToSync`; ±10 s skip at `:729/:736/:982/:1001`; modes `reading` / `audio` / `escucha-activa` | none (not wired) |
| `mobile/src/hooks/useAudioPlayer.ts` | `skipBack` / `skipForward` (±15 s); `seekToPhrase` seeks to the raw `startTime`; highlight lookup returns 0 before narration (UX-7 gap) | none |
| `mobile/src/screens/reader/ReaderScreen.tsx` | `handlePhrasePress`, seek-on-load | none |
| `api/src/books/sync-map.entity.ts` + `GET /books/:id/sync-map` | Phrases are served whole from jsonb. `exception?: boolean` therefore reaches clients. Aligner exceptions keep `startTime = endTime = 0`. | none |
| Shared code | The pnpm workspace contains only `services/*`. No shared package exists, and web and mobile share no module. | Mirrored module + parity test (§6) |

## 4. The component

**Exports**
- `classifyPhrase`
- `createPhraseNavigator(phrases)`, which returns a frozen snapshot. Building it is O(n); each query is O(log n). It offers `resolveSelection`, `stepNarrated`, `availability`, `kindAt` and `narratedPositions`.
- One-shot wrappers: `resolveSelection`, `stepNarrated`, `navigationAvailability`.
- `NARRATED_STEP = 2`

**Outcomes** (discriminated union, each with an explicit rule string)

| Call | Outcomes |
|---|---|
| selection | `target` (`self` / `D-1` / `U-4`) · `no-seek` (`U-1:no-seek`, `U-4:none-available`) · `unavailable` (`P-D:unavailable`) · `invalid` |
| step | `target` (`D-2`, `U-3`, `P-C`, each optionally `+U-2`) · `no-movement` (`P-A:no-movement`, `P-B:no-movement`, `P-C:none-available`) · `unavailable` (`P-D`) · `time-skip` (`UX-8`, direction only, **no interval**) · `invalid` (`invalid-position` / `-direction` / `-mode`) |
| availability | `controls: 'phrase' \| 'time' \| 'none'` with per-direction enablement (P-B disables the exhausted direction; P-D and audio-only give `'time'`) |

**Precedence**

- **Step:** invalid mode → invalid direction → audio-only (`time-skip`, position ignored) → no narrated phrase (`P-D`) → invalid position.
- **Selection:** `P-D` → invalid position.

**Boundaries kept**
- No media calls.
- No added nudge or offset. The 250 ms offset stays in `seekToPhrase`.
- No manufactured timestamps.
- No new time-skip interval.
- Narration is not inferred from a nonzero start: a phrase that starts at 0 s is narrated (vectors `Q`, `ZeroSingle`).
- Order is canonical map order, never time order (mutant M7).
- No sync-algorithm, packaging, persistence, schema, playback-rate or media-lifecycle change.

## 5. Independent vectors and results

### 5.1 Vector sources

| File | Origin | Role |
|---|---|---|
| `vectors/upstream/navigation_vectors.json` | PR #99 `95e1c8d:…/harness/navigation_vectors.json`, blob `c27c51db…`, sha256 `dbf49193…59396` | 8 select + 9 step vectors. Decided ones are checked verbatim; the 8 `UNDECIDED:*` are resolved below. |
| `vectors/upstream/navigation_vectors_v2.json` | PR #99 `95e1c8d:…/r1/harness/navigation_vectors_v2.json`, blob `06d77728…`, sha256 `97a307c0…f773b` | E-1A-R1 vectors (9 select + 14 step). Decided ones are checked verbatim; the 6 `PROPOSAL:*` are resolved below. |
| `vectors/upstream-resolution.json` | hand-authored from the PO text | Expected outcomes for each formerly open upstream case. The test asserts that each resolution matches the upstream `UNDECIDED`/`PROPOSAL` string exactly, and that no unresolved open case remains. |
| `vectors/navigation_vectors_e1an.json` | hand-authored from the PO text | 39 select, 78 step and 13 availability vectors over 8 fixtures. Each vector is tagged with mission categories 1–14. |

**Independence.**
- The vectors and requirements were committed in `03cf809`, before the implementation commit `3059879`.
- The expected values are decision-derived. None was generated by, or changed after running, the module.
- An additional check compares the module against a separate linear-scan oracle, written in the spec from the rule text, over 300 seeded random maps (more than 5,000 position/direction cases).

### 5.2 Mission categories → evidence

| # | Category | Where |
|---|---|---|
| 1 | ±2 narrated, forward/backward | `Q` 1→7, 7→11, 11→7, 7→1, 12→10; `R` 3↔5; upstream D-2 rows |
| 2 | consecutive unmatched | `Q` i=4/6 (D-1), cur 4/5/6 (U-3, U-3+U-2) |
| 3 | headings / separators | `Q` i=0/3/8/9 (U-4), cur 0/3/8/9 (P-C); `Tail` (none-available) |
| 4 | cross-chapter | `Q` 7→11, 11→7, 10→2, 2→10, cur 8 −1 → 2 |
| 5 | unmatched before first narrated | `R` i=0/1 (U-1), cur 0/1 (P-A) |
| 6 | first / last boundaries | `Q` cur 1 −1, cur 12 +1, cur 0 −1; `R`; `ZeroSingle`; availability rows |
| 7 | fewer than two remain | `Q` 11→12, 2→1; `R` 4→5 / 4→3; `Tail` |
| 8 | empty / no narrated | `Empty`, `AllStructural`, `AllUnmatched` (P-D); audio-only on an empty map |
| 9 | narrated at 0 s | `Q` Z (0–2.5 s) as self, U-4, D-2 and U-2 target; `ZeroSingle` |
| 10 | invalid positions | −1, n, 1.5, NaN, ∞, null, `"2"`; invalid direction (0, ±2, `"1"`, null) and invalid mode (`reading`, `audio`, `""`, null) |
| 11 | repeated / exceptional timing | fixture `X`: duplicate timestamps, zero duration, NaN, negative, end<start, non-monotonic, exception with valid times, string time, missing time, missing type, unknown type, ∞ end, `exception:false` |
| 12 | audio-only | `UX-8:time-skip-mode`, direction preserved, position ignored; availability `'time'` |
| 13 | determinism | three repeated full sweeps over every fixture give identical JSON; frozen inputs are unchanged; the navigator is a snapshot that ignores later source mutation; the navigator is frozen |
| 14 | no seek-to-zero | over every fixture, position (including −1 and n) and direction, every target is a narrated phrase carrying its own `startTime` and `index`. A 0 target occurs only for a phrase that genuinely starts at 0. Maps whose only zero-time phrases are unmatched or structural never yield 0. |

### 5.3 Results (local)

| Run | Result | Evidence |
|---|---|---|
| web `phrase-navigation.spec.ts` | 209/209; module 100/100/100/100 | `evidence/test-web.txt` |
| mobile `phrase-navigation.spec.ts` | 209/209; module 100/100/100/100 | `evidence/test-mobile.txt` |
| mutation check (M1 nonzero-start, M2 step-1, M3 U-1→seek 0, M4 P-C backward, M5 P-B restart, M6 exception ignored, M7 time order) | 7/7 killed (8–57 failing tests each) | `evidence/mutation-check.txt`, `evidence/mutation_check.py` |
| full web / mobile suites | 620/620, 388/388 | `evidence/regression.txt` |
| global coverage gates | still below 80% in both services, as before this change. This is pre-existing red on `main`. Both services move **up** (web stmts 73.43→78.82; mobile 29.61→34.51). | `evidence/regression.txt` |
| type-check | web `tsc` (app + test config) and mobile `tsc` all exit 0 | `evidence/regression.txt` |
| lint (web, new files) | clean | — |
| web `next build` | exit 0 (local, telemetry off, no Sentry DSN) | — |
| mobile build | not applicable locally (EAS cloud) | — |
| E2E | **not run** (forbidden; it targets production) | — |

## 6. Web/mobile consumption strategy

The two apps share no module. The pnpm workspace contains only `services/*`. Mobile's Metro and Jest roots and web's Next and Jest roots each stop at their own service directory.

A genuinely shared package would need new workspace, Metro and Next-transpile configuration. The mission says to STOP before doing that. So the component follows the existing no-new-infrastructure route already proposed in the PR #99 inventory §1: **two byte-identical copies**.

The copies are enforced in two ways:
1. Both specs fail if `services/web/lib/phrase-navigation.ts` and `services/mobile/src/lib/phrase-navigation.ts` differ. The check runs in both services' unit jobs.
2. Both specs run the same vectors from a single canonical location (`docs/reports/nem027-e1a-n-20261205/vectors/`).

Both checks read files across service directories at test time only, which needs a full repository checkout; CI has one. Neither changes any build or bundle.

**Alternative for PA, if a single source is preferred later:** a `packages/phrase-navigation` workspace package. That requires workspace, Metro `watchFolders`, Next `transpilePackages` and lockfile changes. It is not done here, because it would be new build infrastructure.

## 7. Remaining integration dependencies (separately gated; nothing done)

1. **Mode mapping.** Web `escucha-activa` → `hybrid`; `audio` → `audio-only`. `reading` has no step controls. Mobile has an equivalent mapping. The component rejects reader mode names, so the mapping must be explicit.
2. **Current-position source.** The reader's active index is −1 before narration (web) or 0 (mobile, a UX-7 gap). The component treats −1 as `invalid-position`. Integration must define what "current phrase" means before playback starts, for example the selected or resumed text position.
3. **Seek execution.** `target.startTime` goes through the existing seek path:
   - web `seekToPhrase` keeps the unchanged 250 ms nudge (UX-4 / T-1);
   - mobile seeks to the raw start.
   The `seekToPhrase` out-of-range `return 0` must never receive a no-target outcome. Integration must branch on `kind` and not call seek for `no-seek` / `no-movement` / `unavailable` / `invalid`.
4. **Seek controller.** Supersession, confirmation and **P-E** (pending intent across a mode change). The component gives a deterministic re-evaluation under the new mode; compatibility and cancellation belong to the controller mission.
5. **UX-7 highlight.** Mobile highlight returns 0 before the first narrated phrase and must return "none". Web already returns −1.
6. **Controls.** In hybrid mode, replace the ±10 s web buttons (`page.tsx:729/736/982/1001`) and mobile `skipBack`/`skipForward` with phrase steps. Audio-only and P-D keep the existing time skip. Use `availability()` for P-B disabled states. Any new copy follows the 4-file i18n rule.
7. **Selection handlers.** `handlePhraseClick`, `handleConfirmJump`, `handleTapToSync`, mobile `handlePhrasePress`: U-1 and U-4 mean "no seek" in some cases.
8. **Offline maps (mobile).** Confirm that `offline/book-storage.ts` keeps the `exception` field. If it is absent, aligner exceptions still classify as unmatched through their 0/0 timing.
9. **Q-N1 confirmation** (`requirements.md` §6).

## 8. Resource usage

See `evidence/resources.jsonl`. Totals:
- dependency install (offline, from the pnpm store): 6 s;
- peak single-process RSS: 823 MiB (full web jest);
- web build: 90 s;
- mutation check: about 70 s.

All runs were local with `--maxWorkers=2`, one heavy job at a time. There was no network target, no production or staging access, and no paid service.

## 9. Changed files and commits

| Commit | Files |
|---|---|
| `03cf809ef1e44a83b9f6ba30eb22b1997d51a5db` docs: requirements + independent vectors | `docs/reports/nem027-e1a-n-20261205/requirements.md`, `vectors/navigation_vectors_e1an.json`, `vectors/upstream-resolution.json`, `vectors/upstream/navigation_vectors.json`, `vectors/upstream/navigation_vectors_v2.json` |
| `30598793268e86544ed6941d2053e239e3578bda` feat: component (not wired) | `services/web/lib/phrase-navigation.ts`, `services/mobile/src/lib/phrase-navigation.ts` (sha256 `6a01e94e…fd23956`, both), `services/web/tests/unit/lib/phrase-navigation.spec.ts`, `services/mobile/tests/unit/lib/phrase-navigation.spec.ts` |
| report commit (this file; SHA in the PR description) | `docs/reports/nem027-e1a-n-20261205/README.md`, `evidence/*` |

**Not changed:**
- any existing source file;
- `package.json` or lockfiles;
- configs or workflows;
- migrations;
- PRs #98, #99 and #100.

## 10. Mandatory STOP

The PR stays draft and open, targeting `nem027/e1a-navigation-base`.

None of the following was done, and none is authorized:
- reader integration;
- merge;
- deploy;
- activation;
- database work;
- production or staging access;
- any other NEM-027 workstream.

Awaiting independent PA review.
