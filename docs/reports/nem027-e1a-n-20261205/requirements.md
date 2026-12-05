# NEM-027 E-1A-N: recorded approval and product requirements

## 1. Authority

| Item | Value |
|---|---|
| Mission | NEM-027 E-1A-N "Shared Phrase Navigation Implementation" |
| Authority | Product Owner, Option A approved, 2026-12-05; issued by Product Architecture |
| Classification | Bounded application implementation and local qualification |
| Reference main | `8f2f294378a8cdc7472f2849ce533981605fcb01` |
| Architecture reference | PR #99 at `95e1c8d044daefcd1b9fdcfafb914e6a5dd01004` (`docs/reports/nem027-e1a-20261204/r1/decisions-register.md`) |
| Schema / infrastructure / deployment | not authorized / not authorized / not authorized |

## 2. Preserved earlier decisions (unchanged by this mission)

| ID | Decision | How E-1A-N uses it |
|---|---|---|
| D-1 | Selecting an unmatched phrase resolves to the nearest **preceding** narrated phrase, across chapters | `resolveSelection`, rule `D-1` |
| D-2 | Phrase controls move **exactly two narrated phrases**, skipping structural and unmatched phrases, across chapters | `stepNarrated`, rule `D-2` |
| D-3 | Text and audio positions are separate | Not touched. The component returns a target. It does not write either position. |
| D-4 | Independent actions are not ordered by timestamps | Navigation uses canonical map order only. Timestamps decide only whether a phrase is narrated. |
| D-5, D-6 | Earlier approved B/B.1/C/D requirements | Not touched |

## 3. Requirements approved 2026-12-05 (recorded, not made here)

| ID | Approved requirement | Encoded as |
|---|---|---|
| U-1 | Selecting an unmatched phrase before the first narrated phrase must not trigger a seek | `no-seek` / `U-1:no-seek` |
| U-2 | Fewer than two narrated phrases remain → move to the available first / last narrated phrase | `target` / `…+U-2` |
| U-3 | From an unmatched phrase: resolve to its preceding narrated phrase, then navigate two narrated phrases | `target` / `U-3` |
| U-4 | Selecting a heading or separator resolves to the next narrated phrase, if available | `target` / `U-4`, or `no-seek` / `U-4:none-available` |
| UX-7 | Do not highlight a phrase before the first narrated phrase | The navigation outputs never target a pre-narration phrase. Highlight resolution itself is **not** changed here: the mobile highlight returns 0 today and must change at integration (§5). |
| UX-8 | Phrase skipping in hybrid mode; time skipping in audio-only mode | `time-skip` / `UX-8:time-skip-mode`. **No interval is introduced.** The existing 10 s (web) / 15 s (mobile) behaviour stays where it is. |
| P-A | No preceding narrated phrase → do not move or seek | `no-movement` / `P-A:no-movement` |
| P-B | At the first / last narrated phrase, disable movement in the exhausted direction | `no-movement` / `P-B:no-movement`; `navigationAvailability` reports the direction disabled |
| P-C | From a structural phrase, resolve to the next narrated phrase before the two-phrase movement | `target` / `P-C` (or `P-C+U-2`) |
| P-D | No narrated phrases → disable phrase navigation, keep audio-only time skipping | `unavailable` / `P-D:unavailable`; availability `controls: 'time'` |
| P-E | During a mode change, keep the latest valid pending seek intent only if its target is still compatible; otherwise cancel it | **Seek-controller dependency. Not implemented here** (§4). |

## 4. P-E: recorded as a seek-controller dependency

P-E governs pending seek intents across a mode change. That is media-lifecycle behaviour, and this mission excludes it. The navigation component holds no pending state, issues no seeks and has no mode-change hook.

What the component gives a future seek controller for P-E:
- a deterministic re-evaluation: calling `stepNarrated` / `resolveSelection` again under the new mode returns either a still-valid target, or a `time-skip` / `unavailable` / `no-movement` outcome;
- canonical identity on every target (`phraseIndex`, `position`).

Together these let the controller decide whether a pending intent's target is still compatible.

The compatibility rule itself, and the cancellation, belong to the seek-controller mission.

## 5. Definitions used by the component

**Narrated.** A phrase is narrated only if all of these hold:
- `type` is `'text'`, or the `type` field is absent;
- `exception !== true`;
- `startTime` and `endTime` are both finite numbers (not strings or booleans);
- `0 ≤ startTime < endTime`.

This is the same rule as the PR #99 reference model `navigation_v2.py` `narrated()`. A phrase that starts at `0 s` is narrated. Narration is never inferred from a nonzero start alone.

**Unmatched.** A `text` phrase (or one with no `type`) that is not narrated. This covers aligner exceptions (whose timestamps are left at 0), zero-duration text, and malformed timing.

**Structural.** Any other `type`: `heading`, `paragraph-break`, an unknown type, or a non-object entry.

**Canonical identity.** Every target returns:
- the array `position`;
- the phrase's own `index` field (`phraseIndex`), verbatim;
- the phrase's own `startTime`, verbatim.

The component adds no nudge or offset. The existing 250 ms offset stays inside `seekToPhrase` and is unchanged. The component never manufactures a timestamp for an unmatched or structural phrase.

## 6. Interpretation flagged for PA confirmation

**Q-N1.** P-C applies when no narrated phrase follows the structural phrase, for example a heading for an un-narrated appendix after the last narrated phrase.

P-C says to "resolve to the next narrated phrase", and U-4 says "if available". The component returns `no-movement` / `P-C:none-available` in both directions. That is the no-seek reading, consistent with U-4 and P-A.

The alternative, resolving backward to the preceding narrated phrase, is **not** implemented. It needs a PA/PO decision if it is wanted. Vectors: `Tail` cur 2 / 4.
