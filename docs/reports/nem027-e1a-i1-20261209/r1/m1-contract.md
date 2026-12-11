# NEM-027: interface contract for E-1A-M1, after E-1A-I1-R1

Replaces [`../m1-contract.md`](../m1-contract.md), which stays as a record. What is not listed here is unchanged.

| Was | Now |
|---|---|
| `assessSavedPlace(navigator, index, savedAt, mapUpdatedAt)` → `none, ready, review, lost` | `assessPlace(navigator, place, bundle)` → `none, current, verified, unverified, invalid` |
| `place.current = { index, savedAt }` | `ReadingPlace`: `historicalPlace(response)` on loading, `{ index, source: bundle }` during the visit |
| `mapUpdatedAt` | gone. Do not read dates to judge a place |
| the list scrolls to `Math.min(savedIndex, …)` | `textPosition(phrases, place)`, or no scrolling |
| `saveProgress`, `markProgressSynced`, own timer and POST in the screen | `openProgress(bookId)` → `record(index, delayMs)`, `close()`. **The screen never posts progress itself** |
| `ReaderScreen` holds everything | `ReaderScreen` mounts `BookReader` with the book as key. Tests mount `BookReader` |
| `placeNeedsReview`: the book changed | the place cannot be confirmed. New texts: `startHere`, `fromStart`, `speed` |
| notice and tap | a box with the phrase and two choices, shown until the user decides. **M1's start question replaces this box** and must keep its rules: show the phrase, warn when `unverified`, start nothing before the choice |

**PR #104 was built on `cea0917`, before this correction.** It has to take in this baseline before it can be accepted. It was not
touched here. A trial merge, not kept, names the files to reconcile; see the report §6.
