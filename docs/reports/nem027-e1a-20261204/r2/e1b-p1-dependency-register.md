# E-1A-R2: E-1B-P1 dependency register

## State checked on 2026-12-05

| Item | State |
|---|---|
| E-1B-P1 | **no branch or PR exists** (`git ls-remote`, open PRs) |
| E-1B-P0 | PR #100 at `1d0f805` (draft, spec only) |

Nothing in E-1B is modified by R2. Every item below is either an amendment R2 needs, or an E-1B-P0 proposal that conflicts with a PO decision.

**Each item is recorded and STOPPED for coordination.** R2 has not redefined E-1B's schema.

| ID | Topic | R2 requirement | E-1B-P0 proposal (`1d0f805`) | Conflict? | Owner / action |
|---|---|---|---|---|---|
| D-P1-0 | **DEP-1 integer range** | 0…2,147,483,647 (PO-decided) | already proposes `integer` 0…2³¹−1 (02 §2.3) | **resolved**: aligned | E-1B-P1 adopts X-1/X-2 exhaustion outcomes |
| D-P1-1 | **Audio-only progress without phrase** (PA-E1A-12) | audio position may carry `phraseIndex = phraseSet = NULL` (both) | T-1 CHECK: `(audioPhraseIndex, audioSeconds, audioBundleId, audioPhraseSetId)` all NULL or all NOT NULL | **YES** | E-1B-P1: split the CHECK into (seconds, bundle) all-or-none, plus (phraseIndex, phraseSetId) both-or-none |
| D-P1-2 | Audio-only **candidates** | candidate `phraseIndex` nullable for audio-only positions | T-2 `phraseIndex integer NOT NULL`; `phraseSetId` NULL only for legacy | **YES** | E-1B-P1: allow NULL phrase fields for `stream = 'audio'` with both-or-none |
| D-P1-3 | **Relation-bound compatibility** (PA-E1A-11) | relation bound to the directed descriptor pair, translation impl id/version/source digest, params + digest, mapping digest, scope, evidence; approval by relation digest | T-5 `bundle_relations`: from/to ids, relation, evidenceRef/Sha256, mapping, reviewedBy/At. No impl, params, mapping digest, scope or descriptor digests | **YES** (missing columns) | E-1B-P1: add the columns or store the canonical record + `relationSha256`; uniqueness stays (from, to) |
| D-P1-4 | **Payload-bound write idempotency** (R2-F2) | per-stream `lastOpDigest` | T-1 has `readingLastOp` / `audioLastOp` only | **YES** (missing column) | E-1B-P1: add `readingLastOpDigest`, `audioLastOpDigest` char(64) |
| D-P1-5 | **Counter-exhaustion recovery** | gen / revision / candidate-id exhaustion fails closed; recovery = record re-baseline with an opaque epoch (contracts-v4 X-3, a proposal) | no epoch concept; exhaustion → `CLAIM_REQUIRED` / `GENERATION_EXHAUSTED` only | open (not a conflict; a gap) | PA decides: accept a permanent fail-closed state, or specify the re-baseline (needs a column + wire field) |
| D-P1-6 | **Reconciliation retention vs replay safety** | open; subject to replay-safety design (PO) | 30-day purge; claims a replay "cannot overwrite newer state" | **partly**: the claim holds, but a replay **resurrects a resolved candidate** (`evidence/replay-after-purge.txt`) | E-1B-P1 / PA: retention ≥ the client replay window, or keep digest tombstones, or a client rule never to replay after the window |
| D-P1-7 | `readingRev` trigger at INT_MAX | no wrap; fail closed | trigger increments on any legacy `phraseIndex` change | **gap**: overflow behaviour unspecified | E-1B-P1: the trigger raises at INT_MAX (a legacy write fails with an error), or blocks; test it |
| D-P1-8 | **PD-3 candidate retention** | until resolved (PO-decided) | B.1 default "latest per device for 30 days" cited in 05; engineering recommendation already (a)/(c) | **YES** with the B.1 default (the PO decision supersedes it) | E-1B-P1: no time-based deletion of `position_candidates` |
| D-P1-9 | **PD-6 enforcement** | `enforce` needs separate PO authorization | `books.legacyAccess` ∈ {serve, refuse} | no conflict | E-1B-P1: record the authorization reference with any `refuse` value (an OP gate) |
| D-P1-10 | Structured resolve view | `observedRevs` per stream | 03 §3.2 "compare id, rev and record revision" (singular) | wording only | E-1B-P1: per-stream comparison |
| D-P1-11 | DEP-2 re-run | E-1B-P0 concurrency vectors ran against `position_model_v3` at `95e1c8d` | — | — | E-1B-P1 re-runs them against `position_model_v4` |

**STOP.** D-P1-1, -2, -3, -4, -6, -7 and -8 are contract/schema conflicts or gaps. R2 has resolved none of them in E-1B documents. They need coordination between PA, the E-1B-P1 mission and the PO (for retention) before any schema freeze.
