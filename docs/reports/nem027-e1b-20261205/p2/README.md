# NEM-027 E-1B-P2: persistence contract consolidation. **STOP for independent PA review**

Specifications and in-memory reference models only. No migration, entity, application, database, storage or infrastructure
change. PRs #99 and #100 stay open and draft.

**In short:** the shared contracts now have one definition each. The replay flaw is fixed at its source. Audio immutability
has an enforceable design that still has to be tested. The position part of the schema is ready for PA's freeze review; the
bundle part is not.

## 1. Baseline

| Item | Value |
|---|---|
| PR #100 before | `532187adb4fc07a0d4f0f1c23a26ecc3e7848e88`, verified live |
| PR #99 before | `38191ec6511ecc9e7fbb959b7b8bce4ccb0b89df`, verified live |
| Shared contracts published | PR #99, **`03916a68e912d1680a718564273a1b785cb88b92`**, new files only |
| Consumed here | by that exact commit (`harness/pinned.py`); neither branch merged or rebased |
| CI | none ran: neither PR targets `main` |

## 2. Deliverables

| Deliverable | Where |
|---|---|
| PO decision register | [`02`](02-decisions.md) |
| PA-E1B-07, PA-E1B-08 and new findings | [`03`](03-resolution-register.md) |
| Successor contracts, replay model and its evidence | PR #99 `docs/reports/nem027-e1a-20261204/r3/` |
| Rollback protection | [`04`](04-rollback-protection.md) |
| Text-only identity and progress | [`05`](05-text-only.md) |
| Immutable retrieval | [`07`](07-immutable-retrieval.md) |
| Schema, invariants, references, dependencies | [`08`](08-schema-p2.md); register in `r3/dependency-register-v2.md` |
| PostgreSQL matrix | `harness/pg_matrix_p2.json` (PG-21…PG-32), with P1's PG-1…PG-20 |
| Storage qualification mission | [`10`](10-storage-qualification-mission.md) |
| Estimates | [`11`](11-estimates.md) |
| Migration mission, revised | [`12`](12-future-mission-i1.md) |
| Open decisions, freeze recommendation | [`13`](13-decisions-and-freeze.md) |

Number 06 (replay) and 09 (locks) are not repeated here: they are in the shared contract §6 and in `08` §3.

## 3. Results: structural, in memory only

| Run | Result |
|---|---|
| Shared contract tests (r3) | 42/42 |
| Shared contract mutation check | 40/40 killed |
| P2 schema and storage-authority tests | 25/25, including all 53 P1 vectors on the P2 schema |
| P2 mutation check | 23/23 killed |
| 18 concurrency-vector orders | v5 18/18, v4 18/18, v3 18/18 |
| Historical suites | E-1A 53/53, R1 54/54, R2 83/83, P1 16/16 |
| Historical mutation checks | R1 12/12, R2 33/33, P1 17/17 |

**Not established by any of this:** PostgreSQL locking, triggers and concurrency; MinIO behaviour; any client.

## 4. Commits and files

| Commit | Branch | Content |
|---|---|---|
| `03916a6` | PR #99 | `r3/`: contracts, register, model, tests, evidence (10 files) |
| the commit adding this file | PR #100 | `p2/`: this directory |

All files are new. No earlier report, evidence or `services/` file is changed.
