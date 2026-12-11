# NEM-027 E-1A-I1-R1: acceptance and resolution register

## 1. Acceptance

| Item | Verdict | Authority |
|---|---|---|
| E-1A-I1, PR #103 at `cea0917` | **APPROVED WITH REQUIRED FOLLOW-UP**: conditional acceptance of the integrated architecture, not production qualification | PA, 2026-12-10 |
| E-1A-I1-R1, these corrections | authorized, Option A | PO, 2026-12-10 |
| E-1A-M1 | stays authorized; its source must consume this corrected baseline | PA, 2026-12-10 |

Q-I1-3 (a 2× button on web) is settled by PA-I1-02. Q-I1-1 (wording) and Q-I1-2 (audio behind text-only reading) got no
explicit answer and stay open. The mission's "audio-only observations do not overwrite reading progress" is in line with how Q-I1-2
is implemented.

## 2. Findings

| ID | Finding | Resolution | State |
|---|---|---|---|
| PA-I1-01 | Dates decided whether a saved place was trusted | Dates are not read any more. An earlier place is **unverified** until the user reads its phrase and decides. [`saved-position.md`](saved-position.md) | corrected, both platforms |
| PA-I1-02 | No 2× on web | Both selectors are one component with the five contract rates, marked and named in both languages. Mobile already had five; its button now names the rate | corrected |
| PA-I1-03 | Delayed and out-of-order writes | One ordered writer per account and book; an account-bound mobile queue; exact acknowledgement. [`progress-writes.md`](progress-writes.md) | corrected **within one running app**. The server side stays open |

## 3. Defects found on the way

| Defect | On `main` too | State |
|---|---|---|
| **Mobile's offline queue had no account.** After a change of account on one phone, the first person's place would have been sent into the second one's progress | yes | fixed |
| **Turning a page on web saved the page just left**, because the sliding text was measured in motion | yes | fixed |
| **On wide screens the text drifted 2 px per page.** From about the 9th page the place was not saved, and a book could open a page early | yes | fixed, one line |
| Opening another book inside the open reader kept the old one's text if the new one had no map | yes | fixed: another book is another reader |
| Changing the font size of a book just opened could save a place | yes | fixed |
| **The offline queue for fragments has no account either** | yes | **not fixed**: outside this mission |
| On web, a larger font keeps the page number, so the text shown moves back | yes | **not fixed**: outside this mission |

## 4. Questions

| ID | Question | Implemented |
|---|---|---|
| Q-R1-1 (PA) | The **text** still opens at the unverified index, as it always has. No audio moves and nothing is saved. Showing the beginning instead would cost every returning reader their place, because the API verifies none | text opens there |
| Q-R1-2 (PO) | **Every** returning listener now sees the check, until protocol 2 can verify places. Wording: "No podemos confirmar que aquí te quedaste exactamente…" / "We can't confirm that this is exactly where you left off…" | as drafted |
| Q-R1-3 (PO) | Unsent mobile places from before this version do not say whose they are. The old app also left sent ones marked as unsent | kept on the phone, never sent |
