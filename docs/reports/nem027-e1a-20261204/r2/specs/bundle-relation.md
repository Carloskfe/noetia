# E-1A-R2: exact bundle-relation contract `bundle-relation/1` (PA-E1A-11)

**Executable form:** `../harness/bundle_relation.py`, used by `seek_controller_v3._on_ready`.

**Tests:** `test_r2.py` `PAE1A11`, 11 tests. **Mutants:** 5.

**Supersedes** `_relation_target` in `../../r1/harness/seek_controller_v2.py` and the relation rows of `../../r1/contracts-v3.md` §C-4 ("Restore across bundles"). Both stay unchanged as historical records.

## 1. Defect (reproduced)

R1 accepted `qualified_same_timeline` when the evidence hash was reviewed and `from_timeline` equalled the new bundle's timeline. Nothing bound the evidence to the destination, so a restore into an **unrelated** bundle was confirmed.

## 2. Bundle descriptor (exact keys)

`bundle_id`, `asset_id`, `asset_sha256`, `map_version`, `phrase_set`, `timeline_id` (nullable), `qualified_duration_s` (> 0, finite).

A saved reference carries the **full descriptor** it was saved against, not only an id.

## 3. Relation record (exact keys; `relation_digest` = sha256 of canonical JSON)

| Field | Rule |
|---|---|
| `from`, `to` | full descriptors; a **directed** pair; `from ≠ to` |
| `kind` | `same_timeline` or `phrase_mapping` |
| `impl_id`, `impl_version`, `source_sha256` | translation implementation; the deployed source must hash to `source_sha256` |
| `params`, `params_sha256` | translation parameters |
| `mapping`, `mapping_sha256` | `phrase_mapping`: {source phrase id → destination phrase id}; `same_timeline`: `null` |
| `scope` | reviewed scope, e.g. `{"stream": ["audio"]}` |
| `evidence_id`, `evidence_sha256` | qualification evidence |

**PA approves relation digests.** Changing any field, including the mapping, the parameters, the direction or either descriptor, produces a different digest.

## 4. Restoration boundary

1. Saved descriptor == current descriptor → `same`. The saved seconds are still range-checked.
2. Otherwise **exactly one** relation must have `from` == saved descriptor **and** `to` == current descriptor. Zero relations → `missing_compatibility_evidence`; more than one → `ambiguous_relations`.
3. Verify:
   - the relation digest is approved;
   - the stored mapping and params digests equal the recomputed ones;
   - the translation implementation digest matches;
   - both descriptors are valid;
   - the stream is in scope.
4. **`same_timeline`** requires a non-null and equal `timeline_id`, an equal `phrase_set` and a null mapping. Seconds carry over unchanged and must lie within [0, `to.qualified_duration_s`].
5. **`phrase_mapping`** translates the saved phrase id through the verified table. The destination phrase must exist exactly once and be **narrated**; an unmatched or structural target, whose timestamps are zeroed, is rejected. Its start must lie within the qualified duration. The restore target is that phrase's start.
6. Anything else → `RECONCILIATION_REQUIRED`:
   - `target = None`;
   - the saved reference is preserved verbatim as `historical_reference`;
   - no seek; the controller refuses requests in this state.

| Mission test | Test |
|---|---|
| Legitimate relation reused for a different destination | `test_reusing_legitimate_relation_for_different_destination` |
| Reversed direction | `test_reversed_relation_direction` |
| Changed mapping with unchanged evidence (recomputed digest, in-place mutation, changed params) | `test_changed_mapping_with_unchanged_evidence` |
| Same numeric timestamp on different timelines (even under an approved but invalid relation; null timelines) | `test_same_numeric_timestamp_on_different_timelines` |
| Mismatched phrase-set identities | `test_mismatched_phrase_set_identities` |
| Invalid or out-of-range translation (missing target, unmatched target, beyond duration, NaN/∞/negative/str seconds) | `test_invalid_or_out_of_range_translation` |
| Missing compatibility evidence | `test_missing_compatibility_evidence` |
| Controller performs no guessed seek | `test_controller_never_seeks_to_guessed_target` |

## 5. Schema consequence

E-1B-P0's T-5 `bundle_relations` does not carry everything this contract needs. Recorded as **D-P1-3** in `../e1b-p1-dependency-register.md`. Nothing is redefined there.
