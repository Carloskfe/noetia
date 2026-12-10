# PA-NI-01: canonical phrase identity validation

## 1. Verified contract

| Source (at `8f2f294`) | What it establishes |
|---|---|
| `services/api/src/books/sync-map.entity.ts` `SyncPhrase.index: number` | identity is a number; stored in `jsonb`, so the database does not validate it |
| `ingestion/phrase-splitter.service.ts`, `books/srt-parser.service.ts` | both producers assign `index++` from 0 over **all** entries, headings and separators included: generated maps have `index === array position`, unique and increasing |
| `ingestion/phrase-aligner.ts` | keeps `index` unchanged |
| `POST /books/:id/sync-map` (admin) | accepts any `phrases` array without validation, so malformed identities are possible in principle |
| `reading-progress.entity.ts`, `club-discussion.entity.ts` `phraseIndex` `int` | PostgreSQL `int`: the largest storable identity is 2,147,483,647 |

`index === position` is a property of today's producers. It is **not** assumed: the PA-reviewed fixture `Q` uses
100…112, and the two values are kept separate everywhere.

## 2. Rules

A phrase has a **safe identity** only if all of these hold:

1. `index` is present; otherwise `missing`.
2. `index` is a JavaScript number and an integer; otherwise `malformed` (strings, booleans, `null`, NaN, ±∞, fractions).
3. `0 ≤ index ≤ 2147483647`; otherwise `out-of-range`.
4. No other entry of the map, of any type, has the same `index`; otherwise every copy is `duplicate`.
5. Among the entries passing 1–4, `index` is greater than every earlier one and smaller than every later one;
   otherwise `out-of-order`. Both sides of an inversion are flagged: nothing says which one is right.

No value is coerced, renumbered, repaired or written back. A missing `index` is never replaced by the array position.

## 3. Outcomes

- A resolution or step whose **landing phrase** has no safe identity returns
  `{ kind: 'invalid', rule: 'invalid-identity', fault, position }`. It carries no target, so it cannot become a seek.
- The phrase is **not skipped** in favour of a neighbour: it still counts as one narrated phrase, so "two narrated
  phrases" keeps its meaning.
- Stepping **from** or **past** an unsafe phrase is allowed. The array position locates it, and it is not a target.
- The direction is reported as unavailable, so the control is disabled.

## 4. Saved reading positions

The stored `phraseIndex` is ambiguous: web writes an array position, mobile writes the canonical `index`.
`resolveSavedIndex` accepts it only when both readings agree, that is, when the phrase at position `n` has the safe
identity `n`. Otherwise it returns `{ kind: 'invalid', rule: 'unresolved-saved-index' }` and no seek is made. Nothing is
bound or rewritten (P0-opt). The normal selection rules (D-1, U-1, U-4) then apply.
