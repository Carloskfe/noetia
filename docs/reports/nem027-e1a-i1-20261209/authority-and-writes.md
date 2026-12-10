# NEM-027 E-1A-I1: playback authority and progress writes

## 1. Legacy playback authority removed

| Removed | Was |
|---|---|
| Web: the page's `<audio>` element and its ref | the old player |
| Web: six listeners (`timeupdate`, `durationchange`, `play`, `pause`, `error`, `loadedmetadata`) | highlight, duration, state and reload logic |
| Web: the deferred seek, the reload-and-resume refs, every direct write to `currentTime` | competing seek paths |
| Web: `seekTimeFor` | applied the 250 ms offset |
| Mobile: `useAudioPlayer.ts`, with its test file | a second player lifecycle. Its behaviour is now tested on the real screen |

Both readers create audio only inside `useReaderPlayback`, through one `SeekController`. Tests check that one player exists
and that leaving releases it. `EscuchaJuntosRoom` (web) and `LiveSessionScreen` (mobile) have their own players for live
club sessions. They are not readers and were not changed.

`reader-utils.ts` keeps the 250 ms constant and its helpers. **No reader uses them any more.** They stay until the offset
question is closed (UX-4).

## 2. Every progress write

| # | Path | Before | Now |
|---|---|---|---|
| W1 | Web, listening | the phrase under the raw clock, with the offset, in **every** view, also after an unconfirmed seek | only what the controller vouches for, and only with text and audio together |
| W2 | Web, scrolling | saved, also for the automatic scroll on opening | saved only after the reader has acted |
| W3 | Web, turning pages | same | same |
| W4 | Web, leaving or closing | the last 2 s were lost | the last confirmed place is saved |
| W5 | Web, switching view | an old audio save could land after a newer reading one | saved at once on leaving Escucha Activa |
| M1 | Mobile, tap while listening | the tapped phrase, whether or not the audio got there | the place where the audio was confirmed |
| M2 | Mobile, tap while only reading | the tapped phrase | unchanged |
| M3 | Mobile, listening on | **nothing was saved** | confirmed places, as on web |
| M4 | Mobile, offline queue | every place stayed queued **even after the server accepted it**, so reconnecting could overwrite newer progress from another device | removed from the queue once accepted |
| M5 | Mobile, reopening the player | went back to the place from when the book was opened | goes to the latest place of this visit |

Never saved: pending, failed, cancelled, external or lost positions; buffering; phrases without a safe identity; a return to
a start nobody had listened from.

## 3. What the endpoint cannot store

`POST /books/:id/progress` holds one phrase index.
- **Audio-only listening** has nowhere to be saved. The reading place on the server is kept.
- Audio seconds are never encoded as an index, and no second storage was invented.
- The identity of the phrase list cannot be stored either, hence §2 of [`decisions.md`](decisions.md).

Protocol 2 (E-1B) removes these limits.
