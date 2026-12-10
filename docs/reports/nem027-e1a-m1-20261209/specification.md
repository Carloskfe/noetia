# NEM-027 E-1A-M1: mobile reading modes

## 1. Modes

| | Reading (`text-only`) | Active Listening (`hybrid`) | Audio only (`audio-only`) |
|---|---|---|---|
| Tab label, es / en | Lectura / Reading | Escucha Activa / Active Listening | Solo audio / Audio only |
| Needs | text | text, audio and at least one phrase with usable times | audio |
| Shows | the text, no highlight | text, highlight, player bar | title and player bar |
| Player | **none** | one | **the same one** |
| Buttons | none | two narrated phrases | 15 seconds |
| A tap on a phrase | saves the reading place | moves the audio there (D-1) | — |
| Moves the reading place | tap, scrolling by hand | confirmed audio positions | **never** (PD-5) |

The selector appears only when the book has audio. A mode the book cannot support is shown greyed out, announced as
disabled, and cannot be chosen.

| Book | Modes |
|---|---|
| Text only | reading, without a selector |
| Text and audio, no usable times | reading, audio only. The existing "no synchronization" notice explains why |
| Synchronized | all three |
| Audio without text | audio only, opened directly, silent until play is pressed |
| Downloaded copy, online, same text as today's book | all three, with today's times |
| Downloaded copy, online, text changed since | reading, audio only, and a notice to download it again |
| Downloaded copy, offline | reading |

The server still decides access: a book it refuses has no text, selector or player. No entitlement rule was added.

## 2. Changing mode

| From → to | What happens |
|---|---|
| Active Listening ↔ Audio only | same player, same position, same playing or paused state. A seek under way goes on (P-E) |
| Audio only → Active Listening | the text goes to the phrase being narrated, also when paused. From there both advance together (D-3) |
| Either → Reading | the player is released. A seek that had not landed is dropped. The text returns to the narrated phrase, or stays where it was after audio only |
| Reading → either | the question below |

Audio only lies over the text instead of removing it, so the text keeps its exact place.

## 3. "Where do we start?" (D-3)

| Choice | Offered when |
|---|---|
| Continue listening · 12:34 | a confirmed audio position exists from this visit and the book was not heard to its end |
| Where you're reading, with the phrase | the reading place leads to a narrated phrase. If the book changed since it was saved, with a warning |
| Choose a phrase | the book is synchronized. The text stays open with a banner; a phrase that leads nowhere keeps waiting |
| From the beginning | always |

- Opening the question, cancelling it, or looking for a phrase **writes nothing and creates no player**.
- Nothing moves by itself to a saved place, whichever device saved it.
- If only one start is possible, there is no question.
- The choice starts playback. Nothing is heard until the audio has arrived.

## 4. Messages

| Situation | Text |
|---|---|
| Position lost in Active Listening | the existing one: keep listening, or tap a phrase. Buttons become 15 s, the highlight goes out |
| A seek failed in Audio only | **new**: the old text told the user to tap a phrase that is not on screen |
| Downloaded copy is out of date | **new** |
| Another app holds the audio | existing. Now shown before the "no synchronization" notice, which used to hide it |

## 5. Accessibility

Every control has a name in both languages, including play, pause, speed, close and the 15-second buttons, which had none.
Tabs announce selected and disabled. The position bar is adjustable in steps of 15 s. The covered text is hidden from
screen readers. Tabs are 44 points high. Times of an hour or more read `1:30:00`; an unknown length reads
`--:--` and not `0:00`.

## 6. Interface inventory

| File | Change |
|---|---|
| `components/ReadingModeTabs.tsx` | new: the selector. Replaces the 🎧 floating button |
| `components/StartListeningSheet.tsx` | new: the question, in the style of the existing sheets |
| `components/AudioPlayerBar.tsx` | names for controls, long durations. Same layout |
| `screens/reader/ReaderScreen.tsx` | modes, transitions, availability |
| `lib/reader-mode.ts`, `lib/format-time.ts` | rules without interface |
| `lib/playback/expo-av-adapter.ts` | one correction, see the report §4 |

The shared, mirrored playback files and the web app are unchanged.
