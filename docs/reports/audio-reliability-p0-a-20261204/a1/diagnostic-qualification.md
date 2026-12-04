# NEM-027 A.1 — Diagnostic qualification evidence

**Scope:** local qualification only. **No production system, object, URL or data was accessed.**
**Labels:** **[R]** reproducible (command and committed evidence file given) · **[O]** observation from this run (raw output committed under `../evidence/a1/`).
**Tools qualified:**

| Tool | Check | Revision |
|---|---|---|
| [`../harness/prod-readonly-syncmap-stats.sql`](../harness/prod-readonly-syncmap-stats.sql) | P-2 | corrected |
| [`../harness/prod-readonly-audio-header-check.js`](../harness/prod-readonly-audio-header-check.js) | P-1 | hardened |
| [`../harness/prod-readonly-storage-key-shape.sql`](../harness/prod-readonly-storage-key-shape.sql) | P-4 | new |

The Checkpoint A versions of the first two are preserved byte-for-byte in [`../harness/checkpoint-a-original/`](../harness/checkpoint-a-original/) (sha256 `57ec1530…` SQL, `6750c4d5…` JS, equal to `213e7fc`).

## 1. Environments

| Environment | Used for | Isolation |
|---|---|---|
| `postgres:16-alpine` (16.13), disposable | P-2 / P-4 SQL fixtures, scale probe | `--network none`, 512 MiB / 1 CPU (same limits as the production `db` service) |
| Local `noetia-api:latest` image (node 20.20.2, alpine 3.23.4, flat `npm install`: client-s3 3.1090.0, pg 8.22.0) + disposable postgres + fake S3 server | P-1 end-to-end | Internal-only Docker network (`--internal`), 256 MiB / 1 CPU, non-root |
| Local dev stack (`noetia-api-1`, `noetia-db-1`, MinIO) | Compatibility runs using the exact runbook command shape | Read-only: SELECT in a READ ONLY transaction; one HEAD + one 64 KiB ranged GET |
| Host ffmpeg 8.0.1 | Synthetic fixture generation | Scratch directory, not committed |

## 2. P-2 sync-map SQL (PA-A03)

### 2.1 Defects corrected

| # | Checkpoint A defect | Evidence | Correction |
|---|---|---|---|
| S1 | `dup_index = count(*) - count(DISTINCT idx)` counts **missing** indices as duplicates | F02 (2 missing): original reports `dup_index=2` [R]. **Also visible in the Checkpoint A evidence itself:** the index-less "El Líder que No Tenía Cargo" map shows `missing_index=15, dup_index=15` (`../evidence/A2-syncmap-stats-sql-LOCAL-dev.txt`) | `dup_index_occurrences = count(idx) - count(DISTINCT idx)` and `dup_index_values` (distinct values repeated) reported separately |
| S2 | `index_equals_position = bool_and(idx = ord-1)` ignores NULLs → **`t` with missing indices** | F02: original reports `t` [R] | NULL (undefined) whenever any index is missing or malformed, plus `index_position_mismatch` count |
| S3 | Unchecked casts `(…)::int / ::float / ::boolean` | Original **aborts** on the fixture set: `invalid input syntax for type double precision: "true"` [R]. It also silently accepts the string `"1.0"` as a number | Casts only after `jsonb_typeof = 'number'/'boolean'`, inside nested `CASE` (SQL `AND` has no evaluation order). Malformed values are counted (`st_malformed`, `malformed_index`, …) |
| S4 | Non-array / empty `phrases` would abort `jsonb_array_elements` | F10b/F10c | `map_structure` column; only arrays are expanded |
| S5 | Grouped by book; correlated subqueries | — | Grouped per `sync_maps.id`; `maps_for_book` reported; joins instead of per-row subqueries |
| S6 | Not transactional, no timeouts | — | `BEGIN … READ ONLY` + `ROLLBACK`; `statement_timeout 60s`, `lock_timeout 2s`, `idle_in_transaction_session_timeout 120s` |
| S7 | Regression/overlap/gap semantics undocumented | — | Defined in the file header: computed over **consecutive timed phrases in canonical order**; overlaps include regressions; `overlaps_non_regressive` separates them; 1 µs tolerance |
| S8 | No bounded sample | — | `psql -v map_limit=N` examines the N smallest maps |
| S9 | Inlined CTEs: 1.4 M elements exceeded 60 s | Scale probe, first attempt: timeout [O] | `MATERIALIZED` CTEs: **24.1 s** for 1.4 M elements |

### 2.2 Fixtures and results — expected vs actual (exact)

- Fixtures: [`../harness/qualification/syncmap/fixtures.sql`](../harness/qualification/syncmap/fixtures.sql).
- Expectations were written **before** the run: [`expected.json`](../harness/qualification/syncmap/expected.json).
- Runner: [`run.sh`](../harness/qualification/syncmap/run.sh). Actual output: `../evidence/a1/sql-actual-prod-schema.csv`, `sql-actual-variant.csv`. Log: `../evidence/a1/sql-qualification.log`.

The checker compares **all 42 output columns** (everything except `book_id`, `map_id`, `sync_source`) per map. The table lists the non-default expectations; every unlisted count column was expected to be 0 and every unlisted nullable column NULL, and that was verified too.

| Fixture (PA-A03 item) | Non-default columns: expected = actual | Columns compared | Result |
|---|---|---|---|
| F01 consecutive indices | coverage=1.0000; phrases=4; valid_index=4; index_holes=0; index_min=0; index_max=3; index_equals_position=t; typ_text=2; typ_heading=1; typ_paragraph_break=1; timed=2; zero_duration=2; first_timed_start_s=1.000; max_timed_end_s=5.000; last_element_end_s=5.000; last_element_timed=t | 42 | PASS |
| F02 missing indices | phrases=4; missing_index=2; valid_index=2; index_holes=2; index_min=0; index_max=3; typ_text=4; timed=4; first_timed_start_s=0.000; max_timed_end_s=4.000; last_element_end_s=4.000; last_element_timed=t | 42 | PASS |
| F03 repeated indices | coverage=1.0000; phrases=6; valid_index=6; dup_index_occurrences=3; dup_index_values=2; index_out_of_order=3; index_holes=0; index_min=0; index_max=2; index_position_mismatch=4; index_equals_position=f; typ_text=6; timed=6; first_timed_start_s=0.000; max_timed_end_s=6.000; last_element_end_s=6.000; last_element_timed=t | 42 | PASS |
| F04 out-of-order indices | coverage=1.0000; phrases=4; valid_index=4; index_out_of_order=1; index_holes=0; index_min=0; index_max=3; index_position_mismatch=2; index_equals_position=f; typ_text=4; timed=4; first_timed_start_s=0.000; max_timed_end_s=4.000; last_element_end_s=4.000; last_element_timed=t | 42 | PASS |
| F05 invalid numeric values | phrases=9; malformed_index=3; valid_index=6; index_holes=0; index_min=0; index_max=5; typ_text=7; unsupported_type=2; malformed_exception=1; st_missing=1; et_missing=2; st_malformed=2; st_negative=1; timed=4; first_timed_start_s=6.000; max_timed_end_s=10.000; last_element_end_s=10.000; last_element_timed=t | 42 | PASS |
| F06 zero-duration markers | coverage=0.5000; phrases=6; valid_index=6; index_holes=0; index_min=0; index_max=5; index_equals_position=t; typ_text=4; typ_heading=1; typ_paragraph_break=1; exception_flagged=2; timed=1; zero_duration=5; zero_duration_text=3; first_timed_start_s=10.000; max_timed_end_s=12.000; last_element_end_s=0.000; last_element_timed=f | 42 | PASS |
| F07 narrated interval at zero | coverage=1.0000; phrases=2; valid_index=2; index_holes=0; index_min=0; index_max=1; index_equals_position=t; typ_text=2; timed=2; first_timed_start_s=0.000; max_timed_end_s=4.000; last_element_end_s=4.000; last_element_timed=t | 42 | PASS |
| F08 timestamp regression | coverage=1.0000; phrases=5; valid_index=5; index_holes=0; index_min=0; index_max=4; index_equals_position=t; typ_text=5; timed=5; first_timed_start_s=10.000; start_regressions=1; overlaps=1; max_gap_s=8.000; max_timed_end_s=18.000; last_element_end_s=18.000; last_element_timed=t | 42 | PASS |
| F09 overlaps and gaps | coverage=1.0000; phrases=7; valid_index=7; index_holes=0; index_min=0; index_max=6; index_equals_position=t; typ_text=6; typ_heading=1; timed=6; zero_duration=1; first_timed_start_s=0.000; overlaps=1; overlaps_non_regressive=1; gaps_over_10s=1; max_gap_s=16.000; max_timed_end_s=32.000; last_element_end_s=32.000; last_element_timed=t | 42 | PASS |
| F10a empty array | map_structure=empty_array; phrases=0 | 42 | PASS |
| F10b phrases is an object | map_structure=not_array:object; phrases=0 | 42 | PASS |
| F10c phrases is a string | map_structure=not_array:string; phrases=0 | 42 | PASS |
| F10d non-object elements | phrases=4; non_object_elements=3; valid_index=1; index_holes=0; index_min=3; index_max=3; typ_text=1; timed=1; first_timed_start_s=1.000; max_timed_end_s=2.000; last_element_end_s=2.000; last_element_timed=t | 42 | PASS |
| F11 multiple maps | coverage=1.0000; phrases=2; valid_index=2; index_holes=0; index_min=0; index_max=1; index_equals_position=t; typ_text=2; timed=2; first_timed_start_s=0.000; max_timed_end_s=2.000; last_element_end_s=2.000; last_element_timed=t | 42 | PASS |
| VARIANT F11 multiple maps (map …111) | coverage=1.0000; maps_for_book=2; phrases=2; valid_index=2; index_holes=0; index_min=0; index_max=1; index_equals_position=t; typ_text=2; timed=2; first_timed_start_s=0.000; max_timed_end_s=2.000; last_element_end_s=2.000; last_element_timed=t | 42 | PASS |
| VARIANT F11 multiple maps (map …112) | coverage=1.0000; maps_for_book=2; phrases=2; valid_index=2; index_holes=0; index_min=0; index_max=1; index_equals_position=t; typ_text=2; timed=2; first_timed_start_s=0.000; overlaps=1; overlaps_non_regressive=1; max_timed_end_s=2.000; last_element_end_s=2.000; last_element_timed=t | 42 | PASS |

**Result: 15/15 maps PASS on both schemas** [R]. Further checks [R]:

| Check | Result |
|---|---|
| F11 under the **production** schema | A second map for the same book is **rejected** (`uq_sync_maps_book`). One map per book is schema-enforced (migration `1714000000005`). The non-production VARIANT (constraint dropped) proves per-map grouping |
| Bounded sample `-v map_limit=3` | Exactly the 3 smallest maps |
| Read-only | A `DELETE` in the same transaction mode fails: `cannot execute DELETE in a read-only transaction`. Table md5 is identical before and after the diagnostic |
| Original SQL, same fixtures | Aborts on the full set. On F01–F04 only: `F02 dup_index=2, index_equals_position=t` (both wrong) |

### 2.3 Scale and resource probe [O]

70 maps × 20,000 phrases (1.4 M elements, 80-char text each, 15 MB table), 1 CPU / 512 MiB:
- **24.1 s** wall;
- container memory peak sample **273 MiB** (includes postgres baseline and caches);
- result correct: 206 regressions per map, as constructed.

Production has about 66 books (CLAUDE.md), so this is an upper-bound stress case. The runbook adds a cheap pre-size query and a `map_limit` sample first.

### 2.4 Compatibility with the real schema (local dev, read-only) [O]

Exact runbook command shape:

```
docker exec -i <db> sh -c 'psql -X -q --csv -U "$POSTGRES_USER" -d "$POSTGRES_DB" [-v map_limit=5] -f -' < file
```

| Run | Result |
|---|---|
| `map_limit=5` | 5 rows in 0.7 s |
| All 39 maps | 2.8 s (`../evidence/a1/local-dev-syncmap-stats-*.csv`) |
| Marianela | Reproduces Checkpoint A: 73 regressions, 339 overlaps, 42 gaps > 10 s, `max_timed_end_s` 21678.388 |
| Index-less map | Now reads `missing_index=15, dup_index_occurrences=0, index_equals_position=NULL` (was `dup_index=15`) |

## 3. P-1 audio-header diagnostic (PA-A04)

### 3.1 Hardening against each PA-A04 requirement

| PA-A04 requirement | Implementation (function in the tool) |
|---|---|
| Validate ID3 before reading | `readId3`: magic, version 2–4, revision ≠ 0xFF, **synchsafe** size bytes, v2.4 footer, size vs object size; up to 3 stacked tags |
| Validate MPEG frame before sample rate | `parseFrameHeader`: sync, version ≠ reserved, layer, bitrate ≠ free/bad, sample rate ≠ reserved. `findFirstFrame` requires a **consistent successor frame** when it is inside the buffer |
| Xing/Info at expected location | `readVbrHeader`: only at `frame + 4 (+2 CRC) + side-info` (17/32 MPEG-1, 9/17 MPEG-2/2.5), or VBRI at +32. Byte sequences elsewhere are ignored (fixtures 11, 11b, 11c) |
| Bounds before flags/frames/bytes | Each read is preceded by a length check → `vbr_header_truncated` (fixture 05c; the original **threw**) |
| Absent/truncated/malformed headers | Classified `indeterminate` with a reason code |
| Unsupported formats | `sniffOtherFormat`: MP4/M4A/M4B, Ogg, FLAC, WAV, ADTS AAC; MPEG Layer I/II → `unsupported_format` |
| Missing header ≠ defective | No Xing/Info/VBRI → `indeterminate` (`no_xing_info_vbri_header`), never suspect (fixture 04) |
| No declared byte count | Info (CBR): estimated bytes from frame count × bitrate (signal names say "estimated"). Xing (VBR) without bytes: `indeterminate` unless the duration signal fires |
| Validate Range before consuming body | `rangedGet`: status must be 206; `Content-Range` must parse and match start, end ≤ requested, total = HEAD size; `Content-Length` must equal the range. Checked **before** the body is read |
| No unbounded download if Range ignored | Status 200 → body destroyed unread. Fixture 07: the tool read **0 bytes**; the server had pushed 196,608 bytes into socket buffers when the connection closed. **The original downloaded all 40,481,114 bytes** [R, `fake-s3-07-09-requests.jsonl`] |
| Max bytes per object | `--max-bytes` (default 131,072, max 1 MiB): first window ≤ 64 KiB, optional second window ≤ 16 KiB, only when tags or headers cross the first window (fixture 12) |
| Connection/request/overall timeouts | SDK `connectionTimeout` 5 s, `requestTimeout`, a per-request `AbortController`, and `--deadline-ms` for the whole run. Remaining objects become `skipped` (run R3). pg: connect 5 s, statement 15 s, query 20 s, `lock_timeout` 2 s |
| Bounded retries and concurrency | `--attempts` 1–3 (SDK `maxAttempts`), `--concurrency` 1–4 |
| Small initial sample, configurable max | `--max-objects` default **5** (1–500), `--offset`, `--book-id` (≤ 20) |
| Exact counts | Summary: `selected / inspected / consistent / suspect / indeterminate (afterAnalysis, transfer) / unsupported / failed / skipped`, plus bytes, requests, duration, max RSS |
| Close DB and network | DB closed in `finally` **before** any storage request. `s3.destroy()` and each body `destroy()` in `finally` |
| No credentials/URLs in output | Keys → 12-hex sha256 fingerprint. Errors → sanitized codes only (never `e.message`). SDK logger silenced. Content-Type sanitized. **Leak scan PASS** over all outputs with sentinel credentials (run R1–R7) |
| Packaging anomaly ≠ runtime defect | Every row and the summary carry `runtimeSeekability: "NOT_TESTED"`. The classification name is `suspect_packaging_anomaly` |
| Read-only | DB: `default_transaction_read_only=on` + `BEGIN READ ONLY` + `ROLLBACK`. Storage: HEAD and GET only |

### 3.2 Environment and dependency verification against the API container configuration (no production access)

| Item | Repository fact | Tool behaviour |
|---|---|---|
| Storage endpoint | `docker-compose.server.yml` sets `MINIO_ENDPOINT: noetia-storage.internal` in the api `environment:` (S-ALT, overrides `.env.production`) | Reads `MINIO_ENDPOINT`/`MINIO_PORT`/`MINIO_USE_SSL` with the same defaults as `storage.service.ts`. Running **inside** the api container inherits the override automatically |
| Bucket and key semantics | `books.controller.ts:97-114`: `audioStreamKey` starting with `http` is passed through; otherwise it is presigned from bucket `audio` | Same rule: `http%` keys are counted as `http_keys` and not fetched |
| DB variables | `data-source.ts`: `DB_HOST`/`DB_PORT`/`DB_USER`/`DB_PASS`/`DB_NAME`, defaults `db`/5432/`noetia` | Same names and defaults |
| Runtime modules | `services/api/package.json`: `@aws-sdk/client-s3 ^3.600.0`, `pg ^8.11.5`. The production stage runs `npm install --omit=dev` from `package.json` **without the lockfile** (`services/api/Dockerfile`) | Uses only those two plus Node core. **No new dependency.** Exact production versions are unknown (floating ranges); qualified on 3.1090.0 / 8.22.0 |
| Node | `node:20-alpine` | Qualified on node 20.20.2 / alpine 3.23.4. The SDK prints a `NodeVersionSupportWarning` (node ≥ 22 from 2027) on **stderr**. It is harmless and contains no secrets |
| Memory | api container limit 512 MiB, 1 CPU | Tool max RSS **64–68 MiB** across all runs [O]; launched with `--max-old-space-size=96` |
| Invocation | `docker compose … exec -T api node - < script` | Verified with the identical shape on the local dev api container (`../evidence/a1/audio-local-dev-api-container.json`): Filipenses → `suspect_packaging_anomaly`, share 0.282, 2 requests, 65,536 bytes, 0.42 s |

### 3.3 Fixtures and results — expected vs actual

- Fixture builder: [`make-fixtures.py`](../harness/qualification/audio/make-fixtures.py). Fixtures are generated (tones) plus the existing local dev Filipenses object and its remux. They are **not committed**; the manifest with sha256 is `../evidence/a1/audio-fixture-manifest.txt`.
- Fake S3 server: [`fake-s3.js`](../harness/qualification/audio/fake-s3.js). Expectations, written before the run: [`expected.json`](../harness/qualification/audio/expected.json). Runner: [`run.sh`](../harness/qualification/audio/run.sh) + [`in-container.sh`](../harness/qualification/audio/in-container.sh).
- PA-A04 items 1–11 map to the `#` column; `extra` = large-ID3 second-window case.
- The right-hand column applies the **original** parser to the same first 64 KiB, offline ([`original-parser-on-fixtures.js`](../harness/qualification/audio/original-parser-on-fixtures.js), `../evidence/a1/audio-original-parser-on-fixtures.jsonl`). Rows 06–09 are transport cases: their bytes are valid, so the offline original result is not meaningful there.

| # | Fixture | Expected | Actual (corrected tool, E2E run R1) | Bytes read / requests | Result | Original Checkpoint A parser, same bytes |
|---|---|---|---|---|---|---|
| 1 | `01-valid-single` | consistent | consistent (share 1) | 65536 / 2 | PASS | Info, share 1 → not suspect |
| 1 | `01b-valid-vbr-mono` | consistent | consistent (share 1) | 65536 / 2 | PASS | Xing, share 0.999 → not suspect |
| 2 | `02-concat-stale-header` | suspect_packaging_anomaly · declared_bytes_below_95pct_of_audio_payload, declared_duration_shorter_than_max_sync_timestamp | suspect_packaging_anomaly · declared_bytes_below_95pct_of_audio_payload, declared_duration_shorter_than_max_sync_timestamp (share 0.333) | 65536 / 2 | PASS | Info, share 0.333 → **suspect** |
| 2 | `02b-existing-local-concat` | suspect_packaging_anomaly · declared_bytes_below_95pct_of_audio_payload, declared_duration_shorter_than_max_sync_timestamp | suspect_packaging_anomaly · declared_bytes_below_95pct_of_audio_payload, declared_duration_shorter_than_max_sync_timestamp (share 0.282) | 65536 / 2 | PASS | Info, share 0.282 → **suspect** |
| 3 | `03-remux-control` | consistent | consistent (share 1) | 65536 / 2 | PASS | Info, share 1 → not suspect |
| 3 | `03b-existing-local-remux` | consistent | consistent (share 1) | 65536 / 2 | PASS | Info, share 1 → not suspect |
| 4 | `04-no-xing` | indeterminate · no_xing_info_vbri_header | indeterminate · no_xing_info_vbri_header | 65536 / 2 | PASS | header "none", not suspect |
| 5 | `05a-id3-size-exceeds-object` | indeterminate · id3_size_exceeds_object | indeterminate · id3_size_exceeds_object | 210 / 2 | PASS | header "none", not suspect |
| 5 | `05b-id3-not-synchsafe` | indeterminate · id3_size_not_synchsafe | indeterminate · id3_size_not_synchsafe | 65536 / 2 | PASS | header "none", not suspect |
| 5 | `05c-xing-truncated` | indeterminate · vbr_header_truncated | indeterminate · vbr_header_truncated | 90 / 2 | PASS | **threw** RangeError (buffer overrun) |
| 5 | `05d-no-sync-garbage` | indeterminate · no_mpeg_frame_in_scan_window | indeterminate · no_mpeg_frame_in_scan_window | 40000 / 2 | PASS | header "none", not suspect |
| 5 | `05e-truncated-after-id3` | indeterminate · no_mpeg_frame_in_scan_window | indeterminate · no_mpeg_frame_in_scan_window | 47 / 2 | PASS | header "none", not suspect |
| 6 | `06-bad-content-range` | indeterminate · range_content_range_mismatch | indeterminate · range_content_range_mismatch | 0 / 2 | PASS | Info, share 1 → not suspect |
| 6 | `06b-no-content-range` | indeterminate · range_missing_or_invalid_content_range | indeterminate · range_missing_or_invalid_content_range | 0 / 2 | PASS | Info, share 1 → not suspect |
| 7 | `07-range-ignored` | indeterminate · range_not_honoured_status_200 | indeterminate · range_not_honoured_status_200 | 0 / 2 | PASS | Info, share 0.012 → **suspect** |
| 8 | `08-missing` | failed · missing_object | failed · missing_object | 0 / 1 | PASS | n/a (object absent) |
| 9 | `09-timeout` | failed · timeout | failed · timeout | 0 / 2 | PASS | Info, share 1 → not suspect |
| 10 | `10a-aac` | unsupported_format · format_mp4_family | unsupported_format · format_mp4_family | 42164 / 2 | PASS | header "none", not suspect |
| 10 | `10b-opus` | unsupported_format · format_ogg | unsupported_format · format_ogg | 26914 / 2 | PASS | header "none", not suspect |
| 10 | `10c-flac` | unsupported_format · format_flac | unsupported_format · format_flac | 65536 / 2 | PASS | header "none", not suspect |
| 10 | `10d-adts` | unsupported_format · format_aac_adts | unsupported_format · format_aac_adts | 45073 / 2 | PASS | header "none", not suspect |
| 11 | `11-false-positive-xing` | indeterminate · no_xing_info_vbri_header | indeterminate · no_xing_info_vbri_header | 65536 / 2 | PASS | header "none", not suspect |
| 11 | `11b-false-positive-xing-in-audio` | indeterminate · no_xing_info_vbri_header | indeterminate · no_xing_info_vbri_header | 65536 / 2 | PASS | Xing, share 0.051 → **suspect** |
| 11 | `11c-false-positive-xing-in-junk` | indeterminate · no_xing_info_vbri_header, skipped_65_bytes_before_first_frame | indeterminate · skipped_65_bytes_before_first_frame, no_xing_info_vbri_header | 65536 / 2 | PASS | Xing, share 0.051 → **suspect** |
| extra | `12-large-id3` | consistent | consistent (share 1) | 81920 / 3 | PASS | header "none", not suspect |

**Result: 25/25 PASS** [R] (`../evidence/a1/audio-e2e/R1-check.txt`).

Before/after on false positives and crashes:
- The original marks the false-positive fixtures 11b/11c **suspect**.
- It crashes on the truncated header (05c).
- It misses the header behind a large ID3 tag (12).
- It downloads the full object when Range is ignored (07).
- It **hangs indefinitely** on the timeout object (09): the R7 run was killed by `timeout 45`, with no output.

### 3.4 Operational runs [R] (`../evidence/a1/audio-e2e/runs-summary.txt`)

| Run | Arguments | Outcome |
|---|---|---|
| R1 full | `--max-objects 50 --concurrency 2 --request-timeout-ms 2000` | 25 selected: 20 inspected; 5 consistent · 2 suspect · 9 indeterminate after analysis · 3 indeterminate transfer · 4 unsupported · 2 failed · 0 skipped. 50 requests, 1.02 MB read, 2.5 s, RSS 68 MiB. Eligible counts: 27 books, 25 object keys, 1 http key (counted, not fetched), 1 without key |
| R2 default | none | **5** objects (default sample), 10 requests, 327,680 bytes |
| R3 deadline | 3 book ids, `--deadline-ms 5000` | Timeout object → `failed/timeout` at 5.0 s; the other two → `skipped/deadline_reached`; exit 0 |
| R4 usage | `--max-objects 0`, `501`, `--bogus`, bad UUID | exit 2, clear message, no output |
| R5 DB | unreachable host; wrong password | exit 3: `database step failed (timeout)` / `(pg_sqlstate_28P01)`. No credentials printed |
| R6 storage down | `MINIO_PORT=9` | 2 × `failed/network_ECONNREFUSED`, exit 0 |
| R7 original tool | — | No output, killed after 45 s; full 40 MB object transferred |

## 4. P-4 storage-key-shape SQL (new)

- Synthetic fixture: 10 books (object keys, archive.org URLs, `storage.noetia.app` URL, other host, NULL, blank, `s3://`, absolute path) — [`../harness/qualification/storage-key/`](../harness/qualification/storage-key/).
- **First run: 2 mismatches** [R], both recorded in `../evidence/a1/storage-key-qualification.txt`:
  1. a **SQL defect**: `s3://` was classified `object_key` because the scheme regex excluded digits. Fixed to `^[a-z][a-z0-9+.-]*://`;
  2. an **expected-file miscount** (7, not 6). Corrected.
- **Second run: PASS**, 14/14 rows identical. Output holds category counts only; no key, URL or title.
- Local dev compatibility: `audioStreamKey` = 28 archive.org `.m4b` URLs, 1 object key (`mp3`), 10 NULL (`../evidence/a1/local-dev-storage-key-shape.csv`).

## 5. Limitations of this qualification

1. **Production media population is unknown.** Fixtures cover the known LibriVox shape (MPEG-2 22.05 kHz mono 64 kb/s CBR with Info headers) and MPEG-1 stereo/mono CBR and VBR. Production objects could include encodings not represented here; these would show up as `indeterminate` or `unsupported`, not as false `consistent`.
2. **A concatenated file whose first chapter has no Info header** cannot be detected from the leading bytes: it is `indeterminate`, and the duration signal needs a sync map. This is a stated blind spot, not a false negative of the qualified cases.
3. **Production package versions float** (`npm install` without the lockfile in the production stage). They are qualified on the local image's versions. The SDK options used (`requestHandler` shorthand, `requestChecksumCalculation`, `responseChecksumValidation`, `logger`) are accepted by current v3 releases. A very old SDK would ignore the last three, which would not change correctness.
4. **The Traefik/public path is not exercised.** The tool talks to MinIO over the internal network only, which is exactly what the runbook prescribes.
5. **The fake S3 server ignores SigV4.** Signature behaviour was verified against real MinIO in the local dev run.
6. **The CPU and I/O impact on production** of the P-2 SQL (one CPU for up to tens of seconds) is estimated from the probe, not measured on production hardware. The runbook bounds it with a pre-size query, `map_limit` sampling and an off-peak window.
