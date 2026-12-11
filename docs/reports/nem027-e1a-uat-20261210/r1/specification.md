# Specification

## 1. What can be read, and what can be heard (K-1)

| Kind | Rule | Reading place | Audio target |
|---|---|---|---|
| Narrated phrase | text, with a start before its end, and not marked as an exception | yes | yes |
| Readable, not narrated | text, whatever its times say: none, zero, reversed, or marked | **yes** | no. A tap goes to the narrated phrase before it, as before |
| Structural | heading or break, **by its type** | stands for the text that follows it | next narrated phrase, as before |
| Unsafe identity | missing, not a whole number, out of range, repeated, or out of order | **never**: not sent, and not replaced by the position | never, as before |

One function decides the reading place for pages, scrolling and taps, on web and mobile: `readingIndexAt` in `phrase-navigation.ts`.
It gives the canonical index or nothing. The rules for audio in that file are unchanged.

**What counts as reading.** Turning a page, scrolling by hand, tapping a phrase. On web the page view now says whether the user turned the page.
Not reading: opening a book, automatic scrolling, a new layout or font size, listening with the text hidden.
Where the first phrase on the screen has no safe identity, the next one on it that has is used.

## 2. The first jump, and returning (K-2)

| Term | Meaning |
|---|---|
| Engine position | where the player stands. **It proves nothing** |
| Request | what the user asked for |
| Confirmed | the player has arrived there, by the rules of E-1A-S1 |
| **Earned** | really played, or requested and confirmed. The only place the reader may return to by itself |
| Historical reference | a saved place not yet confirmed. Kept, never returned to |

| Situation | Result |
|---|---|
| A request fails, and something was earned | returns there once and goes on, as approved (Q-S1-3) |
| A request fails, and nothing was earned | **silence**, notice, no highlight, nothing to save. The request is remembered |
| Then play | asks for exactly that place again. Each attempt is bounded, and none happens by itself |
| Then another phrase, time, or the beginning | goes there |
| Then ten seconds back or forward | counts from the place that failed |
| Data or events arrive late | ignored |
| The source breaks during or after it | the new one goes to the same place |
| Everything fails | playback gives up. Play, or another choice, starts from the chosen place, never from 0:00 |
| The user asks for the beginning | ordinary playback from 0:00, also where a phrase starts at zero |

The time limits did not change. An untouched start has no highlight any more, even if a phrase begins at 0:00.

## 3. Changing between reading and listening (I-4)

Going back to the text: the audio stops, **whatever was on its way is void**, and the last earned place is kept. Web keeps its player silent and mobile releases it;
the result is the same. Coming back, the question is always asked (D-3).

| Change | A jump under way |
|---|---|
| Active Listening ↔ Audio only | survives, if the phrase is in the loaded map (P-E, unchanged) |
| any listening → reading | void |

The cases are one file, byte-identical on both platforms (`transition-vectors.json`), and each app runs them on its real reader screen.
