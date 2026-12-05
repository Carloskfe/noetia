# E-1A-R1: UX-5 remaining decisions (NOT DECIDED; reserved for the persistence-policy review)

The persistence contract (`contracts-v3.md`) produces machine-level outcomes. What the user sees for each is undecided. **No default is implemented.**

| # | Situation (contract outcome) | Questions |
|---|---|---|
| UX5-1 | `CONTENDED` claim, or `SESSION_SUPERSEDED` (another device or tab continued) | prompt or silent? which position is offered first? per stream (reading vs audio)? |
| UX5-2 | `offline_conflict` candidates (per stream) | show both positions? labels? is approximate device time shown (display only, never ordering)? |
| UX5-3 | `phrase_set_mismatch` candidates and `RECONCILIATION_REQUIRED` restores (UX-3) | what does reconciliation look like when no qualified mapping exists (start of book? chapter list? saved text excerpt?) |
| UX5-4 | legacy-client writes after protocol 2 (`legacy_after_protocol2`) | surface them, or drop them after a period? |
| UX5-5 | candidate retention | how long candidates are kept; whether dismissal is per device or global |
| UX5-6 | `CLAIM_REQUIRED` after sequence exhaustion (practically unreachable) | silent re-claim acceptable? |
| UX5-7 | minimum client protocol enforcement (needed for the `enforce` compatibility strategy) | date, scope, and the message to legacy users |
