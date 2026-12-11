# NEM-027 E-1A-R2: decisions and verdicts

## 1. PA verdicts (2026-12-10)

| PR | Reviewed at | Verdict |
|---|---|---|
| #103, E-1A-I1-R1 | `f27bab7` | PA-I1-01 accepted. PA-I1-02 accepted. PA-I1-03 **conditionally** accepted, subject to PA-R1-01 and the documented PA-R1-02 limitations |
| #104, E-1A-M1 | `0e073e1` | **APPROVED WITH REQUIRED FOLLOW-UP** |

Neither is a production qualification.

**Sequencing deviation of M1, recorded.** M1 was first built on `cea0917` (`18c857c`), while R1 was still correcting that baseline, although
its source had to consume the corrected one. It was brought onto `f27bab7` afterwards by merge `0c9af7c` (`0e073e1`). Both reports and all
commits are kept.

## 2. Approved PO decisions

| ID | Decision | Web (PR #103) | Mobile (PR #104) |
|---|---|---|---|
| Q-R1-1 | An unverified text place may be shown, with a warning. No automatic seek, no overwrite | notice over the text until the reader reaches a place | same, above the text |
| Q-R1-2 | Unbound listening places are checked by the user until protocol 2 | as in R1 | as in M1 |
| Q-R1-3 | Old mobile entries without an account are kept and never replayed | – | kept untouched, tested |
| Q-M1-1 | Ask where to listen from on **every** return from reading | **new**: also from the quote banner, which used to start by itself | as in M1 |
| Q-M1-2 | Scrolling by hand saves the reading place; automatic scrolling does not | as before, tested | as in M1, tested |
| Q-M1-3 | Texts provisionally accepted | [`messages.md`](messages.md) | same |
| Q-I1-2 | Entering text-only pauses the audio | **new**: it used to play on | it already stopped: mobile releases its player |

Earlier decisions (D-1, D-3, U-1, U-4, P-D, P-E, UX-1…7, Q-N1, Q-S1-1…4) are unchanged.

## 3. Interpretations PA may want to check

| ID | Point | Implemented |
|---|---|---|
| I-1 | The account id is read from the token's `sub` claim. The brief forbids token contents as a **substitute** identifier | `sub` is not a substitute: the API writes `user.id` there and its own guard identifies the user by it. There is no fallback |
| I-2 | On web, a tap on a phrase **while reading the text alone** used to move the paused audio | it now sets the reading place, as on mobile. Otherwise reading would change the last listening position |
| I-3 | No warning when the saved place is the first phrase | every book opens there anyway |
| I-4 | A seek still under way when the user goes to reading | web: it lands in silence and becomes the last listening position. Mobile: it is dropped with the player, and the one before it counts |
| I-5 | Media keys while reading, or while the question is open | ignored. Starting would skip the question |
