# C/D-5 §8: export credential hardening (PA-CD-27) and revised preflight instructions

**Status:** implemented and qualified **locally**. Production preflight is **not authorized** and was not run. No production metadata query, no transfer.

## 1. Successor tool

| | Revision 3 (C/D-3, unchanged) | Revision 4 (C/D-5) |
|---|---|---|
| Path | `harness/cd3/export/prod-readonly-object-export.js` | `harness/cd5/export/prod-readonly-object-export-v4.js` |
| SHA-256 | `4771512cda8860c15918aa8182398ac8040fb69ae2f4a7021f43c9c9041aa390` | **`95479b6af6c4a5ee70801c86492a2d0c8e871c962b6f9969a922a5ddc91ba03e`** |
| Storage credentials | fell back to `minioadmin` / `minioadmin` (R-1) | **required**, no fallback |
| Database configuration | defaults for host, port, user, database | **required**, no defaults |
| Validation point | none | `requireConfig(process.env)` runs **before** `@aws-sdk/client-s3` and `pg` are loaded |

The revision 4 changes are configuration handling only. A diff against revision 3 touches the header, `requireConfig`, `lookup` (now takes `cfg`), the S3 client construction and the tool name. Everything else is unchanged:
- plan/export identity pinning;
- conditional GETs;
- the absolute deadline and stdout stall limit;
- the exact-size check and SHA-256;
- leak-free output.

**Configuration rules (fail closed, exit 2 "refused"):**
1. **Required:** `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASS`, `DB_NAME`, `MINIO_ENDPOINT`, `MINIO_PORT`, `MINIO_ACCESS_KEY`, `MINIO_SECRET_KEY`, `MINIO_USE_SSL`.
2. Values must be non-empty, with no surrounding whitespace and no control characters.
3. Ports must be integers from 1 to 65535. `MINIO_USE_SSL` must be exactly `true` or `false`.
4. **Known default credentials are refused**, compared case-insensitively:
   - `MINIO_ACCESS_KEY`: `minioadmin`
   - `MINIO_SECRET_KEY`: `minioadmin`, `changeme`
   - `DB_PASS`: `changeme`, `password`, `postgres`, `noetia`
5. A refusal names the variables only, never their values.

**Read-only database access is unchanged.** The connection still uses `default_transaction_read_only=on`, `BEGIN TRANSACTION READ ONLY`, a single parameterised `SELECT`, then `ROLLBACK`.

## 2. Local qualification

**Evidence:** `evidence/cd5/export/`. Run under the supervisor: 74 s, peak process RSS 33 MiB.

| Phase | Content | Result |
|---|---|---|
| Unit (`test_config.js`) | 47 assertions: each variable missing / empty / whitespace; no configuration; bad ports; bad SSL flag; known defaults (also mixed case); trailing space; control character; multiple problems; valid configuration → exact parsed values; source has no direct `process.env.DB_*`/`MINIO_*` read; validation precedes client module loading | **47/47** (the same file fails against revision 3) |
| Z: refusals in the container (internal network, PostgreSQL and fake S3 reachable) | Z01 no configuration · Z02 access key missing · Z03 secret empty · Z04 secret whitespace · Z05 DB password missing · Z06 DB host missing · Z07 DB name empty · Z08 DB port not an integer · Z09 SSL flag missing · Z10 default credential · Z11 trailing space · Z12 DB user missing + port 70000 | **39/39** checks: each exits 2 and names the right variables; refused in < 200 ms; no value leaked |
| No connection during refusals | PostgreSQL `log_connections`: tool connections before Z **0**, after Z **0**, after Y **17** (the counter works). Fake S3 request log during Z: **0 lines** | PASS |
| Y: C/D-3 suite Y01…Y21 with an explicit valid local configuration | plan/export pinning, 636 MB export (tool SHA = host SHA = source SHA), conditional ranged GETs, replacement and change detection, stdout stall, deadline, interrupted body, allowlists | **27/27** (same checker as C/D-3, unchanged) |
| Leak scan | every stderr output, for credentials, keys, endpoints, URLs, `minioadmin` | PASS |
| Cleanup | enumerated; workspace `work/export-cd5` removed | rc 0 |

## 3. Revised production preflight instructions (for PA review; NOT authorized)

These replace C/D-4 `export-readiness.md` §3 step 1–2 only if PA accepts revision 4.

1. **Verify the tool.** The PO verifies the tool's SHA-256 on the server equals `95479b6a…ba03e`.
   - If it differs: STOP.
2. **Explicit configuration.**
   - All ten variables come from the server's existing production environment file, read by the operator inside the `api` container.
   - Nothing is typed on a command line, so no credentials land in shell history.
   - A read-only database role should be used if one exists. Otherwise the existing role is used inside a read-only transaction (as above), and that limitation is recorded.
3. **Expected refusal check (no I/O).** Before the plan step, run once with `MINIO_SECRET_KEY` deliberately unset in the subshell.
   - Expected: exit 2, `configuration refused: missing MINIO_SECRET_KEY`, duration < 200 ms.
   - This proves the hash-verified tool fails closed on that server.
4. **Plan step:** unchanged from C/D-4 §3 step 2 (HEAD only, no body read). Output: `objectBytes`, `keyFingerprint`, `etagFingerprint`, `lastModified`, `planToken`.
5. **Publication.** The PO pastes the plan JSON into the PR. It contains no keys, no URLs, no endpoints. PA then pins exact sizes.
6. **Export:** a separate, later authorization (unchanged from C/D-4 §3 step 4).

**STOP conditions** (in addition to those in C/D-4):
- the tool refuses with any variable other than the deliberately unset one;
- any output contains a value from the environment;
- an unexpected exit code;
- any write or permission prompt.
