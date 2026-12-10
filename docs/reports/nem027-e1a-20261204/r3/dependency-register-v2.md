# E-1A / E-1B dependency register, version 2

Successor of `../r2/e1b-p1-dependency-register.md` and of E-1B `p1/13-e1a-r2-dependencies.md`. Both stay unchanged.

**Closed** = one definition exists and both sides use it, pending PA review. **Conditional** = accepted by the PO or PA on a
condition not yet met. **Blocker** = prevents schema freeze or activation.

| ID | Topic | State | Where |
|---|---|---|---|
| D-P1-0 | Integer range | Closed | contracts §2 |
| D-P1-1, D-P1-2 | Audio without a phrase | Closed | v4 C-1; E-1B p1/05 |
| D-P1-3 | Relation columns | Closed | bundle-relation/1; E-1B p1/08 |
| D-P1-4 | Payload-bound writes | Closed | v4 C-1 |
| D-P1-5 | Counter exhaustion | Closed: fail closed, no epoch | contracts §2 |
| D-P1-6, E1B-D-2 | Replay after purge | **Conditional**: PostgreSQL qualification of the purge (PG-9) | contracts §6 |
| D-P1-7 | Trigger at the limit | Closed in specification; PostgreSQL pending | E-1B p2/04 |
| D-P1-8 | No candidate expiry | Closed | contracts §5 |
| D-P1-9 | Enforcement needs authorization | Closed | E-1B p1/08 |
| D-P1-10 | Per-stream revisions | Closed | v4 C-2 |
| D-P1-11 | Vectors on the current model | Closed: 18/18 on v5 | `evidence/test-r3.txt` |
| E1B-D-3 | Unknown phrase sets | Closed | contracts §3 |
| E1B-D-4 | `1` and `1.0` | Closed | contracts §2 |
| E1B-D-5 | Books without audio | Closed for books that have canonical phrases. **Deferred** for books that have none | contracts §4; E-1B p2/05 |
| E1B-D-6, E1B-D-7 | Descriptor derivation; trigger semantics | Closed, except that legacy values carry no phrase set (v4 differed) | contracts §4 |
| PO-R1 | 30-day retention | **Conditional** on D-P1-6 | contracts §6 |
| PO-S1 | Enforceable audio immutability | **Blocker for bundle activation**: storage qualification not run | E-1B p2/07 |
| E1R3-1 | Phrase-set identity formula | Closed (three definitions found) | contracts §3 |
| E1R3-2 | Client queue rules CQ-1…CQ-8 | **Blocker for protocol-2 activation**: no client implements them | contracts §7 |
| E1R3-3 | The seek controller reports canonical `phraseIndex` and `phraseSet` | Closed; `phraseSet` must come from §3 | PR #102 `contracts.md` §5 |
| K2, K3 | Timeline or phrase-set changes | **Blocked** | v4 C-4 |
