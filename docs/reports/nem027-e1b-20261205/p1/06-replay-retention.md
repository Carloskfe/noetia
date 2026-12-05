# E-1B-P1 · 6. Offline replay after technical-record expiration; retention proposal (PA-E1B-03)

**Status:**
- `reconcile-replay/1` is a **PROPOSAL**. It amends E-1A-R2 `reconcile-contract/3`, which the E-1A line owns. Recorded as **E1B-D-2** and **STOPPED** for coordination; not adopted.
- The **30-day retention is NOT adopted**. The value is a separate decision, made once this safety contract is accepted.

**Executable proposal:** `harness/reconcile_watermark.py`, which subclasses R2 v4 loaded read-only from `38191ec`. **Tests:** `test_p1.py` `ReplayProtection`, 12 tests. **Mutants:** 3/3 killed.

## 6.1 Defect

P0 proposed purging reconciliation rows after 30 days. It claimed that a replay "cannot overwrite newer state". That claim holds, but it is not sufficient: a replay after the purge **re-creates a conflict candidate the user already resolved**. This is reproduced in R2 `evidence/replay-after-purge.txt` and in `test_replay_after_purge_never_recreates_a_resolved_candidate`.

## 6.2 Alternatives

| Option | Replay-safe after purge | Delayed legitimate submissions | Clock-independent | Growth | Verdict |
|---|---|---|---|---|---|
| Recheck current revisions only (P0) | **no** (re-creates candidates) | yes | yes | bounded | rejected |
| Server-issued session identity with expiry | yes | **no**: an offline session cannot obtain a server id at start; an expiry discards late legitimate progress | needs server time only | bounded | rejected (violates "do not discard legitimate progress") |
| Keep every reconciliation row forever | yes | yes | yes | **unbounded** (one row per offline session) | rejected |
| Durable per-device watermark, separate table | yes | yes (with the ordering rule) | yes | one row per (record, device, stream) | viable |
| **Compact tombstones = the max-key reconciliation row per (record, device, stream) is never purged**, plus monotonic `(baseGen, ordinal)` | **yes** | **yes** (per stream) | **yes** | **≤ 2 permanent rows per (record, device)** plus the window | **recommended**: no new table |

## 6.3 Proposed contract `reconcile-replay/1`

**Key.** An offline session's key = `(baseGen, ordinal)`, compared as a tuple. Both are server-meaningful integers (DEP-1 range); no device time is involved.

**Watermark.** `W(device, stream)` = the greatest key among **retained** rows of that record and device that carried that stream (`hasReading` / `hasAudio`).

**Acceptance.**
1. A request whose `(device, offlineSession)` row is retained → R2 dedupe:
   - same digest → `DUPLICATE` with the stored result;
   - different digest → `REJECTED_PAYLOAD_MISMATCH`.
2. Otherwise, per stream:
   - key ≤ `W(device, stream)` → `REJECTED_REPLAY`; nothing is stored or created for that stream;
   - otherwise → the R2 reconcile rules (apply / candidate / reject).
   - The stored digest is the full original payload, so a partially replayed request dedupes correctly.

**Client ordering requirement** (per record and device):
- sessions are submitted in creation order;
- `ordinal` strictly increases within one `baseGen`;
- it may restart only after `baseGen` increases (after an online claim).

**Retention purge** (server time only):
- deletes rows older than R, **except** each row holding some `W(device, stream)`;
- runs under the record lock (PG-9).

| Case | Outcome |
|---|---|
| **Replay acceptance window** | replay **protection** is unbounded: the watermark never expires. R only decides whether an identical retry gets `DUPLICATE` (row retained) or `REJECTED_REPLAY` (purged). Both are safe and neither changes state. |
| How the window is established and enforced | `createdAt` = database `now()` at insert; purge = `createdAt < now() − R`; device time is never read |
| Identical-payload retry | within R → `DUPLICATE` (stored result); after R → `REJECTED_REPLAY` (already processed) |
| Changed-payload retry, same session id | within R → `REJECTED_PAYLOAD_MISMATCH`; after R → `REJECTED_REPLAY` |
| Delayed legitimate submission | per-stream watermark. An older session carrying a stream the newer one lacked is accepted (`test_delayed_…`). An older session of the **same** stream is rejected, which is consistent with PD-3: the latest legitimate candidate per device and stream. |
| Replay following record deletion | account deletion: the user no longer authenticates. Book deletion: 404. Rows are removed with the record (CASCADE / explicit procedure). |
| Device reinstall | new device id → new watermark scope. The old installation's unsent sessions were lost locally; nothing the server holds is discarded. |
| Restore of an app backup with the old device id | sessions at or below the watermark were already processed (the watermark only advances on processing) → `REJECTED_REPLAY`; newer ones are accepted |
| Session renewal (claim) | `baseGen` increases → ordinals may restart at 1 (`test_device_reinstall_and_session_renewal`) |
| Untrusted device clocks | not an input; an extra `deviceTime` field → `REJECTED` (exact fields); retention uses server time |
| Counter exhaustion | `ordinal = INT_MAX` is accepted; `2³¹` → `REJECTED`. A client resetting the ordinal without a claim → `REJECTED_REPLAY`. Recovery = claim (`baseGen` + 1). At `baseGen = gen = INT_MAX` with `ordinal = INT_MAX`, no further offline session is possible for that device and record: it fails closed (R2 D-P1-5). |
| Resource growth | rows inside R, plus at most 2 tombstones per (record, device), forever. Growth is unbounded only through new device ids (reinstalls): about 0.5 KB each (§12). Candidates are never touched by the purge. |
| Never silently discard legitimate unresolved progress | processed sessions already produced an apply or a candidate (kept until resolved, PD-3). A rejection only refers to work the device itself already superseded or the server already processed. `REJECTED_REPLAY` is an explicit outcome; the client then drops that queued item. |

## 6.4 Remaining decisions

| ID | Owner | Decision |
|---|---|---|
| E1B-D-2 | PA / E-1A line | adopt `reconcile-replay/1` into reconcile-contract (adds the `REJECTED_REPLAY` outcome and the client ordering rule) |
| PO-R1 | PO | the technical retention value R. Proposal: **30 days**; it is safe under this contract and bounds DUPLICATE responses only. Separately accepted; **not adopted here**. |
