# NEM-027 Checkpoint B.1 — 6. Seek confirmation and overlapping intervals (PA-B04)

**Status: PROPOSED.** It **supersedes** the seek rule in `../b/06-playback-contract.md` §4 ("confirmed iff `s_p ≤ t_land − δ < e_p` and `|t_land − t*| ≤ τ`") and in `../b/diagnostic-followups.md` §5. The resolver definition of `../b/06` §4 (time → phrase) is kept and made exact here.

Executable specification: [`../harness/b1/seek_model.py`](../harness/b1/seek_model.py). 21 deterministic tests cover every case PA-B04 lists [AR] ([`../evidence/b1/seek/unit-tests.txt`](../evidence/b1/seek/unit-tests.txt)). Local map measurement: [`../evidence/b1/seek/local-map-reachability.txt`](../evidence/b1/seek/local-map-reachability.txt) [AR].

## 1. The defect in the Checkpoint B rule

Checkpoint B confirmed a seek when the landing was inside the intended phrase's interval and near the target. With overlapping intervals, the **shared resolver** (greatest start wins) can return another phrase at that landing. The UI then highlights a different phrase while the seek is reported "confirmed", and the position write records the wrong phrase.

Measured on local dev maps [AR] (landing exactly on B's target `s_p + min(0.25, d/2)`):

| Map (local dev, current pipeline) | Narratable timed | B rule confirms while the resolver returns another phrase |
|---|---:|---:|
| Filipenses | 112 | 0 |
| Santiago (es; Spanish Epistle of James — **not** the English "James" book of P-1)¹ | 118 | 0 |
| **Marianela** | 2,208 | **33** |
| Crimen y Castigo | 7,779 | 0 |

## 2. Definitions

| Term | Definition |
|---|---|
| Narratable set `N` | phrases with `type` text (or absent), not `exception`, numeric `0 ≤ s < e` (unchanged) |
| `δ` | one shared highlight/seek offset for both platforms (**BP-8**, open). `t' = t − δ` |
| **Resolver** `resolve(t)` | among `p ∈ N` with `s_p ≤ t' < e_p`: greatest `s`, ties → lowest canonical position. None containing → the latest-ended phrase (greatest `e ≤ t'`, ties greatest `s`, then lowest position). Before every start → none. Intervals are half-open `[s, e)` |
| **Dominating phrase** of `p` | `q ∈ N` with `s_q > s_p`, or `s_q = s_p` and `pos_q < pos_p` |
| **Resolvable region** `R_p` | `[s_p, e_p)` minus the union of `[s_q, e_q)` over dominating `q`: exactly the times inside p's own interval where the resolver returns `p` |
| **`L_min`** | minimum usable piece of `R_p`: `2 × A`, where `A` = per-engine seek landing accuracy (≤ 0.05 s, `../b/diagnostic-followups.md` §5) → **0.10 s** (proposal; measured per engine in C, criterion Q-9; PO-B1-06) |
| **Effective interval** `E_p = [a_p, b_p)` | the **first** maximal sub-interval of `R_p` with length ≥ `L_min` |
| Classes | **REACHABLE** (`E_p` exists) · **SUB_RESOLUTION** (`R_p` non-empty, every piece < `L_min`) · **OBSCURED** (`R_p` empty) |
| Seek target | `t*_p = a_p + min(ν, (b_p − a_p)/2) + δ`, `ν` = nudge (0.25 s web today; one value under BP-8) |
| Tolerance | `τ_p = min(0.25 s, (b_p − a_p)/2)` |

Deterministic overlap handling: these rules are total and order-independent. Array order never matters (`test_unsorted_array_order`). Identical starts resolve to the lower canonical position, so the later phrase of an identical-start pair is reachable only after the earlier one ends (`test_identical_starts_tie_lowest_position`). A fully contained phrase is reachable inside its container's gaps (`test_fully_contained`).

## 3. Confirmation rule

A seek requested for phrase `p` is **CONFIRMED** iff **all** hold:

| # | Condition | Failure status |
|---|---|---|
| 1 | The media layer reported completion of **this** seek operation (web `seeked` for the latest `currentTime` assignment; mobile `setPositionAsync` resolution followed by a status update). Completions of earlier operations are ignored | `STALE_OPERATION` |
| 2 | `|t_land − t*_p| ≤ τ_p` | `UNCONFIRMED_TOLERANCE` |
| 3 | `s_p ≤ t_land − δ < e_p` | `UNCONFIRMED_INTERVAL` |
| 4 | `resolve(t_land) = p` | `UNCONFIRMED_RESOLVER` |
| 5 | The operation id is current **and** the bundle (asset + map version, `05` §2) is the one the seek was planned against | `STALE_OPERATION` / `VERSION_CHANGED` |

Conditions 2–4 together are equivalent to "landing inside `E_p` and near its target". They are checked separately so diagnostics can say which one failed, and so an implementation that drifts from the resolver is caught (`test_resolver_condition_alone_rejects`).

**Effects.** Only `CONFIRMED` produces a position write (`04` §4.6). Every other status writes nothing and keeps the previous confirmed position (D-3). `UNCONFIRMED_TOLERANCE` and `UNCONFIRMED_INTERVAL` are media-level failures: the D-6 bounded path applies (one retry of the same target, then notice + text-only option; never restart at 0). `STALE_OPERATION` and `VERSION_CHANGED` are silently superseded by the newer operation or bundle. Inside `E_p` the resolver returns `p` by construction, and `[t* − τ, t* + τ] ⊆ [a_p, b_p]`. So `UNCONFIRMED_RESOLVER` can occur only at the exact end `b_p` (half-open interval) or when the map differs from the one the target was computed on. It is logged as a defect signal.

## 4. Unreachable phrases: classification and bounded recovery

When `p` is **OBSCURED** or **SUB_RESOLUTION**, no landing can satisfy conditions 2–4 reliably. The client must not claim success:

1. Request status `TARGET_UNREACHABLE` with the class (`test_unreachable_target_never_confirms`).
2. Seek once to `s_p + δ`, where the narration of `p` begins. **Do not retry.** It is a map condition, not a media failure, so there is no D-6 retry loop.
3. Highlight what the resolver returns there (honest display). For an identical-start obscuration that is the **preceding** phrase in canonical order, the same direction as D-1.
4. Write a position only if that seek is confirmed **for the resolved phrase** under §3. Never record `p`.
5. Emit diagnostic `SEEK_TARGET_OBSCURED` / `SEEK_TARGET_SUB_RESOLUTION` (no user content).

**This is a fallback for unrepaired maps only.** For `sync = ready` (validator M-7, §5), every narratable phrase must be REACHABLE, so the fallback never runs on accepted bundles. Timestamps are **never** edited to make a phrase reachable (no clamping, stretching or sorting). An unreachable phrase is an aligner defect fixed in D, or a book that does not reach `sync = ready`.

## 5. Reconciling with "every eligible narrated phrase is reachable and highlightable"

| Requirement | Formal criterion | Where enforced |
|---|---|---|
| Reachable | every `p ∈ N` is REACHABLE (`|E_p| ≥ L_min`) | **New validator M-7**, blocking for `sync = ready`; computed with the shared module on the candidate map |
| Highlightable during continuous playback | the client samples the resolver at least every `Δu` while playing, and every `p ∈ N` has `|E_p| ≥ max(L_min, Δu)`. Web: `requestAnimationFrame` polling of `currentTime` while playing (`timeupdate` fires only every ~250 ms in browsers); mobile: `progressUpdateIntervalMillis ≤ 100`. With `Δu = 0.1 s`, the M-7 threshold covers both | M-7 + client contract (`11` AT-C3) |
| Selectable | selection of any `p ∈ N` yields a confirmed seek to `p` on every engine (AT-C4, sampled + all short phrases) | AT-C4 |
| Honest when not | §4 fallback; M-7 failure keeps the map out of `sync = ready` | M-7 |

**Local evidence [AR]** (resolver and classes as defined above, `L_min = 0.10 s`):

| Map (local dev) | `N` | REACHABLE | SUB_RESOLUTION | OBSCURED | Start-sorted adjacent overlaps (partial / contained / identical start) |
|---|---:|---:|---:|---:|---|
| Filipenses | 112 | 112 | 0 | 0 | 0 / 1 / 0 |
| Santiago (es; Spanish Epistle of James — **not** the English "James" book of P-1)¹ | 118 | 118 | 0 | 0 | 0 / 0 / 0 |
| **Marianela** | 2,208 | 2,201 | 0 | **7** | 274 / 74 / 32 |
| **Crimen y Castigo** | 7,779 | 7,642 | **137** | 0 | 0 / 0 / 0 (138 phrases < 0.10 s; shortest 0.022 s) |

Reading: Marianela's current map fails M-7 (7 obscured phrases), consistent with F31 overlaps. Crimen y Castigo has no overlaps but 137 phrases shorter than the resolution floor. They come from the alignment, not from the resolver. Under D, the aligner either produces intervals that reflect the narration at ≥ 0.10 s, or the threshold is reconsidered **with data** (PO-B1-06). A sub-0.10 s narrated phrase is physically possible (one short word), so this is a real policy question, not a rounding detail. Production maps were not measured [UV]. These are local dev maps from the same pipeline.

¹ *Erratum (G0 follow-up, 2026-12-04):* B.1 originally labelled this row "Santiago (James)". The local map is the Spanish book *Santiago* (`language = es`), not the English *James* (KJV) whose packaging P-1 classified `consistent`. The measurements are unchanged.

## 6. Test coverage (PA-B04 list → reference tests)

| PA-B04 case | Test(s) in `test_seek_model.py` |
|---|---|
| Partially overlapping intervals | `test_partial_overlap`, `test_landing_in_interval_but_resolver_returns_other` |
| Fully contained intervals | `test_fully_contained`, `test_contained_phrase_hidden_by_equal_start_lower_position` |
| Identical start timestamps | `test_identical_starts_tie_lowest_position`, `test_identical_starts_and_ends` |
| Very short phrases | `test_very_short_phrase`, `test_resolver_condition_alone_rejects` |
| Shared offsets | `test_shared_offset` |
| Exact interval boundaries | `test_exact_boundaries`, `test_before_first_and_gap` |
| Rapid consecutive seeks | `test_rapid_consecutive_seeks` |
| Out-of-order seek completion | `test_out_of_order_completion` |
| Chapter transitions | `test_chapter_transition` |
| Asset changes during a seek | `test_asset_change_during_seek` |
| B rule false confirmation (regression) | `test_b_rule_would_confirm_wrong_phrase` |
| Unreachable target never confirmed | `test_unreachable_target_never_confirms` |
| Non-narratable never resolved; unsorted arrays | `test_non_narratable_never_resolved`, `test_unsorted_array_order` |

These become golden vectors for the vendored `reading-sync` module (`../b/04` §5, R3) in both clients (Checkpoint E). Each client test suite must reproduce every status.
