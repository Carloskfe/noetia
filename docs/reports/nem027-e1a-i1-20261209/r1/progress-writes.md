# NEM-027 E-1A-I1-R1: order of progress writes

> **Corrected by E-1A-R2 (PA-R1-02):** "one request at a time" and "latest intent last" below are not unconditional. See
> [`write-order-limits.md`](../../nem027-e1a-r2-20261210/write-order-limits.md).

**The endpoint** stores one number per account and book. Whatever it processes last stays. It has no condition, order or
duplicate check, and it was not changed.

## 1. What was found

| Hazard | Before |
|---|---|
| Web | every path sent its own request, several could be under way, and a failed one was dropped |
| Web page timer | survived a change of mode, leaving the reader, and a change of book |
| Mobile | a new request every 3 s whether or not the last had been answered |
| Mobile queue | keyed by book only; acknowledged by book only; changes to storage could undo each other |
| Reconnection | ran beside the open reader; two quick reconnections ran the replay twice |
| Account | the token of the moment was used, also after renewal |

## 2. Mechanism

`ProgressWriter`, the same file on both platforms: one per **account and book**, for as long as the app or page runs.

1. Every place the user reaches is an **intent**. The latest recorded one counts. No phrase index, clock or date is compared, so
   moving backward is as good as moving forward.
2. **One request at a time.** What was passed over meanwhile is not sent.
3. A confirmation counts for exactly the intent that was sent, never for a newer one.
4. A failed latest intent stays unsent. It goes out with the next place, when the connection returns, or on leaving. There is no
   retry loop.
5. A request without an answer for 15 s no longer holds back newer ones.
6. If an older request is **seen** to finish after a newer one, the newer one is sent again.
7. A reader that was left, or whose book changed, can record nothing more. What it had recorded goes to its own book.
8. The account is checked **on the token that is sent**, also after a renewal. For anybody else, nothing is sent.

**Mobile** stores each intent before sending it, under its account, and clears it only when the stored one is the one
confirmed. Reconnection goes through the same writer, joins a replay already running, and never replaces a place recorded in
this run of the app.

**Web** keeps unsent places in memory only. Storing them would be a new persistence protocol.

## 3. Required tests

W = writer against a simulated last-write-wins server. Q = mobile queue, client and reconnection together. P = mounted reader.
B = real browsers.

| # | Case | Evidence | # | Case | Evidence |
|---|---|---|---|---|---|
| 1 | Two rapid updates | W P B | 10 | Another book during a write | P B |
| 2 | Older request finishing after a newer action | W P B | 11 | Another account during a write | Q P B |
| 3 | Delayed acknowledgement | W Q P | 12 | Offline, then reconnected | Q |
| 4 | Failure, then a newer position | W P | 13 | Old acknowledgement, newer entry | Q |
| 5 | Hybrid to text-only | P B | 14 | Repeated reconnection | Q |
| 6 | Text-only to hybrid | P B | 15 | Acknowledged entries not replayed | Q |
| 7 | Audio-only | P B | 16 | Unconfirmed seek never queued | P B |
| 8 | Backward | W Q B | 17 | Two devices | W, **shows the limitation** |
| 9 | Closing during a write | W Q P B | | | |

## 4. What is guaranteed, and what is not

**Guaranteed and tested, inside one running app or page:** one request at a time, the latest intent last, no mix of accounts or
books, no false acknowledgement.

**Not guaranteed. No client can do it with this endpoint:**

| Risk | What can happen |
|---|---|
| **Two devices, or two browser tabs** | the write processed last wins, however old. Shown by test 17 |
| **A phone that was offline for days** | its stored place is sent on reconnection and replaces newer reading from another device |
| **A request that failed here but reached the server** | it may be processed after a newer one, and nobody is told |
| **Closing the page during a write** | the newest place is sent at once, beside the older one. The server may process them in either order |
| **Closing the page without a connection** (web) | the last place is lost |
| **The browser or phone stops the app** | web may lose the last 2 s of listening or 1.5 s of reading; mobile keeps them stored |
| **Signing out with an unsent place** (mobile) | it waits until the same account is signed in and the connection drops and returns |

Cancelling a request is never taken as proof that the server did not process it. All of this needs protocol 2 (E-1B).
