#!/usr/bin/env python3
"""NEM-027 E-1A — audio/map compatibility contract reference model (resolves PA-B1-02).

Identities (content-derived; computable from what the server already stores):
  asset_version  = digest of the audio object (e.g. storage key + ETag, or payload SHA-256)
  map_version    = digest of the canonical sync-map JSON (phrases incl. timings)
  phrase_set     = digest of the phrases WITHOUT timing fields (identity of the canonical phrase list)
  timeline       = qualified timeline identity of the asset (from its qualification record; K0 keeps it)
  bundle_id      = digest(asset_version | map_version)
Compatibility of a map with an audio asset: the map was built for that asset version, OR for an asset with the same
qualified timeline and the same phrase set (K0). Classes between consecutive bundles: K0 timeline-preserving asset
change; K1 map re-timing on the same asset; K2 different timeline; K3 different phrase set.

Legacy clients (today's web/mobile builds) understand only GET /books/:id (presigned audio URL, 12 h) and
GET /books/:id/sync-map (cached: max-age 1 h + stale-while-revalidate 24 h). They cannot read new fields, so the
contract is enforced through what the server chooses to serve them:
  - 'map'    : the legacy endpoint returns a map;
  - 'absent' : the legacy endpoint returns 404 -> verified client behaviour on main: web/mobile fall back to text
               (no phrase highlight); audio element still loads from the book response (to be verified by an
               instrumented test in implementation: UNVERIFIED here).
Transition plans (legacy-serving changes):
  K0 / K1 : one atomic switch of (audio, map) -> any cached old map stays compatible with the new audio (K0: same
            timeline/phrases) or any old audio URL stays compatible with the new map (K1: same asset).
  K2      : BLOCKED in E-1A (activation not authorized). The contract-safe plan is specified and simulated only:
            A) map -> absent, audio stays old, for >= MAP_CACHE_MAX; B) audio -> new, map still absent, for
            >= AUDIO_URL_TTL; C) map -> new map.
  K3      : BLOCKED (phrase-set change; positions require reconciliation, PA-CD-31).
Retirement of an asset/map is reference-safe only when no serving state, no client cache window, no URL lifetime,
no stored position and no rollback window can still refer to it.
"""
import random

MAP_CACHE_MAX = 25 * 3600       # 1 h max-age + 24 h stale-while-revalidate
AUDIO_URL_TTL = 12 * 3600
ROLLBACK_WINDOW = 7 * 24 * 3600 # proposal


def compatible(map_bundle, audio_bundle):
    if map_bundle is None or audio_bundle is None:
        return True                                      # no map -> no phrase sync -> nothing incoherent
    if map_bundle['asset'] == audio_bundle['asset']:
        return True
    return map_bundle['timeline'] == audio_bundle['timeline'] and map_bundle['phrase_set'] == audio_bundle['phrase_set']


def klass(old, new):
    if old['phrase_set'] != new['phrase_set']:
        return 'K3'
    if old['asset'] == new['asset']:
        return 'K1'
    return 'K0' if old['timeline'] == new['timeline'] else 'K2'


def plan(old, new, allow_k2=False):
    k = klass(old, new)
    if k in ('K0', 'K1'):
        return k, [dict(at=0, audio=new, map_mode='map', map=new)]
    if k == 'K3':
        return k, None
    if not allow_k2:
        return k, None                                   # K2 activation blocked in E-1A
    return k, [dict(at=0, audio=old, map_mode='absent', map=None),
               dict(at=MAP_CACHE_MAX, audio=new, map_mode='absent', map=None),
               dict(at=MAP_CACHE_MAX + AUDIO_URL_TTL, audio=new, map_mode='map', map=new)]


class LegacyServer:
    def __init__(self, bundle):
        self.history = [dict(at=-10 ** 9, audio=bundle, map_mode='map', map=bundle)]

    def apply(self, phases, t0):
        for p in phases:
            self.history.append(dict(p, at=t0 + p['at']))

    def state(self, t):
        return [h for h in self.history if h['at'] <= t][-1]


class LegacyClient:
    """Today's client: independent fetches; map cached up to MAP_CACHE_MAX (served from cache, refreshed in the
    background after max-age); presigned audio URL valid AUDIO_URL_TTL; a session may reuse an audio URL until expiry."""

    def __init__(self, rng):
        self.rng = rng; self.map_cache = None; self.audio = None

    def open(self, server, t):
        s = server.state(t)
        if self.audio is None or t - self.audio['fetched'] > self.rng.uniform(0, AUDIO_URL_TTL):
            self.audio = dict(bundle=s['audio'], fetched=t)
        if self.map_cache is None or t - self.map_cache['fetched'] > MAP_CACHE_MAX:
            self.map_cache = dict(bundle=s['map'] if s['map_mode'] == 'map' else None, fetched=t)
            used_map = self.map_cache['bundle']
        else:
            used_map = self.map_cache['bundle']               # stale-while-revalidate: use cached, refresh behind
            if t - self.map_cache['fetched'] > 3600:
                self.map_cache = dict(bundle=s['map'] if s['map_mode'] == 'map' else None, fetched=t)
        return used_map, self.audio['bundle']


def simulate(old, new, phases, clients=200, horizon=4 * 24 * 3600, seed=1):
    rng = random.Random(seed)
    srv = LegacyServer(old); t0 = 2 * 3600
    if phases:
        srv.apply(phases, t0)
    pop = [LegacyClient(rng) for _ in range(clients)]
    incoherent = 0; opens = 0; examples = []
    times = sorted(rng.uniform(0, horizon) for _ in range(clients * 40))
    for t in times:
        c = rng.choice(pop); m, a = c.open(srv, t); opens += 1
        if not compatible(m, a):
            incoherent += 1
            if len(examples) < 3:
                examples.append(dict(t=round(t), map=m['id'], audio=a['id']))
    return dict(opens=opens, incoherent=incoherent, examples=examples)


def retirement_ok(asset_or_map_id, now, serving_history, new_client_current, stored_positions, rollback_until):
    """Reference-safe retirement: no current or recent serving (cache + URL windows), not the new-client current
    bundle, no stored position referencing it, rollback window over."""
    last_served = max((h['until'] for h in serving_history if asset_or_map_id in (h['audio'], h['map'])), default=None)
    if new_client_current and asset_or_map_id in (new_client_current['asset'], new_client_current['id']):
        return False, 'current_for_new_clients'
    if last_served is None or now < last_served + max(MAP_CACHE_MAX, AUDIO_URL_TTL):
        return False, 'within_client_cache_or_url_window'
    if any(p.get('bundle') == asset_or_map_id for p in stored_positions):
        return False, 'referenced_by_stored_position'
    if now < rollback_until:
        return False, 'rollback_window'
    return True, 'retirable'
