# E-1A: seek controller, corrected specification (PA-CD-29 … PA-CD-33)

**Status:** specification + executable reference model (`../harness/seek_controller.py`) + tests (`../harness/test_e1a.py`). **Not implemented in the application** (architecture gate).

It supersedes C/D-5 `seek-controller-architecture.md` §3 and §5 where they differ; that document stays on PR #98 and is unchanged.

Tests are **fake-engine structural tests**. Decoded-content accuracy remains laboratory qualification (Q-10E/P/U).

## 1. Positions (PA-CD-30)

| Symbol | Meaning | Runtime-observable? | In the controller as |
|---|---|---|---|
| `t_req` | canonical requested position (from navigation rules or the user scrub; the qualified asset timeline) | yes | `pending.canonical` |
| `t_cmd` | engine seek command | yes | `pending.cmd = CommandMap(t_req, 'post-seek')` |
| `t_obs` | observed engine clock (`currentTime` / `positionMillis`) | yes | read at event-handling time |
| `t_eff` | effective decoded-content position | **no: laboratory only** | **absent by design** (a test asserts no such field exists) |
| `t_est` | estimated canonical playback position | yes, as an estimate | `confirmed.canonical` after a seek; `estimate` during playback, = `ObservationMap(t_obs, context)` |

**Two mappings, never assumed to be inverses:**
- `CommandMap.to_engine(canonical, context)` corrects **seek commands**.
- `ObservationMap.to_canonical(engine, context)` interprets the **engine clock**.

Each is separately qualified and keyed by **context**:

| Context | When |
|---|---|
| `post-seek` | the first observation after a confirmed seek |
| `continuous` | ordinary playback |
| `startup` | playback from 0 before any seek |
| `rate-change` | the first observations after a playback-rate change |
| `reload` | after a source (re)load |

**Default for both: identity, `qualified = false`.** No compensation model is introduced in E-1A. C/D-5 C5-F1 shows why a single constant would be wrong: Chromium's post-seek offset is bimodal and position-dependent. Test: `CommandObservation.test_non_inverse_mappings_are_applied_independently` (command +50 ms, post-seek observation −24 ms, continuous 0: each applied in its own context).

## 2. Event correlation (PA-CD-29)

HTMLMediaElement events carry no request identity. **A closure that captures a sequence number does not prove that a later event belongs to that request.** The controller therefore correlates **state**:

| Element | Mechanism |
|---|---|
| Player-instance identity | each controller instance has its own id; listeners are bound per instance |
| Source generation | `source_gen` increments on every source assignment. The event's `currentSrc` must equal that generation's source token (the token includes a per-load nonce). Otherwise the event is dropped as `stale_source`. A pending seek is superseded by a source change |
| Request generation | `req_gen` increments per command; only the **latest** pending command can be confirmed |
| Latest command target | `pending.cmd` |
| Seeking state | a `seeking` event observed **after** the command while the element's official position equals `t_cmd` (start of *our* seek); at `seeked` handling, `element.seeking` must be **false** (no newer seek in flight) |
| Observed position | `\|currentTime − t_cmd\| ≤ EPS` (EPS = 0.10 s: frame snapping; not an accuracy claim) |
| Bounded handling | ≤ 50 `seeked` events per request; confirmation timeout 3 s (10 s while buffering); one re-issue; then `SEEK_UNCONFIRMED` |
| Explicit supersession | a new request, a source change, or a recovery replaces the pending command; drops are counted by reason |

**Confirmation predicate:**

> same source generation ∧ latest pending command ∧ our `seeking` seen ∧ `seeking == false` ∧ landing within EPS of `t_cmd`

**Residual ambiguity, accepted by design.** Two commands within EPS of each other are indistinguishable. Confirming either yields a position equal, within EPS, to the latest command. So **no older request can overwrite the latest legitimate position.**

The confirmed position is always derived from the latest command's observation, never from an older request's target. An engine that violated the `seeking` semantics could confirm early, but still only at the latest target.

**Tests:**
- `SeekCorrelation.test_rapid_consecutive_seeks_latest_wins`: three requests; only request 3 is confirmed.
- `test_late_stale_seeked_from_aborted_request_is_dropped`: a stale `seeked` arriving mid-flight is dropped as `newer_seek_in_flight`.
- `test_stale_seeked_after_latest_confirmed_never_overwrites`
- `test_duplicated_events`
- `test_source_replacement_invalidates_pending_and_old_events`
- `test_landing_mismatch_is_not_confirmed`

## 3. Phrase-set compatibility on resume (PA-CD-31)

`resume_reference(saved, current, mapping, legacy_policy)`:

| Saved reference | Current phrase set | Result |
|---|---|---|
| bound, same `phraseSetId` | — | `COMPATIBLE` → the phrase, or D-1 within **this** phrase set |
| bound, different `phraseSetId`, no mapping | — | `INCOMPATIBLE_RECONCILIATION_REQUIRED`, **no seek**, saved reference returned untouched (preserved) |
| bound, different, qualified mapping old → new | — | `MAPPED` (target from the mapping, then D-1 in the new set), or `INCOMPATIBLE_NO_COUNTERPART` |
| unbound (today's records: index only) | — | `LEGACY_UNVERIFIED` (resolve as today, **flagged**) **or** `LEGACY_UNVERIFIED_RECONCILE`, per PO decision **UX-3** |

**A replacement phrase is never guessed across phrase sets.** Persistence keeps the old-set reference as a candidate until reconciliation (`persistence-v2.md` C-4).

Tests: `PhraseSetResume.*`.

## 4. Degraded synchronization (PA-CD-32)

| Condition | Class | Highlight | Persistence | Exit |
|---|---|---|---|---|
| `SEEK_PENDING` | temporary | frozen at the latest legitimate estimate (never the pending target; `timeupdate` dropped) | suppressed | confirmation |
| `SEEK_UNCONFIRMED` (timeout after one re-issue) | temporary, bounded | frozen at the latest legitimate estimate | suppressed | the next confirmed seek |
| buffering (`waiting`) | temporary | frozen | suppressed while pending | `playing` |
| map absent / incompatible bundle / incompatible phrase set (`sync_available = false`) | **persistent** | **none** (no fabricated phrase sync) | audio seconds only, flagged `sync: false` | a compatible bundle |
| more than 3 recovery attempts | persistent playback failure | — | last legitimate position kept | user action |

**Recovery policy.** The bounded recovery and audio-only behaviour reuse the B.1 proposal (PP-1/BP-10). **Its approval status must be confirmed by PA**; it is not self-asserted here. A **new permanent degraded-sync UX is not introduced**; the alternatives are in `../ux-decisions.md` (UX-1, UX-2).

Tests:
- `SeekCorrelation.test_pending_freezes_highlight_and_persistence`
- `RatesEofNetwork.test_stall_extends_timeout_then_unconfirmed_keeps_last_confirmed`
- `Degraded.test_audio_only_when_map_incompatible`

## 5. Recovery position (PA-CD-33)

| Interruption state | Recovery target | Rationale |
|---|---|---|
| 1. during an active seek (pending, unconfirmed) | the **pending** canonical target | it is the latest user intent; the user cannot have advanced past an unconfirmed seek |
| 2. during continuous playback | the **last continuous estimate** | the user has legitimately advanced; the original seek request is **never** replayed |
| 3. while paused | the paused estimate | |
| 4. source reload after a bundle change | `translate(target)` per the compatibility contract (K0/K1: same canonical seconds; otherwise phrase-based via PA-CD-31; `None` → `RESUME_INCOMPATIBLE`, no seek) | |

**The recovery seek is a new request** (new generation). Events of the previous source are dropped as `stale_source`. Attempts are bounded (3), then `PLAYBACK_FAILED` with the last legitimate position kept.

**Fixes current-main X-3.** Recovery used the possibly unconfirmed `currentTime`.

Tests: `Recovery.*`, including stale events after a reload, a source refresh during a pending seek, and bounded attempts.

## 6. Rates, EOF, network

- **Rates 0.75 / 1 / 1.25 / 1.5 / 2:** canonical targets are never rescaled. The rate affects only the engine clock's advance (`test_rate_invariance` for all five rates; other rates rejected).
- **Near EOF:** requests clamp to [0, duration]. A landing at EOF confirms once, and there is no restart loop (`test_near_eof_seek_confirms_without_restart_loop`).
- **Network stall:** the bound is extended, then one re-issue, then `SEEK_UNCONFIRMED`. The last legitimate position is kept, and the target is never persisted (`test_stall_…`).

## 7. Navigation input (D-1 / D-2)

`../harness/navigation.py` with hand-authored vectors `navigation_vectors.json`. The model never seeks to 0 for an unmatched phrase. Unapproved cases return `UNDECIDED:U-1…U-4` (see `../ux-decisions.md`).

**Requested position = the stored `startTime`.** The 0.25 s web offset is **not** reproduced in the model. Its fate is decision **UX-4**, and the offset stays unchanged in the application until decided (`../implementation-inventory.md` §3).
