# NEM-027 Checkpoint B.1 — 11. Updated acceptance-test matrix

**Proposed, not executed**, except rows marked PASS with evidence. It **amends** `../b/11-acceptance-test-matrix.md`: rows not listed here keep their B definition. Changed rows replace B's; new rows are marked **NEW**. Environments as in B: L local · B Playwright Chromium/Firefox/WebKit-GTK · S Safari · N native Android/iOS · P production read-only (operator).

## 1. Media and identity (changed / new)

| ID | Case | Env | Acceptance criterion | Explicit failure |
|---|---|---|---|---|
| AT-M3 (changed) | Candidate asset (A1, and A2 only if built) | L, B; S, N at F | `07` Q-1…Q-3, Q-5…Q-7, Q-9…Q-12, Q-14 pass on every in-scope engine | any mandatory criterion fails on any engine |
| AT-M4 (changed) | Chapter transitions / timeline | B; S, N at F | `07` Q-4: ffmpeg 0 samples; browsers ≤ 1 frame per boundary, not cumulative beyond 1 frame → class K0; otherwise the candidate is classed K2 (not a failure of the asset, a change of release class) | unmeasured engine → K0-provisional only |
| AT-M7 **NEW** | Bit reservoir at removed blocks | L | `07` Q-6: 0 violations | any violation |
| AT-M8 **NEW** | Mixed MPEG parameters | L | object rejected for A1/A2 and reported (`E-mixed-sample-rates` fixture reported correctly by the walker [AR]) | silent processing |
| AT-M9 **NEW** | Largest object resources | L | `07` Q-13 on Don Quijote II (636.9 MB): RSS ≤ 256 MiB; temp disk ≤ W (`03` §3.1) | OOM, disk exhaustion |
| AT-I1 (changed) | Shared key (Genesis/Génesis) | P (G0-2, G0-3), L | E3 + E4 verdict per `08` §3 identifies the wrong record; after repair, A-1' distinct payloads and A-2'' language match | verdict from duration or text only |
| AT-I2 (changed) | Bundled item (Eph/Phil, Exodus) | P (G0-2), L | E2 payload equality decided from complete walks; E3 chapter mapping; split candidates verified E3 + E4 | equality inferred from metadata or partial windows |
| AT-I5 **NEW** | Same audio, different tags | L | equal payload hash, different file hash (`B-same-audio-other-tags`) — **PASS** [AR `../evidence/b1/identity-e2e/check.txt`] | — |
| AT-I6 **NEW** | Different audio, same durations | L | unequal payload hash, equal duration (`C-other-audio-same-durations`) — **PASS** [AR] | — |
| AT-I7 **NEW** | Walker chapter boundaries on a real concatenated object | L | Filipenses: 4 chapters; boundaries within 0.1 s of decoded 280.03 / 548.52 s; Info counts = counted frames — **PASS** [AR] | — |

## 2. Synchronization and seek (changed / new)

| ID | Case | Acceptance | Failure |
|---|---|---|---|
| AT-S6 **NEW** | Reachability (M-7) | every narratable phrase REACHABLE (`06` §2) on every accepted map; local baseline: Marianela 7 OBSCURED, Crimen y Castigo 137 SUB_RESOLUTION (current maps fail M-7) [AR] | any accepted map with an unreachable phrase |
| AT-S7 **NEW** | No timestamp manipulation | candidate timestamps derived only from transcript word times by the aligner; no post-hoc sort, clamp or stretch (diff of aligner output vs stored candidate = 0) | any edit outside the aligner |
| AT-C3 (changed) | Hybrid highlight during continuous play | client samples the resolver every ≤ 100 ms (web rAF polling, mobile status interval); every phrase of the sample map highlighted at least once | any narratable phrase never highlighted |
| AT-C4 (changed) | Select phrase → seek | `06` §3, all five conditions, on 50 random phrases **plus every phrase shorter than 0.5 s** of the sample map, on every engine | any confirmation with the resolver returning another phrase |
| AT-C17 **NEW** | Seek reference vectors | the shared module reproduces all 21 reference cases of `test_seek_model.py` in both clients (golden vectors) — reference **PASS** [AR] | any status differs |
| AT-C18 **NEW** | Unreachable target (unrepaired maps) | `TARGET_UNREACHABLE`: one seek to `s_p`, no retry, no write of `p`, honest highlight (`06` §4) | false confirmation; D-6 retry loop |

## 3. Bundles, compatibility and activation (NEW)

| ID | Case | Acceptance | Failure |
|---|---|---|---|
| AT-B1 | Coherent pair across requests | descriptor → map by `bundleId` → URL by `bundleId`, with an activation between the requests: client still holds bundle *n* consistently | mixed versions |
| AT-B2 | Versioned map caching | `…/bundles/:id/sync-map` immutable; unversioned endpoint `no-cache` + ETag; drain verified 26 h after R1 | stale map served after drain |
| AT-B3 | Renewal by bundle | URL renewal for the client's bundle while retained; `410` after retirement → reload and resume by phrase | 403 mid-playback without recovery |
| AT-B4 | Rollback while a client is on the newer bundle | revoke → client switches at the signal, resumes at the confirmed phrase; newer asset still retained | 403, restart at 0, position loss |
| AT-B5 | Legacy rule | client without `X-Client-Protocol: 2` gets the legacy-compatible bundle (K0/K1 newest; K2 previous) | old client served a K2 asset with an old map |
| AT-B6 | Compatibility matrix | every row N1–N4, L1–L7 of `05` §6 exercised on staging/local with simulated old clients | unsupported combination reachable |
| AT-B7 | Activation CAS | pointer update with expected previous bundle; concurrent activation attempt rejected | lost update |
| AT-B8 | Retirement preconditions | deletion refused unless all `05` §4.4 conditions hold (tool check) | early deletion |
| AT-B9 | Storage gate | wave refused when `03` §6 gate 1–3 fails (dry-run with G0-4 values) | upload beyond the gate |

## 4. Persistence (replaces B's AT-C11–AT-C13 mechanism; behaviour targets unchanged)

| ID | Case | Acceptance | Reference test [AR] |
|---|---|---|---|
| AT-P1 | Delayed online request, same device | older seq → `STALE_SEQUENCE`; newer kept | `test_delayed_online_request_same_device` |
| AT-P2 | Duplicate request / retry | applied once; `DUPLICATE` with the same rev | `test_duplicate_request_idempotent` |
| AT-P3 | Session replacement (tab, device) | superseded writes not applied; kept as candidate (other device) | `test_session_replacement_same_device_new_tab`, `test_same_scenario_under_b1_protocol` |
| AT-P4 | Concurrent devices, delayed claim | `CONTENDED`, no change | `test_concurrent_devices_latest_claim_owns`, `test_delayed_claim_is_contended` |
| AT-P5 | Offline replay, no intervening write | applied atomically, D-3 split respected | `test_offline_replay_no_intervening_write_applies` |
| AT-P6 | Stale offline replay | `CONFLICT`; authoritative unchanged; candidate kept | `test_offline_replay_with_intervening_write_is_conflict` |
| AT-P7 | Reconcile retry / resolve with stale view | `DUPLICATE` / `STALE_VIEW` | `test_offline_reconcile_retry_is_idempotent`, `test_resolve_candidate_requires_fresh_view` |
| AT-P8 | Intentional backward movement | applied | `test_intentional_backward_movement` |
| AT-P9 | Hybrid atomicity | both or neither (fault injection) | `test_hybrid_is_atomic`, `test_hybrid_positions_must_agree` |
| AT-P10 | Text-only isolation | audio never changed by reading writes | `test_text_only_never_touches_audio` + property |
| AT-P11 | Legacy clients | applied only while `legacyOnly`; afterwards candidate | `test_legacy_*` |
| AT-P12 | Clock skew, clock changes, variable delay, reordering | outcomes identical across clock configurations; invariants hold over 200 seeded schedules | `test_invariants_over_seeded_schedules`, `test_clock_independence` |
| AT-P13 | DB-level concurrency (E) | two concurrent transactions on one record under PostgreSQL row locks reproduce AT-P1…P11 outcomes | to be written in E |

Reference results: 19/19 PASS [AR `../evidence/b1/persistence/tests.txt`]. The production implementation must pass the same scenarios (Checkpoint E).

## 5. Diagnostics (G0 tools) — PASS locally

| ID | Result |
|---|---|
| AT-D4 identity walker + emit, 16 runs (W1–W12 incl. W9a–e) covering bounds, usage errors and failures | **PASS** 177/0, leak scan PASS, RSS ≤ 77 MiB [AR `../evidence/b1/identity-e2e/`] |
| AT-D5 G0-1 / G0-2 / G0-5 SQL on synthetic fixtures (expected written before the run) | **PASS**; read-only proof [AR `../evidence/b1/g0-sql-qualification/`] |
| AT-D6 same SQL on the local dev schema | rc 0, 0.14–0.37 s [AR `../evidence/b1/g0-sql-localdev/`] |
| AT-D1…D3 (B) | unchanged PASS |

Safari (S) and native (N) remain **pending**. No criterion depending on them is claimed.
