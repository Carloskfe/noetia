# E-1A-R1: approved product-decision register

## 1. Approved PO decisions (recorded, not made here)

| ID | Approved decision | Where encoded | Known-answer vectors |
|---|---|---|---|
| D-1 | unmatched phrase selected → nearest preceding narrated phrase (across chapters) | `harness/navigation_v2.py` `select` | `select` (consecutive unmatched; across a non-narrated heading) |
| D-2 | phrase controls move exactly two narrated phrases, skipping structural and unmatched phrases, across chapters | `step` | `step` (A→C, B→D across a chapter, backward D→B) |
| D-3 … D-6 | earlier approved requirements (B/B.1/C/D): text/audio position separation (D-3), no timestamp ordering of independent actions (D-4), D-5, D-6 | preserved; not changed by R1 | — |
| **U-1** | unmatched phrase before the first narrated phrase → **no seek** | `select` → `U-1:no-seek` | M1 i=0 |
| **U-2** | fewer than two narrated phrases remain → move to the available first/last narrated phrase | `step` → `…+U-2` | M1 9→10, 4→2, u1→A |
| **U-3** | from an unmatched phrase: resolve to the preceding narrated phrase, then navigate two narrated phrases | `step` → `U-3` | M1 u2→D, u3→C |
| **U-4** | heading/separator selected → next narrated phrase, if available | `select` → `U-4`, `U-4:none-available` | M1 i=1, 3, 8, 11 |
| **UX-1** | freeze the last legitimate highlight during temporary seek uncertainty | `seek_controller_v2` (`highlight_position` keeps the last estimate while pending; nothing persisted) | `Consistency.test_stall_…`, `test_confirmed_only_…` |
| **UX-2** | persistent sync unavailability → audio-only playback **with a brief explanatory notice** | controller: no highlight, audio seconds only (`phrase_eligible: false`); notice copy is an implementation item (4-file i18n rule) | `Consistency.test_sync_unavailable_…` |
| **UX-3** | preserve unversioned saved progress; require reconciliation where identity cannot be safely established | persistence v3 keeps the legacy `phraseIndex`; controller restores only via an explicit relation; otherwise `RECONCILIATION_REQUIRED` | `PAE1A07.*` |
| **UX-4** | isolate the existing 250 ms web offset before measured replacement | implementation item T-1 (`../implementation-inventory.md` §3); **no new compensation value** | — |
| **UX-5** | **NOT DECIDED**: reserved for the persistence-policy review | open questions in `ux5-open-questions.md` | — |
| **UX-6** | continue across bundle changes only when compatibility is established | `seek_controller_v2._relation_target` (same / qualified same-timeline / qualified mapping; else reconciliation) | `PAE1A07.*` |
| **UX-7** | no phrase highlight before the first narrated phrase | rule for implementation (web returns −1 today, mobile returns 0: mobile must change) | — |
| **UX-8** | phrase skipping in hybrid mode; time skipping in audio-only mode | `step(mode='audio-only')` → `UX-8:time-skip-mode` | M1 audio-only vector |

## 2. Undefined interactions: proposals only (no policy invented)

| ID | Edge case | Why undefined | Proposal (for PO) |
|---|---|---|---|
| **P-A** | U-3 from an unmatched phrase with **no preceding narrated phrase** (U-1 territory) | U-3 needs a preceding narrated phrase; U-1 says "no seek" for *selection* only | Treat as U-1: **no movement**, with no seek. Alternative: forward step = the first narrated phrase |
| **P-B** | D-2/U-2 when the current narrated phrase **is already** the first (backward) or last (forward) | U-2's target equals the current phrase | No movement, with the control shown disabled. No restart of the current phrase |
| **P-C** | D-2 started from a **structural** phrase | U-3 covers unmatched starts only | Resolve via U-4 (next narrated phrase), then ±2. Alternative: by symmetry with U-3, resolve backward first |
| **P-D** | any navigation when the map has **no narrated phrase** | no target exists | Phrase navigation disabled; time skipping as in audio-only (UX-8) |
| **P-E** | UX-8 mode switch while a phrase step is pending (hybrid → audio-only) | timing of a mode change during a pending seek | The pending seek completes or is superseded per the controller; the new mode applies to the next control use |

**Hard rule kept in every case:** navigation from an unmatched phrase with no preceding narrated phrase never resolves to 0. Both the vectors and the mutation check enforce it.
