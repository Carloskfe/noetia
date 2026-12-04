# NEM-027 C/D-2 harness (report harness only; never application code; nothing here touches production)

| Path | Purpose | Tests / evidence |
|---|---|---|
| `supervise.py`, `test_supervise.sh` | enforced resource supervisor: shared lock, host gate, timeout, per-process / aggregate / container memory, peak work-dir, kill + child cleanup (PA-CD-09) | `../../evidence/cd2/supervisor-selftest.txt` (8/8) |
| `mpeg_stream.py`, `test_mpeg_stream.py`, `p1_leading.js` | bounded-memory strict MPEG inspection; P-1 classification from ≤ 65,536 leading bytes (PA-CD-07, PA-CD-10) | `test-mpeg-stream.txt` (7/7), `pa-cd-07-L4-parse-summary.json` |
| `pcm_compare.py`, `fake_decoder.py`, `test_pcm_compare.py` | decoded-PCM comparison that cannot PASS on decoder failure (PA-CD-08) | `test-pcm-compare.txt` (10/10) |
| `qualify_a1_v2.py` | corrected offline A1 qualification + Q-5 effect measurements | `a1-offline-v2.json` |
| `engines/` | disposable-MinIO browser qualification with decoded-content verification; HTTP Range checks; evaluator | `engines/*.json`, `chromium.report.*` |
| `d/` | synthetic known-answer fixtures, three-state identity gate, independent validator, unchanged-v1 build/runner, experimental v2 aligner, experiments | `test-d.txt` (18/18), `d-synthetic.json`, `d-local.json` |
| `export/` | whole-object export tool (fail-closed, allowlisted) + local qualification | `export/check.txt` (35/35), `export/leak-scan.txt` |

Heavy steps run as `CD_ROOT=/home/carloskfe/nem027-cd python3 -I supervise.py --label … --log ../../evidence/cd2/resources.jsonl [limits] -- <command>`.
Inputs are the C/D-1 immutable fixtures (`../../evidence/cd/c/inputs.manifest.json`), verified unchanged at the end (`inputs-verify-final.txt`).
No audio, credentials, database dumps or storage URLs are committed; local phrase exports, references and staging stay under `/home/carloskfe/nem027-cd/work/`.
