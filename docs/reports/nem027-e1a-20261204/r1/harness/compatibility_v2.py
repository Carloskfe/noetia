#!/usr/bin/env python3
"""NEM-027 E-1A-R1 — compatibility reference model v2 (PA-E1A-05). Successor of ../../harness/compatibility.py
(unchanged; its K2 'drain' plan is SUPERSEDED: elapsed cache/URL TTL is NOT proof that active references are gone).

Threat model: long-lived legacy sessions, grounded in current main code:
  - the web reader sets phrases ONCE per page load (page.tsx:166-190, effect on [bookId, router]) and keeps them in
    memory for the life of the tab;
  - on a media error (e.g. a range request with an expired presigned URL after reconnection or a seek outside the
    buffer) it re-fetches GET /books/:id (new audio URL from whatever the server serves NOW) but does NOT reload the
    phrases (page.tsx:217-233)  -> new audio + old in-memory map;
  - buffered media keeps playing after URL expiry; tabs stay open for days; mobile background sessions; mobile
    downloaded maps live indefinitely (no audio offline today); no service worker on web (none registered).
Strategies (legacy-serving policies for one book):
  'ttl_drain'   C/D/E-1A plan: map absent, then audio switch after 25 h, then new map after +12 h   -> UNSAFE (shown)
  'atomic'      K0 / K1 only: switch audio+map at once                                            -> safe (compatible
                by construction: K0 same timeline+phrases, K1 same asset)
  'withhold'    legacy requests (no protocol-2 header) always receive the legacy-compatible immutable bundle (old asset +
                old map) for an incompatible (K2) change; protocol-2 clients get bundle-addressed new pairs -> safe; the
                old asset must be retained while legacy serving references it
  'enforce'     legacy requests for the K2 book are refused (explicit protocol-version enforcement)   -> safe but
                removes legacy playback (PO policy)
Retirement of an asset referenced by legacy serving is reference-safe only after legacy serving stops referencing it
AND legacy access is enforced away (protocol enforcement); a TTL alone never suffices.
"""
import random


def compatible(m, a):
    if m is None or a is None:
        return True
    if m['asset'] == a['asset']:
        return True
    return m['timeline'] == a['timeline'] and m['phrase_set'] == a['phrase_set']


class Server:
    def __init__(self, old, new, strategy, t_switch):
        self.old, self.new, self.strategy, self.t = old, new, strategy, t_switch

    def legacy(self, now):
        """(audio_bundle, map_bundle|None, refused) served to a LEGACY client at `now`."""
        o, n, t = self.old, self.new, self.t
        if now < t:
            return o, o, False
        if self.strategy == 'atomic':
            return n, n, False
        if self.strategy == 'withhold':
            return o, o, False
        if self.strategy == 'enforce':
            return None, None, True
        if self.strategy == 'ttl_drain':
            if now < t + 25 * 3600:
                return o, None, False
            if now < t + 37 * 3600:
                return n, None, False
            return n, n, False
        raise ValueError(self.strategy)


class LongLivedLegacyTab:
    """One page load: phrases fixed in memory; audio URL replaced only on media error (book re-fetch)."""

    def __init__(self, server, t_open, rng, session_len):
        a, m, refused = server.legacy(t_open)
        self.server, self.rng = server, rng
        self.map, self.audio, self.url_at, self.refused = m, a, t_open, refused
        self.t_end = t_open + session_len

    def tick(self, now):
        """Playback activity; a seek outside the buffer after URL expiry (12 h) -> error -> book re-fetch."""
        if self.refused or now > self.t_end:
            return None
        if now - self.url_at > 12 * 3600 and self.rng.random() < 0.5:
            a, _m, refused = self.server.legacy(now)      # page.tsx:217-233: setBook(new) only; phrases unchanged
            if refused:
                self.refused = True; return None
            self.audio, self.url_at = a, now
        return compatible(self.map, self.audio)


def simulate(old, new, strategy, tabs=300, seed=1, horizon=10 * 24 * 3600):
    rng = random.Random(seed); srv = Server(old, new, strategy, t_switch=24 * 3600)
    pop = [LongLivedLegacyTab(srv, rng.uniform(0, horizon * 0.8), rng, rng.choice([3600, 6 * 3600, 2 * 24 * 3600, 7 * 24 * 3600]))
           for _ in range(tabs)]
    inco = 0; checks = 0; refused = 0
    for t in range(0, horizon, 1800):
        for tab in pop:
            if tab.url_at > t:
                continue
            r = tab.tick(t)
            if r is None:
                refused += tab.refused
                continue
            checks += 1; inco += (r is False)
    return dict(strategy=strategy, checks=checks, incoherent=inco, refused_sessions=sum(t.refused for t in pop))


def retirement_ok(asset, legacy_serving_refs, served_to_legacy_before, legacy_replacement_class, protocol_enforced_for_book,
                  new_client_refs, stored_position_refs, rollback_open):
    """No TTL argument is accepted. Retirement requires the absence of every enforceable reference:
      - not referenced by current legacy serving, protocol-2 bundles or stored positions; rollback window closed;
      - if the asset was ever served to legacy clients, a long-lived session may still use it; losing it triggers the
        legacy error path (book re-fetch with the in-memory map kept), which is coherent only if the legacy replacement
        is K0/K1 relative to that asset; otherwise legacy access to the book must be enforced away first."""
    if asset in legacy_serving_refs:
        return False, 'referenced_by_legacy_serving'
    if asset in new_client_refs:
        return False, 'referenced_by_protocol2_bundle'
    if asset in stored_position_refs:
        return False, 'referenced_by_stored_position'
    if rollback_open:
        return False, 'rollback_window'
    if served_to_legacy_before and legacy_replacement_class not in ('K0', 'K1') and not protocol_enforced_for_book:
        return False, 'long_lived_legacy_sessions_not_enforceable'
    return True, 'retirable'
