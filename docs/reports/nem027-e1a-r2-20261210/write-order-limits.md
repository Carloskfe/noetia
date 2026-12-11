# NEM-027 E-1A-R2: PA-R1-02, what the order of writes does not promise

The mechanism is unchanged. **This corrects what was said about it.** R1's `progress-writes.md` stated "one request at a time" and
"guaranteed … the latest intent last". That holds only while every request is answered within 15 s and the page stays open. The comments
in `progress-writer.ts` and `progress-sync.ts` now say so.

| # | Limitation | Consequence |
|---|---|---|
| L-1 | A request that timed out or failed here may still reach the server, at any later time | an older place can replace a newer one, and nobody is told |
| L-2 | After 15 s without an answer the next request starts, although the first one's outcome is unknown | **two requests can be at the server together** |
| L-3 | If an older request is *seen* to finish last, the newer place is sent again | best effort. It repairs only what the client can see |
| L-4 | Closing the page sends the newest place beside a request under way | either may be processed last |
| L-5 | Tabs and devices do not know of each other | the write processed last wins, however old |
| L-6 | A phone offline for days sends its stored place on reconnection | it replaces newer reading from elsewhere |
| L-7 | The endpoint keeps the last write it processes. It has no order, condition or duplicate check | none of the above can be solved by a client |

**Still true, and tested:** within one running app, a newer place waits for the request before it unless L-2 or L-4 applies; a confirmation counts
only for the place it was sent for; accounts and books never mix.

All seven depend on protocol 2 (E-1B). No temporary protocol was added.
