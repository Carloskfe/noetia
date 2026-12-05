# E-1A-R2: continuous-playback state specification (PA-E1A-12)

**Executable form:** `../harness/seek_controller_v3.py`. **Tests:** `test_r2.py` `PAE1A12` (14) and `PE` (5). **Mutants:** 6.

## 1. Defect (reproduced)

In R1, `timeupdate` updated the estimate only in state `CONFIRMED`. A fresh source played 5 s with `estimate = None`, no highlight and nothing persisted. Normal playback therefore needed a synthetic seek.

## 2. Five layers, kept separate

| # | Layer | Source of truth | Rule |
|---|---|---|---|
| 1 | Initial source readiness | `loadedmetadata` of the **current** element | `source_ready`; events before it are dropped (`before_ready`) |
| 2 | Engine-reported position | last `currentTime` read on a current-element event | `engine_position`; informational; never persisted directly |
| 3 | Confirmed seek completion | a controller-issued request: our `seeking` → `seeked` → settle window (v2 rules) | `seek ∈ {none, pending, confirmed, unconfirmed, cancelled}`; **continuous observations never confirm** (`timeupdate_during_pending` is dropped) |
| 4 | Qualified synchronization accuracy | `qualification-binding/1` | `accuracy` = `unqualified…` / `qualified:<identity>`; independent of 3 |
| 5 | Legitimate continuous-playback persistence | layers 1–3 plus a verified origin | see §4 |

## 3. States and transitions

```
IDLE ─load→ LOADING ─loadedmetadata→ READY ─play→ PLAYING ⇄ PAUSED
                │                       │          │  ↘ waiting → (buffering flag) → playing
                │                       │          │  ↘ buffering > BUFFER_TIMEOUT → STALLED → playing → PLAYING
                │                       │          └→ ended → ENDED
                │ error ×≤3 → recover   └ restore? → resolve_restore → request(…) | RECONCILIATION_REQUIRED
                └ error ×>3 → PLAYBACK_FAILED       (seek pending is a flag, not a state; SEEK_UNCONFIRMED after timeout + one re-issue)
```

| Situation | Behaviour |
|---|---|
| Fresh source, no restore | `READY`, origin `natural_start`, position 0. **No seek is issued** (`req_gen == 0`). |
| Initial engine observations | A `timeupdate` at 0 before play updates `engine_position` only. Nothing is persisted, and `persist_eligible` stays false until progress is observed. |
| Playback begins at zero | `play()` → engine `play` / `playing`. Each `timeupdate` gives an estimate through the observation mapping (unqualified today). |
| Before the first narrated phrase | Highlight `None` (UX-7). Persisted records are **audio-only**, with `phraseIndex = phraseSet = None`. |
| Continuous progression / natural phrase transitions | `navigation_v3.highlight_index`: the last narrated phrase started, in map order. A record is written on each phrase change and every 5 media-seconds. |
| Paused | The estimate freezes; one `paused` record. |
| Buffering (`waiting`) | Highlight frozen (UX-1); persistence suspended. On `playing`, the plausibility baseline is re-set. Above `BUFFER_TIMEOUT` → `STALLED`. |
| Rate change | Approved rates only; the plausibility check uses the current rate. |
| Unexplained jump (position moves beyond elapsed × rate + tolerance without our seek), or an external `seeking` | Origin becomes **unverified**: no persistence and no highlight until the next confirmed controller seek. |
| End of file | `ENDED`; a final `ended` record at the duration; the play intent is cleared. |
| Sync unavailable (no or incompatible map) | No highlight. Records are audio-only with null phrase fields. Nothing is fabricated. |

## 4. Persistence eligibility

`persist_eligible` requires **all** of:
- `source_ready`;
- a verified origin (`natural_start` or `confirmed_seek`);
- no pending seek;
- not buffering;
- an estimate exists;
- the origin is `confirmed_seek`, **or** natural progress has been observed;
- state ∈ {READY, PLAYING, PAUSED, ENDED}.

**Record shape** (feeds `position-contract/4`):
- `streams`: `('audio',)` in audio-only mode or with no phrase; otherwise `('reading','audio')`;
- `seconds`, `bundle`;
- `phraseIndex` and `phraseSet`, both present or both null;
- `why`, `accuracy`, `origin`, `mode`.

**PD-5.** In audio-only listening mode, records name **only** the audio stream. A phrase association is still allowed when sync exists. Tests:
- `test_pd5_audio_only_listening_never_moves_reading`;
- `test_records_are_accepted_by_position_contract_4`, a cross-model check that every controller record is APPLIED by `position_model_v4`.

## 5. Mode changes (P-E)

`set_mode` with a pending seek keeps the (single, latest) intent only if it is **compatible**:
- same element epoch and bundle;
- target within the source duration;
- for a **phrase** intent entering **hybrid**: sync available, and the phrase index still narrated.

Otherwise the intent is **cancelled**: never confirmed and never persisted.

**Open questions for PA/PO** (these are not new UX policies; they define the technical meaning of P-E's "compatible"):

- **Q-R2-1:** is the compatibility definition above the intended one?
- **Q-R2-2:** after a cancellation the engine may already have moved. R2 treats the position as **unverified**, so persistence and highlight pause until the next confirmed seek. The alternatives are a seek back to the last confirmed position, or confirmation by stable observation. Both would add behaviour, so neither is implemented.

## 6. Implementation requirement found here

**Q-R2-3.** OS and lock-screen media controls (MediaSession `seekto` / `seekbackward` / `seekforward`, mobile lock-screen scrubbers) and any native controls produce **external** seeks. Under this specification they make the position unverified. The implementation must therefore route every such handler through `request()`. This is a requirement for the controller gate, not a policy.

## 7. Coordination

The audio-only representation (null phrase fields) conflicts with E-1B-P0's all-or-nothing audio CHECK and with `position_candidates.phraseIndex NOT NULL`. See **D-P1-1 / D-P1-2**.
