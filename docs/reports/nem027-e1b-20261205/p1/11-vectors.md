# E-1B-P1 · 11. Cross-book, integrity and concurrency test vectors

| File | Content | Executed here | For E-1B-I1 |
|---|---|---|---|
| `harness/integrity_vectors.json` | two-book fixture (A, B; phrase sets PA1, PA2, PB1; maps MA1, MA2, MB1; bundles BA1–BA3, BB1). **53 vectors** (39 negative, 14 positive). Cross-book X-0…X-19 (16 negative using **valid ids from the wrong book or phrase set**); audio-only A-1…A-10; rollback R-1…R-11; deletion and retirement D-1…D-12 | yes, in memory (`schema_model.py`), 53/53 | as SQL, same expectations |
| `harness/pg_two_session_matrix.json` | PG-1…PG-20 two-session cases (publication vs write, retirement vs write, legacy divert vs protocol-2, purge vs reconcile, deletion races, deadlock retry, restore hazard, migration lock timeout) | **no** (requires PostgreSQL) | mandatory |
| `../harness/concurrency_vectors.json` (P0, **unchanged**) | 9 pairs × 2 serial orders | yes: 18/18 on R1 v3 (`95e1c8d`, preserved evidence reproduced) and 18/18 on R2 v4 (`38191ec`) | as two-session SQL |
| `harness/test_p1.py` `ReplayProtection` | 12 replay and retention cases on pinned R2 v4 | yes, 12/12 | PG-9 if E1B-D-2 is adopted |

## Results

| Run | Result | Evidence |
|---|---|---|
| `test_p1.py` | **16/16** | `evidence/test-p1.txt` |
| First run | 15/16. One test-authoring error: I expected `REJECTED_REPLAY` for session `s39`, but `s39` is the newest reading session and therefore **is** the retained tombstone, so `DUPLICATE` is correct. The test now asserts both `s37` → `REJECTED_REPLAY` (purged) and `s39` → `DUPLICATE`. Models unchanged. | `evidence/test-p1-first-run.txt` |
| Targeted mutants | **17/17 killed** | `evidence/mutation-check-p1.txt` |
| P0 vectors, preserved runner | **18/18** (R1 v3) | `evidence/regression-p0-vectors-r1.txt` |
| P0 vectors on R1 v3 and R2 v4 | **18/18 + 18/18** | `evidence/vectors-r1-v3-and-r2-v4.txt` |

**These are in-memory results, not real database qualification.**
