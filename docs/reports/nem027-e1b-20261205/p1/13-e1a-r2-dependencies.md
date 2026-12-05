# E-1B-P1 · 13. E-1A-R2 dependency register

## 13.1 Pinned contracts (consumed read-only by exact commit; nothing merged)

| Contract | Commit | Path | PA status |
|---|---|---|---|
| position-contract/4, candidate-contract/3, reconcile-contract/3, integer-contract/1, compatibility-contract/3 | `38191ec6511ecc9e7fbb959b7b8bce4ccb0b89df` | `docs/reports/nem027-e1a-20261204/r2/contracts-v4.md` | **pending PA review** |
| Executable position model v4 | `38191ec` | `…/r2/harness/position_model_v4.py` (loaded by `harness/pinned.py`) | pending |
| bundle-relation/1 | `38191ec` | `…/r2/specs/bundle-relation.md`, `…/r2/harness/bundle_relation.py` | pending |
| R2 E-1B-P1 dependency register (D-P1-0…11) | `38191ec` | `…/r2/e1b-p1-dependency-register.md` | — |
| Historical baseline (preserved P0 evidence) | `95e1c8d` | `…/r1/harness/position_model_v3.py` | superseded by v4 |

**Relationship.**
- PR #100 is stacked on PR #99's branch. Its merge base is `4e048ac`, and PR #99's head is now `38191ec`.
- This branch was **not** rebased or merged. Contracts are read with `git show <commit>:<path>`.
- PRs #98 and #99 are not merged.

**Schema status: NOT FROZEN.** The contracts are pending, and the conflicts in §13.3 are open.

## 13.2 Disposition of R2's D-P1 items

| R2 item | E-1B-P1 disposition |
|---|---|
| D-P1-0 DEP-1 range | **adopted** (`08` §8.3) |
| D-P1-1 audio CHECK | **resolved on the E-1B side** (split CHECK, `05`) |
| D-P1-2 audio candidates | **resolved** (nullable phrase for audio; `unverifiedPhraseSetDigest`, see E1B-D-3) |
| D-P1-3 relation columns | **resolved** (T-5 carries impl, params, mapping digest, scope, `relationSha256`) |
| D-P1-4 `lastOpDigest` | **resolved** (per-stream columns) |
| D-P1-5 exhaustion re-baseline | **open**: the schema keeps R2's fail-closed outcomes; no epoch column is added (PA decision) |
| D-P1-6 replay after purge | **proposal** `reconcile-replay/1` (`06`) → E1B-D-2 |
| D-P1-7 `readingRev` trigger at INT_MAX | **resolved**: `tg_rp_protect` raises; there is no wrap (R-9) |
| D-P1-8 PD-3 vs 30-day default | **resolved**: no time-based candidate deletion |
| D-P1-9 PD-6 authorization | **resolved**: `legacyAccessAuthRef` + CHECK (D-12) |
| D-P1-10 structured resolve view | **resolved**: per-stream comparison (§10.3) |
| D-P1-11 re-run vectors on v4 | **done**: 18/18 on v4 at `38191ec` (`evidence/vectors-r1-v3-and-r2-v4.txt`) |

## 13.3 New items for E-1A coordination (STOP: not adopted unilaterally)

| ID | Item | Contract affected | Proposal |
|---|---|---|---|
| **E1B-D-2** | offline replay watermark `reconcile-replay/1` (`REJECTED_REPLAY`; client ordering rule; tombstone retention) | reconcile-contract/3 | `06`; executable on v4 |
| **E1B-D-3** | phrase-set-mismatch candidates whose phrase set is unknown to the server: stored as `unverifiedPhraseSetDigest` (not FK-verifiable; adoption requires a qualified mapping) | candidate-contract/3 (R2 stores the client string in `phraseSet`) | `05` §5.3 |
| **E1B-D-4** | JSON cannot carry an integer/float distinction (`1.0` ≡ `1` after `JSON.parse`); R2 X-1 says `1.0` → INVALID | integer-contract/1 | amend to "an integer-valued JSON number", or require raw-body token validation (cost: a custom body parser) |
| **E1B-D-5** | books without a current map version (text-only, or not yet published): protocol-2 reading writes have no phrase-set authority | position-contract/4 | outcome `NO_PHRASE_SET`; the client stays on the legacy reading path for that book (requires PA confirmation) |
| E1B-D-6 | the bundle descriptor of bundle-relation/1 is derivable from immutable rows (`bundle` + its map version); no descriptor table is needed | bundle-relation/1 | no conflict; recorded for traceability |
| E1B-D-7 | `tg_rp_protect` implements R2's `legacy_write` semantics (apply while `legacyOnly`, otherwise the legacy candidate replaced by arrival) at the DB level, including during application rollback | candidate-contract/3, PD-4 | no conflict; it strengthens R2 (enforced for every app version) |
