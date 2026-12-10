# E-1B-P2 · 3. Resolution register

"Resolved" means specified and verified in memory, pending PA review. Nothing here was run on PostgreSQL or MinIO.

## PA findings

| Finding | Resolution | Evidence |
|---|---|---|
| **PA-E1B-07** replay decided before authentication and validation | Seven ordered stages. Authentication first; then the **whole** request, every stream; only then replay. Identities are parsed before they are used as keys | r3 Q01–Q09; 15 bypass mutants killed |
| **PA-E1B-08** detection is not enforcement | Version-pinned retrieval from a dedicated versioned bucket, with credentials that cannot overwrite, delete or reconfigure. Audit is secondary | `test_p2.py` `Storage`; 9 mutants killed. **Enforcement is not established until the storage qualification runs** |

## Conflicts and gaps found while consolidating

| ID | Finding | Resolution |
|---|---|---|
| P2-F1 | **Three formulas for the phrase-set identity.** One depended on JSON key order, which `jsonb` changes. P0 and P1 cited none | One definition, checked in Python and Node (shared contract §3) |
| P2-F2 | **A restored device backup could lose new progress silently.** The counter falls behind, so new positions look old. P1 claimed the opposite | Client rules CQ-1…CQ-8; 400 random histories |
| P2-F3 | A purged session id could be reused under a newer key | The key is now the identity; the id is gone |
| P2-F4 | Superseded writes became candidates **unvalidated**, e.g. with an unknown bundle, which the database would reject with an error | Validated like any other write |
| P2-F5 | A stream refused by an exhausted counter was recorded as processed, so it could never be retried | Not settled; evaluated again |
| P2-F6 | v4 bound legacy values to the current phrase set and let them be adopted. That is the binding rejected as P0-opt, and it contradicted P1 | Legacy values carry no phrase set |
| P2-F7 | A client could use the device id `legacy` and overwrite the legacy candidate | Reserved, in the contract and in a CHECK |
| P2-F8 | Audio finished offline on a bundle retired meanwhile was refused | Kept as a candidate |
| P2-F9 | `tg_rp_protect` let a protected record be marked legacy again, and let audio or identity change without a revision | Three guards added ([`04`](04-rollback-protection.md)) |
| P2-F10 | Text-only books had no reading authority, because it came from the audio map version | `books.currentPhraseSetId` ([`05`](05-text-only.md)) |
| P2-F11 | Replacing `sync_maps.phrases` changes what an index means, with no trace | `tg_sm_phrases` withdraws the identity |
| P2-F12 | **MinIO's community edition no longer receives security fixes** ([`07`](07-immutable-retrieval.md) §6) | PO decision Q-P2-2 |
