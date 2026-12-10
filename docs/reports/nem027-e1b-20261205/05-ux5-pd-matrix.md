# E-1B-P0 · 5. UX-5 / PD-1…PD-6 decision matrix (for the PO; NOTHING approved here)

## 5.1 Source definitions (exact, B.1 `04-persistence-architecture.md` §8, PR #98)

| ID | Question (verbatim) | B.1 engineering default (verbatim) |
|---|---|---|
| PD-1 | What does a device show when its claim is **contended** or its session is **superseded** (another device continued)? | "You continued on another device at phrase N. Continue from there / Stay here." No automatic jump |
| PD-2 | Offline **conflict**: which position is shown first, and is device time shown? | Show both positions with coarse labels ("this phone", "web"); device time as an approximate hint labelled as such; default selection = the authoritative (server) position |
| PD-3 | When are candidates shown (on open, in a menu) and for how long are they kept? | On next open of the book; keep the latest per device for 30 days |
| PD-4 | Legacy-client writes after protocol-2 use: surface them as candidates to the user, or drop them silently after a period? | Surface as a candidate; review after M-4 data |
| PD-5 | Should audio-only listening (no sync) also move the reading position? | No (audio only), consistent with D-3's separation |
| PD-6 | Minimum client protocol enforcement date, if any | Decide after M-4 telemetry; no enforcement before |

## 5.2 Decision matrix

| Topic | Options | User-visible consequence | Data preservation | Complexity | Storage | Engineering recommendation (not a decision) |
|---|---|---|---|---|---|---|
| **Contended session** (claim with a stale view) | (a) prompt "continue there / stay here"; (b) silently stay, keep the other as a candidate; (c) silently jump | (a) one choice; (b) none; (c) surprise jump | (a)(b) keep both; (c) local position becomes a candidate | (a) medium; (b) low; (c) low | one candidate row per stream | **(a)** = PD-1 default |
| **Superseded session** (the tab keeps writing after another device claimed) | (a) notify on next interaction; (b) silent candidate | (a) a notice; (b) none until next open | both keep a candidate (latest per device and stream; delayed older writes cannot replace it) | low | same | **(b) + show at next open** (PD-3 a) |
| **Legitimate competing positions** (two devices, both valid) | (a) authoritative server position + candidate list; (b) furthest position | (a) list on open; (b) automatic | (a) all kept; (b) violates D-4 (no ordering by position) | (a) medium | one row per device and stream | **(a)**; (b) is prohibited by D-4 |
| **Offline conflicts** | (a) show both, server default (PD-2); (b) prefer the offline position | (a) a choice; (b) silent overwrite | (a) both kept; (b) loses server progress | medium | candidate + reconciliation row | **(a)** = PD-2 default |
| **Legacy writes after protocol upgrade** | (a) candidate (PD-4); (b) drop after a period; (c) apply | (a) may appear in the list; (b) silent loss after the period; (c) silent overwrite of protocol-2 state | (a) kept; (b) deletes user progress (needs explicit approval); (c) unsafe | low | one legacy slot per record | **(a)**; (b) only with an explicit PO policy |
| **Candidate retention and disposal** | (a) keep until resolved; (b) keep N days then dispose; (c) keep the latest per device indefinitely but dispose on account or book deletion | (a) the list may grow with reinstalls (new device ids); (b) silent loss of unresolved progress; (c) bounded by device count | (b) **deletes unresolved user progress** | low | about 0.4 KB per candidate (§6) | **(a) or (c) by default**; (b) only by explicit PO decision. Not introduced silently |
| Audio-only moves reading (PD-5) | (a) no; (b) yes | — | — | low | none | PD-5 default (a) |
| Protocol enforcement (PD-6, needed for `enforce`) | date and scope | legacy users refused for affected books | — | OP | none | decide after telemetry; no enforcement before |

**Technical records** (reconciliation idempotency rows) are not user progress. A bounded retention (30 days, proposal) is safe: a replay after the purge cannot overwrite newer state, because it is re-checked against current revisions. That is a separate decision from user-candidate retention.
