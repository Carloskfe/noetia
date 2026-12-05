# E-1A-R2: findings-resolution register

**Reading the evidence:**
- "Reproduced" means the defect was shown against the **unchanged** R1 models (`evidence/r1-defect-demonstration.txt`, 6/6).
- "Resolved" means corrected in an R2 successor model and specification, pending PA review.
- Reference-model results are **structural evidence only**.

## 1. PA findings

| Finding | Reproduced on R1 | Resolution (R2) | Specification | Tests | Targeted mutants |
|---|---|---|---|---|---|
| **PA-E1A-10** exact model-qualification binding | yes: an unrelated `fn` ran as `qualified:rogue` under approved evidence | immutable qualification identity over implementation, source digest, params digest, engine and version range, asset class, sample rate, contexts, rates, correction bound, evidence and scope. PA approves identity digests. Checked at the invocation boundary with verify-then-compile and output validation. Unqualified → identity command / labelled estimate. **No model activated.** | `specs/qualification-binding.md` | `PAE1A10` (13) | 6/6 killed |
| **PA-E1A-11** relation-specific compatibility evidence | yes: a restore into an unrelated bundle was confirmed on evidence alone | relation bound to the directed full-descriptor pair, translation implementation, params, mapping digest and scope; approved by relation digest; validated at the restoration boundary; narrated-target and duration checks; otherwise `RECONCILIATION_REQUIRED` with the historical reference preserved and no guessed seek | `specs/bundle-relation.md` | `PAE1A11` (11) | 5/5 |
| **PA-E1A-12** continuous playback initialization | yes: 5 s of fresh playback, estimate `None`, nothing persisted | five separate layers; natural start without a synthetic seek; UX-7 highlight; buffering freeze; rates; EOF; persistence eligibility; continuous observations never confirm a pending seek; audio-only progress with null phrase fields; PD-5 | `specs/continuous-playback.md` | `PAE1A12` (14), `PE` (5) | 6/6 |
| **PA-E1A-13** single-player ownership and disposal | yes: two unpaused elements after recovery | ordered release (listener off → pause → src removal + load → epoch++); epoch-guarded asynchronous callbacks; identity filter; destroy; recovery bound; logical vs real-engine guarantees separated | `specs/media-ownership.md` | `PAE1A13` (11, incl. 80-seed randomized) | 4/4 |
| **DEP-1** integer contract | yes: R1 range 2⁵³−1; `total_rev()` reaches 2³²−2 | 0…2,147,483,647; strict typing; per-counter exhaustion outcomes, no wrap, reuse or truncation; structured revision comparison; recovery where safe (claim; resolve), fail-closed elsewhere | `contracts-v4.md` X-1/X-2 | `DEP1` (12) | 6/6 |

## 2. New findings during R2

| ID | Finding | Disposition |
|---|---|---|
| **R2-F1** | Seek-confirmation tests in R1 never covered playback from a fresh source. That is why PA-E1A-12 went undetected: every R1 controller test issued a request first. | covered by `PAE1A12` |
| **R2-F2** | R1 `position_model_v3.write` returned `DUPLICATE` for a reused `opId` with a **different** payload. Write idempotency was not payload-bound, only reconcile was. Reproduced. | fixed in v4; mutant killed; D-P1-4 (schema column) |
| **R2-F3** | R1 `total_rev()` sums two revisions. Under DEP-1 the sum exceeds int4. | structured `observedRevs`; mutant killed |
| **R2-F4** | E-1B-P0's audio CHECK and candidate `phraseIndex NOT NULL` cannot represent audio-only progress | D-P1-1/2 (STOP, coordination) |
| **R2-F5** | E-1B-P0's `bundle_relations` lacks implementation, params and mapping digests and scope | D-P1-3 (STOP) |
| **R2-F6** | A replay after a reconciliation-record purge resurrects a resolved candidate. E-1B-P0's safety claim is incomplete. | D-P1-6 (STOP; PO/PA retention decision) |
| **R2-F7** | OS / lock-screen / native seeks are external to the controller | Q-R2-3: an implementation requirement |
| **R2-F8** | Exhaustion of gen, revision or candidate id has no reuse-free recovery without a record epoch | D-P1-5 (PA decision) |

## 3. §8 consistency review

| Property | Preserved by | Evidence |
|---|---|---|
| Independent reading and audio progress | per-stream revisions, sequences, candidates; PD-5 | `ConsistencyReview.test_independent_…`, `PODecisions.test_pd5_…` |
| Confirmed-only seek persistence | the seek layer persists only after confirmation | `test_confirmed_only_seek_persistence`, randomized "no persistence while pending" |
| Legitimate continuous playback | natural-start origin plus observed progress | `PAE1A12` |
| Candidate non-reuse | never-reset `nextCandidateId`; exhaustion fails closed | `test_candidate_non_reuse`, `DEP1` |
| Payload-bound idempotency | writes (new) and reconcile (as before) | `test_payload_bound_idempotency` |
| Backward movement | controller, persistence, navigation | `test_backward_movement`, `NavigationV3` |
| Safe mode transitions under P-E | compatibility check; single latest intent | `PE` |
| Unqualified mapping restrictions | identity command; labelled estimate; empty approved set | `test_unqualified_mapping_restrictions`, `test_no_compensation_model_is_active_by_default` |
| Source lifecycle isolation | v2 invalidation plus v3 release protocol | `test_source_lifecycle_isolation`, `PAE1A13` |
| Legacy compatibility without TTL drainage | `withhold` default; TTL drain never selectable | `test_legacy_compatibility_without_ttl_drainage`, `test_pd6_…` |

**K2 and K3 remain blocked.**
