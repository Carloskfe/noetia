# NEM-027 E-1A-M1: Mobile Reading Mode Parity — completion report

**Status: REVIEW (STOP).** The mobile reader has three explicit modes: Reading, Active Listening and Audio only. Local,
**simulated** qualification is complete. **No device, emulator or iOS simulator was used.** No merge, deployment, EAS build,
new dependency, database, entitlement or compensation change.

## 1. Baseline

| Item | Value |
|---|---|
| E-1A-I1 dependency, PR #103 head, verified live | `cea0917ee48521be7ee35121a6e79a1dd3bbe67f` (tree `2ada331`) |
| It contains | PR #101 `8aea8aa` and PR #102 `1522104`, both unchanged |
| Reference main | `8f2f294378a8cdc7472f2849ce533981605fcb01` |
| This branch | `nem027/e1a-mobile-modes`, a separate draft PR onto `nem027/e1a-reader-integration` |
| CI | runs only for PRs into `main`. None ran |

E-1A-I1 **has not been reviewed by PA yet**. If it changes, this branch must follow.

[`specification.md`](specification.md) holds the rules per mode, transitions, the start question and the interface inventory.

## 2. Results

| Check | Result |
|---|---|
| Real reader screen over the installed `expo-av` class and a **simulated** native player, Android and iOS | 139/139 |
| Mobile full suite | 814/814 (679 before) |
| Web full suite (no web change) | 938/938 |
| Mutation check | every one of 43 defects noticed |
| Real screen drawn and clicked in Chromium with stand-ins for the native components | 9/9 scenarios, 31 checks, 12 pictures |
| `tsc`, app and tests | pass |
| 80% global coverage gate | still red, as on `main`; statements went from 63.4% to 66.5% |

The pictures in [`evidence/screens`](evidence/screens) show the real screen's output, but **fonts, spacing and gestures are a
browser's, not a phone's**.

## 3. Required scenarios

S = simulated screen. B = browser drawing.

| # | Scenario | Evidence | # | Scenario | Evidence |
|---|---|---|---|---|---|
| 1 | All three modes | S B | 9 | Two-phrase steps | S B |
| 2 | Text-only books | S B | 10 | 15-second skips | S B |
| 3 | Audio without synchronization | S B | 11 | One player | S B |
| 4 | Synchronized books | S B | 12 | Recovery and degraded synchronization | S B |
| 5 | Switching while playing | S B | 13 | Subscription restrictions | S, a refused book; the server checks are unchanged |
| 6 | Switching while paused | S | 14 | English and Spanish | S B |
| 7 | Switching during a seek | S | 15 | Close and reopen | S B |
| 8 | Audio only keeps the reading place | S B | 16 | Background and foreground | S in part: status gaps of 20 s, the system pausing, another app holding the audio. Nothing about a real lock screen |

## 4. Found and corrected

| Defect | Where it came from |
|---|---|
| **The audio could jump back about 3 seconds after a seek** if the phone was busy for about 200 ms when an iOS seek landed. The position returned by the seek was already old, so the controller refused it and asked again. The adapter now asks for the live position. Tested up to 800 ms | E-1A-S1 adapter. My E-1A-I1 tests used only simulated Android and missed it |
| Closing the player scrolled the text back to where the book was opened | `main` |
| Scrolling to a phrase further than the list had drawn did nothing, so a saved place deep in a long book was not shown | `main` |
| A downloaded book never offered audio | `main` |
| "Another app is using the audio" was hidden in books without synchronization | E-1A-I1 |
| A book with audio but no text showed only an error | `main` |

## 5. Behaviour changes to confirm

| ID | Question | Implemented |
|---|---|---|
| Q-M1-1 (PO) | D-3 says to ask **whenever** the user returns from reading to listening. Skip the question when both places are the same? That was proposed (BP-7), never approved | always asks |
| Q-M1-2 (PA) | Scrolling by hand now saves the reading place on mobile, as on web and as in the D-3 contract. Before, only a tap did | saves; automatic scrolling does not |
| Q-M1-3 (PO) | Wording of the new texts | drafted in both languages, from the web's where one existed |

## 6. Persistence limitations

None of these was worked around.
- **The last heard position lasts only while the book is open.** The server cannot store it, and D-3 requires it to hold across
  devices. After reopening, the question offers the reading place, a phrase or the beginning.
- **Audio-only listening saves nothing.**
- A saved place carries no phrase-list identity, so a changed book leads to a warning, not a conversion.
- Books without a map have no saved reading place, as before.

All four wait for protocol 2 (E-1B).

## 7. Still needed on real devices

1. Each mode on iOS and Android: play, seek, switch, close.
2. The correction in §4 under load: open Active Listening in a long book on an older phone and listen for a jump.
3. Lock screen, background for minutes, a call, headphones removed, another app taking the audio.
4. A saved place deep in a book of thousands of phrases; scrolling while narration follows.
5. VoiceOver and TalkBack: tabs, the question, the position bar, and that covered text is not read.
6. Large text sizes and narrow phones; the emoji symbols on both systems.
7. Losing and regaining the network.

Where decoded audio lands was **not measured**. Club live sessions still use the raw storage address (reported in E-1A-I1).

## 8. Commits

| SHA | Content |
|---|---|
| `5d9f369` | implementation, texts, tests, harness |
| `aec1055` | one more test, one redundant line removed |
| the commit adding this file | report and evidence |

## 9. Changed application files

```
M	services/mobile/src/components/AudioPlayerBar.tsx
A	services/mobile/src/components/ReadingModeTabs.tsx
A	services/mobile/src/components/StartListeningSheet.tsx
M	services/mobile/src/i18n/en.ts
M	services/mobile/src/i18n/es.ts
A	services/mobile/src/lib/format-time.ts
M	services/mobile/src/lib/playback/expo-av-adapter.ts
M	services/mobile/src/lib/reader-mode.ts
M	services/mobile/src/screens/reader/ReaderScreen.tsx
A	services/mobile/tests/unit/components/AudioPlayerBar.spec.ts
A	services/mobile/tests/unit/components/StartListeningSheet.spec.ts
A	services/mobile/tests/unit/lib/format-time.spec.ts
M	services/mobile/tests/unit/lib/playback/expo-sound.ts
M	services/mobile/tests/unit/lib/reader-mode.spec.ts
M	services/mobile/tests/unit/screens/ReaderScreen.navigation.spec.ts
```
