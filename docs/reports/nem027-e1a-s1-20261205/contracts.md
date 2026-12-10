# NEM-027 E-1A-S1: controller contracts

Executable form: `services/web/lib/playback/` and `services/mobile/src/lib/playback/`. `contracts.ts`, `compatibility.ts`
and `seek-controller.ts` are byte-identical on both platforms, and a test enforces it. Only the media adapter differs.

## 1. Five separate layers

| Layer | Output | Established only by |
|---|---|---|
| Source readiness | `sourceReady` | `ready` from the current engine |
| Engine position | `enginePosition` | reading the engine. For the scrubber; never persist it |
| Seek confirmation | `seek` | section 3 |
| Synchronization accuracy | `accuracy` | nothing today: always `unqualified` |
| Persistence eligibility | `eligibility`, `onEligiblePosition` | section 5 |

## 2. States

```
IDLE → LOADING → READY → PLAYING ⇄ PAUSED → ENDED
          │        │        └→ STALLED (no data for 10 s) → PLAYING
          │        └ pending seek → confirmed | SEEK_UNCONFIRMED (one retry, then stop)
          ├ saved position from another bundle → RECONCILIATION_REQUIRED
          └ error → recover (at most 3) → PLAYBACK_FAILED
any → DESTROYED
```
A pending seek is a layer, not a state. `load()` is the way out of `PLAYBACK_FAILED` and `RECONCILIATION_REQUIRED`.

## 3. Seek confirmation

A request is confirmed only if all of these hold:
1. it is the latest request, on the current engine;
2. its own `seeking` was seen;
3. the engine then reported `seeked` with no newer seek in flight;
4. the position is within 0.10 s of the target (plus elapsed playing time, if it was playing);
5. the position is still consistent 0.15 s later.

Timeout 3 s (10 s while buffering), one retry, then `unconfirmed`. These are provisional mechanics from R2. They are
**not** evidence of synchronization accuracy, and the separate accuracy criterion is unchanged.

## 4. Ownership

- One adapter owns one source and one engine object, and is never reused.
- Replacement, recovery and destruction: authority is withdrawn first, then listeners are detached, playback stops and
  resources are released. The new source starts only when the old engine is silent.
- Every callback carries the epoch it belongs to and is ignored once that epoch is over.
- The last legitimate position survives as `historicalReference`, with its full descriptor.
- Recovery target, in order: the latest pending intent; the last legitimate position; a restore that never ran.
  An unverified position is never used.

## 5. Persistence eligibility

The controller never writes. `onEligiblePosition(position, trigger)` reports a position the caller **may** persist, and
`eligibility.blocks` says why the current one may not be.

Eligible = source ready, state READY/PLAYING/PAUSED/ENDED, verified origin, no pending seek, not buffering, and for
natural playback some real progress. Triggers: `confirmed`, `continuous` (phrase change or 5 s), `paused`, `ended`.

| Field | Rule |
|---|---|
| `streams` | the only streams the write may move. `['audio']` in audio-only mode or without a phrase |
| `phraseIndex`, `phraseSet` | both set or both null. `phraseIndex` is the canonical index, never the array position |
| `accuracy` | `unqualified`; store it, do not hide it |

This feeds `position-contract/4` (E-1B). Protocol 2 is not implemented or assumed. The current endpoint accepts only
`{ phraseIndex }`: it cannot hold an audio-only position, so such positions must not be sent to it.

## 6. Contract for the combined integration with E-1A-NI

A separately reviewed checkpoint. Nothing here is wired in.

| E-1A-NI provides (PR #101) | Controller call |
|---|---|
| `navigator.narratedPositions` + `resolveSelection(position)` → `{ position, phraseIndex, startTime }` | `bundle.narrated`, in map order, one entry per outcome of kind `target`. If any narrated phrase has an unsafe identity, or none is narrated, pass `null` |
| outcome `target` from selection or a phrase step | `requestPhrase(target)` |
| `skip-time` | `skipTime(±interval)`; the interval stays with the platform (10 s web, 15 s mobile) |
| `no-seek`, `no-movement`, `invalid`, `unavailable` | **no call** |
| current phrase for a step | `(snapshot().pendingPhrase ?? snapshot().highlight)?.position ?? -1` |
| `ReadingMode` `hybrid` / `audio-only` | `setMode` |
| `ReadingMode` `text-only` | to decide at the checkpoint. If audio keeps playing behind text-only reading, `audio-only` is the safe mapping: audio then never moves the reading position |

Also required there:
- Remove the page's own `currentTime` writes, its `timeupdate`/`error` handlers and its deferred seek; mobile: replace
  `useAudioPlayer`. Two owners would break section 4.
- A refused request has a `reason`. `not_ready` means: ask again once `sourceReady`.
- `playBlocked` needs a visible play button. A **new** audio element after recovery may need a user gesture.
- Supply `refreshUrl` (presigned URLs expire).
- The production API supplies no descriptors. Until it does, no saved position can be restored through `load(…, restore)`
  without inventing an identity.
- `startTime` values are used as stored. Dropping the 250 ms offset is a separate decision ([`offset-250ms.md`](offset-250ms.md)).

This resolves NI's SC-1, SC-2, SC-4 and SC-5 once integrated. SC-3 disappears only when the offset does.

## 7. Differences from the R2 reference model

Each keeps or tightens the R2 guarantee.

| # | Difference | Reason |
|---|---|---|
| 1 | Recovery count resets after 5 s of real progress or a confirmed **user** request, not after every confirmed restore | R2's rule allows endless recovery when each attempt lands and then fails |
| 2 | A restore interrupted by a load error is retried with its saved position | R2 loses it and starts at 0 |
| 3 | Requests clamp to the qualified duration, not the engine's | an MP3 header may report one chapter; clamping to it would confirm a place nobody chose |
| 4 | While playing, landing and settling allow for elapsed time | a page busy for over 100 ms would otherwise retry a good seek audibly |
| 5 | Jump detection uses the furthest expected position, not the last sample | statuses delivered in a burst after a busy period are not jumps |
| 6 | "Playing but not moving for 1 s" counts as buffering | Firefox can stop with no event and a `readyState` that still claims data |
| 7 | One automatic return after a P-E cancellation | Q-R2-2 |
| 8 | A confirmed phrase request owns the highlight if it lands up to 0.10 s short | engines round; otherwise the previous phrase would light up |
| 9 | Play at the end is an explicit request to 0 | engines differ |
| 10 | Phrase-mapping relations (K2/K3) are always refused | not activated |
| 11 | No code registry for compensation models | none is approved; the identity is hard-wired, which is stricter |
| 12 | In hybrid mode a phrase target must belong to the loaded map | a stale target must not be followed by time alone |

**Accepted slack of #5:** after a stall, a forward jump no longer than the stall is not detected by the jump check alone.
On web an external seek is still caught by its `seeking` event.
