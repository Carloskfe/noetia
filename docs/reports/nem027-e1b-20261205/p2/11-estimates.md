# E-1B-P2 · 11. Storage and resource estimates

Estimates, not measurements, except where marked. P1's assumptions are kept (10,000 users × 10 books).

| Item | P1 | P2 | Reason |
|---|---|---|---|
| Reconciliation row | ~0.5 KB | **~0.4 KB** | no session id, one index fewer |
| Rows inside 30 days | ~300 MB | **~240 MB** | same |
| Permanent watermark rows | ~40 MB | **~32 MB** | same |
| `book_phrase_sets`, `books`, bundles | — | under 1 KB more per book | new columns |
| Text-only books | — | **no text copied** | existing phrases are used |

**Audio.** The last recorded MinIO archive was about **12.8 GB** (measured 2026-10-28, all buckets, compressed). The
`bundles` bucket holds a **second copy** of every published book until the legacy copy is retired, which this mission does
not authorize.

| | Today | All books published as bundles |
|---|---|---|
| Live objects | ~13 GB | up to ~26 GB |
| Server archives (4 weekly) | ~51 GB | up to ~102 GB |
| Offsite archive, each | ~12.8 GB | up to ~26 GB |

The 400 GB server disk should be enough, but **free space on the server and at the offsite destination was not checked**, and
must be before publication. Publishing book by book spreads the growth.

**CPU.** One full read per publication, to hash it. The supplemental audit of P1 is unchanged. No new service, paid or not.

**This mission:** text and in-memory Python only; every run under 1 s, the r3 mutation check under 1 minute.
