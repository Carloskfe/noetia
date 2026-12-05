# E-1A: explicit unresolved UX decisions (for PA/PO; nothing decided here)

Each item lists the alternatives and an engineering default. **The default is not implemented** until decided.

| ID | Question | Alternatives | Engineering default (proposal) |
|---|---|---|---|
| **U-1** | D-1 when an unmatched phrase precedes every narrated phrase | (a) no seek, with a brief notice; (b) seek to the first narrated phrase; (c) seek to 0 | (a): never seek to 0 silently |
| **U-2** | D-2 at the ends (fewer than two narrated phrases left) | (a) no move; (b) clamp to the first/last narrated phrase; (c) move by the remaining one | (b), with the control visibly disabled at the boundary |
| **U-3** | D-2 started from a non-narrated phrase (structural or unmatched) | (a) positional: ±2 narrated phrases from that point; (b) resolve the start via D-1 first, then ±2; (c) disabled | (b): consistent with the selection rule |
| **U-4** | Selecting a structural phrase (heading, separator) | (a) next narrated phrase; (b) nothing; (c) D-1 | (a) |
| **UX-1** | Temporary seek uncertainty (pending, unconfirmed, buffering): what the user sees | (a) nothing new: the highlight is frozen on the last legitimate phrase; (b) a subtle "syncing" indicator after > 1 s; (c) a spinner on the control | (a) for E-1A (no new UX), (b) as a later proposal |
| **UX-2** | Persistent synchronization unavailable (no or incompatible map) | (a) audio-only, without highlight and without notice (today's map-absent behaviour); (b) audio-only with a one-line notice "sync not available for this edition"; (c) block Escucha Activa and offer text or audio separately | **no new permanent UX without approval.** Keep (a) until decided; (b) recommended |
| **UX-3** | Saved progress without phrase-set identity (all existing records) | (a) resolve as today, flagged `LEGACY_UNVERIFIED`; (b) ask the user once ("continue at …?") when the map changed after the progress was saved (`syncMap.updatedAt > progress.updatedAt`: both fields exist today); (c) always ask | (b): uses existing timestamps, no schema change, no guessing after a re-seed |
| **UX-4** | The 0.25 s universal web offset (`PHRASE_SYNC_OFFSET_SECONDS`) | (a) keep unchanged until engine and asset models are qualified; (b) move it behind the observation/command mappings as an explicit, scoped parameter (same value, no behaviour change), then replace it per qualified model; (c) remove it | (b) then measured replacement. **Never silently removed or replaced by another constant** (`implementation-inventory.md` §3) |
| **UX-5** | Position conflicts: contended or superseded sessions, offline conflicts, legacy writes after protocol 2, how long candidates are kept (B.1 PD-1…PD-6) | as listed in B.1 `04` §8 | unchanged B.1 defaults; still PO decisions |
| **UX-6** | A bundle change during a session (seek controller §5 case 4): continue, or ask | (a) translate silently for K0/K1, ask for incompatible; (b) always notify | (a) |
| **UX-7** | Unify web and mobile highlight before the first narrated phrase (web −1 vs mobile 0, R6) | (a) no highlight; (b) the first narrated phrase | (a) |
| **UX-8** | Do D-2 controls (± 2 narrated phrases) **replace** the ±10 s (web) / ±15 s (mobile) skip buttons, or add separate controls? Time-based skipping is the only navigation when synchronization is unavailable | (a) replace in Escucha Activa, keep time skip in audio-only; (b) add separate phrase controls; (c) replace everywhere | (a) |
