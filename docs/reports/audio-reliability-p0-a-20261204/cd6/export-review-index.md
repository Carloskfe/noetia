# C/D-6 §9: export revision 4, review index (no new development; production gate CLOSED)

**Tool:** `harness/cd5/export/prod-readonly-object-export-v4.js` (252 lines).

**Full SHA-256:** `95479b6af6c4a5ee70801c86492a2d0c8e871c962b6f9969a922a5ddc91ba03e`, re-computed in C/D-6 and unchanged since C/D-5 `66ab699`. History: revision 3 = `4771512cda8860c15918aa8182398ac8040fb69ae2f4a7021f43c9c9041aa390` (unchanged).

**Evidence:** `evidence/cd5/export/` (C/D-5 run), summarized in `cd5/export-r4.md`. Nothing was re-run in C/D-6; there is no code change and no new safety issue.

| Review item | Where (line in v4) | Local evidence |
|---|---|---|
| Configuration validation | `requireConfig` `:42`; called `:167` **before** `require('@aws-sdk/client-s3')` / `require('pg')` `:174` | unit `test_config.js` 47/47 (includes the ordering assertion); Z01–Z12 |
| Required explicit credentials | 10 required variables, no fallbacks; known defaults refused `KNOWN_DEFAULTS` `:40`; refusals name variables only | Z02–Z05, Z10, Z11; leak scan PASS |
| Connection refusal behaviour | refusal returns exit 2 before any client module loads | **0** PostgreSQL connections (`log_connections`) and **0** fake-S3 requests during Z; 17 tool connections after Y (`pg-connections.txt`) |
| Read-only database access | `default_transaction_read_only=on` `:134`; `BEGIN TRANSACTION READ ONLY` `:137`; one parameterised SELECT; ROLLBACK | Y runs (local PostgreSQL) |
| Plan/export identity binding | plan token = sha256(bookId \| bytes \| key fingerprint \| ETag \| Last-Modified) `:117`; export requires it and HEAD must reproduce it `:199`; final HEAD again `:233` | Y08 wrong token; Y11 same-size replacement refused with no body read; Y13 change during transfer |
| Conditional GET | every ranged GET has `IfMatch` `:209`; must return 206 `:212`, exact Content-Range `:214`, same ETag `:215` | fake-S3 log: every GET ranged and conditional; Y13 → 412 |
| Absolute deadline | monotonic `deadlineCheck` `:172`, applied to every step | Y16 deadline at about 4 s for a 4 s bound |
| Backpressure | `writeOut` waits for `drain`, bounded by `--stdout-stall-ms` (`stdout_stalled` `:155`); per-chunk idle bound (`body_stalled` `:221`) | Y14 stall detected; Y18 interrupted body |
| Output verification | `short_read` `:228`; `byte_count_mismatch` `:234`; streaming SHA-256 reported `:236`; the operator compares it with a host-side SHA-256 | Y05 636 MB: tool SHA = host SHA = source SHA |
| Temporary-file handling | the tool writes only to stdout; on failure the status says the output is INCOMPLETE `:241`; the operator procedure writes to `.part` (mode 600), publishes only on exit 0 with matching hashes, deletes `.part` on exit 3 | procedure (`cd5/export-r4.md` §3); Y03/Y05 mode 600 checked |
| Private identifiers | prints a 12-hex key fingerprint `:116`, never keys, URLs or environment values | leak scan PASS (all stderr outputs) |
| Proposed production preflight | `cd5/export-r4.md` §3: tool-hash check, explicit environment, the expected-refusal check, then plan only | **not authorized; not executed** |

**Status:**
- Implemented and qualified locally.
- Awaiting final independent PA review (D5-8).
- No production metadata query and no object transfer were executed.
