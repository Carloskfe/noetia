# NEM-027 E-1A-M1 on the final reader corrections (E-1A-R2)

**Status: REVIEW. STOP.** Takes in PR #103 at `789d103f3c45845e9c16afe321ad07e7a1c71a98` by merge. **All evidence is simulated. No device was used.**
The mission report is [`nem027-e1a-r2-20261210/README.md`](../../nem027-e1a-r2-20261210/README.md).

| Commit | Content |
|---|---|
| `86adea2` | merge of the corrected source `4872f4b`, the notice for an unconfirmed text place, and its tests |
| `0596058` | merge of the final head of PR #103: documents only, no source |
| `f58a307` | this note, harness and evidence |
| later | PR #103's completed verification: four tests and documents, no source |

**Changed here.** Text opened at a place from an earlier visit says that it cannot be confirmed, until the reader reaches a place in this visit
(Q-R1-1). It says nothing at the first phrase, beside the start question, or while listening. The rest comes from PR #103.
The web app is identical to PR #103.

| Check | Result |
|---|---|
| Mobile suite | 944/944, of which the reader screen on **simulated** Android and iOS 173/173 |
| Mutation check | 55 of 55 defects noticed |
| Types, app and tests | pass |
| Coverage | statements 68.95%, branches 66.35%: below the 80% gate, as on `main` |
| Drawing of the screen in Chromium | **not repeated** on this baseline. The r1 pictures do not show the new notice |

PR #103's own mutation check is complete: see its report, §4. Open device checks are those of the [first report](../README.md) §7.
