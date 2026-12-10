# E-1B-P1 · 2. PO decision register

**Authority:** Product Owner, Option A approved, 2026-12-05; issued by Product Architecture.

These decisions are **recorded, not made here**. They supersede the "engineering default" column of `../05-ux5-pd-matrix.md` (B.1 defaults), which stays unchanged as a historical record.

| ID | Approved policy | Persistence consequence (P1) |
|---|---|---|
| PD-1 | Offer the user a choice during cross-device conflicts | claim with a stale view → `CONTENDED`; superseded writes → candidates; never applied automatically |
| PD-2 | Default to the authoritative server position, without automatically jumping; device time is informational only | the record position is server truth; logical keys hold no device time; reconcile ignores device clocks (an extra field is rejected) |
| PD-3 | Show unresolved candidates on the next book opening. **Preserve the latest legitimate candidate per device and stream until resolved** | `position_candidates`: no time-based deletion; replacement only by a strictly newer key. Supersedes B.1's "30 days". |
| PD-4 | Preserve legacy-client writes as candidates | after protocol 2, legacy writes go to the `('legacy', 'reading')` candidate, enforced in the DB by `tg_rp_protect` for **every** application version, including rollback |
| PD-5 | Keep audio-only progress independent from reading progress | split audio CHECKs; audio writes never change `phraseIndex` (diverted otherwise) |
| PD-6 | Do not mandate client upgrades without separate, evidence-based authorization | `books.legacyAccess = 'refuse'` requires `legacyAccessAuthRef` (CHECK); default `serve` / withhold |
| — | **No automatic expiration of unresolved user-progress candidates** | as PD-3 |
| — | Technical reconciliation-record retention is a separate replay-safety question | `06` + PO-R1; **30 days is not adopted** |
| DEP-1 | nonnegative PostgreSQL `integer`, 0…2,147,483,647 | `08` §8.3 |
