# E-1B-P2 · 13. Remaining decisions and schema-freeze recommendation

## 1. Decisions needed

| ID | Who | Question | Recommendation |
|---|---|---|---|
| **Q-P2-1** | PA | Should a bundle be allowed **without** a map? Today every bundle needs one, so a book with audio but no synchronization cannot store audio progress. Author uploads are often like this | Decide before freezing part B. Allowing it means nullable `mapVersionId` and `phraseSetId`, both or neither |
| **Q-P2-2** | PO | MinIO's community edition no longer gets security fixes, and the storage endpoint is public. Keep it, move to a maintained build, or replace it? | Treat as a separate, prompt infrastructure decision. It also decides which release E-1B-S1 must test |
| Q-P2-3 | PO | Is a COMPLIANCE lock wanted, so that not even root can delete a published version until it expires? | No, for now. Versioning and separate credentials already prevent substitution; the lock only adds protection against deletion, and mistakes become permanent too |
| Q-P2-4 | PA | Accept limits L-1…L-4 of the shared contract? | Yes. None overwrites or loses a position; L-2 can show one extra choice |
| Q-P2-5 | PA | Publish the phrase-set identity as the only definition, also for the C/D line? | Yes. Earlier C/D-5 digests stay valid only inside their own evidence |
| PO-D1 | PO | Deleting a book discards its readers' progress and unresolved candidates (unchanged behaviour) | Information only |

## 2. Is the schema ready to freeze?

| Part | Recommendation | Why |
|---|---|---|
| **A. Positions, candidates, reconciliations, phrase sets** | **Ready for PA's freeze review** | No conflicting definition remains between PR #99 and PR #100. Every candidate the contract can create was inserted into the schema model. What is left is PostgreSQL proof, which needs the frozen text first |
| **B. Playback bundles and relations** | **Do not freeze yet** | Depends on E-1B-S1 and Q-P2-1 |

Freezing part A does **not** authorize migrations, and does not show that PostgreSQL enforces it.

## 3. What blocks activation, even after a freeze

1. E-1B-I1 on real PostgreSQL, including the rollback drill.
2. Client queue rules CQ-1…CQ-8: no client implements them.
3. For bundles: E-1B-S1, the real bucket and credentials, and the removal of root credentials from every application.
4. K2 and K3 stay blocked.
