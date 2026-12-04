# ARP0-A diagnostic harnesses — how to re-run

All harnesses are **diagnostic only**. They do not change application behaviour and are not part of any service's test suite. File names use `*.diag.*` so no jest `testRegex` picks them up. Source SHA for every run in this report: `main` `8f2f294`.

| File | What it does | How to re-run (local, non-production) | Evidence produced |
|---|---|---|---|
| `web-reader-page.arp0.diag.tsx` | Mounts the real `app/(reader)/reader/[id]/page.tsx` in jsdom with mocked network/router and a scriptable `HTMLMediaElement`; 10 observations OBS-W1…W10 | Copy to `services/web/tests/unit/_arp0/reader-page.arp0.spec.tsx`, then `npx jest --runInBand tests/unit/_arp0` in `services/web`; delete the copy afterwards | `../evidence/A5-web-reader-diagnostic-run.txt` |
| `mobile-sync.arp0.diag.ts` | Real mobile `findActivePhraseIndex`, `effectiveDuration`, `saveProgress` + `syncOfflineData`; OBS-M1…M5 | Copy to `services/mobile/tests/unit/_arp0/mobile-sync.arp0.spec.ts`, then `npx jest --runInBand tests/unit/_arp0` in `services/mobile`; delete the copy | `../evidence/A6-mobile-diagnostic-run.txt` |
| `audio-probe.mjs` | Range-capable local server + Chromium/Firefox/WebKit `<audio>` duration and seek probe | `docker run --rm --network none --ipc=host -v <harness>:/h:ro -v <media>:/m:ro -v <playwright-core@1.59.1>:/pwc:ro mcr.microsoft.com/playwright:v1.59.1-noble node /h/audio-probe.mjs /pwc /m <files…>` | `../evidence/A3-browser-duration-seek-probe.json` |
| `boundary-probe.mjs` | Same setup; plays from 275 s for 10 s to test continuous playback across the first chapter boundary | as above, `boundary-probe.mjs` | `../evidence/A3-browser-boundary-playthrough.json` |
| `validate_maps.py` | Structural validation of exported sync maps (counts only; never prints text) | `python3 -I validate_maps.py <maps.json> <out.json>` | `../evidence/A2-local-syncmap-structural-validation.json` |
| `replay_resolution.py` | Replays the web/mobile phrase resolver over a map (0.5 s steps) | `python3 -I replay_resolution.py <maps.json> "<title>"` | `../evidence/A2-phrase-resolution-replay.txt` |
| `text_vs_transcript.py` | Map phrase text vs committed Whisper transcript at the phrase timestamps; detects mis-anchors | `python3 -I text_vs_transcript.py <maps.json> Marianela transcriptions/marianela.merged.vtt` | `../evidence/A2-text-vs-transcript-marianela.txt` |
| `split-stability.ts` | Re-splits stored text **in memory** with `main`'s `PhraseSplitterService` and compares identity with the stored map; writes nothing | `npx ts-node --transpile-only -P services/api/tsconfig.json split-stability.ts <maps.json> <texts-dir> <titles…>` | `../evidence/A1-phrase-identity-split-stability.jsonl` |
| `prod-readonly-syncmap-stats.sql` | **For the PO (P-2).** SELECT-only per-book map statistics; no text returned | `psql … -f prod-readonly-syncmap-stats.sql` | local validation: `../evidence/A2-syncmap-stats-sql-LOCAL-dev.txt` |
| `prod-readonly-audio-header-check.js` | **For the PO (P-1).** Per audio object: one HEAD + one 64 KiB ranged GET; compares leading Xing/Info declaration with object size; prints no URLs/credentials | `… exec -T api node - < prod-readonly-audio-header-check.js` | local validation: `../evidence/A3-audio-header-check-LOCAL-dev.json` |

The map exports, book texts and media used locally stayed in a scratch directory and are **not committed** (book text and audio are content; the dev database is not a published fixture).

---

## NEM-027 Checkpoint A.1 addendum (2026-12-04)

The two production tools above were **corrected in place** for PA-A03/PA-A04. Their Checkpoint A versions are preserved byte-for-byte in [`checkpoint-a-original/`](checkpoint-a-original/), and the Checkpoint A evidence files are unchanged. The rows above describe the Checkpoint A runs. For current usage, see:

| File | Purpose | Qualification |
|---|---|---|
| `prod-readonly-syncmap-stats.sql` (A.1) | P-2, per-map structural stats; READ ONLY transaction, timeouts, `-v map_limit=N` | `qualification/syncmap/run.sh <out>` → `../evidence/a1/sql-*` |
| `prod-readonly-syncmap-presize.sql` (new) | P-2 cost estimate before the full run | local dev run `../evidence/a1/local-dev-syncmap-presize.csv` |
| `prod-readonly-audio-header-check.js` (A.1) | P-1, bounded header inspection (`--max-objects`, `--max-bytes`, timeouts, …) | `python3 -I qualification/audio/make-fixtures.py <fx> [local.mp3]`, then `qualification/audio/run.sh <fx> <api-image> <out>` → `../evidence/a1/audio-*` |
| `prod-readonly-storage-key-shape.sql` (new) | P-4, key shape counts only | `qualification/storage-key/` → `../evidence/a1/storage-key-*` |

Production use only via [`../a1/production-runbook.md`](../a1/production-runbook.md), after PA review and an explicit PO instruction (D-8).
