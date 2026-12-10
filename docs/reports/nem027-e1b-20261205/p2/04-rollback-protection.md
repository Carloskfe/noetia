# E-1B-P2 · 4. Rollback protection review (`rollback-protection/2`)

`../p1/04-rollback-safe-writes.md` stays valid, including OS-1…OS-6, with the additions below. **The trigger is a proposal.**
The in-memory model shows the intended logic. It does not show that PostgreSQL behaves this way, and rollback must not be
called safe until E-1B-I1 proves it.

## Guards added to `tg_rp_protect`

| Condition on UPDATE | Result | Why |
|---|---|---|
| `legacyOnly` false → true | raise `tg_rp_no_demotion` | otherwise the next legacy write overwrites the protected position |
| an `audio*` column changes, `audioRev` does not | raise `tg_rp_audio_rev` | no audio change without a revision |
| `readingPhraseSetId` changes, `readingRev` does not | raise `tg_rp_reading_identity` | an index must not silently change meaning |

Old code never touches these columns, so the guards cannot affect it.

## Review checklist

| Topic | Specified behaviour | Shown in memory | To prove on PostgreSQL |
|---|---|---|---|
| Legacy write after protocol 2 | Kept as the legacy candidate; only `nextCandidateId` changes on the record | yes | PG-5, PG-17 |
| Mixed versions | Same; the trigger does not know who writes | yes | PG-17 |
| **Old API response to a diverted write** | The old code returns the object it tried to save, so it reports the **submitted** value as saved. The next `GET` returns the protected one. Nothing is lost, but an old client may appear to jump back | by reading the code | PG-28 |
| Candidate creation, replacement | One slot; id taken from the record; replaced by arrival | yes | PG-6 |
| Invalid legacy values | Negative, too large, fractional, null: the whole statement fails, as it partly does today (500) | yes | PG-24 |
| Legacy value beyond the phrase count | Kept, without a phrase set; it can be viewed or dismissed, never adopted | yes | — |
| Application rollback | Any version may run. **Schema** rollback is forbidden once protocol-2 data exists | no | rollback drill |
| Account and book deletion | Deletes do not fire this trigger | yes | PG-10…PG-13 |
| Trigger failure | The whole UPDATE is rolled back | yes | PG-24 |
| Counter exhaustion | Raises; nothing changes | yes | PG-24 |
| Claim racing a legacy write | Serialized by the row lock: applied before the claim, diverted after it | no | PG-25 |
| Publication racing a progress write | `books` row locked by both | no | PG-1, PG-2, PG-30 |

**Remaining boundary.** The table owner can disable a trigger. The API connects as the owner today, so a defect or an
attacker with the API's database access is not stopped. OS-3 detects a disabled trigger. A separate owner role would
prevent it; that is listed for E-1B-I1 as an option, not assumed.
