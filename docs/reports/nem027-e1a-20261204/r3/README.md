# NEM-027 r3: coordinated shared persistence contracts

**STOP for independent PA review.** Published under PR #99 by mission E-1B-P2 so that E-1A and E-1B share one definition.
Documentation and reference models only. No earlier file is changed, no `services/` file is touched, and neither branch was
merged or rebased into the other.

PA verdict on r2 (`38191ec`), 2026-12-09: **APPROVED WITH REQUIRED FOLLOW-UP**. Conditional, not an unconditional
qualification. Decisions recorded here: E1B-D-2…5, D-P1-5, PO-R1, PO-S1, P0-opt (the register is E-1B `p2/02-decisions.md`).

| File | Content |
|---|---|
| [`contracts-v5.md`](contracts-v5.md) | the contracts |
| [`dependency-register-v2.md`](dependency-register-v2.md) | every dependency: closed, conditional or blocking |
| `harness/position_model_v5.py` | executable model, with the client queue |
| `harness/test_r3.py` | 42 independent tests |
| `harness/mutation_check_r3.py` | 40 defects, each put back on purpose |

| Run (in memory) | Result |
|---|---|
| r3 tests | 42/42 |
| r3 mutation check | 40/40 killed, 15 of them validation bypasses |
| Preserved concurrency vectors on v5 | 18/18 orders |
| Historical suites | R2 83/83, R1 54/54, E-1A 53/53 |
| Historical mutation checks | R2 33/33, R1 12/12 |

**First runs.** The first test run had 7 failures: six were wrong test data, one exposed limit L-1. The first mutation run
reported 41/41 but was **invalid**, because a missing input made the unmodified model fail too. The checker now refuses to
start unless the unmodified model passes. The valid first run was 39/41: one missing test (boolean seconds), added, and one
equivalent mutant, removed with the reason.

Run: `NEM027_VECTORS=<E-1B>/harness/concurrency_vectors.json python3 harness/test_r3.py`. The vectors are on PR #100 at
`532187a` and are not copied here.
