# NEM-027 — Production verification runbook, checks P-1 … P-5

> **Checkpoint B notice (2026-12-04).** This runbook was executed by the PO/PA for P-1…P-4 (results in [`../b/01-production-diagnostic-report.md`](../b/01-production-diagnostic-report.md)). It is kept as the historical record of what was run. For any **future** session: (1) rows 2.1, 3.3–3.8, 4.1 and 7.1 are superseded by the failure-propagating forms in [`../b/diagnostic-followups.md` §3](../b/diagnostic-followups.md#3-pa-a1-03--pipelines-must-propagate-upstream-failures) (PA-A1-03); (2) the §1.6 hashes are superseded by [`../b/diagnostic-followups.md` §6](../b/diagnostic-followups.md#6-corrected-tool-hashes-for-any-future-po-run-session-supersede-a1production-runbookmd-16) (PA-A1-01, PA-A1-02); (3) add the in-run memory sampler of §4 (PA-A1-04). No production execution is authorized by Checkpoint B.


> **DO NOT EXECUTE YET.** Under PO decision D-8, production execution is allowed only after Product Architecture has independently qualified the A.1 diagnostics **and** the PO gives an explicit instruction naming this runbook. Checkpoint A.1 executed **nothing** on production.

| | |
|---|---|
| **Operator** | Product Owner (the implementation agent has no production SSH; see `reference_no_prod_ssh_split_supervision`) |
| **Classification** | P-1, P-2, P-3, P-4: **read-only**. P-5: **not read-only** (normal app use writes reading progress). P-5 needs a separate approval and a test account (§6) |
| **Host** | `84.247.140.175`, SSH port **222**, checkout `/opt/noetia`, compose file `docker-compose.server.yml` with `--env-file .env.production` (as CD uses) |
| **Scripts** | From Draft PR #98 at the PA-reviewed commit, copied to `/root/nem027-a1/`, **never** into `/opt/noetia` (§1) |
| **Order** | §2 P-3 → §3 P-4 → §4 P-2 → §5 P-1 → (separately approved) §6 P-5 |

## 0. Rules for every step

1. **One line per command.** Never paste multi-line content into the SSH terminal (2026-05-12 outage). Every command below is a single line.
2. **No secrets on screen.** Never run `env`, `printenv`, `cat .env*`, `docker compose config`, or `docker inspect` without a `--format` filter. No command below prints an environment value. The only environment check (§2 P-3.6) prints a **count**.
3. **No deploy in flight.** Before starting and before each section, check GitHub Actions → "CD" shows no running job. Do not merge anything while this runbook runs. If a deploy starts: **STOP**. Containers are recreated, and results become ambiguous.
4. **Off-peak window**, outside the daily offsite-backup run.
5. **Outputs** go to `/root/nem027-a1/out/` (mode 700). They contain book titles, book ids, counts and 12-character key fingerprints. They contain no text, keys, URLs or user data.
6. **STOP conditions** are listed per step. On any STOP: do not continue, do not retry with larger bounds, report to PA.

Shorthand used below: `DC` = `cd /opt/noetia && docker compose --env-file .env.production -f docker-compose.server.yml`. Type it in full; do not create an alias by pasting.

## 1. Supplying the scripts without modifying the Git checkout

On the **PO's own machine**, in a clone of the repository:

| # | Command (local machine) | Expected |
|---|---|---|
| 1.1 | `git fetch origin docs/audio-reliability-p0-a-20261204 && git rev-parse FETCH_HEAD` | The PA-reviewed SHA from the PA verdict. **STOP** if different |
| 1.2 | `mkdir -p /tmp/nem027-a1 && for f in prod-readonly-audio-header-check.js prod-readonly-syncmap-stats.sql prod-readonly-syncmap-presize.sql prod-readonly-storage-key-shape.sql; do git show FETCH_HEAD:docs/reports/audio-reliability-p0-a-20261204/harness/$f > /tmp/nem027-a1/$f; done && sha256sum /tmp/nem027-a1/*` | Four files. Hashes equal the table in §1.6 |
| 1.3 | `ssh -p 222 root@84.247.140.175 'mkdir -p /root/nem027-a1/out && chmod 700 /root/nem027-a1 /root/nem027-a1/out'` | No output |
| 1.4 | `scp -P 222 /tmp/nem027-a1/* root@84.247.140.175:/root/nem027-a1/` | 4 files copied |
| 1.5 | On the server: `sha256sum /root/nem027-a1/*.js /root/nem027-a1/*.sql` | Same four hashes. **STOP** on any mismatch |

Notes:
- Nothing is written under `/opt/noetia`. §2 P-3.3 records `git status` before the checks, and §7 repeats it afterwards to prove the checkout is unchanged.
- Read-only: yes. The only writes are to `/root/nem027-a1/`, the operator's own scratch directory.

### 1.6 Expected SHA-256 of the scripts (A.1 commit)

<!-- computed from the files as committed in A.1; if the PA requests changes, recompute -->
| File | sha256 |
|---|---|
| prod-readonly-audio-header-check.js | `56328eab2c735e9f39484e588ebff9500d5589bdef6eba2dd739d806ba68f660` |
| prod-readonly-syncmap-stats.sql | `620b58d989ca0a13dbec97c143d8750fdcefa39cfba0aaa471081bc1b1fc9e5e` |
| prod-readonly-syncmap-presize.sql | `ef71ef5119cc1f7adddf069b2cdce1caeb117e1c2a148615b0ae2a8b2c15c270` |
| prod-readonly-storage-key-shape.sql | `1176b3268d87259ee9666aa4e9f37e336a0b5e9f9520c4f6a228a4a34ce2d5a6` |

## 2. P-3 — Production version verification (read-only)

**Location:** server shell. **Resources:** negligible. **Bound:** each command < 5 s.

| # | Command (server) | Expected output | Interpretation |
|---|---|---|---|
| 3.1 | `git -C /opt/noetia rev-parse HEAD` | One SHA. Presumed `8f2f294378a8cdc7472f2849ce533981605fcb01` (last CD run 44804341215, 2026-11-20) | The **checkout** commit only. Not proof of what runs |
| 3.2 | `git -C /opt/noetia log -1 --format='%H %cI %s'` | SHA, commit time, subject | The commit time is used in 3.5 |
| 3.3 | `git -C /opt/noetia --no-optional-locks status --porcelain=v1 \| tee /root/nem027-a1/out/p3-status-before.txt \| wc -l` | A count. Known pre-existing: backup-script mode changes (DEP-1 W0B) | `--no-optional-locks` avoids refreshing `.git/index`, so nothing is written. Any **content** modification of tracked application files → report |
| 3.4 | `DC ps --format '{{.Service}} {{.Image}} {{.State}} {{.Status}} {{.CreatedAt}}' \| tee /root/nem027-a1/out/p3-ps.txt` | One line per service, all `running`/healthy | Container creation times |
| 3.5 | `for c in $(DC ps -q api web); do docker inspect --format '{{.Name}} image={{.Image}} started={{.State.StartedAt}}' $c; docker image inspect --format '  image_created={{.Created}}' $(docker inspect --format '{{.Image}}' $c); done \| tee /root/nem027-a1/out/p3-images.txt` | Image ids, image build times, start times | Image build time ≥ checkout commit time (3.2) and ≈ the CD run is consistent with the image being built from the checkout. An **earlier** build time means the running image predates the checkout → **report** |
| 3.6 | `docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' $(DC ps -q api) \| grep -c '^MINIO_ENDPOINT=noetia-storage.internal$'` | `1` | The running api container has the S-ALT (#65, `c15f3bf`) compose environment. **Prints a count only** |
| 3.7 | `DC exec -T api sh -c 'grep -c "Random distribution is not available" /app/dist/causes/causes.service.js \|\| true'` | `1` | API build contains #59 (`8f2f294`) code. `0` → the api image predates #59 |
| 3.8 | `DC exec -T web sh -c 'grep -rl "Subscriptions and token purchases are not available yet" /app/.next 2>/dev/null \| wc -l'` | ≥ `1` | Web build contains #59 strings. `0` → the web image predates #59 (or the string was bundled differently; inconclusive) |

**There is no image label carrying the git SHA** (the Dockerfiles set none). P-3 therefore gives **evidence, not proof**: checkout SHA + image build times + code markers from the newest commits. Adding provenance labels is a future CI/CD change, out of scope.

**STOP:** HEAD is not a commit on `main`; a container is not running or healthy; 3.6–3.8 contradict 3.1. Report; do not "fix".

## 3. P-4 — Audio storage-key contract (read-only)

**Location:** server shell → `db` container. **Resources:** < 1 s CPU, a few MB. **Bound:** `statement_timeout 15s`, `lock_timeout 2s`, READ ONLY transaction + ROLLBACK.

| # | Command (server) | Expected output |
|---|---|---|
| 4.1 | `DC exec -T db sh -c 'psql -X -q --csv -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f -' < /root/nem027-a1/prod-readonly-storage-key-shape.sql \| tee /root/nem027-a1/out/p4-storage-key-shape.csv` | CSV header `column_name,shape,url_host_class,ext_class,published,has_sync_map,books` plus about 5–30 rows. **Counts only**; no key, URL or title |

Interpretation:
- `audioStreamKey / object_key` rows are the books whose mobile audio is expected to fail if F02 holds: mobile hands the raw key to the player (`ReaderScreen.tsx:125`).
- `url / archive.org / m4b` rows are books still streaming from archive.org; mobile can play these.
- CLAUDE.md memory says ~63 books moved to MinIO MP3. A large `object_key` count therefore **confirms the data shape** consistent with F02. Device behaviour itself is P-5.

**STOP:** any error. Do not edit the SQL on the server.

## 4. P-2 — Sync-map structural integrity (read-only)

**Location:** server shell → `db` container. **Resources:** one PostgreSQL backend at up to 1 CPU for about 15–20 µs per phrase element (A.1 probe: 1.4 M elements → 24 s on 1 CPU / 512 MiB); memory within normal `work_mem` use. **Bounds:** presize 10 s; stats `statement_timeout 60s`; `lock_timeout 2s`; READ ONLY + ROLLBACK.

| # | Command (server) | Expected | STOP if |
|---|---|---|---|
| 2.1 | `DC exec -T db sh -c 'psql -X -q --csv -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f -' < /root/nem027-a1/prod-readonly-syncmap-presize.sql \| tee /root/nem027-a1/out/p2-presize.csv` | `maps,elements,largest_map_elements,table_size`, 1 row | `elements` > 2,500,000 (est. > 50 s) → STOP, ask PA for a per-map batching plan |
| 2.2 | `time (DC exec -T db sh -c 'psql -X -q --csv -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v map_limit=5 -f -' < /root/nem027-a1/prod-readonly-syncmap-stats.sql > /root/nem027-a1/out/p2-sample5.csv)` | 6 lines (header + 5 smallest maps); real time < 10 s | error; > 10 s; fewer than 6 lines |
| 2.3 | `time (DC exec -T db sh -c 'psql -X -q --csv -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f -' < /root/nem027-a1/prod-readonly-syncmap-stats.sql > /root/nem027-a1/out/p2-full.csv)` | 1 + `maps` lines; real time ≈ `elements` × 20 µs | `canceling statement due to statement timeout` (do **not** raise it; report) |
| 2.4 | `wc -l /root/nem027-a1/out/p2-full.csv && head -6 /root/nem027-a1/out/p2-full.csv` | Line count; rows are sorted by `start_regressions` (most first). Titles may contain commas, so do not split the CSV with `cut` | — |

Interpretation (column meanings are in the SQL file header):

| Column(s) | Means |
|---|---|
| `start_regressions`, `overlaps`, `gaps_over_10s` > 0 | Structural signal of alignment defects (F13). It does **not** measure semantic accuracy |
| `missing_index` / `malformed_index` > 0 or `index_equals_position` ≠ `t` | Identity risk for mobile (F19) and for D-5 |
| `last_element_timed = f` | F16 duration concealment risk |
| `max_timed_end_s` | Feeds the P-1 duration signal and the B-2 protocol |
| `maps_for_book` > 1 | Unexpected (schema has UNIQUE). Report |

## 5. P-1 — Audio packaging prevalence (read-only)

**Location:** server shell → **inside the running `api` container** (inherits `MINIO_ENDPOINT=noetia-storage.internal` and the DB variables; nothing is printed).

**Resources per object:** 1 HEAD + 1–2 ranged GETs, ≤ 131,072 bytes (default). Measured tool RSS 64–68 MiB, run with `--max-old-space-size=96`. The process shares the api container's 512 MiB limit.

**Bounds:** `--max-objects` (default 5), `--request-timeout-ms` 10 s, `--deadline-ms` 180 s, `--attempts` 2, `--concurrency` 1.

| # | Command (server) | Expected | STOP if |
|---|---|---|---|
| 5.0 | `docker stats --no-stream --format '{{.Name}} {{.MemUsage}} {{.CPUPerc}}' $(DC ps -q api)` | api memory well below 512 MiB | memory > **380 MiB** (≈ 70 MiB tool + margin) → STOP, retry off-peak |
| 5.1 | `DC exec -T api node --max-old-space-size=96 - --max-objects 3 --book-id <SHORT_ID> --book-id <LONG_ID> --book-id <WHISPER_ID> < /root/nem027-a1/prod-readonly-audio-header-check.js > /root/nem027-a1/out/p1-sample.json 2> /root/nem027-a1/out/p1-sample.stderr; echo exit=$?` | `exit=0`; JSON `summary.selected` = 3; `durationMs` < 10,000; `bytesReadTotal` ≤ 393,216; `resource.maxRssMiB` < 100 | exit ≠ 0; any `failed` with `access_denied` or `timeout`; `maxRssMiB` ≥ 120 |
| 5.2 | `DC ps api` and repeat 5.0 | api still `running (healthy)`, memory back to baseline | api restarted / unhealthy → STOP, report immediately |
| 5.3 | `DC exec -T api node --max-old-space-size=96 - --max-objects 25 < /root/nem027-a1/prod-readonly-audio-header-check.js > /root/nem027-a1/out/p1-batch1.json 2> /root/nem027-a1/out/p1-batch1.stderr; echo exit=$?` | `exit=0`; ≤ 25 objects; ≤ 75 requests; ≤ 3.3 MB read | as 5.1 |
| 5.4 | Repeat 5.3 with `--offset 25`, then `--offset 50`, … until `summary.selected` < 25 (`eligible.object_keys` tells the total) | One file per batch (`p1-batch2.json`, …). Run 5.2 between batches | as 5.1 |

Choosing the 5.1 sample: take three `book_id` values from `p2-full.csv`:
- a short book (small `max_timed_end_s`, e.g. Filipenses);
- a long one (largest `max_timed_end_s`);
- one with `sync_source = whisper`.

Without ids, omit the `--book-id` flags; the first three in title order are used.

Interpretation (per row and in `summary`):

| Classification | Meaning |
|---|---|
| `suspect_packaging_anomaly` | Header-declared bytes or duration cover < 95 % of the object, or less than the sync map needs. **A suspected packaging anomaly (F01 pattern), not a confirmed runtime defect** (`runtimeSeekability: NOT_TESTED`). Candidates for the B-2 dry run |
| `consistent` | The leading header covers the object |
| `indeterminate` | Not decidable from the leading bytes. Reason codes say why: `no_xing_info_vbri_header`, `vbr_header_truncated`, `range_*` (transport), … |
| `unsupported_format` | Not MPEG Layer III (e.g. `format_mp4_family` for M4B) |
| `failed` | `missing_object` (a book references a non-existent object: a data defect), `timeout`, `network_*`, `access_denied` |
| `skipped` | Deadline reached |

**Read-only:** yes. The DB session is `default_transaction_read_only=on` with `BEGIN READ ONLY … ROLLBACK`; storage gets HEAD and GET only. The SDK's `NodeVersionSupportWarning` may appear in the `.stderr` file; it is harmless.

## 6. P-5 — Native-device observations (NOT read-only; separate approval)

Using the installed app is normal production traffic and **writes** data:
- reading-progress POSTs on phrase taps;
- possible offline downloads;
- audio streaming through presigned URLs.

It is therefore **not covered** by the read-only authorization. Requirements before execution:
1. explicit PO approval naming P-5;
2. a **dedicated test account** (not a real reader's account) that can open the chosen books without payments or tokens: free-library books only;
3. no EAS build and no OTA update; use the app already installed;
4. no clubs or live sessions (avoid other users).

| # | Step | Record |
|---|---|---|
| D-0 | Device model, OS version, network; app version from OS settings (iOS: Settings → General → iPhone Storage → Noetia; Android: Settings → Apps → Noetia) | Version string (OTA update id unknown) |
| D-1 | Open a free book whose P-4 category is **object_key** (e.g. Filipenses). Start audio | Loads? Error? Time to first sound. *Expected under F02: does not load* |
| D-2 | Open a free book with an **archive.org URL** key. Start audio | Loads? Duration shown |
| D-3 | Tap a phrase in chapter 1 | Audio jumps to it? Highlight correct? |
| D-4 | Tap a phrase **beyond the first chapter** (≥ 2 chapters in) | Lands there, clamps, or restarts at 0? |
| D-5 | Cycle playback speed through all values incl. 2× | Each applied? |
| D-6 | Pause 10 s, resume | Resumes in place? |
| D-7 | Close the reader, reopen the same book | Position restored? To which phrase? |
| D-8 | Download a book for offline. Reopen online, then in airplane mode | Audio available? Text only? (F03) |
| D-9 | Background the app 30 s during playback, foreground. Then trigger an interruption (alarm or call) | Continues? Recovers? (F22) |
| D-10 | Screen-record each step if possible. Note the exact time of each action | Lets the PA correlate with progress writes |

Classification of P-5 effects:
- Steps D-3, D-4 and D-7 write the test account's `reading_progress`.
- D-8 downloads content to the device.
- Nothing else is modified.

## 7. Closing

| # | Command | Purpose |
|---|---|---|
| 7.1 | `git -C /opt/noetia --no-optional-locks status --porcelain=v1 \| diff /root/nem027-a1/out/p3-status-before.txt - && echo UNCHANGED` | Prints `UNCHANGED`: the checkout was not modified |
| 7.2 | `DC ps --format '{{.Service}} {{.State}} {{.Status}}'` | All services as in 3.4 |
| 7.3 | (local) `scp -P 222 'root@84.247.140.175:/root/nem027-a1/out/*' ./nem027-a1-out/` | Bring results back. Review, then share with PA (PR #98 comment) |
| 7.4 | `rm -rf /root/nem027-a1` (only after results are secured, PO's choice) | Removes the operator scratch directory only |

## 8. Compatibility verification performed in A.1 (no production access)

| Command shape | Verified on | Result |
|---|---|---|
| `exec -T db sh -c 'psql -X -q --csv -U "$POSTGRES_USER" -d "$POSTGRES_DB" [-v map_limit=N] -f -' < file` | Local dev `noetia-db-1` (postgres:16) | P-2 sample 0.7 s, full 2.8 s (39 maps, 122,101 elements); P-4 and presize OK |
| `exec -T api node --max-old-space-size=96 - <args> < script` | Local dev `noetia-api-1` | `exit 0`; Filipenses classified suspect; 2 requests, 64 KiB |
| `compose ps --format '{{…}}'` | Docker Compose v5.7.1 locally | OK (Go template fields `Service`, `Image`, `State`, `Status`, `CreatedAt`) |
| `git --no-optional-locks status --porcelain=v1` | Local git | OK |
| Production compose specifics | `docker-compose.server.yml` at `8f2f294` | api `environment.MINIO_ENDPOINT=noetia-storage.internal`; db `POSTGRES_USER/POSTGRES_DB` from `DB_USER/DB_NAME`; api limit 512 MiB / 1 CPU |

Not verifiable without production:
- the server's Docker/Compose versions (the `--format` templates need Compose v2+);
- the exact package versions in the production api image;
- the real `elements` count (hence the presize step).
