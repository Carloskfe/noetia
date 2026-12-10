# NEM-027 E-1A-S1: decision register

## 1. Authority

| Item | Value |
|---|---|
| Mission | NEM-027 E-1A-S1 "Client-Side Seek Controller" |
| Authority | Product Owner, Option A approved 2026-12-05; execution confirmed 2026-12-09; issued by Product Architecture |
| Classification | Bounded client-side implementation and local qualification; **not used by any reader** |
| Reference main | `8f2f294378a8cdc7472f2849ce533981605fcb01` |
| Architecture reference | PR #99 at `38191ec6511ecc9e7fbb959b7b8bce4ccb0b89df`, `docs/reports/nem027-e1a-20261204/r2/` |
| PA verdict on the architecture | E-1A-R2 **APPROVED WITH REQUIRED FOLLOW-UP**, 2026-12-09. Conditional, not an unconditional qualification; the gate is open for this mission's scope only |
| Branch and base | `nem027/e1a-seek-controller` on `nem027/e1a-seek-controller-base`, pinned at `8f2f294` |

## 2. Decisions applied

| ID | Approved decision | Where |
|---|---|---|
| Q-R2-1 | Keep a pending intent only if source, bundle, target and mode remain compatible | `setMode`, `compatibleWithMode` |
| Q-R2-2 | After cancellation the engine position is unverified; recovery is bounded and needs no manual seek | `setMode`: one return to the last legitimate position |
| Q-R2-3 | External media commands follow the same safeguards | `bindMediaSession`, reason `external`; unrequested `seeking` → unverified |
| P-E | see Q-R2-1 and Q-R2-2 | `setMode` |
| UX-1 | Keep the last legitimate highlight during temporary uncertainty | `highlightHeld` |
| UX-2 | Persistent unavailability → audio only, with a brief notice | `synchronization: 'unavailable'`; copy in [`notice.md`](notice.md) |
| UX-4 | Isolate the existing 250 ms web offset; no new value | [`offset-250ms.md`](offset-250ms.md) |
| UX-7 | No highlight before the first narrated phrase | `updateHighlight` |
| PD-5 | Audio-only listening never moves reading | `EligiblePosition.streams` |
| D-3 | Text and audio positions are separate | the controller reports streams; it writes nothing |

No compensation model is approved. Both mappings are the identity, and accuracy is always `unqualified`.

## 3. Questions for PA/PO

None is decided here. Each lists what was implemented.

| ID | Question | Implemented |
|---|---|---|
| Q-S1-1 | Where should the reader go after a P-E cancellation? | Back to the last legitimate position. It is the only place that satisfies every condition in Q-R2-2. If that seek also fails, audio continues without highlight or persistence. |
| Q-S1-2 | Should an external seek the controller could not intercept become trusted by itself? | No. Audio continues; highlight and persistence stop until the next controller request. Seeking back would fight the user, and accepting the position would confirm an arbitrary one. |
| Q-S1-3 | After an ordinary seek fails (`SEEK_UNCONFIRMED`), should there also be an automatic return? | No; the R2 rule is kept. Highlight stays on the last legitimate phrase until the next request. |
| Q-S1-4 | Pressing play at the very end: start again? | Yes, as an explicit request to 0. Browsers normally restart by themselves, but do it inconsistently. |
