# E-1B-P2 · 2. Product Owner decisions

**Authority:** Product Owner, Option A, 2026-12-05; recorded by PA on 2026-12-09. Recorded here, not made here.
**PA verdicts, 2026-12-09:** E-1B-P1 at `532187a` **PREPARATION ACCEPTED**, schema freeze and migrations blocked. E-1A-R2 at
`38191ec` **APPROVED WITH REQUIRED FOLLOW-UP**. Neither is an unconditional qualification.

| ID | Decision | Applied in |
|---|---|---|
| Q-N1 | A structural phrase with no following narrated phrase: no movement, no seek | PR #101; no persistence effect |
| PO-R1 | 30 days for technical reconciliation rows, **conditional** on qualified replay protection | shared contract §6; PG-9, PG-23 |
| PO-S1 | Enforceable immutability or version-specific retrieval is **mandatory** before a qualified bundle is activated | [`07`](07-immutable-retrieval.md) |
| E1B-D-2 | Replay watermarks, after correcting validation order | shared contract §1, §6 |
| E1B-D-3 | Unknown phrase sets are kept as unverified historical references | shared contract §3; [`08`](08-schema-p2.md) |
| E1B-D-4 | Integer-valued JSON numbers accepted; strings, booleans, fractions refused | shared contract §2 |
| E1B-D-5 | Text-only reading works without audio maps | [`05`](05-text-only.md) |
| D-P1-5 | Counter exhaustion fails closed; no record epoch | shared contract §2 |
| P0-opt | No automatic binding of legacy positions | shared contract §4 |
| — | Unresolved user candidates never expire | shared contract §5 |

All earlier PD, UX, U, P and D decisions stand ([`../p1/02-po-decisions.md`](../p1/02-po-decisions.md)).
"Shared contract" = `docs/reports/nem027-e1a-20261204/r3/contracts-v5.md` at `03916a6` (PR #99).
