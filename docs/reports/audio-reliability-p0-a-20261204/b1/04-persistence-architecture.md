# NEM-027 Checkpoint B.1 — 4. Revised persistence architecture (PA-B02, D-3, D-4)

**Status: PROPOSED. Not implemented, not authorized.** It needs an additive migration and an API contract change (protected reader data), each with separate PA review and PO authorization. It **supersedes** `../b/06-playback-contract.md` §6 "Write envelope" (corrected event time, O-2) and `../b/05-alternatives-tradeoffs.md` §4. Field and endpoint names are proposals, not approved schema (D-3).

Executable specification: [`../harness/b1/position_model.py`](../harness/b1/position_model.py) with 19 deterministic tests, including 200 seeded adversarial schedules and a clock-independence check over 100 seeds × 4 clock configurations. All pass [AR] ([`../evidence/b1/persistence/tests.txt`](../evidence/b1/persistence/tests.txt)).

## 1. Why the Checkpoint B mechanism fails

B proposed `correctedTime = eventTime + (serverReceivedAt − clientSentAt)`. The difference contains **network transit time**, not only clock skew. A write delayed in transit gets a later corrected time:

| | True action time | Sent | Received | Corrected (B) |
|---|---:|---:|---:|---:|
| Device A (older action, delayed 10 s) | 100 | 100 | 110 | **110** |
| Device B (newer action, no delay) | 105 | 105 | 105 | 105 |

The older action wins, which violates D-4. Reproduced by `test_b_skew_formula_lets_a_delayed_older_write_win` [AR]. More generally, **no timestamp scheme can order independent actions on different devices**: devices share no clock, and transit delay cannot be told apart from skew. Ordering must come from **causality the server observes**, and the cases where causality is unknown must be surfaced instead of guessed.

## 2. Current state [SC]

| Fact | Source |
|---|---|
| One row per (user, book): `reading_progress.phraseIndex`, `updatedAt` | `books/reading-progress.entity.ts` |
| `POST /books/:id/progress {phraseIndex}`: read-then-save, unconditional last write wins, no validation of range | `books.controller.ts:274-283`, `reading-progress.service.ts:16-24` |
| Mobile offline queue: a set of book ids with a single latest copy each; replayed with `updatedAt`, which the server ignores | `mobile/src/offline/progress-storage.ts`, `offline/sync.ts:56-69` |
| Clients send `X-Client-Type: mobile` but **no app or protocol version** | `mobile/src/api/client.ts:11` |
| No audio position anywhere | F12 |

## 3. Alternatives and trade-offs

| # | Mechanism | Delayed online request | Stale offline replay | Concurrent devices | Idempotency | Backward moves | Clock-free | Verdict |
|---|---|---|---|---|---|---|---|---|
| T-1 | Client timestamps (± skew correction): B's O-2 | ✗ transit delay misorders | ✗ device clocks decide | ✗ | needs `opId` table | ✓ | ✗ | **Rejected** (§1) |
| T-2 | Hybrid logical clocks | ✓ same device | ✗ independent offline actions still ordered by physical time | ✗ | needs table | ✓ | ✗ | Rejected: hides concurrency |
| T-3 | Furthest position wins | — | — | — | — | ✗ | ✓ | **Prohibited (D-4)** |
| T-4 | Server revision + compare-and-set only (B's O-1) | ✓ rejected if stale | ✓ detected | ✗ every write from a second open device conflicts; pipelined writes from **one** device conflict with each other | partial | ✓ | ✓ | Rejected alone: too many false conflicts, no per-device order |
| T-5 | Version vectors per device | ✓ | ✓ detects concurrency exactly | ✓ detects | ✓ | ✓ | ✓ | Correct but heavier than needed: one server serialises all writes, so a single counter gives the same detection power (§4.4) |
| **T-6** | **Server-issued session generation + per-session sequence + revision base for offline + conflict candidates** | ✓ | ✓ | ✓ explicit takeover | ✓ no dedup table | ✓ | ✓ | **Recommended** |
| T-7 | T-6 plus a prompt on every takeover | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | UX variant of T-6 → PO policy (PD-1) |

## 4. Recommended mechanism (T-6)

### 4.1 Concepts

| Concept | Owner | Meaning |
|---|---|---|
| **Record** | server | One per (user, book): `rev`, `gen`, `owner`, `ownerSeq`, `ownerLastOp`, `legacyOnly`, `reading`, `audio`, `candidates` |
| **Revision `rev`** | server | Increments on every applied change. Used by offline reconciliation (compare-and-set) and by resolve-candidate |
| **Session generation `gen`** | server | Increments on every **claim**. A claim is made by the **first explicit user interaction** (play, page turn, phrase selection, scroll) after the reader loads or returns to the foreground. Passive loads never claim. The claimant (device + instance, e.g. a browser tab) becomes the only writer for that generation |
| **Sequence `seq`** | client | Per session instance, strictly increasing, assigned **when the user acts**. Retries reuse it. Gives per-device causal order and idempotency |
| **`opId`** | client | Random id of a write (diagnostics, duplicate detection of the last applied op) |
| **Conflict candidate** | server | A position that could not be ordered safely: a superseded session's write, an offline batch whose base is stale, or a legacy write after protocol-2 use. Kept as the **latest per device**, never applied automatically |
| **Device time** | client | Carried for display only ("about 2 h ago on your phone"). **Never read by any ordering rule** |

### 4.2 Positions (D-3)

`reading = {phraseIndex}`; `audio = {phraseIndex, seconds, bundle}`, where `bundle` = the playback bundle id the seconds refer to (`05` §2). Kinds of write:

| Kind | Changes | Used when |
|---|---|---|
| `hybrid` | `reading` **and** `audio`, in one transaction; `audio.phraseIndex` must equal `reading.phraseIndex` | Escucha Activa (shared position, D-3) after a **confirmed** position (`06`) |
| `reading` | `reading` only — **never** `audio` | Text-only reading (D-3) |
| `audio` | `audio` only | Audio-only listening when sync is unavailable (policy PP-1/BP-10; PD-5 asks the PO whether audio-only should also move `reading`) |

### 4.3 Server rules (every operation is one transaction: `SELECT … FOR UPDATE` on the record)

| Operation | Precondition | Effect | Result |
|---|---|---|---|
| **claim**(device, instance, observedGen, force) | `observedGen = gen` | `gen += 1`; owner := (device, instance); `ownerSeq := 0`; `legacyOnly := false` | `CLAIMED {gen, state}` |
| | `observedGen < gen` (another session claimed after the client's knowledge: stale tab, delayed claim) | none | `CONTENDED {state}` → client shows the reconciliation choice (PD-1). If the user chooses to continue here, the client claims again with the `gen` it has just read (`force` only records, for diagnostics, that the claim followed a reconciliation choice; it grants nothing) |
| | `observedGen > gen` | none | `REJECTED` (forged or corrupt) |
| **write**(device, instance, gen, seq, opId, kind, positions) | validation: kind known; phrase index in `[0, mapLength)`; `seconds ≥ 0` and ≤ bundle duration + 2 s; `bundle` present for audio; hybrid indices equal | — | `400` on failure |
| | `gen < record.gen` or owner ≠ (device, instance) | candidate[device] := positions (`superseded_session`) | `SESSION_SUPERSEDED {state}` — **not applied** |
| | `seq ≤ ownerSeq` and `opId = ownerLastOp` | none | `DUPLICATE {rev}` (retry of the applied op) |
| | `seq ≤ ownerSeq`, other `opId` | none | `STALE_SEQUENCE` — a later action of the same session is already applied, so dropping this one loses nothing |
| | otherwise | apply by kind (atomic); `rev += 1`; `ownerSeq := seq`; `ownerLastOp := opId`; candidate[device] removed (the device has moved on) | `APPLIED {rev}` |
| **reconcile**(device, offlineSession, baseRev, ops[]) | `(device, offlineSession)` already processed | none | stored result as `DUPLICATE` |
| | `rev = baseRev` (nothing written since the device last synced) | apply the **last** op of each kind, in one transaction (the last `reading`-affecting op sets `reading`; the last `audio`-affecting op sets `audio`); `rev += 1` | `APPLIED {rev}` |
| | `rev ≠ baseRev` (someone wrote while the device was offline; order unknowable) | candidate[device] := final offline positions (`offline_conflict`, with `baseRev`) | `CONFLICT {state}` — **authoritative unchanged** |
| **legacyWrite**(phraseIndex) — old clients | `legacyOnly` (no protocol-2 client has ever claimed or written for this record) | `reading := phraseIndex`; `rev += 1` (today's behaviour) | `200` with the old response shape |
| | otherwise | candidate[legacy-device] := `reading` | `200` with the old response shape; **not applied** |
| **resolve**(device, choice, observedRev) | `observedRev ≠ rev` | none | `STALE_VIEW` (re-read, ask again) |
| | candidate exists | `adopt`: apply its positions (`rev += 1`); `dismiss`: drop it | `RESOLVED` |

### 4.4 Why this is a causal order and not a guess

- **Within a session**, `seq` is the device's own order of user actions. A delayed or duplicated request can never override a later action of that session.
- **Across sessions**, ownership changes only through a claim the server serialises. A write from a superseded session is never applied. A claim made without knowledge of the latest generation is **contended**, not accepted.
- **Offline**, `baseRev` is the last state the device saw. `rev = baseRev` proves no other write happened while it was offline, so applying its final position cannot overwrite unseen progress. `rev ≠ baseRev` means the offline actions are **concurrent** with other progress. A single register with one serialising server needs only this counter to detect that (it is the collapsed form of a version vector, T-5). The model then keeps both positions and asks the user.
- **No rule reads a clock.** `test_clock_independence` runs 100 seeded schedules under 4 clock configurations (0; ±5 min; ±1 day; ±10⁶ s), with mid-run clock jumps, and gets identical outcomes [AR].

### 4.5 State-transition summary

```
                 claim(observed=gen)                      write(gen,seq>ownerSeq)
   ┌─────────┐ ─────────────────────► ┌──────────────┐ ─────────────────────────► APPLIED (rev+1)
   │ no owner│                        │ owner = X,   │   write(seq<=ownerSeq) ──► DUPLICATE | STALE
   └─────────┘ ◄─── (never) ───────── │ gen = g      │
                                      └──────┬───────┘
                       claim by Y (observed=g)│  claim by Y (observed<g) ──► CONTENDED (no change)
                                              ▼
                                      ┌──────────────┐   write by X (gen g) ──► SESSION_SUPERSEDED
                                      │ owner = Y,   │                           + candidate[X]
                                      │ gen = g+1    │
                                      └──────────────┘
   reconcile(baseRev = rev) ─► APPLIED        reconcile(baseRev ≠ rev) ─► CONFLICT + candidate[device]
   legacyWrite & legacyOnly ─► APPLIED        legacyWrite & !legacyOnly ─► candidate[legacy]
   resolve(observedRev = rev, adopt) ─► APPLIED + candidate removed
```

### 4.6 D-3 / D-4 obligations

| Obligation | How | Test [AR] |
|---|---|---|
| Delayed online request cannot overwrite newer progress | `seq` within a session; `SESSION_SUPERSEDED` across sessions | `test_delayed_online_request_same_device`, `test_same_scenario_under_b1_protocol` |
| Stale offline replay cannot overwrite newer progress | `baseRev` compare-and-set → `CONFLICT` + candidate | `test_offline_replay_with_intervening_write_is_conflict` |
| Offline replay with no competing progress is applied | `rev = baseRev` | `test_offline_replay_no_intervening_write_applies` |
| Explicit reconciliation when order is unknown | candidates + `resolve` with `observedRev` | `test_resolve_candidate_requires_fresh_view` |
| Idempotency | `seq`/`opId`; reconcile keyed by `(device, offlineSession)` | `test_duplicate_request_idempotent`, `test_offline_reconcile_retry_is_idempotent` |
| Concurrent sessions | claim / contended / superseded | `test_concurrent_devices_latest_claim_owns`, `test_delayed_claim_is_contended`, `test_session_replacement_same_device_new_tab` |
| Intentional backward movement is valid | rules never compare positions | `test_intentional_backward_movement`, backward choice in `test_concurrent_devices_latest_claim_owns` |
| Hybrid atomicity | one transaction; fault injection between halves leaves state unchanged | `test_hybrid_is_atomic`, `test_hybrid_positions_must_agree` |
| Text-only never overwrites audio | `reading` kind touches `reading` only | `test_text_only_never_touches_audio` + property check on every applied write over 200 schedules |
| Failed / unconfirmed seek never writes | client: only `CONFIRMED` seeks produce a write (`06` §4) | `test_seek_model.*` (`write: False` on every non-confirmed status) |
| Opening the resume choice writes nothing | reads only (`GET`); the choice is a claim + write after the user acts | spec |
| Old clients cannot silently bypass | `legacyOnly` rule | `test_legacy_cannot_override_protocol2_progress`, `test_legacy_only_record_keeps_todays_behaviour` |
| Account and book boundaries | record keyed by the JWT user and the path book; `JwtAuthGuard` + `SubscriptionGuard` as today | spec |

Property checks over 200 seeded schedules (3 devices, random claims, writes of all kinds, duplicate deliveries, arbitrary reordering, offline periods, clock jumps) exercise every outcome: CLAIMED 3,853; CONTENDED 1,334; APPLIED 9,525; DUPLICATE 911; STALE_SEQUENCE 1,068; SESSION_SUPERSEDED 18,284; reconcile APPLIED 1,894 / CONFLICT 4,275 / NOOP 2,562. On every applied write they assert: no op applied twice; text-only leaves audio unchanged; audio-only leaves reading unchanged; hybrid leaves both equal [AR].

## 5. Proposed API contract (additive)

| Endpoint | Request | Responses |
|---|---|---|
| `GET /books/:id/position` | — | `200 {rev, gen, reading:{phraseIndex}|null, audio:{phraseIndex, seconds, bundle}|null, candidates:[{deviceLabel, source, reading?, audio?, deviceTime?}], protocol: 2}` |
| `POST /books/:id/position/claim` | `{deviceId, instanceId, observedGen, force?}` | `200 CLAIMED {gen, state}` · `409 CONTENDED {state}` |
| `POST /books/:id/position` | `{deviceId, instanceId, gen, seq, opId, kind, reading?, audio?, deviceTime?}` | `200 {status: APPLIED|DUPLICATE|STALE_SEQUENCE|SESSION_SUPERSEDED, rev, state?}` · `400` validation |
| `POST /books/:id/position/reconcile` | `{deviceId, offlineSession, baseRev, ops:[{seq, opId, kind, reading?, audio?, deviceTime?}] (≤ 200)}` | `200 {status: APPLIED|CONFLICT|DUPLICATE|NOOP, rev, state}` |
| `POST /books/:id/position/candidates/:deviceLabel/resolve` | `{choice: adopt|dismiss, observedRev}` | `200 RESOLVED` · `409 STALE_VIEW {state}` |
| `GET /books/:id/progress` (existing) | — | unchanged shape: `{phraseIndex}` = `reading.phraseIndex` |
| `POST /books/:id/progress` (existing) | `{phraseIndex}` | unchanged shape; behaviour = `legacyWrite` (§4.3) |

`200` with a status (rather than `409`) for superseded or stale writes lets client queues drain deterministically. `deviceId` is a random per-install id, not hardware. `deviceLabel` is a coarse label ("web", "Android", "iOS") for display only. No user content is logged. Throttling stays per-user, as today.

**Client obligations (web and mobile):** claim on the first explicit interaction after load/foreground; keep `seq` per session instance in memory **and** in the offline queue; write only confirmed positions (`06`); text-only mode sends only `reading`; flush on `pagehide` / `visibilitychange` / `AppState` background (F09, F10); offline actions go to a queue with their local sequence and the last acknowledged `rev`; on reconnect send one `reconcile`; on `CONFLICT`, `CONTENDED` or a non-empty `candidates` list, show the reconciliation choice (PD-1…PD-3). The B.1 mobile queue replaces today's single "unsynced copy" (F11).

## 6. Migration and backward compatibility

| Step | Change | Notes |
|---|---|---|
| M-1 | Additive columns on `reading_progress` (or a sibling table, decided at E with the PA): `rev int`, `gen int`, `ownerDevice`, `ownerInstance`, `ownerSeq bigint`, `ownerLastOp`, `legacyOnly boolean default true`, `audioPhraseIndex int null`, `audioSeconds numeric null`, `audioBundle varchar null`; plus small `position_candidates` (user, book, deviceLabel, source, positions, deviceTime, createdAt; latest per device) and `position_reconciliations` (user, book, deviceId, offlineSession, result; retention 30 days) tables | Additive only; no rewrite of existing rows. Separate authorization (protected reader data) |
| M-2 | Backfill: none needed. Existing rows read as `reading = phraseIndex`, `audio = null`, `rev = 0`, `gen = 0`, `legacyOnly = true` | Matches BP-5 (existing `phraseIndex` = reading position; audio absent) |
| M-3 | Old clients keep working through `GET/POST /progress`. Their writes are applied only while `legacyOnly` holds | No silent bypass: once any protocol-2 client claims or writes, old-client writes become candidates |
| M-4 | Add `X-Client-Protocol: 2` and an app-version header to new clients (mobile JS-only, OTA-eligible) | Gives the PO data on the installed base before any minimum-version enforcement (PD-6) |
| M-5 | Readers of `reading_progress.phraseIndex` (stats, persona X-B1) keep reading the same column | `phraseIndex` stays the reading position |
| Rollback | API rollback to today's code ignores the new columns; `reading_progress.phraseIndex` is still maintained | The new columns are inert under old code |

## 7. Deterministic concurrency tests to carry into Checkpoint E

The reference tests are the acceptance oracle. The NestJS implementation must pass the same scenarios, as unit tests with a fake clock and fake network under `services/api/tests/unit/books/` and as DB-level tests that run two transactions concurrently against PostgreSQL row locks. Required adversarial set (AT-P1…AT-P12 in `11` §4): variable network delay and reordering; clock skew ±1 day and clock jumps; duplicate requests and retries; session replacement (new tab, new device); concurrent devices; delayed claims; offline replay with and without intervening writes; reconcile retries; legacy writes before and after protocol-2 use; intentional backward seeks; hybrid fault injection; text-only/audio isolation.

## 8. User-facing policy submitted to the PO (not decided here)

| ID | Question | Engineering default proposed |
|---|---|---|
| PD-1 | What does a device show when its claim is **contended** or its session is **superseded** (another device continued)? | "You continued on another device at phrase N. Continue from there / Stay here." No automatic jump |
| PD-2 | Offline **conflict**: which position is shown first, and is device time shown? | Show both positions with coarse labels ("this phone", "web"); device time as an approximate hint labelled as such; default selection = the authoritative (server) position |
| PD-3 | When are candidates shown (on open, in a menu) and for how long are they kept? | On next open of the book; keep the latest per device for 30 days |
| PD-4 | Legacy-client writes after protocol-2 use: surface them as candidates to the user, or drop them silently after a period? | Surface as a candidate; review after M-4 data |
| PD-5 | Should audio-only listening (no sync) also move the reading position? | No (audio only), consistent with D-3's separation |
| PD-6 | Minimum client protocol enforcement date, if any | Decide after M-4 telemetry; no enforcement before |

These choices do not change the ordering guarantees. They only decide what the user sees when the system declines to guess.
