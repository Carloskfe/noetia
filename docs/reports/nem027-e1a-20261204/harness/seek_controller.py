#!/usr/bin/env python3
"""NEM-027 E-1A — reference model of the corrected seek controller (PA-CD-29 … PA-CD-33) and a fake media element.

STRUCTURAL model only: the fake element imitates HTMLMediaElement event semantics; it never measures decoded content.
Effective decoded-content position is a LABORATORY quantity (C/D-4/C/D-5 instrumentation) and is deliberately absent
from the controller's runtime state.

FakeMedia (HTML semantics that matter here):
  - events carry NO application request identity; only (type, currentSrc at dispatch);
  - assigning currentTime starts a seek: seeking = True, the official position = the new value immediately, a
    'seeking' event is queued; completion after `latency` sets the landed position, seeking = False and queues
    'seeked'. A new seek before completion ABORTS the previous one (no 'seeked' for it);
  - faults (injectable): 'stale_seeked' (an aborted seek still emits a late 'seeked'), 'dup' (duplicate events),
    'drop_seeked' (a completion never reported), 'stall' (no progress, 'waiting'), 'error' (media error);
  - set_src(): 'emptied' + 'loadstart' (+ 'loadedmetadata' later); queued events of the old source keep their old
    currentSrc token;
  - an optional engine landing function (e.g. a constant offset) models engines that land elsewhere.

Controller correlation (PA-CD-29). A 'seeked' event confirms the LATEST command only if ALL hold:
  (1) instance identity and source generation match (listener bound to (instance, source_gen); event currentSrc ==
      the source token of that generation);
  (2) a command is pending and was issued in this source generation;
  (3) a 'seeking' event was observed AFTER the command was issued while the element's official position equalled the
      command (start of our seek);
  (4) at handling time element.seeking is False (no newer seek in flight);
  (5) |element.currentTime - command| <= EPS (observed landing matches the latest command).
Anything else is dropped (counted). Within EPS two commands are indistinguishable BY DESIGN: confirming either one
yields a position equal, within EPS, to the latest command, so an older request can never overwrite the latest
legitimate position. A listener closure capturing a sequence number is NOT used as proof.

Mappings (PA-CD-30): CommandMap.to_engine(canonical, context) and ObservationMap.to_canonical(engine, context) are
separate objects, separately qualified, keyed by context in {post-seek, continuous, startup, rate-change, reload};
they are NOT assumed to be inverses. Default: identity, qualified=False (no compensation without qualification).

Degraded policy (PA-CD-32): temporary states SEEK_PENDING / SEEK_UNCONFIRMED keep the last confirmed position, freeze
the highlight and suppress persistence; persistent SYNC_UNAVAILABLE (no compatible map) = audio-only: no phrase
highlight is fabricated, the last legitimate AUDIO position (seconds) is preserved.
Recovery (PA-CD-33): see recover().
"""
import itertools

EPS = 0.10                 # landing tolerance (s): engine frame snapping; NOT an accuracy claim
CONFIRM_TIMEOUT = 3.0      # s; extended while buffering
BUFFER_TIMEOUT = 10.0
MAX_REISSUE = 1
MAX_EVENTS_PER_REQUEST = 50


class Ev:
    __slots__ = ('t', 'type', 'src')

    def __init__(self, t, type_, src):
        self.t, self.type, self.src = t, type_, src


class FakeMedia:
    def __init__(self, duration=600.0, latency=0.05, landing=None, faults=(), stale_delay=0.02):
        self.duration, self.latency, self.faults, self.stale_delay = duration, latency, set(faults), stale_delay
        self.landing = landing or (lambda t: t)
        self.now = 0.0; self.queue = []; self.src = None; self.seeking = False; self.currentTime = 0.0
        self.paused = True; self.playbackRate = 1.0; self.stalled = False; self._pending = None; self._srcn = 0; self._seek_t = 0.0

    def _emit(self, type_, delay=0.0, src=None):
        e = Ev(self.now + delay, type_, self.src if src is None else src)
        self.queue.append(e)
        if 'dup' in self.faults and type_ in ('seeked', 'seeking', 'timeupdate'):
            self.queue.append(Ev(e.t + 0.001, type_, e.src))

    def set_src(self, url):
        self._srcn += 1; self.src = f'{url}#{self._srcn}'
        self._pending = None; self.seeking = False; self.currentTime = 0.0; self.paused = True
        self._emit('emptied'); self._emit('loadstart'); self._emit('loadedmetadata', 0.02)

    def set_current_time(self, t):
        t = max(0.0, min(t, self.duration))
        if self._pending is not None and 'stale_seeked' in self.faults:   # aborted seek still reports, late (fault)
            self.queue.append(Ev(self.now + self.stale_delay, 'seeked', self.src))
        self.seeking = True; self.currentTime = t; self._pending = t; self._seek_t = self.now
        self._emit('seeking')

    def play(self):
        self.paused = False; self._emit('play')

    def pause(self):
        self.paused = True; self._emit('pause')

    def fail(self):
        self._emit('error')

    def advance(self, dt, controller):
        """Advance time in 10 ms steps, completing seeks, playing, and delivering events in order."""
        end = self.now + dt
        while self.now < end - 1e-9:
            self.now = round(self.now + 0.01, 6)
            if self._pending is not None and not self.stalled and self.now >= self._seek_t + self.latency - 1e-9:
                landed = min(self.duration, self.landing(self._pending)); self._pending = None
                self.currentTime = landed; self.seeking = False
                if 'drop_seeked' not in self.faults:
                    self._emit('seeked')
            if not self.paused and not self.seeking and not self.stalled:
                self.currentTime = min(self.duration, self.currentTime + 0.01 * self.playbackRate)
                if abs((self.now * 100) % 25) < 1e-6:
                    self._emit('timeupdate')
                if self.currentTime >= self.duration:
                    self.paused = True; self._emit('ended')
            due = sorted([e for e in self.queue if e.t <= self.now + 1e-9], key=lambda e: e.t)
            self.queue = [e for e in self.queue if e.t > self.now + 1e-9]
            for e in due:
                controller.on_event(e)
            controller.tick(self.now)


class Mapping:
    """Context-keyed, separately qualified mapping. fn(x, context) -> y. Default identity, qualified=False."""

    def __init__(self, fn=None, qualified=False, name='identity'):
        self.fn, self.qualified, self.name = fn or (lambda x, c: x), qualified, name

    def __call__(self, x, context):
        return self.fn(x, context)


class SeekController:
    _ids = itertools.count(1)

    def __init__(self, media, command_map=None, observation_map=None):
        self.m = media; self.instance = next(self._ids)
        self.cmap = command_map or Mapping(); self.omap = observation_map or Mapping()
        self.source_gen = 0; self.source_token = None; self.bundle = None
        self.req_gen = 0; self.pending = None
        self.state = 'IDLE'; self.confirmed = None; self.estimate = None; self.mode = 'PAUSED'
        self.buffering = False; self.sync_available = True
        self.dropped = {}; self.persisted = []; self.log = []; self.recoveries = 0
        self._last_legit = None

    # ── lifecycle ──
    def load(self, url, bundle, resume_canonical=None):
        self.source_gen += 1; self.bundle = bundle
        if self.pending:
            self._drop('superseded_by_source_change'); self.pending = None
        self.m.set_src(url); self.source_token = self.m.src
        self.sync_available = bundle.get('map_compatible', True)
        if resume_canonical is not None:
            self.request(resume_canonical, 'resume')

    # ── commands ──
    def request(self, canonical, reason='phrase'):
        canonical = max(0.0, min(canonical, self.m.duration))
        self.req_gen += 1
        cmd = self.cmap(canonical, 'post-seek')
        self.pending = dict(req=self.req_gen, src_gen=self.source_gen, canonical=canonical, cmd=cmd, issued=self.m.now,
                            seeking_seen=False, reissues=0, events=0, reason=reason)
        self.state = 'SEEK_PENDING'
        self.m.set_current_time(cmd)
        return self.req_gen

    def set_rate(self, r):
        assert r in (0.75, 1.0, 1.25, 1.5, 2.0)
        self.m.playbackRate = r                        # canonical targets are never rescaled (rate invariance)

    def play(self):
        self.m.play(); self.mode = 'PLAYING'

    def pause(self):
        self.m.pause(); self.mode = 'PAUSED'
        if self.state == 'CONFIRMED' and self.estimate is not None:
            self._persist(self.estimate, 'paused')

    # ── events ──
    def _drop(self, why):
        self.dropped[why] = self.dropped.get(why, 0) + 1

    def on_event(self, e):
        if e.src != self.source_token:
            return self._drop('stale_source')
        if e.type == 'seeking':
            p = self.pending
            if p and abs(self.m.currentTime - p['cmd']) <= 1e-9 and e.t >= p['issued'] - 1e-9:
                p['seeking_seen'] = True
            return
        if e.type == 'seeked':
            p = self.pending
            if not p:
                return self._drop('seeked_without_pending')
            p['events'] += 1
            if p['events'] > MAX_EVENTS_PER_REQUEST:
                return self._drop('event_bound')
            if p['src_gen'] != self.source_gen:
                return self._drop('wrong_source_generation')
            if not p['seeking_seen']:
                return self._drop('seeked_before_our_seeking')
            if self.m.seeking:
                return self._drop('newer_seek_in_flight')
            obs = self.m.currentTime
            if abs(obs - p['cmd']) > EPS:
                return self._drop('landing_mismatch')
            conf = self.omap(obs, 'post-seek')
            self.confirmed = dict(canonical=conf, req=p['req'], src_gen=self.source_gen, at=self.m.now)
            self.estimate = conf; self._last_legit = ('confirmed', conf)
            self.pending = None; self.state = 'CONFIRMED'
            self.log.append(('confirmed', p['req'], round(conf, 3)))
            self._persist(conf, 'confirmed')
            return
        if e.type == 'timeupdate':
            if self.pending:
                return self._drop('timeupdate_during_pending')
            if self.state == 'CONFIRMED' and self.mode == 'PLAYING':
                self.estimate = self.omap(self.m.currentTime, 'continuous'); self._last_legit = ('continuous', self.estimate)
                self._persist(self.estimate, 'continuous')
            return
        if e.type == 'waiting':
            self.buffering = True; return
        if e.type == 'playing':
            self.buffering = False; return
        if e.type == 'error':
            return self.recover('error')

    def tick(self, now):
        p = self.pending
        if not p:
            return
        limit = BUFFER_TIMEOUT if (self.buffering or self.m.stalled) else CONFIRM_TIMEOUT
        if now - p['issued'] < limit:
            return
        if p['reissues'] < MAX_REISSUE:
            p['reissues'] += 1; p['issued'] = now; p['seeking_seen'] = False
            self.m.set_current_time(p['cmd']); self.log.append(('reissue', p['req']))
        else:
            self.state = 'SEEK_UNCONFIRMED'; self.log.append(('unconfirmed', p['req'])); self.pending = None

    # ── UI-facing reads ──
    def highlight_position(self):
        """Canonical position the UI may highlight: the last confirmed/continuous estimate; never a pending target."""
        if not self.sync_available:
            return None                                    # audio-only: no fabricated phrase sync
        return self.estimate                               # last confirmed/continuous estimate; frozen while pending

    def _persist(self, canonical, why):
        if self.pending or self.state != 'CONFIRMED':
            return
        rec = dict(bundle=self.bundle.get('id'), phrase_set=self.bundle.get('phrase_set'), seconds=round(canonical, 3), why=why,
                   sync=self.sync_available)
        if not self.persisted or self.persisted[-1]['seconds'] != rec['seconds']:
            self.persisted.append(rec)

    # ── recovery (PA-CD-33) ──
    def recover(self, cause, new_url=None, new_bundle=None, translate=None):
        """Recover from the latest LEGITIMATE position for the state at interruption:
           - active seek (pending, nothing confirmed for it): the pending canonical target (it is the latest user
             intent; the user cannot have advanced past an unconfirmed seek);
           - continuous playback: the last continuous estimate (never the earlier seek target);
           - paused: the confirmed/paused estimate;
           - bundle change: translate(canonical) via the compatibility contract; None -> incompatible: no seek.
        The recovery seek is a NEW request (new generation); stale events of the old source are dropped."""
        self.recoveries += 1
        if self.recoveries > 3:
            self.state = 'PLAYBACK_FAILED'; return None
        if self.pending:
            target, basis = self.pending['canonical'], 'pending_seek'
        elif self.mode == 'PLAYING' and self.estimate is not None:
            target, basis = self.estimate, 'continuous'
        elif self.estimate is not None:
            target, basis = self.estimate, 'paused'
        else:
            target, basis = 0.0, 'start'
        was_playing = self.mode == 'PLAYING'
        bundle = new_bundle or self.bundle
        if new_bundle is not None and translate is not None:
            target = translate(target)
            basis += '+translated'
        self.log.append(('recover', cause, basis, None if target is None else round(target, 3)))
        self.load(new_url or self.m.src.split('#')[0], bundle)
        if target is None:
            self.state = 'RESUME_INCOMPATIBLE'; return None
        self.request(target, 'recovery')
        if was_playing:
            self.play()
        return target


def resume_reference(saved, current, mapping=None, legacy_policy='resolve-as-today'):
    """PA-CD-31. saved = {phraseIndex, phraseSetId|None}; current = {phraseSetId, phrases}; mapping = qualified
    {old_index: new_index|None} from a reconciliation record, or None.
    Returns (status, target_phrase_index_or_None). Never guesses across phrase sets; the saved reference is returned
    untouched for preservation."""
    import navigation as nav
    sid, cid = saved.get('phraseSetId'), current['phraseSetId']
    if sid is None:
        if legacy_policy != 'resolve-as-today':
            return 'LEGACY_UNVERIFIED_RECONCILE', None
        status = 'LEGACY_UNVERIFIED'
    elif sid == cid:
        status = 'COMPATIBLE'
    elif mapping is not None:
        new = mapping.get(saved['phraseIndex'])
        if new is None:
            return 'INCOMPATIBLE_NO_COUNTERPART', None
        t, rule = nav.select(current['phrases'], new)
        return ('MAPPED' if t is not None else 'MAPPED_' + rule), t
    else:
        return 'INCOMPATIBLE_RECONCILIATION_REQUIRED', None
    i = saved['phraseIndex']
    if not (isinstance(i, int) and 0 <= i < len(current['phrases'])):
        return 'OUT_OF_RANGE', None
    t, rule = nav.select(current['phrases'], i)
    return (status if rule in ('self', 'D-1') else status + '_' + rule), t
