# NEM-027 E-1A-M1 on the corrected reader (E-1A-UAT-R1)

**Status: REVIEW. STOP.** Takes in PR #103 at `ab3b056b972720c1bec1f594a84d9dbe61f1a204` by merge. **All evidence is simulated. No device was used.**
The mission report is [`nem027-e1a-uat-20261210/r1/README.md`](../../nem027-e1a-uat-20261210/r1/README.md).

**Changed on mobile**

| | Change |
|---|---|
| K-1 | scrolling and taps save the phrase's checked identity. A heading stands for the text after it, as on web. An unsafe identity is never sent |
| K-2 | a first place that cannot be reached ends in silence with a notice, and play tries it again. If the audio could not be opened at all, play still means the start that was chosen |
| I-4 | leaving a listening mode keeps the last place really heard, never the target of a jump under way |

| Check | Result |
|---|---|
| Mobile suite | 1017/1017 on simulated iOS and Android (before: 944) |
| Same transition cases as web | 6 cases, one byte-identical file |
| Mutation check | 62 of 62 noticed, **including I16** |
| Types, app and tests | pass |
| Coverage | statements 69.5%, branches 67.4%: below the 80% gate, as before |

**I16** applies here, to *Audio only*, and 9 tests notice it. *Reading* has no player at all, which case M01 checks.
The web app is identical to PR #103. The device checks in the [first report](../README.md) §7 are still open.
