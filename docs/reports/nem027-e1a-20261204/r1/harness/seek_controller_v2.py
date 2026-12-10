#!/usr/bin/env python3
"""NEM-027 E-1A-R1 — seek controller reference model v2 (PA-E1A-06 … PA-E1A-09). Successor of
../../harness/seek_controller.py (unchanged, historical). STRUCTURAL fake-engine model: it does not establish real
browser correctness; decoded-content accuracy stays laboratory qualification.

PA-E1A-06 realistic event semantics. FakeMediaV2 events carry only `target` (the element object) and `type`.
Reading `currentSrc` during dispatch returns the element's CURRENT source (so a stale event after an in-place src
change cannot be told apart by its URL). Faults: stale 'seeked' of an aborted seek, duplicates, events dispatched
after listener replacement (the old element keeps emitting), in-place src swap with queued events.
  Provenance rules (runtime-observable only):
    R1 lifecycle isolation: every source (and every reload of a source) uses a NEW element instance; events whose
       target is not the current element are dropped. Element identity is the only provenance the browser exposes.
    R2 an in-place src change on the same element (legacy path) makes queued events unattributable: the controller
       enters UNATTRIBUTABLE and confirms nothing until a fresh element is created.
    R3 confirmation = 'seeked' from the current element with seeking == False and |currentTime - t_cmd| <= EPS, THEN a
       settle window (SETTLE s) with no 'seeking' event and a consistent observation (paused: still within EPS; playing:
       advanced plausibly from t_cmd). A request issued within 2*EPS of a still-pending earlier request is marked
       provenance='ambiguous'; it can only reach CONFIRMED_BY_OBSERVATION (stable observation at the latest target),
       never 'attributed'. A captured closure, the current URL or a request generation are never treated as proof.
  Assumption (stated): engines keep `seeking == true` while a seek is in progress (HTML spec). If an engine violates
  it, R3's settle window still prevents confirming a position that later moves.
PA-E1A-07 bundle translation: restore across bundles only via an explicit relation:
    'same'                  identical bundle id                      -> same canonical seconds
    'qualified_same_timeline' compatibility record with reviewed evidence (K0) -> same canonical seconds
    'qualified_mapping'     reviewed phrase mapping old->new         -> start of the mapped phrase in the new map
    anything else (no relation, unknown, incompatible, invalid output) -> RECONCILIATION_REQUIRED: no seek; the saved
                            reference is preserved unchanged; the old phrase index is never reused.
PA-E1A-08 source lifecycle: load() invalidates pending seek, confirmed seek, estimate (kept only as
  `historical_reference`), highlight and persistence eligibility, event generation (new element), engine-model
  selection, buffering and recovery state. Restoration waits for the new element's 'loadedmetadata' (readiness) and
  an established relation.
PA-E1A-09 qualification enforcement at the invocation boundary: ModelRegistry returns a model only if its evidence
  hash is in the reviewed-evidence allowlist AND engine, version, header class, sample rate, context and playback rate
  all match; outputs must be finite, within [0, duration] and within the model's declared correction bound. Otherwise:
  identity command / estimate labelled 'unqualified'. Seek confirmation (engine-reported) is reported separately from
  accuracy ('unqualified' | 'qualified:<model id>').
"""
import itertools, math

EPS, SETTLE, CONFIRM_TIMEOUT, BUFFER_TIMEOUT, MAX_REISSUE, MAX_RECOVERY = 0.10, 0.15, 3.0, 10.0, 1, 3
RATES = (0.75, 1.0, 1.25, 1.5, 2.0)


class Ev:
    __slots__ = ('t', 'type', 'target')

    def __init__(self, t, type_, target):
        self.t, self.type, self.target = t, type_, target


class Clock:
    def __init__(self):
        self.now = 0.0; self.queue = []

    def push(self, delay, type_, target):
        self.queue.append(Ev(self.now + delay, type_, target))


class FakeMediaV2:
    _n = itertools.count(1)

    def __init__(self, clock, url, duration=600.0, latency=0.05, faults=(), stale_delay=0.02, meta_delay=0.02, landing=None):
        self.c, self.id = clock, next(self._n)
        self.src = url; self.duration, self.latency, self.faults, self.stale_delay = duration, latency, set(faults), stale_delay
        self.landing = landing or (lambda t: t)
        self.seeking = False; self.currentTime = 0.0; self.paused = True; self.playbackRate = 1.0; self.stalled = False
        self._pending = None; self._seek_t = 0.0; self.ready = False
        clock.push(0.0, 'loadstart', self); clock.push(meta_delay, 'loadedmetadata', self)

    @property
    def currentSrc(self):
        return self.src                                  # always the CURRENT source (realistic)

    def _emit(self, type_, delay=0.0):
        self.c.push(delay, type_, self)
        if 'dup' in self.faults and type_ in ('seeked', 'seeking', 'timeupdate'):
            self.c.push(delay + 0.001, type_, self)

    def swap_src_in_place(self, url):
        self.src = url; self._pending = None; self.seeking = False; self.currentTime = 0.0
        self._emit('emptied'); self._emit('loadstart'); self._emit('loadedmetadata', 0.02)

    def set_current_time(self, t):
        t = max(0.0, min(t, self.duration))
        if self._pending is not None and 'stale_seeked' in self.faults:
            self.c.push(self.stale_delay, 'seeked', self)
        self.seeking = True; self.currentTime = t; self._pending = t; self._seek_t = self.c.now
        self._emit('seeking')

    def play(self):
        self.paused = False; self._emit('play')

    def pause(self):
        self.paused = True; self._emit('pause')

    def fail(self):
        self._emit('error')

    def step(self, dt):
        if self._pending is not None and not self.stalled and self.c.now >= self._seek_t + self.latency - 1e-9:
            self.currentTime = min(self.duration, self.landing(self._pending)); self._pending = None; self.seeking = False
            if 'drop_seeked' not in self.faults:
                self._emit('seeked')
        if not self.paused and not self.seeking and not self.stalled:
            self.currentTime = min(self.duration, self.currentTime + dt * self.playbackRate)
            if abs((self.c.now * 100) % 25) < 1e-6:
                self._emit('timeupdate')
            if self.currentTime >= self.duration:
                self.paused = True; self._emit('ended')


def run(clock, elements, controller, dt):
    end = clock.now + dt
    while clock.now < end - 1e-9:
        clock.now = round(clock.now + 0.01, 6)
        for el in list(elements):
            el.step(0.01)
        due = sorted([e for e in clock.queue if e.t <= clock.now + 1e-9], key=lambda e: e.t)
        clock.queue = [e for e in clock.queue if e.t > clock.now + 1e-9]
        for e in due:
            controller.on_event(e)                       # every element's events reach the (single) handler
        controller.tick(clock.now)


class ModelRegistry:
    """Models are usable only with a reviewed evidence binding; a `qualified=True` flag alone means nothing."""

    def __init__(self, reviewed_evidence):
        self.reviewed = set(reviewed_evidence); self.models = []

    def add(self, model):
        self.models.append(model)

    def lookup(self, kind, env, context, rate):
        for m in self.models:
            if m.get('kind') != kind or m.get('evidence_sha256') not in self.reviewed:
                continue
            if (m['engine'], m['header_class'], m['sample_rate']) != (env['engine'], env['header_class'], env['sample_rate']):
                continue
            lo, hi = m['version_range']
            if not (lo <= env['version'] <= hi) or context not in m['contexts'] or rate not in m['rates']:
                continue
            return m
        return None

    def apply(self, kind, x, env, context, rate, duration):
        m = self.lookup(kind, env, context, rate)
        if m is None:
            return x, 'unqualified'
        y = m['fn'](x, context)
        if not (isinstance(y, (int, float)) and math.isfinite(y) and 0 <= y <= duration and abs(y - x) <= m['max_correction_s']):
            return x, 'unqualified(rejected_output)'
        return y, 'qualified:' + m['id']


class SeekControllerV2:
    def __init__(self, clock, registry, env, faults=(), latency=0.05):
        self.c, self.reg, self.env, self.faults, self.latency = clock, registry, env, faults, latency
        self.el = None; self.elements = []; self.bundle = None
        self.state = 'IDLE'; self.pending = None; self.confirmed = None; self.estimate = None; self.historical_reference = None
        self.highlight_ok = False; self.persist_ok = False; self.sync_available = True; self.buffering = False
        self.accuracy = 'unqualified'; self.mode = 'PAUSED'; self.rate = 1.0
        self.req_gen = 0; self.recovery_attempts = 0; self.dropped = {}; self.persisted = []; self.log = []
        self.restore = None

    # ── lifecycle (PA-E1A-08) ──
    def load(self, url, bundle, restore=None, duration=600.0):
        if self.pending or self.confirmed or self.estimate is not None:
            self.historical_reference = dict(bundle=(self.bundle or {}).get('id'),
                                             canonical=(self.confirmed or {}).get('canonical') if self.estimate is None else self.estimate,
                                             phrase=(self.restore or {}).get('phrase'))
        self.pending = None; self.confirmed = None; self.estimate = None
        self.highlight_ok = False; self.persist_ok = False; self.buffering = False; self.accuracy = 'unqualified'
        self.bundle = bundle; self.sync_available = bundle.get('map_compatible', True)
        self.el = FakeMediaV2(self.c, url, duration=duration, latency=self.latency, faults=self.faults)
        self.elements.append(self.el)
        self.el.playbackRate = self.rate
        self.state = 'LOADING'; self.restore = restore
        return self.el

    def _relation_target(self, r):
        """PA-E1A-07: r = {kind, canonical?, phrase?, mapping?, evidence?} relative to the new bundle."""
        if r is None:
            return 0.0, 'fresh'
        k = r.get('relation')
        nb = self.bundle
        if k == 'same' and r.get('from_bundle') == nb['id']:
            t = r.get('canonical')
        elif k == 'qualified_same_timeline' and r.get('evidence_sha256') in self.reg.reviewed and r.get('from_timeline') == nb.get('timeline'):
            t = r.get('canonical')
        elif k == 'qualified_mapping' and r.get('evidence_sha256') in self.reg.reviewed and r.get('mapping') is not None:
            new_phrase = r['mapping'].get(r.get('phrase'))
            t = None if new_phrase is None else nb['phrases'][new_phrase]['startTime'] if new_phrase < len(nb['phrases']) else None
        else:
            return None, 'reconciliation_required'
        if not (isinstance(t, (int, float)) and math.isfinite(t) and 0 <= t <= self.el.duration):
            return None, 'reconciliation_required(invalid_translation)'
        return t, k

    # ── commands ──
    def request(self, canonical, reason='phrase'):
        if self.state in ('LOADING', 'UNATTRIBUTABLE', 'RECONCILIATION_REQUIRED', 'PLAYBACK_FAILED'):
            self.log.append(('request_refused', self.state)); return None
        canonical = max(0.0, min(canonical, self.el.duration))
        cmd, acc = self.reg.apply('command', canonical, self.env, 'post-seek', self.rate, self.el.duration)
        ambiguous = bool(self.pending and abs(self.pending['cmd'] - cmd) <= 2 * EPS)
        self.req_gen += 1
        self.pending = dict(req=self.req_gen, el=self.el, canonical=canonical, cmd=cmd, cmd_acc=acc, issued=self.c.now, seeking_seen=False,
                            reissues=0, settle_from=None, settle_at=None, provenance='ambiguous' if ambiguous else 'attributed')
        self.state = 'SEEK_PENDING'; self.highlight_ok = self.confirmed is not None or self.estimate is not None
        self.el.set_current_time(cmd)
        return self.req_gen

    def set_rate(self, r):
        if r not in RATES:
            raise ValueError('unsupported rate')
        self.rate = r
        if self.el:
            self.el.playbackRate = r

    def play(self):
        self.el.play(); self.mode = 'PLAYING'

    def pause(self):
        self.el.pause(); self.mode = 'PAUSED'

    def swap_in_place(self, url):
        """Legacy path (R2): same element, new src -> queued events unattributable."""
        self.el.swap_src_in_place(url); self.pending = None; self.state = 'UNATTRIBUTABLE'; self.highlight_ok = False; self.persist_ok = False

    # ── events ──
    def _drop(self, why):
        self.dropped[why] = self.dropped.get(why, 0) + 1

    def on_event(self, e):
        if e.target is not self.el:
            return self._drop('foreign_or_replaced_element')
        if self.state == 'UNATTRIBUTABLE':
            return self._drop('unattributable')
        if e.type == 'loadedmetadata' and self.state == 'LOADING':
            t, how = self._relation_target(self.restore)
            if t is None:
                self.state = 'RECONCILIATION_REQUIRED'; self.log.append(('reconciliation_required', how)); return
            self.state = 'READY'; self.log.append(('restore', how, t))
            if how != 'fresh':
                self.request(t, 'restore')
            return
        p = self.pending
        if e.type == 'seeking':
            if p and p['el'] is self.el and abs(self.el.currentTime - p['cmd']) <= 1e-9 and e.t >= p['issued'] - 1e-9:
                p['seeking_seen'] = True
            if p and p['settle_from'] is not None:
                p['settle_from'] = None; self._drop('settle_interrupted')
            return
        if e.type == 'seeked':
            if not p:
                return self._drop('seeked_without_pending')
            if not p['seeking_seen']:
                return self._drop('seeked_before_our_seeking')
            if self.el.seeking:
                return self._drop('newer_seek_in_flight')
            if abs(self.el.currentTime - p['cmd']) > EPS:
                return self._drop('landing_mismatch')
            if p['settle_from'] is None:
                p['settle_from'] = self.c.now; p['settle_at'] = self.el.currentTime
            return
        if e.type == 'timeupdate':
            if p:
                return self._drop('timeupdate_during_pending')
            if self.state == 'CONFIRMED' and self.mode == 'PLAYING':
                est, acc = self.reg.apply('observation', self.el.currentTime, self.env, 'continuous', self.rate, self.el.duration)
                self.estimate = est; self.accuracy = acc; self._persist('continuous')
            return
        if e.type == 'waiting':
            self.buffering = True; return
        if e.type == 'playing':
            self.buffering = False; return
        if e.type == 'error':
            return self.recover()

    def tick(self, now):
        p = self.pending
        if not p:
            return
        if p['settle_from'] is not None and now - p['settle_from'] >= SETTLE - 1e-9:
            ct = self.el.currentTime
            ok = not self.el.seeking and (abs(ct - p['cmd']) <= EPS if self.el.paused else p['cmd'] - EPS <= ct <= p['cmd'] + (now - p['settle_from']) * self.rate + EPS)
            if not ok:
                p['settle_from'] = None; self._drop('settle_inconsistent'); return
            est, acc = self.reg.apply('observation', p['settle_at'], self.env, 'post-seek', self.rate, self.el.duration)
            self.confirmed = dict(canonical=est, req=p['req'], provenance=p['provenance'])
            self.estimate = est; self.accuracy = acc
            self.state = 'CONFIRMED' if p['provenance'] == 'attributed' else 'CONFIRMED_BY_OBSERVATION'
            self.highlight_ok = self.sync_available; self.persist_ok = True; self.pending = None; self.recovery_attempts = 0
            self.log.append(('confirmed', p['req'], round(est, 3), p['provenance']))
            if self.state == 'CONFIRMED_BY_OBSERVATION':
                self.state = 'CONFIRMED'               # usable position; provenance kept in the record above
            self._persist('confirmed')
            return
        limit = BUFFER_TIMEOUT if (self.buffering or self.el.stalled) else CONFIRM_TIMEOUT
        if now - p['issued'] >= limit:
            if p['reissues'] < MAX_REISSUE:
                p['reissues'] += 1; p['issued'] = now; p['seeking_seen'] = False; p['settle_from'] = None
                self.el.set_current_time(p['cmd']); self.log.append(('reissue', p['req']))
            else:
                self.state = 'SEEK_UNCONFIRMED'; self.pending = None; self.log.append(('unconfirmed', p['req']))

    # ── reads ──
    def highlight_position(self):
        if not self.sync_available or not self.highlight_ok:
            return None
        return self.estimate

    def _persist(self, why):
        if not self.persist_ok or self.pending or self.state != 'CONFIRMED':
            return
        rec = dict(bundle=self.bundle['id'], seconds=round(self.estimate, 3), why=why, sync=self.sync_available,
                   phrase_eligible=self.sync_available, accuracy=self.accuracy)
        if not self.persisted or self.persisted[-1]['seconds'] != rec['seconds']:
            self.persisted.append(rec)

    # ── recovery (PA-CD-33 within the v2 lifecycle) ──
    def recover(self):
        self.recovery_attempts += 1
        if self.recovery_attempts > MAX_RECOVERY:
            self.state = 'PLAYBACK_FAILED'; self.pending = None; self.highlight_ok = False; self.persist_ok = False; return None
        if self.pending:
            target, basis = self.pending['canonical'], 'pending_seek'
        elif self.estimate is not None:
            target, basis = self.estimate, ('continuous' if self.mode == 'PLAYING' else 'paused')
        else:
            target, basis = None, 'none'
        was_playing = self.mode == 'PLAYING'
        restore = None if target is None else dict(relation='same', from_bundle=self.bundle['id'], canonical=target)
        self.log.append(('recover', basis, target))
        self.load(self.el.currentSrc, self.bundle, restore=restore, duration=self.el.duration)
        if was_playing:
            self.mode = 'PLAYING'; self.el.paused = False
        return target
