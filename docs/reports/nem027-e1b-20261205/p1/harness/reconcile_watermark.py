#!/usr/bin/env python3
"""NEM-027 E-1B-P1: offline replay protection after technical-record expiration (PA-E1B-03).

PROPOSAL `reconcile-replay/1`. It amends E-1A-R2 reconcile-contract/3, which is OWNED by the E-1A line. Recorded
as dependency E1B-D-2 and STOPPED for coordination: this model demonstrates the semantics and does not adopt them.

Base: E-1A-R2 position_model_v4, loaded read-only from 38191ec (pinned.py).

Rule (per record = (user, book)):
  key(stream) of an offline session = (base_gen, ordinal). Both are server-meaningful integers; no device clock is
  involved.

  watermark(device, stream) = the greatest key among RETAINED reconciliation rows of that device that carried
  that stream.

  Acceptance of a request whose (device, offline_session) is not retained:
    a stream is processed only if key > watermark(device, stream). Otherwise that stream's result is
    'REJECTED_REPLAY' and nothing is stored for it. A replay can never re-create a candidate.

  Dedupe while the row is retained (unchanged from v4):
    - same (device, offline_session) + same digest -> DUPLICATE with the stored result;
    - different digest -> REJECTED_PAYLOAD_MISMATCH.

  Technical retention (purge(now, retention_s), SERVER time only):
    deletes retained rows older than the retention period, EXCEPT every row that currently holds the
    watermark of some (device, stream). Those rows are the compact tombstones. Hence after any purge:
    - replay protection is unchanged;
    - rows per (record, device) <= 2 tombstones + rows inside the window.

  Client protocol requirement:
    - per (record, device), offline sessions are submitted in creation order;
    - ordinal strictly increases within one base_gen and may restart at 1 only when base_gen has increased
      (that is, after an online claim).
    A violation can only cost the violating device's own OLDER same-stream progress. That is consistent with
    PD-3 ("latest legitimate candidate per device and stream").
"""
import pinned

pm = pinned.load()
INT_MAX = pm.INT_MAX


class Record(pm.Record):
    def __init__(self, *a, **kw):
        super().__init__(*a, **kw)
        self.retained = {}          # (device, session) -> dict(created, keys={stream: (base_gen, ordinal)})

    def watermark(self, device, stream):
        ks = [r['keys'][stream] for (d, _), r in self.retained.items() if d == device and stream in r['keys']]
        return max(ks) if ks else None

    def reconcile_at(self, user, req, now):
        """`now` = server time (seconds) used ONLY for retention bookkeeping."""
        if not isinstance(req, dict) or not isinstance(req.get('final'), dict):
            return super().reconcile(user, req)                       # v4 rejects malformed input identically
        key = (req.get('device'), req.get('offline_session'))
        if key in self.offline:                                        # retained: v4 dedupe / payload mismatch
            return super().reconcile(user, req)
        bg, od = req.get('base_gen'), req.get('ordinal')
        if not (pm.is_int(bg) and pm.is_int(od, 1)):
            return super().reconcile(user, req)                       # v4 integer rejection
        k = (bg, od)
        replay = {s for s in req['final'] if s in ('reading', 'audio') and (w := self.watermark(req['device'], s)) is not None and k <= w}
        if replay and replay == set(req['final']):
            return 'REJECTED_REPLAY', {s: 'REJECTED_REPLAY' for s in sorted(replay)}
        sub = dict(req, final={s: p for s, p in req['final'].items() if s not in replay},
                   base={s: b for s, b in (req.get('base') or {}).items() if s not in replay}) if replay else req
        st, res = super().reconcile(user, sub)
        if st != 'DONE':
            return st, res
        res = dict(res, **{s: 'REJECTED_REPLAY' for s in replay})
        if replay:                                                     # store the ORIGINAL payload digest for dedupe
            self.offline[key] = (pm.digest(req), res)
        self.retained[key] = dict(created=now, keys={s: k for s in sub['final']})
        return 'DONE', res

    def purge(self, now, retention_s):
        keep = set()
        for (d, sess), r in self.retained.items():
            for s, k in r['keys'].items():
                if self.watermark(d, s) == k:
                    keep.add((d, sess))
        gone = [key for key, r in self.retained.items() if now - r['created'] > retention_s and key not in keep]
        for key in gone:
            del self.retained[key]; self.offline.pop(key, None)
        return len(gone)
