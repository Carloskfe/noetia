# E-1A-R2: media ownership and disposal specification (PA-E1A-13)

**Executable form:** `../harness/seek_controller_v3.py` (`_release`, `destroy`, the epoch-guarded callbacks, `FakeMediaV3`).

**Tests:** `test_r2.py` `PAE1A13`, 11 tests including the 80-seed randomized single-player test. **Mutants:** 4.

## 1. Defect (reproduced)

On replacement and recovery, R1 created a new element but never paused or released the old one. After `recover()`, **two unpaused elements** existed.

## 2. Single authoritative player

- At most **one** element is audible at any time. If one is audible, it is the controller's current element.
- Only the current element may change application state: estimate, highlight, persistence or seek confirmation.
- The controller never calls a method on a non-current element. Every fake element counts calls made after disposal, and every test asserts that count is zero.

## 3. Replacement protocol (`load`, `recover`, `destroy`), in order

| Step | Operation | Purpose |
|---|---|---|
| a | `removeEventListener` for every controller listener on the old element | the old element loses authority to update state |
| b | `pause()` | stops playback; **rejects a pending `play()` promise with AbortError** |
| c | `removeAttribute('src')` + `load()` (`dispose`) | aborts fetching and releases the media resource (HTML-recommended pattern); later `play()` calls cannot resume it |
| d | advance the ownership **epoch** | invalidates every pending asynchronous operation |
| e | create the new element and attach listeners | then the new lifecycle starts at `LOADING` |

**Defence in depth.**
- Even if a stale handler fires, `on_event` drops any event whose `target` is not the current element.
- Every asynchronous callback captures `(epoch, element)` and does nothing unless the epoch is still current. This covers play-promise fulfilment and rejection, and the deferred resume after a restore.
- The stale-closure hazard, where a deferred callback plays the element it captured, is the specific defect tested by `test_delayed_resume_callback_from_previous_epoch`. Mutant "deferred callback without ownership check" is killed.

## 4. Required cases → tests

| Case | Test |
|---|---|
| Replacing an actively playing element | `test_replacing_an_actively_playing_element` |
| Replacing an element with a pending play request | `test_replacing_an_element_with_a_pending_play_request` (promise rejected AbortError; stale rejection dropped) |
| Delayed events from the previous element | `test_delayed_events_from_previous_element` (7 event types, queued **and** directly invoked; a stale `error` does not trigger recovery) |
| Delayed async callback from the previous epoch | `test_delayed_resume_callback_from_previous_epoch` |
| Replacing an element during buffering | `test_replacing_an_element_during_buffering` |
| Failed source initialization (repeated; then success) | `test_failed_source_initialization`, `test_failed_initialization_then_success` |
| Repeated source replacement | `test_repeated_source_replacement` (20 rapid replacements while playing) |
| Controller destruction | `test_controller_destruction` (commands refused; nothing audible; no later calls) |
| Recovery exhaustion | `test_recovery_exhaustion` (`PLAYBACK_FAILED`; last element released) |
| Randomized | `test_randomized_single_authoritative_player` (80 seeds × 30 operations incl. destroy, stalls, mode changes) |

## 5. Recovery bound

At most `MAX_RECOVERY = 3` recreations. A confirmed seek, or a natural-start READY, resets the count. Exhaustion releases the current element and enters `PLAYBACK_FAILED`: no element, no highlight, no persistence.

## 6. What the reference tests do NOT establish

**Logical guarantees (established by these reference tests):**
- the ordering of operations;
- authority isolation;
- callback invalidation;
- no method call on a released element;
- at most one audible element.

**Not established; needs real-engine qualification per engine and version:**
- that `removeAttribute('src') + load()` actually frees decoder, network and memory resources;
- that the HTTP range connection is closed promptly;
- MediaSession and lock-screen ownership transfer between elements;
- autoplay-policy interaction with a new element (a user-gesture requirement may block the automatic resume after recovery);
- iOS/Android `expo-av` unload semantics (`unloadAsync`), which differ from HTMLMediaElement.

Proposed method: an instrumented harness, part of the controller implementation gate.
