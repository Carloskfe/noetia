# NEM-027 E-1A-M1 on the corrected reader baseline (E-1A-I1-R1)

**Status: REVIEW (STOP).** The mobile modes now build on PR #103 at `f27bab7831c1f50cdd8839a53d9c9f09c962f2ad`
(tree `abf35e3`), verified live. **All evidence is simulated. No device was used.** No merge into `main`, deployment,
production access, EAS build, database, storage, entitlement or compensation change.

Authority: the E-1A-M1 brief, and the PA coordination notice of 2026-12-10, sequence item 2. The [first report](../README.md),
[specification](../specification.md) and evidence stay as the record for `18c857c`. This file says only what changed.

## 1. Reconciliation

| Commit | Content |
|---|---|
| `0c9af7cde3da405090f3385e76d7a816f502e252` | merge of `f27bab7` into `18c857c`. Two files conflicted: `ReaderScreen.tsx` and its test |
| the commit adding this file | this report, harness and evidence |

History was not rewritten. The web app, the shared playback files, `progress-writer.ts` and the offline queue are **identical to `f27bab7`**.

| R1 contract | Here |
|---|---|
| Dates are not read | gone, also for downloaded copies |
| `assessPlace` | decides whether "Where you're reading" is offered (`current`, `verified`, `unverified`) and whether it carries the warning (`unverified`) |
| The box with the phrase and two choices | **replaced by the start question**, which shows the phrase, warns, and starts nothing before the choice |
| Play waits while the question is open | stronger: there is no player yet |
| `openProgress` is the only writer | yes; the screen never posts progress |
| A place of this visit needs no warning | yes, unless the map was replaced since |

## 2. Found during the merge

| Defect | State |
|---|---|
| **Places reached by scrolling would have been bound to the empty map the screen starts with**, and the user's own place would then be shown as unconfirmed. The list keeps its first handler for ever, while R1 binds a place to the loaded map. A merge without conflicts would have hidden this | fixed and tested |
| The warning told the user to "tap another phrase", which the question covers. Now "choose another phrase" / "elige otra frase", on mobile only | changed; wording still needs PO (Q-R1-2, Q-M1-3) |

## 3. Results on the final source

| Check | Result |
|---|---|
| Real reader screen, **simulated** Android and iOS | 163/163 |
| Mobile full suite | 897/897 (814 in M1, 745 in R1) |
| Mutation check | every one of 52 defects noticed. One had to be rewritten first because it did not compile; the record shows both runs |
| Real screen drawn in Chromium, **not a phone** | 9/9 scenarios, 33 checks, 12 pictures |
| `tsc`, app and tests | pass |
| Web suite | **not run again**: no web file differs from `f27bab7`, where it was 1010/1010 |
| 80% global coverage gate | still red, as on `main`; statements 68.6%, branches 65.7% |

R1's tests of the replaced box were rewritten against the question, case by case. "Reopening the player goes to the place of this
visit without asking" does not apply here: D-3 asks on every return.

## 4. Still open

- Q-M1-1 (PO), Q-M1-2 (PA), Q-M1-3 (PO): see [the first report](../README.md) §5. Q-R1-1 (PA), Q-R1-2 and Q-R1-3 (PO): see E-1A-I1-R1.
- Every device check in the first report §7.
- The persistence limits in the first report §6 stay. Across devices the last write still wins (E-1B).
- PR #103 R1 awaits PA review. If it changes, this branch must follow.
