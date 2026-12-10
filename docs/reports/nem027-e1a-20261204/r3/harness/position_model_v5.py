#!/usr/bin/env python3
"""NEM-027 shared persistence contracts, reference model v5. Successor of ../../r2/harness/position_model_v4.py, which
stays unchanged as a historical file. Published under PR #99; consumed by E-1B by exact commit.

STRUCTURAL, in memory, single-threaded. This is not database, concurrency or storage qualification.

Contracts (../contracts-v5.md): position-contract/5, candidate-contract/4, reconcile-contract/4, integer-contract/2,
phrase-set-identity/1.

Changes from v4
  Pipeline     Every request passes, in this order: authentication and authorization; shape; every submitted value of
               every stream; digest; replay decision; application; atomic bookkeeping. No replay or ownership decision
               is made on a request that has not been fully validated.
  Session id   An offline session IS its key (device, baseGen, ordinal). The separate `offline_session` string is gone,
               so an old identifier cannot be reused under a newer key.
  Watermark    Per (device, stream), the greatest key that was SETTLED (applied, kept as a candidate, or superseded).
               It proves ordering only. A purged key answers NOT_NEWER, never "duplicate of that payload".
  Unsettled    A stream refused by an exhausted counter or by a missing phrase-set authority is not settled, so a retry
               is evaluated again instead of being answered from the stored result.
  Integers     Integer-valued numbers are accepted and normalized before anything else (1.0 is 1).
  Phrase sets  qualified | known_other | unverified | missing. Only `qualified` can be applied or adopted.
  Legacy       Legacy values carry NO phrase set (v4 bound them to the current one, which is automatic binding).
  Text-only    Reading authority is the book's current phrase set, with or without audio. Without one, a protocol-2
               claim is refused, so ordinary (legacy) progress keeps working.
"""
import copy, hashlib, json, math, re

INT_MAX = 2 ** 31 - 1
STREAMS = ('reading', 'audio')
NEED = {'reading': ('reading',), 'audio': ('audio',), 'hybrid': ('reading', 'audio')}
RETENTION_S = 30 * 86400            # PO-R1; applies to technical reconciliation rows only
ID = re.compile(r'[A-Za-z0-9_-]{1,64}')
LEGACY_DEVICE = 'legacy'            # reserved for the server-side legacy candidate slot
RECONCILE_KEYS = {'device', 'instance', 'ordinal', 'base_gen', 'base', 'final'}
EXHAUSTED = ('REVISION_EXHAUSTED', 'CANDIDATE_ID_EXHAUSTED', 'CANDIDATE_REVISION_EXHAUSTED')


class Invalid(Exception):
    """A request that must be refused as a whole. Carries the offending field, never its value."""


# ── parsing: the only way request data enters the model ──────────────────────
def number(x, field):
    if type(x) not in (int, float) or (type(x) is float and not math.isfinite(x)):
        raise Invalid(field)
    return int(x) if type(x) is float and x.is_integer() else x


def integer(x, field, lo=0):
    n = number(x, field)
    if type(n) is not int or not lo <= n <= INT_MAX:
        raise Invalid(field)
    return n


def identifier(x, field):
    if type(x) is not str or ID.fullmatch(x) is None:
        raise Invalid(field)
    return x


def device_id(x):
    if identifier(x, 'device') == LEGACY_DEVICE:
        raise Invalid('device')
    return x


def exact(obj, keys, field):
    if type(obj) is not dict or set(obj) != set(keys):
        raise Invalid(field)
    return obj


def parse_position(stream, p):
    f = 'position.' + stream
    if stream == 'reading':
        exact(p, {'phraseIndex', 'phraseSet'}, f)
        return dict(phraseIndex=integer(p['phraseIndex'], f), phraseSet=identifier(p['phraseSet'], f))
    exact(p, {'phraseIndex', 'phraseSet', 'seconds', 'bundle'}, f)
    sec = number(p['seconds'], f)
    if sec < 0:
        raise Invalid(f)
    idx, ps = p['phraseIndex'], p['phraseSet']
    if (idx is None) != (ps is None):
        raise Invalid(f)
    if idx is not None:
        idx, ps = integer(idx, f), identifier(ps, f)
    return dict(phraseIndex=idx, phraseSet=ps, seconds=sec, bundle=identifier(p['bundle'], f))


def canonical(obj):
    return json.dumps(obj, sort_keys=True, separators=(',', ':'), ensure_ascii=False, allow_nan=False)


def digest(obj):
    """Over PARSED values, so equal numbers have equal digests however they were written."""
    return hashlib.sha256(canonical(obj).encode()).hexdigest()


def phrase_set_id(phrases):
    """phrase-set-identity/1: SHA-256 of the compact JSON of [[index, type, text], …]. Absent type is 'text'. Timing,
    `exception` and any other field are excluded, so it needs no audio. Text is hashed as stored (no normalization)."""
    body = []
    for pos, p in enumerate(phrases):
        idx, kind, text = p.get('index'), p.get('type', 'text'), p.get('text')
        if type(idx) is not int or idx != pos or type(kind) is not str or type(text) is not str:
            raise ValueError('phrases have no canonical identity')
        body.append([idx, kind, text])
    if not body:
        raise ValueError('phrases have no canonical identity')
    return hashlib.sha256(json.dumps(body, separators=(',', ':'), ensure_ascii=False).encode()).hexdigest()


class Session:
    """The authenticated caller, as established by the server. `None` user = no valid credentials."""

    def __init__(self, user, books=()):
        self.user, self.books = user, frozenset(books)


class Record:
    """One (user, book). `phrase_sets` {id: phrase count}; `current` id or None; `bundles` {id: dict(duration,
    phrase_set, retired=False)}."""

    def __init__(self, user, book, phrase_sets, current, bundles, legacy_index=0):
        self.user, self.book = user, book
        self.phrase_sets, self.current, self.bundles = dict(phrase_sets), current, copy.deepcopy(bundles)
        self.gen = 0; self.owner = None
        self.seq = {s: 0 for s in STREAMS}; self.rev = {s: 0 for s in STREAMS}
        self.last_op = {s: None for s in STREAMS}; self.spent = {s: False for s in STREAMS}
        self.pos = {'reading': dict(phraseIndex=legacy_index, phraseSet=None), 'audio': None}
        self.legacy_only = True
        self.cands = {}; self.next_candidate_id = 1
        self.rows = {}                        # (device, (base_gen, ordinal)) -> dict(digest, result, created)
        self.log = []                         # (device, stream, 'kept'|'applied'|'adopted', position), for qualification

    # ── stage 1 ──
    def authorize(self, session):
        if not isinstance(session, Session) or session.user is None:
            return 'UNAUTHENTICATED'
        return None if session.user == self.user and self.book in session.books else 'FORBIDDEN'

    # ── state-dependent validation; part of stage 3, for every stream ──
    def check_state(self, stream, p):
        f = 'position.' + stream
        ps, idx = p['phraseSet'], p['phraseIndex']
        if ps in self.phrase_sets and idx >= self.phrase_sets[ps]:
            raise Invalid(f)
        if stream == 'audio':
            b = self.bundles.get(p['bundle'])
            if b is None or p['seconds'] > b['duration']:
                raise Invalid(f)
            if ps in self.phrase_sets and ps != b['phrase_set']:
                raise Invalid(f)                     # a real set, but not the one this bundle was built for

    def phrase_identity(self, p):
        if p['phraseSet'] is None:
            return 'missing'
        if p['phraseSet'] not in self.phrase_sets:
            return 'unverified'
        return 'qualified' if p['phraseSet'] == self.current else 'known_other'

    def blocker(self, stream, p):
        """Why a valid position cannot be authoritative now; None if it can. It is then kept as a candidate."""
        if stream == 'reading' and self.current is None:
            return 'NO_PHRASE_SET'
        if stream == 'audio' and self.bundles[p['bundle']].get('retired'):
            return 'BUNDLE_RETIRED'
        ident = self.phrase_identity(p)
        audio_only = stream == 'audio' and ident == 'missing'
        return None if ident == 'qualified' or audio_only else 'PHRASE_SET_MISMATCH'

    # ── candidates ──
    def offer(self, device, stream, key, source, p):
        c = self.cands.get((device, stream))
        body = dict(position=dict(p), identity=self.phrase_identity(p), key=key, source=source)
        if c is None:
            if self.next_candidate_id >= INT_MAX:
                return 'CANDIDATE_ID_EXHAUSTED'
            self.cands[(device, stream)] = dict(body, id=self.next_candidate_id, rev=1)
            self.next_candidate_id += 1
            out = 'CANDIDATE_CREATED'
        elif key is not None and c['key'] is not None and key <= c['key']:
            return 'CANDIDATE_NOT_REPLACED_OLDER'
        elif c['rev'] >= INT_MAX:
            return 'CANDIDATE_REVISION_EXHAUSTED'
        else:
            c.update(body, rev=c['rev'] + 1); out = 'CANDIDATE_REPLACED'
        self.log.append((device, stream, 'kept', dict(p)))
        return out

    def apply(self, device, stream, p, how='applied'):
        self.pos[stream] = dict(p); self.rev[stream] += 1
        self.log.append((device, stream, how, dict(p)))

    # ── operations ──
    def claim(self, session, device, instance, observed_gen):
        why = self.authorize(session)
        if why:
            return why
        try:
            device_id(device); identifier(instance, 'instance'); observed = integer(observed_gen, 'gen')
        except Invalid:
            return 'INVALID'
        if observed > self.gen:
            return 'REJECTED'
        if observed < self.gen:
            return 'CONTENDED'
        if self.legacy_only and self.current is None:
            return 'NO_PHRASE_SET'                   # stays a legacy record: ordinary reading keeps working
        if self.gen >= INT_MAX:
            return 'GENERATION_EXHAUSTED'
        self.gen += 1; self.owner = (device, instance); self.legacy_only = False
        self.seq = {s: 0 for s in STREAMS}; self.last_op = {s: None for s in STREAMS}; self.spent = {s: False for s in STREAMS}
        return 'CLAIMED'

    def write(self, session, device, instance, gen, kind, positions, seqs, op_id):
        why = self.authorize(session)
        if why:
            return why
        try:
            if type(kind) is not str or kind not in NEED:
                raise Invalid('kind')
            need = NEED[kind]
            device_id(device); identifier(instance, 'instance'); identifier(op_id, 'op'); gen = integer(gen, 'gen')
            exact(positions, need, 'positions'); exact(seqs, need, 'seqs')
            seqs = {s: integer(seqs[s], 'seq', 1) for s in need}
            positions = {s: parse_position(s, positions[s]) for s in need}
            if kind == 'hybrid' and any(positions['reading'][k] != positions['audio'][k] for k in ('phraseIndex', 'phraseSet')):
                raise Invalid('positions')
            for s in need:
                self.check_state(s, positions[s])
        except Invalid:
            return 'INVALID'
        if gen > self.gen:
            return 'REJECTED'
        if gen < self.gen or self.owner != (device, instance):
            return 'SESSION_SUPERSEDED:' + ','.join(self.offer(device, s, (gen, 0, seqs[s]), 'superseded_session', positions[s]) for s in need)
        out = {}
        for s in need:
            dg = digest(dict(kind=kind, position=positions[s], seq=seqs[s])); last = self.last_op[s]
            if last and last[0] == op_id:
                out[s] = 'DUPLICATE' if last[1] == dg else 'REJECTED_PAYLOAD_MISMATCH'
            elif self.spent[s]:
                out[s] = 'CLAIM_REQUIRED'
            elif seqs[s] <= self.seq[s]:
                out[s] = 'STALE_SEQUENCE'
            elif self.blocker(s, positions[s]):
                out[s] = self.blocker(s, positions[s]) + ':' + self.offer(device, s, (gen, 0, seqs[s]), 'incompatible', positions[s])
            elif self.rev[s] >= INT_MAX:
                out[s] = 'REVISION_EXHAUSTED'
            else:
                self.apply(device, s, positions[s]); self.seq[s] = seqs[s]; self.spent[s] = seqs[s] == INT_MAX
                self.last_op[s] = (op_id, dg); out[s] = 'APPLIED'
                c = self.cands.get((device, s))
                if c and c['key'] is not None and (gen, 0, seqs[s]) > c['key'] and c['identity'] not in ('unverified', 'known_other'):
                    del self.cands[(device, s)]       # the same device has legitimately moved on
        vals = set(out.values())
        return vals.pop() if len(vals) == 1 else 'PARTIAL:' + ','.join(f'{k}={v}' for k, v in sorted(out.items()))

    # ── offline reconciliation ──
    def watermark(self, device, stream):
        return max((k for (d, k), row in self.rows.items() if d == device and settled(row['result'].get(stream))), default=None)

    def parse_reconcile(self, body):
        """Stages 2 and 3. Nothing is looked up by a submitted identity until that identity has been parsed."""
        exact(body, RECONCILE_KEYS, 'fields')
        req = dict(device=device_id(body['device']), instance=identifier(body['instance'], 'instance'),
                   base_gen=integer(body['base_gen'], 'base_gen'), ordinal=integer(body['ordinal'], 'ordinal', 1))
        final, base = body['final'], body['base']
        if type(final) is not dict or not final or not set(final) <= set(STREAMS):
            raise Invalid('final')
        exact(base, set(final), 'base')
        req['base'] = {s: integer(base[s], 'base') for s in sorted(final)}
        req['final'] = {s: parse_position(s, final[s]) for s in sorted(final)}
        if req['base_gen'] > self.gen:
            raise Invalid('base_gen')
        for s, p in req['final'].items():
            if req['base'][s] > self.rev[s]:
                raise Invalid('base')
            self.check_state(s, p)
        return req

    def reconcile(self, session, body, now):
        """Returns (status, per-stream results, watermarks of this device). `now` is server time."""
        why = self.authorize(session)                                                    # 1
        if why:
            return why, {}, {}
        try:
            req = self.parse_reconcile(body)                                             # 2, 3
        except Invalid as e:
            return 'INVALID', {'field': str(e)}, {}
        dg = digest(req)                                                                 # 4
        device, key = req['device'], (req['base_gen'], req['ordinal'])
        row = self.rows.get((device, key))                                               # 5
        if row and row['digest'] != dg:
            return 'REJECTED_PAYLOAD_MISMATCH', {}, self.marks(device)
        result = dict(row['result']) if row else {}
        todo = [s for s in req['final'] if not settled(result.get(s))]
        for s in todo:                                                                   # 6
            mark = self.watermark(device, s)
            result[s] = 'NOT_NEWER' if mark is not None and key <= mark else self.settle(req, s)
        if row and result == row['result']:
            return 'DUPLICATE', result, self.marks(device)
        if any(settled(result[s]) for s in todo):                                        # 7: state and row commit together
            self.rows[(device, key)] = dict(digest=dg, result=result, created=row['created'] if row else now)
        elif all(result[s] == 'NOT_NEWER' for s in result):
            return 'NOT_NEWER', result, self.marks(device)
        return 'DONE', result, self.marks(device)

    def settle(self, req, s):
        p, key = req['final'][s], (req['base_gen'], req['ordinal'], 0)
        why = self.blocker(s, p)
        if why:
            return why + ':' + self.offer(req['device'], s, key, 'incompatible', p)
        if req['base_gen'] == self.gen and self.owner == (req['device'], req['instance']) and req['base'][s] == self.rev[s]:
            if self.rev[s] >= INT_MAX:
                return 'REVISION_EXHAUSTED'
            self.apply(req['device'], s, p); return 'APPLIED'
        return 'CONFLICT:' + self.offer(req['device'], s, key, 'offline_conflict', p)

    def marks(self, device):
        return {s: self.watermark(device, s) for s in STREAMS}

    def purge_select(self, now, retention_s=RETENTION_S):
        """Rows that may go: old, and not holding any watermark. Candidates are never considered."""
        held = {(d, self.watermark(d, s)) for d, _ in self.rows for s in STREAMS}
        return [k for k, row in self.rows.items() if now - row['created'] > retention_s and k not in held]

    def purge_delete(self, keys):
        for k in keys:
            self.rows.pop(k, None)
        return len(keys)

    def purge(self, now, retention_s=RETENTION_S):
        return self.purge_delete(self.purge_select(now, retention_s))

    # ── legacy clients ──
    def legacy_write(self, session, phrase_index):
        why = self.authorize(session)
        if why:
            return why
        try:
            idx = integer(phrase_index, 'phraseIndex')
        except Invalid:
            return 'INVALID'
        p = dict(phraseIndex=idx, phraseSet=None)           # unknown identity: never bound to the current set
        if self.legacy_only:
            if self.rev['reading'] >= INT_MAX:
                return 'REVISION_EXHAUSTED'
            self.apply(LEGACY_DEVICE, 'reading', p); return 'APPLIED'
        return 'CANDIDATE:' + self.offer(LEGACY_DEVICE, 'reading', None, 'legacy_after_protocol2', p)

    def resolve(self, session, device, stream, choice, candidate_id, candidate_rev, observed_revs):
        why = self.authorize(session)
        if why:
            return why
        try:
            identifier(device, 'device')
            if type(choice) is not str or choice not in ('adopt', 'dismiss') or type(stream) is not str or stream not in STREAMS:
                raise Invalid('choice')
            cid, crev = integer(candidate_id, 'id', 1), integer(candidate_rev, 'rev', 1)
            exact(observed_revs, STREAMS, 'revs'); seen = {s: integer(observed_revs[s], 'revs') for s in STREAMS}
        except Invalid:
            return 'INVALID'
        c = self.cands.get((device, stream))
        if c is None or c['id'] != cid:
            return 'CANDIDATE_GONE'
        if c['rev'] != crev:
            return 'STALE_CANDIDATE'
        if seen != self.rev:
            return 'STALE_VIEW'
        if choice == 'adopt':
            # An identity recorded as unverified stays so: a digest that later becomes known proves nothing about the past.
            if c['identity'] == 'unverified' or c['source'] == 'legacy_after_protocol2' or self.blocker(stream, c['position']):
                return 'INCOMPATIBLE_REQUIRES_MAPPING'
            if self.rev[stream] >= INT_MAX:
                return 'REVISION_EXHAUSTED'
            self.apply(device, stream, c['position'], 'adopted')
        del self.cands[(device, stream)]
        return 'RESOLVED'

    def invariants(self):
        ids = [c['id'] for c in self.cands.values()]
        assert len(ids) == len(set(ids)) and all(1 <= i < self.next_candidate_id for i in ids)
        assert 1 <= self.next_candidate_id <= INT_MAX and 0 <= self.gen <= INT_MAX
        assert all(0 <= v <= INT_MAX for s in STREAMS for v in (self.seq[s], self.rev[s]))
        assert (self.owner is None) == (self.gen == 0) and self.legacy_only == (self.gen == 0)
        for (device, _), c in self.cands.items():
            assert 1 <= c['rev'] <= INT_MAX
            assert (device == LEGACY_DEVICE) == (c['source'] == 'legacy_after_protocol2') == (c['key'] is None)
        return True


def settled(outcome):
    """The stream's position is durably accounted for. NOT_NEWER is an answer, not a settlement of this key."""
    return outcome is not None and outcome != 'NOT_NEWER' and not outcome.endswith(EXHAUSTED)


# ── client queue ─────────────────────────────────────────────────────────────
class Device:
    """The client side of reconcile-contract/4. `disk` is the only thing that survives a crash, and the only thing a
    backup contains. The device id and the issued keys live together in it, so neither can be restored alone."""

    def __init__(self, new_id, disk=None):
        self.new_id = new_id
        self.disk = disk if disk is not None else dict(id=new_id(), issued={s: None for s in STREAMS}, last=(0, 0), queue=[], quarantine=[])

    def backup(self):
        return copy.deepcopy(self.disk)

    def record(self, instance, gen, base, final):
        """Close an offline session. Key, issued marks and queue entry are ONE durable write, before any sending."""
        last = self.disk['last']
        key = (gen, last[1] + 1 if gen == last[0] else 1) if gen >= last[0] else (last[0], last[1] + 1)
        body = dict(device=self.disk['id'], instance=instance, base_gen=key[0], ordinal=key[1], base={s: base[s] for s in final}, final=copy.deepcopy(final))
        self.disk['last'] = key
        for s in final:
            self.disk['issued'][s] = key
        self.disk['queue'].append(body)

    def fork(self, instance):
        """Another installation has been using this identity. Take a new one and resubmit everything still unsettled:
        the new id is nobody's owner, so nothing can be applied silently; positions come back as candidates."""
        queue, gen = self.disk['queue'], self.disk['last'][0]
        self.disk.update(id=self.new_id(), issued={s: None for s in STREAMS}, last=(0, 0), queue=[])
        for body in queue:
            self.record(instance, body['base_gen'], body['base'], body['final'])

    def rebase(self, instance, gen, revs):
        """The server's history is older than ours. Resubmit under a new identity, observing what it has now."""
        for body in self.disk['queue']:
            body['base_gen'] = min(body['base_gen'], gen); body['base'] = {s: min(b, revs[s]) for s, b in body['base'].items()}
        self.fork(instance)

    def answer(self, body, status, result, marks):
        """Handle one response. Returns 'forked' if the identity changed."""
        if body not in self.disk['queue']:
            return None                                       # late answer to something already handled
        if status == 'REJECTED_PAYLOAD_MISMATCH' or any(
                m is not None and (self.disk['issued'][s] is None or m > self.disk['issued'][s]) for s, m in marks.items()):
            self.fork(body['instance']); return 'forked'
        if status == 'INVALID' and result.get('field') in ('base', 'base_gen'):
            return 'refresh'                                  # the server is behind (restored from a backup): see rebase()
        if status == 'INVALID':
            self.disk['queue'].remove(body); self.disk['quarantine'].append(body); return None      # reported, never dropped
        if status in ('DONE', 'DUPLICATE', 'NOT_NEWER') and all(settled(o) or o == 'NOT_NEWER' for o in result.values()):
            self.disk['queue'].remove(body)
        return None
