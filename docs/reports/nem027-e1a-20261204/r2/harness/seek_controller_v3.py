#!/usr/bin/env python3
"""NEM-027 E-1A-R2: seek controller reference model v3. Successor of ../../r1/harness/seek_controller_v2.py, which
stays unchanged as a historical file.

STRUCTURAL fake-engine model. It establishes LOGICAL guarantees only. Real browser decoder, network and memory
release, and MediaSession behaviour, remain subject to real-engine qualification (spec §6.4).

Inherited from v2 (unchanged rules):
  - element-identity provenance;
  - seeking/seeked attribution plus a settle window;
  - ambiguous nearby targets;
  - pending timeout -> one re-issue -> SEEK_UNCONFIRMED;
  - recovery bound.

New in v3:

PA-E1A-10  every command/observation mapping goes through qualification.QualificationRegistry, whose approved set
           is EMPTY by default. Unqualified command -> identity; unqualified observation -> labelled estimate.

PA-E1A-11  restoration across bundles goes through bundle_relation.resolve_restore (relation bound to the exact
           directed descriptor pair, implementation, params, mapping and scope). Otherwise
           RECONCILIATION_REQUIRED, with the saved reference preserved.

PA-E1A-12  continuous playback from a fresh source WITHOUT a synthetic seek. Five layers kept separate:
             (1) source_ready     'loadedmetadata' of the CURRENT element;
             (2) engine_position  last raw currentTime observed from the current element (never persisted directly);
             (3) seek             none | pending | confirmed | unconfirmed | cancelled. Only seeking/seeked plus the
                                  settle window of a controller-issued request can confirm. Continuous observations
                                  never confirm a pending seek;
             (4) accuracy         'unqualified…' | 'qualified:<identity>';
             (5) persist eligibility  needs a VERIFIED origin, no pending seek, no buffering, the source ready, and
                                  either a confirmed seek or observed natural progress. The origin is
                                  'natural_start' (fresh source at engine position 0) or 'confirmed_seek'; an
                                  unexplained jump or an external seek makes the origin unverified.
           Highlight follows navigation_v3.highlight_index (UX-7: none before the first narrated phrase). It is
           frozen while a seek is pending or playback is buffering (UX-1). No highlight and no phrase association
           when sync is unavailable. Audio-only records then carry phraseIndex = phraseSet = None; nothing is
           fabricated.
           PD-5: in audio-only listening mode, records name ONLY the audio stream; reading progress never moves.

PA-E1A-13  single authoritative player. Replacement (load / recover / destroy) runs in this order:
             (a) remove the controller's listener from the old element;
             (b) pause() it, which rejects a pending play() promise with AbortError;
             (c) dispose() it: removeAttribute('src') + load(), the HTML-recommended release;
             (d) advance the ownership epoch.
           Every asynchronous callback (play-promise settlement, deferred resume) captures the epoch and is ignored
           unless the epoch is still current. The controller never calls a method on a non-current element.

P-E        set_mode during a pending seek keeps the (single, latest) intent only if it is compatible with the new
           mode; otherwise it is cancelled. Compatible = same epoch and bundle, target within the source duration,
           and, for a phrase intent entering hybrid mode, sync available and the phrase still present. Spec §5.3
           and question Q-R2-1.
"""
import itertools, math

import bundle_relation as br
import navigation_v3 as nav
from qualification import QualificationRegistry

EPS, SETTLE, CONFIRM_TIMEOUT, BUFFER_TIMEOUT, MAX_REISSUE, MAX_RECOVERY = 0.10, 0.15, 3.0, 10.0, 1, 3
RATES = (0.75, 1.0, 1.25, 1.5, 2.0)
PERSIST_EVERY_S = 5.0          # continuous persistence cadence in media seconds (plus phrase changes, pause, end)
JUMP_TOL = 0.30                # tolerance for timeupdate granularity in the plausibility check
RESUME_DELAY = 0.05
MODES = ('hybrid', 'audio-only')


# ───────────────────────── fake engine ─────────────────────────
class Ev:
    __slots__ = ('t', 'type', 'target')

    def __init__(self, t, type_, target):
        self.t, self.type, self.target = t, type_, target


class Clock:
    def __init__(self):
        self.now = 0.0; self.queue = []; self.tasks = []

    def push(self, delay, type_, target):
        self.queue.append(Ev(round(self.now + delay, 6), type_, target))

    def later(self, delay, fn):
        self.tasks.append((round(self.now + delay, 6), next(_seq), fn))


_seq = itertools.count()


class PlayPromise:
    def __init__(self, clock):
        self.c = clock; self.state = 'pending'; self._ok = []; self._err = []; self.reason = None

    def then(self, ok, err):
        if self.state == 'fulfilled':
            self.c.later(0.0, ok)
        elif self.state == 'rejected':
            self.c.later(0.0, lambda: err(self.reason))
        else:
            self._ok.append(ok); self._err.append(err)
        return self

    def resolve(self):
        if self.state == 'pending':
            self.state = 'fulfilled'
            for f in self._ok:
                self.c.later(0.0, f)

    def reject(self, why):
        if self.state == 'pending':
            self.state = 'rejected'; self.reason = why
            for f in self._err:
                self.c.later(0.0, lambda f=f: f(why))


class FakeMediaV3:
    _n = itertools.count(1)

    def __init__(self, clock, url, duration=600.0, latency=0.05, faults=(), meta_delay=0.02, play_delay=0.05, landing=None):
        self.c, self.id = clock, next(self._n)
        self.src = url; self.duration, self.latency, self.faults = duration, latency, set(faults)
        self.play_delay = play_delay; self.landing = landing or (lambda t: t)
        self.seeking = False; self.currentTime = 0.0; self.paused = True; self.playbackRate = 1.0
        self.stalled = False; self._waiting = False; self._pending = None; self._seek_t = 0.0
        self.listeners = set(); self.pending_play = None
        self.disposed = False; self.released = False; self.post_dispose_calls = 0; self._tu = 0.0
        clock.push(0.0, 'loadstart', self)
        if 'init_error' in self.faults:
            clock.push(meta_delay, 'error', self)
        else:
            clock.push(meta_delay, 'loadedmetadata', self); clock.push(meta_delay, 'timeupdate', self)   # initial obs (0)

    @property
    def currentSrc(self):
        return self.src or ''

    def audible(self):
        return not self.paused and not self.disposed and self.src is not None

    def _emit(self, type_, delay=0.0):
        self.c.push(delay, type_, self)
        if 'dup' in self.faults and type_ in ('seeked', 'seeking', 'timeupdate'):
            self.c.push(delay + 0.001, type_, self)

    def _guard(self):
        if self.disposed or self.src is None:
            self.post_dispose_calls += 1
            return True
        return False

    # listener registry (addEventListener / removeEventListener)
    def add_listener(self, h):
        self.listeners.add(h)

    def remove_listener(self, h):
        self.listeners.discard(h)

    def play(self):
        p = PlayPromise(self.c)
        if self._guard():
            p.reject('NotSupportedError'); return p
        if self.paused:
            self.paused = False; self._emit('play')
        if self.pending_play is not None:
            self.pending_play.reject('AbortError')
        self.pending_play = p
        self.c.later(self.play_delay, lambda: self._settle_play(p))
        return p

    def _settle_play(self, p):
        if p is not self.pending_play:
            return
        self.pending_play = None
        if self.paused or self.disposed:
            p.reject('AbortError'); return
        if not self.stalled:
            self._emit('playing')
        p.resolve()

    def pause(self):
        if self._guard():
            return
        was_paused = self.paused; self.paused = True
        if self.pending_play is not None:
            pp, self.pending_play = self.pending_play, None; pp.reject('AbortError')
        if not was_paused:
            self._emit('pause')

    def dispose(self):
        """removeAttribute('src') + load(): stops playback, aborts fetching, releases the resource (logically)."""
        if self.pending_play is not None:
            pp, self.pending_play = self.pending_play, None; pp.reject('AbortError')
        self.paused = True; self.src = None; self.seeking = False; self._pending = None
        self.disposed = True; self.released = True
        self._emit('emptied')

    def set_current_time(self, t):
        if self._guard():
            return
        t = max(0.0, min(t, self.duration))
        if self._pending is not None and 'stale_seeked' in self.faults:
            self.c.push(0.02, 'seeked', self)
        self.seeking = True; self.currentTime = t; self._pending = t; self._seek_t = self.c.now
        self._emit('seeking')

    def set_rate(self, r):
        if self._guard():
            return
        self.playbackRate = r; self._emit('ratechange')

    def fail(self):
        self._emit('error')

    def step(self, dt):
        if self.disposed:
            return
        if self._pending is not None and not self.stalled and self.c.now >= self._seek_t + self.latency - 1e-9:
            self.currentTime = min(self.duration, self.landing(self._pending)); self._pending = None; self.seeking = False
            if 'drop_seeked' not in self.faults:
                self._emit('seeked')
        if self.paused:
            return
        if self.stalled:
            if not self._waiting:
                self._waiting = True; self._emit('waiting')
            return
        if self._waiting:
            self._waiting = False; self._emit('playing')
        if not self.seeking:
            self.currentTime = min(self.duration, self.currentTime + dt * self.playbackRate)
            self._tu += dt
            if self._tu >= 0.25 - 1e-9:
                self._tu = 0.0; self._emit('timeupdate')
            if self.currentTime >= self.duration:
                self.paused = True; self._emit('timeupdate'); self._emit('ended')


def run(clock, controller, dt):
    end = clock.now + dt
    while clock.now < end - 1e-9:
        clock.now = round(clock.now + 0.01, 6)
        for el in list(controller.elements):
            el.step(0.01)
        due = sorted([e for e in clock.queue if e.t <= clock.now + 1e-9], key=lambda e: e.t)
        clock.queue = [e for e in clock.queue if e.t > clock.now + 1e-9]
        for e in due:
            for h in list(e.target.listeners):          # only registered listeners receive events
                h(e)
        tasks = sorted([t for t in clock.tasks if t[0] <= clock.now + 1e-9])
        clock.tasks = [t for t in clock.tasks if t[0] > clock.now + 1e-9]
        for _, _, fn in tasks:
            fn()
        controller.tick(clock.now)


def audible_elements(controller):
    return [e for e in controller.elements if e.audible()]


# ───────────────────────── controller ─────────────────────────
class SeekControllerV3:
    def __init__(self, clock, env, qualification=None, relations=None, faults=(), fault_plan=None, latency=0.05, mode='hybrid'):
        self.c, self.env = clock, env
        self.q = qualification or QualificationRegistry()        # empty approved set: nothing qualified
        self.rel = relations or br.RelationRegistry()
        self.faults, self.fault_plan, self.latency = faults, list(fault_plan or []), latency
        if mode not in MODES:
            raise ValueError('mode')
        self.mode = mode
        self.el = None; self.elements = []; self.epoch = 0; self.bundle = None
        self.state = 'IDLE'; self.destroyed = False
        self.source_ready = False; self.engine_position = None
        self.pending = None; self.confirmed = None; self.seek = 'none'
        self.estimate = None; self.accuracy = 'unqualified'
        self.origin = None; self.origin_pos = None; self.progressed = False; self.last_obs = None
        self.engine_playing = False; self.buffering = False; self.buffering_since = None
        self.hl_index = None; self.hl_frozen = False
        self.want_play = False; self.rate = 1.0
        self.req_gen = 0; self.recovery_attempts = 0; self.restore = None; self.historical_reference = None
        self.dropped = {}; self.persisted = []; self.log = []; self._last_persist_pos = None

    # ── ownership ──
    def _owned(self, epoch):
        return not self.destroyed and epoch == self.epoch

    def _handler(self, e):
        self.on_event(e)

    def _release(self, el):
        """PA-E1A-13 order: listener off -> pause (rejects pending play) -> dispose (src removed + load) -> epoch++."""
        if el is None:
            return
        el.remove_listener(self._handler)
        if not el.disposed:
            el.pause()
            el.dispose()
        self.epoch += 1

    def _reset_position_state(self):
        self.source_ready = False; self.engine_position = None
        self.pending = None; self.confirmed = None; self.seek = 'none'
        self.estimate = None; self.accuracy = 'unqualified'
        self.origin = None; self.origin_pos = None; self.progressed = False; self.last_obs = None
        self.engine_playing = False; self.buffering = False; self.buffering_since = None
        self.hl_index = None; self.hl_frozen = False; self._last_persist_pos = None

    # ── lifecycle ──
    def load(self, url, bundle, restore=None, duration=600.0, keep_play_intent=False):
        """bundle = {descriptor, phrases, sync_available}. restore = saved reference or None (fresh source)."""
        if self.destroyed:
            self.log.append(('refused', 'destroyed')); return None
        if self.estimate is not None and self.origin is not None and restore is None and self.bundle is not None:
            self.historical_reference = dict(descriptor=self.bundle['descriptor'], stream='audio', seconds=self.estimate)
        self._release(self.el)
        self._reset_position_state()
        if not keep_play_intent:
            self.want_play = False
        self.bundle = bundle; self.restore = restore
        faults = self.fault_plan.pop(0) if self.fault_plan else self.faults
        self.el = FakeMediaV3(self.c, url, duration=duration, latency=self.latency, faults=faults)
        self.el.add_listener(self._handler)
        self.elements.append(self.el)
        if self.rate != 1.0:
            self.el.set_rate(self.rate)
        self.state = 'LOADING'
        return self.el

    def destroy(self):
        self._release(self.el)
        self._reset_position_state()
        self.destroyed = True; self.want_play = False; self.state = 'DESTROYED'; self.el = None

    def sync_available(self):
        return bool(self.bundle and self.bundle.get('sync_available', False) and nav.order(self.bundle.get('phrases') or []))

    # ── commands ──
    def request(self, canonical, reason='time', phrase=None):
        if self.destroyed or self.state in ('IDLE', 'LOADING', 'RECONCILIATION_REQUIRED', 'PLAYBACK_FAILED'):
            self.log.append(('request_refused', self.state)); return None
        if type(canonical) not in (int, float) or not math.isfinite(canonical):
            self.log.append(('request_refused', 'non_finite')); return None
        canonical = max(0.0, min(float(canonical), self.el.duration))
        cmd, acc = self.q.apply('command', canonical, self.env, 'post-seek', self.rate, self.el.duration, self.bundle['descriptor']['bundle_id'])
        ambiguous = bool(self.pending and abs(self.pending['cmd'] - cmd) <= 2 * EPS)
        self.req_gen += 1
        self.pending = dict(req=self.req_gen, epoch=self.epoch, el=self.el, canonical=canonical, cmd=cmd, cmd_acc=acc,
                            issued=self.c.now, seeking_seen=False, reissues=0, settle_from=None, settle_at=None,
                            provenance='ambiguous' if ambiguous else 'attributed', reason=reason, phrase=phrase)
        self.seek = 'pending'; self.hl_frozen = True
        self.el.set_current_time(cmd)
        return self.req_gen

    def set_rate(self, r):
        if r not in RATES:
            raise ValueError('unsupported rate')
        self.rate = r
        if self.el is not None and not self.destroyed:
            self.el.set_rate(r)
        if self.last_obs is not None:
            self.last_obs = (self.c.now, self.el.currentTime)    # re-baseline plausibility at the new rate

    def play(self):
        if self.destroyed or self.state in ('PLAYBACK_FAILED', 'RECONCILIATION_REQUIRED'):
            return None
        self.want_play = True
        if self.state in ('IDLE', 'LOADING'):
            return None                                          # deferred until the source is ready
        return self._play_element(self.el, self.epoch)

    def _play_element(self, el, ep):
        el.play().then(lambda: self._on_play_resolved(ep), lambda why: self._on_play_rejected(ep, why))
        return True

    def pause(self):
        self.want_play = False
        if self.el is not None and not self.destroyed and self.state not in ('IDLE', 'LOADING'):
            self.el.pause()

    def _on_play_resolved(self, ep):
        if not self._owned(ep):
            return self._drop('stale_play_resolution')          # never touches the old element
        self.log.append(('play_resolved', ep))

    def _on_play_rejected(self, ep, why):
        if not self._owned(ep):
            return self._drop('stale_play_rejection')
        self.log.append(('play_rejected', why))

    def _schedule_resume(self):
        ep, el = self.epoch, self.el                 # a deferred callback captures the element it was created for
        self.c.later(RESUME_DELAY, lambda: self._resume_if_owned(ep, el))

    def _resume_if_owned(self, ep, el):
        if not self._owned(ep):
            return self._drop('stale_resume')        # the captured element is no longer authoritative: do nothing
        if not self.want_play:
            return self._drop('resume_not_wanted')
        self._play_element(el, ep)

    # ── P-E ──
    def set_mode(self, new_mode):
        if new_mode not in MODES:
            raise ValueError('mode')
        old, self.mode = self.mode, new_mode
        p = self.pending
        if p is None or old == new_mode:
            return 'no_pending'
        if self._intent_compatible(p, new_mode):
            self.log.append(('P-E', 'retained', p['req'])); return 'retained'
        self.pending = None; self.seek = 'cancelled'
        self.origin = None                                       # the engine may already have moved: unverified (Q-R2-2)
        self.hl_frozen = False; self.hl_index = None
        self.log.append(('P-E', 'cancelled', p['req'])); return 'cancelled'

    def _intent_compatible(self, p, new_mode):
        if p['epoch'] != self.epoch or p['el'] is not self.el:
            return False
        if not (0 <= p['canonical'] <= self.el.duration):
            return False
        if p['reason'] == 'phrase' and new_mode == 'hybrid':
            ph = self.bundle.get('phrases') or []
            return self.sync_available() and type(p['phrase']) is int and 0 <= p['phrase'] < len(ph) and nav.narrated(ph[p['phrase']])
        return True

    # ── events ──
    def _drop(self, why):
        self.dropped[why] = self.dropped.get(why, 0) + 1

    def on_event(self, e):
        if self.destroyed:
            return self._drop('destroyed')
        if e.target is not self.el:
            return self._drop('foreign_or_replaced_element')
        el = self.el
        if e.type == 'error':
            return self.recover()
        if e.type == 'loadedmetadata' and self.state == 'LOADING':
            self.source_ready = True; self.engine_position = el.currentTime
            return self._on_ready()
        if not self.source_ready:
            return self._drop('before_ready')
        p = self.pending
        if e.type == 'seeking':
            if p and abs(el.currentTime - p['cmd']) <= 1e-9 and e.t >= p['issued'] - 1e-9:
                p['seeking_seen'] = True
            elif not p:
                self.origin = None; self.hl_index = None; self._drop('external_seek')      # not ours: unverified
            if p and p['settle_from'] is not None:
                p['settle_from'] = None; self._drop('settle_interrupted')
            return
        if e.type == 'seeked':
            if not p:
                return self._drop('seeked_without_pending')
            if not p['seeking_seen']:
                return self._drop('seeked_before_our_seeking')
            if el.seeking:
                return self._drop('newer_seek_in_flight')
            if abs(el.currentTime - p['cmd']) > EPS:
                return self._drop('landing_mismatch')
            if p['settle_from'] is None:
                p['settle_from'] = self.c.now; p['settle_at'] = el.currentTime
            return
        if e.type == 'timeupdate':
            self.engine_position = el.currentTime
            if p:
                return self._drop('timeupdate_during_pending')  # never confirms, never moves the estimate
            return self._observe_continuous()
        if e.type == 'playing':
            self.engine_playing = True; self.buffering = False; self.buffering_since = None
            if self.state not in ('ENDED',):
                self.state = 'PLAYING'
            self.last_obs = (self.c.now, el.currentTime)
            return
        if e.type == 'waiting':
            self.buffering = True; self.buffering_since = self.c.now; return
        if e.type == 'pause':
            self.engine_playing = False
            if self.state == 'PLAYING':
                self.state = 'PAUSED'
            self._observe_continuous(final=True); self._persist('paused', force=True)
            return
        if e.type == 'ended':
            self.engine_playing = False; self.state = 'ENDED'; self.want_play = False
            self._observe_continuous(final=True); self._persist('ended', force=True)
            return
        # play, loadstart, emptied, ratechange: informational

    def _on_ready(self):
        r = self.restore
        if r is None:
            self.state = 'READY'; self.origin = 'natural_start'; self.origin_pos = self.el.currentTime; self.recovery_attempts = 0
            self.estimate = self.el.currentTime; self.last_obs = (self.c.now, self.el.currentTime)
            self._update_highlight()
            self.log.append(('ready', 'natural_start'))
            if self.want_play:
                self._schedule_resume()
            return
        res = br.resolve_restore(self.rel, r, self.bundle['descriptor'], self.bundle.get('phrases') or [])
        if res['outcome'] != 'RESTORE' or res['seconds'] is None:
            self.state = 'RECONCILIATION_REQUIRED'; self.historical_reference = r
            self.log.append(('reconciliation_required', res.get('reason', 'no_audio_position'))); return
        self.state = 'READY'; self.log.append(('restore', res['relation'], res['seconds']))
        self.request(res['seconds'], 'restore')

    def _observe_continuous(self, final=False):
        el = self.el
        if self.origin is None or self.buffering or self.pending:
            return
        now, ct = self.c.now, el.currentTime
        if self.last_obs is not None and self.engine_playing and not final:
            t0, c0 = self.last_obs
            d = ct - c0
            if d < -JUMP_TOL or d > (now - t0) * self.rate + JUMP_TOL:
                self.origin = None; self.hl_index = None; self._drop('unexplained_jump'); return
        est, acc = self.q.apply('observation', ct, self.env, 'continuous', self.rate, el.duration, self.bundle['descriptor']['bundle_id'])
        self.estimate, self.accuracy = est, acc
        if self.origin_pos is not None and ct > self.origin_pos + 1e-9:
            self.progressed = True
        self.last_obs = (now, ct)
        before = self.hl_index
        self._update_highlight()
        if self.engine_playing and (before != self.hl_index or self._persist_due()):
            self._persist('continuous')

    def tick(self, now):
        if self.destroyed:
            return
        if self.buffering and self.buffering_since is not None and now - self.buffering_since >= BUFFER_TIMEOUT and self.state == 'PLAYING':
            self.state = 'STALLED'; self.log.append(('stalled',))
        p = self.pending
        if not p:
            return
        if p['settle_from'] is not None and now - p['settle_from'] >= SETTLE - 1e-9:
            ct = self.el.currentTime
            ok = not self.el.seeking and (abs(ct - p['cmd']) <= EPS if self.el.paused
                                          else p['cmd'] - EPS <= ct <= p['cmd'] + (now - p['settle_from']) * self.rate + EPS)
            if not ok:
                p['settle_from'] = None; self._drop('settle_inconsistent'); return
            est, acc = self.q.apply('observation', p['settle_at'], self.env, 'post-seek', self.rate, self.el.duration, self.bundle['descriptor']['bundle_id'])
            self.confirmed = dict(canonical=est, req=p['req'], provenance=p['provenance'], reason=p['reason'])
            self.estimate, self.accuracy = est, acc
            self.origin = 'confirmed_seek'; self.origin_pos = ct; self.progressed = False; self.last_obs = (now, ct)
            self.pending = None; self.seek = 'confirmed'; self.hl_frozen = False; self.recovery_attempts = 0
            if self.state in ('READY', 'SEEK_UNCONFIRMED', 'ENDED', 'STALLED'):
                self.state = 'PAUSED' if self.el.paused else 'PLAYING'
            self._update_highlight()
            self.log.append(('confirmed', p['req'], round(est, 3), p['provenance']))
            self._persist('confirmed', force=True)
            if p['reason'] == 'restore' and self.want_play:
                self._schedule_resume()
            return
        limit = BUFFER_TIMEOUT if (self.buffering or self.el.stalled) else CONFIRM_TIMEOUT
        if now - p['issued'] >= limit:
            if p['reissues'] < MAX_REISSUE:
                p['reissues'] += 1; p['issued'] = now; p['seeking_seen'] = False; p['settle_from'] = None
                self.el.set_current_time(p['cmd']); self.log.append(('reissue', p['req']))
            else:
                self.pending = None; self.seek = 'unconfirmed'; self.state = 'SEEK_UNCONFIRMED'
                self.origin = None; self.hl_frozen = True              # keep last legitimate highlight (UX-1)
                self.log.append(('unconfirmed', p['req']))

    # ── reads ──
    def _update_highlight(self):
        if self.hl_frozen:
            return
        if not self.sync_available() or self.origin is None or self.estimate is None:
            self.hl_index = None; return
        self.hl_index = nav.highlight_index(self.bundle['phrases'], self.estimate)

    def highlight_phrase(self):
        if self.state in ('IDLE', 'LOADING', 'RECONCILIATION_REQUIRED', 'PLAYBACK_FAILED', 'DESTROYED') or not self.sync_available():
            return None
        return self.hl_index

    def persist_eligible(self):
        return (not self.destroyed and self.source_ready and self.origin is not None and self.pending is None
                and not self.buffering and self.estimate is not None
                and (self.origin == 'confirmed_seek' or self.progressed)
                and self.state in ('PLAYING', 'PAUSED', 'ENDED', 'READY'))

    def _persist_due(self):
        return self._last_persist_pos is None or abs(self.estimate - self._last_persist_pos) >= PERSIST_EVERY_S

    def _persist(self, why, force=False):
        if not self.persist_eligible():
            return
        if not force and not self._persist_due() and why == 'continuous' and self.persisted and self.persisted[-1]['phraseIndex'] == self.hl_index:
            return
        phrase = self.hl_index if self.sync_available() else None
        pset = self.bundle['descriptor']['phrase_set'] if phrase is not None else None
        streams = ('audio',) if (self.mode == 'audio-only' or phrase is None) else ('reading', 'audio')
        rec = dict(streams=streams, seconds=round(self.estimate, 3), bundle=self.bundle['descriptor']['bundle_id'],
                   phraseIndex=phrase, phraseSet=pset, why=why, accuracy=self.accuracy, origin=self.origin, mode=self.mode)
        if self.persisted and {k: v for k, v in self.persisted[-1].items() if k != 'why'} == {k: v for k, v in rec.items() if k != 'why'}:
            return
        self.persisted.append(rec); self._last_persist_pos = self.estimate

    def status(self):
        return dict(source_ready=self.source_ready, engine_position=self.engine_position, seek=self.seek,
                    accuracy=self.accuracy, persist_eligible=self.persist_eligible(), highlight=self.highlight_phrase(),
                    state=self.state, origin=self.origin)

    # ── recovery ──
    def recover(self):
        self.recovery_attempts += 1
        if self.recovery_attempts > MAX_RECOVERY:
            self._release(self.el); self._reset_position_state()
            self.state = 'PLAYBACK_FAILED'; self.want_play = False; self.log.append(('playback_failed',)); return None
        if self.pending:
            target = self.pending['canonical']
        elif self.origin is not None and self.estimate is not None:
            target = self.estimate
        else:
            target = None
        was = self.want_play or self.engine_playing
        saved = None if target is None else dict(descriptor=self.bundle['descriptor'], stream='audio', seconds=target)
        self.log.append(('recover', self.recovery_attempts, target))
        attempts = self.recovery_attempts
        url = (self.el.currentSrc or self.bundle.get('url', 'recovered.mp3')) if self.el is not None else 'recovered.mp3'
        self.load(url, self.bundle, restore=saved, duration=self.el.duration if self.el else 600.0, keep_play_intent=True)
        self.recovery_attempts = attempts
        self.want_play = was
        return target
