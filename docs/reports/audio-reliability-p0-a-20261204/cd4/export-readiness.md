# C/D-4 §10: production export readiness (local review; the production gate stays CLOSED)

**Tool under review:** `harness/cd3/export/prod-readonly-object-export.js` (revision 3, unchanged in C/D-4).
- SHA-256 `4771512cda8860c15918aa8182398ac8040fb69ae2f4a7021f43c9c9041aa390`, 211 lines.
- Local qualification evidence: `evidence/cd3/export/` (run 2: 27/27, leak scan PASS, 0 files left).
- The run-1 fixture-defect evidence is preserved.

**Nothing was executed against production.** No production metadata query, no transfer.

## 1. Review

| Property | Implementation | Local evidence | State |
|---|---|---|---|
| Pinned plan → export identity | plan token = sha256(bookId \| bytes \| keyFingerprint \| ETag \| Last-Modified); export requires the token; HEAD must reproduce it before the first GET and again at the end | Y02/Y04 tokens; Y08 wrong token; Y11 same-size replacement refused with **no body read** | PASS (local) |
| Non-empty ETag | plan refuses objects without an ETag | Y09 `etag_missing` | PASS (local) |
| Conditional GET | every ranged GET has `If-Match: <ETag>` and must return 206 with exact Content-Range/Length and the same ETag | fake-S3 request log: all GETs ranged and conditional; Y13 → HTTP 412 → `precondition_failed_object_changed` | PASS (local) |
| Deadline | absolute monotonic deadline (`process.hrtime`) over the whole run | Y16 `deadline` at 4.004 s for a 4 s bound | PASS (local) |
| Output backpressure | each write waits for `drain`, bounded by `--stdout-stall-ms` | Y14 `stdout_stalled` at 3.3 s | PASS (local) |
| Body stall / interruption | per-chunk idle bound; short reads fail closed | Y18 | PASS (local) |
| Size and digest | `--expect-bytes` must equal the allowlisted exact size; streaming SHA-256 reported; operator compares it with a host-side SHA-256 of the written file | Y05 636 MB: tool SHA = host SHA = source SHA; Y03 | PASS (local) |
| Temporary output | the tool writes only to stdout. Exit 3 means "output INCOMPLETE" | operator procedure §3 (write to `.part`, mode 600, publish only after verification) | procedure, not tool-enforced |
| Credentials / private identifiers | never prints keys, URLs or environment values; prints a 12-hex key **fingerprint** and allowlisted titles only | leak scan PASS on all outputs | PASS (local) |
| **R-1 credential defaults** | if `MINIO_ACCESS_KEY` / `MINIO_SECRET_KEY` are absent the tool falls back to `minioadmin`; `DB_*` have defaults too | review finding | **OPEN.** Recommended fix before any production use: refuse to start when production credentials are absent (fail closed). Not changed in C/D-4 (tool frozen pending PA) |
| R-2 database read | one parameterised `SELECT id, title, language, "audioStreamKey" FROM books WHERE id = $1` | local Postgres only | read-only, but it **is production access** when run there; it belongs to the gated preflight |
| Memory | streaming, chunk ≤ 16 MiB | Y05 87 MiB RSS | PASS (local) |

## 2. Gate status

**CLOSED.** Before any production step, these require PA review and an explicit PO instruction:
- the R-1 fix;
- the exact allowlist (book IDs + exact sizes);
- the operator.

The claude agent has no production SSH and does not run these commands.

## 3. Proposed bounded production preflight (NOT executed; for PO/PA decision)

Metadata only. One HEAD per allowlisted object. No body read.

1. The PO verifies the tool's SHA-256 on the server equals `4771512c…aa390` (or the R-1-fixed successor's hash, after PA review).
2. Inside the production `api` container (read-only database role if available), for each allowlisted book id, with no size known:
   `node - --plan --allow <bookId>:* --allowlist-sha256 <digest> --book-id <bookId> < prod-readonly-object-export.js 2> plan-<bookId>.json`
   - Expected output: `objectBytes`, `keyFingerprint`, `etagFingerprint`, `lastModified`, `planToken`.
   - Exit 2 = refused; investigate, do not retry with wider permissions.
3. The PO pastes the plan JSON into the PR (no keys, no URLs). PA reviews exact sizes, and the export allowlist is then pinned with exact bytes.
4. **Export is a separate, later step:**
   - `--export --expect-bytes <exact> --plan-token <token>` with stdout redirected to `<name>.part` (mode 600) on the server's local disk;
   - publish (rename) only if exit 0 **and** host `sha256sum` = the tool's `sha256`;
   - on exit 3, delete the `.part` file.

   Transfer off the server requires its own authorization.

**STOP conditions:**
- the tool hash differs;
- any output contains a key or URL;
- refusals other than the expected ones;
- any write or permission prompt;
- a size larger than allowlisted.
