# NEM-027 E-1A-I1: decision register

**Authority:** Product Owner, Option A, 2026-12-09; issued by Product Architecture.

**PA verdicts recorded:** E-1A-NI and E-1A-S1 **APPROVED WITH REQUIRED FOLLOW-UP**. E-1B-P2 preparation **accepted
conditionally**; schema freeze stays blocked. None is an unconditional qualification.

## 1. Decisions approved and applied

| ID | Decision | In the integrated reader |
|---|---|---|
| Q-NI-1 | No phrase steps before narration begins | both controls disabled |
| Q-NI-2 | Three reading modes on both platforms; the mobile interface belongs to E-1A-M1 | web has three; mobile has two and is ready for the third ([`m1-contract.md`](m1-contract.md)) |
| Q-NI-3 | Unsafe identities disable the step; no fallback to time | the phrase is highlighted when narrated, never sought, never saved |
| Q-S1-1 | After a cancelled seek, return to the last legitimate position | one bounded request |
| Q-S1-2 | An external seek stays unverified | no highlight, no save, until the reader's next confirmed seek |
| Q-S1-3 | An ordinary failed seek recovers within bounds, then degrades to audio only with a notice | one retry, one return, then the notice and time skips |
| Q-S1-4 | Play at the end restarts | one explicit request to 0, reason `replay` |

Earlier D, PD, U, UX and P decisions stand. UX-3 is applied to saved places: see §2.

## 2. How legacy places are treated (no descriptors exist)

| Situation | Web | Mobile |
|---|---|---|
| Map unchanged since the place was saved | offered, as today | the player opens there |
| Map changed, or the times are unknown | offered **with a warning to check it**; nothing moves by itself | the player does **not** go there; a message asks for a tap |
| The index resolves to nothing | not offered; left untouched on the server | same |

Changed timings also change the map's date, so the warning can appear although the text is the same. That errs on the
safe side until phrase-set identities exist.

## 3. Questions for PA/PO

| ID | Question | Implemented |
|---|---|---|
| Q-I1-1 (PO) | Wording of the new messages (position lost, playback stopped, place needs checking, audio in use) | drafted in both languages, in the app's tone. "No synchronization" reuses the existing text |
| Q-I1-2 (PA) | While audio plays behind text-only reading, audio does not save the reading place. Today it does | audio never moves the reading place there (PD-5) |
| Q-I1-3 (PO) | Web offers 0.75× to 1.5×; 2× works but has no button. Mobile has it | unchanged |
