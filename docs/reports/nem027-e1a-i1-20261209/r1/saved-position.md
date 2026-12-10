# NEM-027 E-1A-I1-R1: what a saved position may be used for

**Rule.** A phrase index means something only together with the phrase list it was taken from. The legacy API does not say
which list that was. The server dates a write **when it arrives**, so a delayed write from an old map is newer than the new
map. A date therefore never makes a place trusted, and the readers no longer look at any.

## 1. Standing (`assessPlace`)

| Standing | When | Audio | Offered as |
|---|---|---|---|
| `current` | reached during this visit, in exactly the map object still loaded | may go there | "Continue from phrase N" |
| `verified` | an earlier place carrying a complete, equal descriptor. **Only fixtures can have one** | may go there | same |
| `unverified` | an earlier place without identity that leads to a narrated phrase here; or a place of this visit after the map was replaced | **only after the user decides** | warning, "Start at phrase N" and the phrase's text |
| `invalid` | no such phrase here, nothing narrated to reach, an unsafe index, or another identity | never | not offered |
| `none` | no record | never | not offered |

- Phrase N and its text are the ones where the audio will really start. If the saved index is a heading or an unmatched
  phrase, that is the phrase the navigation rules lead to, and it is shown as such.
- The user's decision is a **new** navigation intent. The place it leads to belongs to this visit. The old one is not declared
  compatible.
- Declining writes nothing, and the server keeps the original. The index is kept exactly as received, also when invalid.
- While an unverified place is being asked about, **play waits**: starting at 0:00 would soon replace that place.

## 2. Phrase 0 and nothing saved

Without a record the endpoint answers only `{ "phraseIndex": 0 }`. A record also has an id and a date. So a real place at
phrase 0 is recognized, and a book never opened is not mistaken for one. A failed request counts as no place.

## 3. Losing authority

| Change | Effect |
|---|---|
| Another map, even an equal one | a place of this visit becomes `unverified` |
| Another book | a new reader: text, place, question and player are gone |
| Another audio address for the same source | none: renewing an expired address changes neither map nor source |

## 4. Opening the text

The text opens at the phrase carrying exactly the saved index, or at the beginning. Mobile used to go to the last phrase when the
index was too large; it no longer does. Opening saves nothing. See Q-R1-1.
