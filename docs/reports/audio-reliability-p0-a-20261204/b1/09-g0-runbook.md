# NEM-027 Checkpoint B.1 — 9. Qualified G0 production diagnostic runbook

> **DO NOT EXECUTE.** G0 is **not authorized**. It runs only on an explicit PO instruction naming the G0 checks to run (PO-B1-01), after PA acceptance of B.1. The agent has no production access. The operator is the PO (or the PA on the PO's behalf), one command at a time, supervised. This runbook **supersedes** `../b/09-library-recovery-runbook.md` §2 (B's G0 list, P-6, P-7).

## 0. Identifier reconciliation

The B.1 identifiers G0-1…G0-6 are authoritative from now on. Checkpoint B identifiers are retired as follows. To avoid ambiguity, any reference to the old ones must be written `B/G0-n`, `B/P-6`, `B/P-7`.

| B.1 id | Purpose | Replaces | A.1 relation |
|---|---|---|---|
| **G0-1** | Classify the 3 null-audio-key books | B/P-6 | follows P-4 [OR] |
| **G0-2** | Duplicate and incorrect audio assignments (step 1 inventory SQL; step 2 bounded identity walks) | B/G0-1 (inventory) + B/G0-2 (Eph/Phil byte identity) | uses P-1-style in-container execution |
| **G0-3** | Narration language and content identity (bounded samples, human listening) | B/G0-3 | — |
| **G0-4** | Production storage headroom (MinIO volume, backups) | B/G0-5 | — |
| **G0-5** | Phrase-dependent records per book, esp. Acts | B/P-7 | — |
| **G0-6** | Additional sync metrics (corrected qualified SQL) — **conditional, not recommended now** | B/G0-4 | extends P-2 |

A.1 identifiers **P-1…P-5** keep their meaning (P-1…P-4 executed, P-5 open).

## 1. Priority: what can change a decision

| Check | Decision it changes | Run? |
|---|---|---|
| G0-1 | whether 3 books need audio recovery at all (R-G) | yes |
| G0-2 | which books are R-C (shared key) / R-D (bundled item); whether Eph/Phil share audio frames; split plan without network | yes |
| G0-3 | which Genesis record is wrong (BL-1); whether committed transcripts can be reused for those assets | yes, H only |
| G0-4 | wave sizes and retirement cadence (`03` §6) | yes |
| G0-5 | blast radius of the Acts identity change (PO-B7); whether saved positions are out of range | yes |
| G0-6 | acceptance baselines only; Checkpoint D computes the same metrics on candidates | **no** (available if the PA asks) |

## 2. Session rules (all checks)

1. **One line per command.** Never paste multi-line content into the SSH terminal (2026-05-12 outage).
2. **First command of the session:** `set -o pipefail`. Every pipeline ends with `; echo "rc=${PIPESTATUS[*]}"`. Every non-pipeline command ends with `; echo rc=$?`. **STOP rule:** any non-zero rc → the output is invalid; report; do not interpret or retry with larger bounds.
3. **No secrets on screen:** never `env`, `printenv`, `cat .env*`, `docker compose config`, or `docker inspect` without `--format`. No command below prints a key, URL, credential or environment value.
4. **No deploy in flight:** before starting and before each check, GitHub Actions "CD" shows no running job. Do not merge anything during the session. If a deploy starts: **STOP**.
5. **Off-peak**, outside the daily backup (02:00) and the Sunday MinIO archive (03:00) [SC `offsite-backups.md:60`].
6. **Outputs** go to `/root/nem027-b1/out/` (mode 700), never into `/opt/noetia`.
7. **API memory gate** for in-container checks (G0-2 step 2, G0-3): before each, `docker stats --no-stream --format '{{.MemUsage}}' <api-container>` must be below **380 MiB**; and a sampler runs in a **second terminal** during the check (§3.3). **STOP** if any sample exceeds 380 MiB or the api container restarts.
8. In table cells, `\|` is the Markdown escape for `|`. Copy commands from the **rendered** page (or replace `\|` with `|`).
9. `DC` below means typing in full: `cd /opt/noetia && docker compose --env-file .env.production -f docker-compose.server.yml` (no alias by pasting).

## 3. Session setup

### 3.1 Supplying the tools (operator's own machine, then the server)

| # | Command | Expected | STOP if |
|---|---|---|---|
| S1 | `git fetch origin docs/audio-reliability-p0-a-20261204 && git rev-parse FETCH_HEAD` | the **PA-reviewed B.1 head SHA** named in the PA verdict | different SHA |
| S2 | `mkdir -p /tmp/nem027-b1 && for f in b1/prod-readonly-audio-identity.js b1/g0-1-null-audio-books.sql b1/g0-2-audio-assignment-inventory.sql b1/g0-5-phrase-dependants.sql prod-readonly-syncmap-presize.sql prod-readonly-syncmap-stats.sql; do git show FETCH_HEAD:docs/reports/audio-reliability-p0-a-20261204/harness/$f > /tmp/nem027-b1/$(basename $f) \|\| echo "FAIL $f"; done; sha256sum /tmp/nem027-b1/*` | 6 files, hashes = §3.2, no `FAIL` | any `FAIL` or hash mismatch |
| S3 | `ssh -p 222 root@84.247.140.175 'mkdir -p /root/nem027-b1/out && chmod 700 /root/nem027-b1 /root/nem027-b1/out'; echo rc=$?` | `rc=0` | rc ≠ 0 |
| S4 | `scp -P 222 /tmp/nem027-b1/* root@84.247.140.175:/root/nem027-b1/; echo rc=$?` | `rc=0` | rc ≠ 0 |
| S5 | (server) `set -o pipefail` | — | — |
| S6 | (server) `sha256sum /root/nem027-b1/*.js /root/nem027-b1/*.sql; echo "rc=${PIPESTATUS[*]}"` | same 6 hashes | mismatch |
| S7 | (server) `git -C /opt/noetia --no-optional-locks status --porcelain=v1 > /root/nem027-b1/out/status-before.txt; echo "rc=$? lines=$(wc -l < /root/nem027-b1/out/status-before.txt)"` | `rc=0`; known pre-existing lines only (DEP-1 W0B mode changes) | content modification of tracked application files → report |
| S8 | (server) `git -C /opt/noetia rev-parse HEAD; echo rc=$?` | the production checkout (last known `8f2f294`) | a SHA not on `main` |

### 3.2 Expected SHA-256 (files at the B.1 commit)

| File (`harness/…`) | sha256 |
|---|---|
| `b1/prod-readonly-audio-identity.js` | `af87af79183fd6488c74e3efc5ff4eb623847e8d070612e72610fb3abf0a5f49` |
| `b1/g0-1-null-audio-books.sql` | `31b7754ffa3e47f3f85e66b9fec320dfd2fd69b40528d8ac97b0e9d8c18ab5fe` |
| `b1/g0-2-audio-assignment-inventory.sql` | `08df10f4f61ddceb1227c8edecc15542ca77b986ae0cd7b6452c98d9e694b31b` |
| `b1/g0-5-phrase-dependants.sql` | `5cbd29b87ebe541b346b96d9d3101d7941a170e6a015ea007b254de0784c0491` |
| `prod-readonly-syncmap-presize.sql` (G0-6 only) | `ef71ef5119cc1f7adddf069b2cdce1caeb117e1c2a148615b0ae2a8b2c15c270` |
| `prod-readonly-syncmap-stats.sql` (G0-6 only; PA-A1-01 corrected) | `f0779542bcecda09762a7ff524f4beec0aa00f146348006e582929c3eb5546ff` |

If the PA requests changes, the hashes are recomputed and this table updated in the same commit.

### 3.3 API memory sampler (second terminal, for G0-2 step 2 and G0-3)

| # | Command (second terminal) | Note |
|---|---|---|
| M1 | `C=$(cd /opt/noetia && docker compose --env-file .env.production -f docker-compose.server.yml ps -q api); echo "rc=$? len=${#C}"` | container id length 64 |
| M2 | `for i in $(seq 1 600); do docker stats --no-stream --format '{{.MemUsage}}' $C; sleep 1; done > /root/nem027-b1/out/api-mem-$(date +%H%M).txt; echo rc=$?` | ≤ 10 min of samples; stop it with Ctrl-C when the check ends |
| M3 | `sort -h /root/nem027-b1/out/api-mem-*.txt \| tail -1; echo "rc=${PIPESTATUS[*]}"` | highest sample; **STOP** if > 380 MiB |

## 4. G0-1 — the three null-audio-key books

| Field | Content |
|---|---|
| **Question** | Are the 3 published books with `audioStreamKey` NULL intentionally text-only (author uploads without audio), failed migrations of catalogue audio, or ingested with a zip but never stream-migrated? |
| **Why existing evidence is insufficient** | P-4 [OR] gave only the count (simplified query). Titles, `audioFileKey` presence and authorship are unknown |
| **Command** | `DC exec -T db sh -c 'psql -X -q --csv -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f -' < /root/nem027-b1/g0-1-null-audio-books.sql > /root/nem027-b1/out/g0-1.csv; echo rc=$?` |
| **Expected output** | `rc=0`; header `book_id,title,language,collection,is_free,author_upload,has_audio_file_key,has_text_file_key,has_sync_map,sync_source,sync_coverage,phrase_records,created_on` + **3 rows** |
| **Resources / bytes / timeout** | < 1 s CPU; ≈ 1 KB output; `statement_timeout` 15 s, `lock_timeout` 2 s. Local: 0.21 s [AR] |
| **Read-only guarantee** | `BEGIN … READ ONLY` + `ROLLBACK`; qualified: write inside the transaction rejected; table md5 unchanged [AR `../evidence/b1/g0-sql-qualification/result.txt`] |
| **Sanitization** | book ids (public), titles (catalogue), booleans; no key, URL or user data |
| **STOP** | rc ≠ 0; row count ≠ 3 (report the count, do not interpret) |
| **Decision enabled** | Per book: `author_upload=t` → intentionally text-only (no audio work; PP-2 notice policy). `author_upload=f` and a catalogue entry with LibriVox audio (agent cross-checks `catalogue.ts` offline) → **missing audio** → R-G (migration retry, separate authorization). `has_audio_file_key=t` → audio was ingested but not stream-migrated → R-G from the stored zip, no network |

## 5. G0-2 — duplicate and incorrect audio assignments

### Step 1: inventory (SQL)

| Field | Content |
|---|---|
| **Question** | Which books share an audio key? What is each book's map end? Which books' sources are bundled LibriVox items (by catalogue cross-reference)? |
| **Why insufficient** | P-1 [OR] per-row fingerprints exist, but only the Genesis pair and Eph/Phil were reported. A fingerprint grouping of all 81 is not available to the agent; the per-key dedup total [PD] is consistent with one shared pair only [H] |
| **Command** | `DC exec -T db sh -c 'psql -X -q --csv -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f -' < /root/nem027-b1/g0-2-audio-assignment-inventory.sql > /root/nem027-b1/out/g0-2-inventory.csv; echo rc=$?` |
| **Expected** | `rc=0`; ≈ 81 rows; `books_sharing_key` = 2 for Genesis/Génesis, 1 elsewhere [H] |
| **Resources / bytes / timeout** | < 1 s; ≈ 10 KB; 15 s |
| **Read-only / sanitization** | as G0-1; key **fingerprint** (12 hex of sha256) only, the same function as P-1 (qualified against the Python fingerprint in `../evidence/b1/g0-sql-qualification/`) |
| **STOP** | rc ≠ 0; row count ≠ 81 (report the count, do not interpret) |
| **Decision** | Walk targets for step 2: shared keys, and books whose catalogue `librivoxAudioUrl` item is shared (agent offline cross-reference: e.g. Ephesians/Philippians, Genesis-en/Exodus [SC `catalogue.ts`]) |

### Step 2: bounded identity walks (in the api container, streaming, no audio leaves)

| Field | Content |
|---|---|
| **Question** | Do Ephesians and Philippians carry identical audio frames (E2)? Which chapters does each object contain, in which order, with which durations (E3)? Do the first chapters of the Genesis shared object match the Spanish or the English transcript structure? Do Exodus and other bundled-source books carry extra chapters? |
| **Why insufficient** | Identical size/header metadata [OR] does not prove identical audio (tags may differ); different full-object hashes would not disprove it. Header durations cover only the first chapter (F01) |
| **Tool** | `prod-readonly-audio-identity.js` (walk mode). Qualified: 177 checks, 0 failures, leak scan PASS, RSS 63–77 MiB, on synthetic fixtures + the local Filipenses object (exact chapter boundaries within 0.1 s of decoded values; Info-frame counts = counted frames) [AR `../evidence/b1/identity-e2e/`] |
| **Commands** (one per line, each after rule 7) | **2a** `DC exec -T api node --max-old-space-size=96 - --book-id <EPHESIANS_ID> --book-id <PHILIPPIANS_ID> --max-bytes-total 85000000 < /root/nem027-b1/prod-readonly-audio-identity.js > /root/nem027-b1/out/g0-2-walk-eph-phil.json 2> /root/nem027-b1/out/g0-2-walk-eph-phil.stderr; echo exit=$?`<br>**2b** `DC exec -T api node --max-old-space-size=96 - --book-id <GENESIS_ES_ID> --max-chapters 3 --max-bytes-per-object 52428800 < /root/nem027-b1/prod-readonly-audio-identity.js > /root/nem027-b1/out/g0-2-walk-genesis.json 2> /root/nem027-b1/out/g0-2-walk-genesis.stderr; echo exit=$?`<br>**2c** (only for books flagged in step 1; ≤ 4 ids per call) `DC exec -T api node --max-old-space-size=96 - --book-id <ID1> … --max-chapters 2 --max-bytes-per-object 52428800 --max-bytes-total 134217728 < /root/nem027-b1/prod-readonly-audio-identity.js > /root/nem027-b1/out/g0-2-walk-bundled.json 2> /root/nem027-b1/out/g0-2-walk-bundled.stderr; echo exit=$?` |
| **Expected** | `exit=0`. 2a: two rows `status: walked`, `complete: true`, chapter lists; `summary.equalPayloadGroups` names the pair **iff** their audio frames are identical. 2b: one row, 3 chapters, `stoppedBy: max_chapters`. 2c: ≤ 2 chapters per book |
| **Resources** | api container: tool RSS ≤ ~80 MiB [AR 77]; CPU ≈ 0.09 s per MB [AR] → 2a ≈ 7 s, 2b ≤ 5 s, 2c ≤ 12 s [H] |
| **Max bytes** | 2a ≤ 85,000,000 (2 × 40,571,876 [OR] fits); 2b ≤ 52,428,800; 2c ≤ 134,217,728. Storage-internal reads only; nothing leaves the server except the JSON |
| **Timeout** | per request 15 s; whole run `--deadline-ms` 600,000 (default) |
| **Read-only** | DB: `default_transaction_read_only=on`, `BEGIN READ ONLY … ROLLBACK`; storage: HEAD + ranged GET only [SC tool]; no writes anywhere except the operator's output file |
| **Sanitization** | titles, book ids, language, 12-hex key fingerprints, byte offsets, frame counts, 16-hex payload hashes; leak scan qualified (no key, URL, endpoint or credential string) |
| **STOP** | exit ≠ 0; any row `status: failed` with `access_denied` or `missing_object` (report; a missing object is itself a data defect); `stoppedBy: max_bytes_*` where a complete walk was expected (2a) → report, do not raise the bound without PA approval; memory gate (rule 7) |
| **Decision enabled** | 2a: equal payload → bundled item stored twice → R-D split plan from the chapter table (no network); unequal → per-book analysis. 2b: chapter 1–3 durations vs ES (`genesis.merged.vtt` announcement cues) and EN (`transcriptions/Genesis/01…03_genesis.vtt`) → which edition the object is (E3); input to G0-3 sample offsets. 2c: extra chapters → R-D membership. **A full walk of a larger object (e.g. the whole Genesis object, 108 MB) is not part of G0** and needs PA approval if 2b is ambiguous |

## 6. G0-3 — narration language and content identity (bounded samples, human listening)

| Field | Content |
|---|---|
| **Question** | What language and which work/chapter does the narration actually contain at the walker-reported chapter starts? Do the words heard match the committed transcript **at the same asset time** (E4)? |
| **Why insufficient** | Duration and header evidence (B) is E6, supporting only. Text↔transcript checks (E5) do not listen to the audio (`08` §1) |
| **Procedure** | **H (human listening)** only, unless the PO separately approves S (sampled ASR, `08` §5). ≤ **12 samples** in total, each ≤ 240,000 bytes (≈ 30 s at 64 kb/s): Genesis ch. 1/2/3 starts (3); Ephesians and Philippians at their expected chapter starts from the 2a chapter table (≤ 4); Exodus/other flagged books (≤ 2); one mid-chapter sample per book for the offset lock (≤ 3) |
| **Command (per sample)** | `DC exec -T api node --max-old-space-size=96 - --emit --book-id <ID> --start-byte <CHAPTER_START_BYTE_FROM_G0-2> --length 240000 < /root/nem027-b1/prod-readonly-audio-identity.js > /root/nem027-b1/out/g0-3-<label>.mp3 2> /root/nem027-b1/out/g0-3-<label>.stderr; echo exit=$?` |
| **Transfer** | (operator machine) `scp -P 222 'root@84.247.140.175:/root/nem027-b1/out/g0-3-*.mp3' /tmp/nem027-b1-samples/; echo rc=$?` |
| **Expected** | `exit=0`; each `.mp3` exactly 240,000 bytes (or less at the object end); `.stderr` JSON line with `bytesEmitted` and a 16-hex sha that the operator checks with `sha256sum` |
| **Resources / bytes / timeout** | negligible CPU; ≤ 12 × 240,000 = 2,880,000 bytes read and transferred; request timeout 15 s |
| **Read-only** | as G0-2 (one HEAD + one ranged GET per sample) |
| **Sanitization** | samples are public-domain LibriVox narration, not user data. They are **not committed** to the repository; the evidence is the listening form + sample sha |
| **Listening form (per sample)** | label · book · start byte · language heard · announcement text (if any) · first ~10 words heard · transcript words at the same asset time (prepared offline by the agent from the committed VTT and the G0-2 offsets) · match yes/no/inconclusive · reviewer · time spent |
| **STOP** | exit ≠ 0; emitted length ≠ requested away from the object end; memory gate; a sample containing anything other than narration audio (report) |
| **Decision enabled** | BL-1 (which Genesis record is wrong) → R-C plan; per-asset A-2'/A-2'' verdicts; whether committed transcripts are reusable for these assets; escalation per `08` §3 |
| **After use** | (server) `rm /root/nem027-b1/out/g0-3-*.mp3; echo rc=$?` once the PA has the forms |

## 7. G0-4 — production storage headroom

| Field | Content |
|---|---|
| **Question** | How much space is free where MinIO stores audio and where MinIO archives are written; do they share a filesystem; how large is the audio bucket on disk vs the referenced 13.12 GB [PD] (orphaned objects); how many archives exist and how large? |
| **Why insufficient** | No measurement exists; the gate in `03` §6 needs `F_vol`, `S_vol`, `F_bak`, `Arch` |
| **Commands** | **4.1** `V=$(docker volume inspect --format '{{.Mountpoint}}' noetia_minio_data); echo "rc=$? path_len=${#V}"`<br>**4.2** `df -B1 --output=source,fstype,size,used,avail,target "$V" /opt/backups/minio / > /root/nem027-b1/out/g0-4-df.txt; echo rc=$?`<br>**4.3** `timeout 120 du -sb "$V/audio" "$V/books" "$V/images" > /root/nem027-b1/out/g0-4-du.txt; echo rc=$?`<br>**4.4** `ls -l --time-style=+%F /opt/backups/minio/ \| grep -E 'minio_[0-9]{8}_[0-9]{6}\.tar\.gz$' > /root/nem027-b1/out/g0-4-archives.txt; echo "rc=${PIPESTATUS[*]}"` |
| **Expected** | 4.1 `rc=0`, non-empty path. 4.2 three lines (device, fs type, sizes in bytes). 4.3 three byte totals (MinIO bucket directories). 4.4 ≤ 5 archive lines (size, date, name). If the volume name differs, 4.1 fails → STOP (do not guess names) |
| **Resources / bytes / timeout** | metadata only (directory walk of a few hundred MinIO metadata/part files); no object data read; `timeout 120` on `du` |
| **Read-only** | `df`, `du`, `ls`, `docker volume inspect` are read-only |
| **Sanitization** | device names, mount paths, sizes, archive file names (dates). No object names or keys are listed (`du -s` sums) |
| **STOP** | any rc ≠ 0; `du` timeout |
| **Decision enabled** | `03` §6 gate values; whether backups and MinIO share a filesystem (gate 2 counted once or twice); orphaned bytes (`du audio` − 13.12 GB) as a separate cleanup question for the PO; wave sizes |

## 8. G0-5 — phrase-dependent records (counts only)

| Field | Content |
|---|---|
| **Question** | For each book, how many reading-progress rows, indexed fragments, club anchors and club sessions reference phrase positions, and how many point outside the current map? In particular Acts (3 records) |
| **Why insufficient** | No production count exists. The Acts identity change (PO-B7) and position mapping across bundles (`05` §8) need the blast radius |
| **Command** | `DC exec -T db sh -c 'psql -X -q --csv -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f -' < /root/nem027-b1/g0-5-phrase-dependants.sql > /root/nem027-b1/out/g0-5.csv; echo rc=$?` |
| **Expected** | `rc=0`; header + one row per published book with ≥ 1 dependant |
| **Resources / bytes / timeout** | < 1 s locally (0.37 s [AR]); ≈ 5 KB; `statement_timeout` 30 s |
| **Read-only** | as G0-1; qualified with in-range and out-of-range fixtures (Acts-like 3-record map: progress 1/120, fragments 0–1/30–34, anchors 2/77, sessions 0–3/10–20 → exactly 1 out-of-range each) [AR `../evidence/b1/g0-sql-qualification/`] |
| **Sanitization** | **counts only**; no user id, text, note or discussion body is output |
| **STOP** | rc ≠ 0 |
| **Decision enabled** | Acts reconciliation design scope (PO-B7); whether any existing references are already out of range (a separate data finding); priority of books with many dependants in the wave order |

## 9. G0-6 — additional sync metrics (conditional; not recommended for this G0)

| Field | Content |
|---|---|
| **Question** | Full qualified overlap, gap and unmatched metrics for all 84 maps |
| **Why not now** | No architecture or implementation decision depends on it. Checkpoint D computes the same metrics (and the new M-7 reachability) on candidate maps. The simplified P-2 [OR] already established the systemic regression defect |
| **If the PA requests it** | A.1 runbook §4 procedure with the **corrected** SQL (`f0779542…`) and the corrected command forms of `../b/diagnostic-followups.md` §3: presize first, `psql -v ON_ERROR_STOP=1 … > file; echo rc=$?`; statement timeout 60 s; ≈ 5–6 s CPU [AR, H]; output: counts and timings per map, no text |

## 10. Session close

| # | Command (server) | Expected |
|---|---|---|
| C1 | `git -C /opt/noetia --no-optional-locks status --porcelain=v1 > /root/nem027-b1/out/status-after.txt; echo rc=$?` | `rc=0` |
| C2 | `cmp /root/nem027-b1/out/status-before.txt /root/nem027-b1/out/status-after.txt; echo rc=$?` | `rc=0` (checkout unchanged) |
| C3 | `DC ps --format '{{.Service}} {{.State}} {{.Status}}'; echo "rc=$?"` | all services running/healthy as before |
| C4 | `ls -l /root/nem027-b1/out/; echo rc=$?` | output inventory for the report |

Outputs are handed to the PA. The agent receives sanitized CSV/JSON outputs and listening forms, not audio, unless the PO decides otherwise. Every result enters the B.1 follow-up report labelled **[OR]**.

## 11. Overall bounds

| Quantity | Bound |
|---|---|
| Commands on the server | ≈ 25 single-line commands, ≈ 45–60 min supervised |
| Storage bytes read in the api container | ≤ 85 MB + 52 MB + 134 MB + 2.9 MB ≈ 274 MB (caps; expected ≈ 130 MB) |
| Bytes leaving the server | sanitized outputs (< 1 MB) + ≤ 2.9 MB audio samples to the operator |
| DB load | 3 read-only statements, each < 1 s locally |
| Production writes | **none** (outside `/root/nem027-b1/out/`) |
| Large audio processing in the api container | **none**: streaming hashing and ≤ 240 KB extracts only; no decoding, repackaging or full-library work |
