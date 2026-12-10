# E-1A: audio/map compatibility contract (resolves PA-B1-02)

**Status:** specification + reference model (`../harness/compatibility.py`) + tests (`Compatibility.*`).

- **K2 activation remains BLOCKED.** K3 is out of scope.
- The full contract (bundle history, retention, rollback) needs persistence. **That implementation path is STOPPED** (`../migration-proposal.md`).
- A no-schema subset (content-derived identities) is listed in `../implementation-inventory.md`.

## 1. Identities

| Identity | Definition | Available today without schema? |
|---|---|---|
| asset version | digest of the audio object (storage key + ETag, or payload SHA-256) | yes (computed from storage metadata) |
| map version | digest of the canonical sync-map JSON (phrases with timings) | yes (computed from the stored map) |
| phrase-set identity | digest of the phrases without timing fields (C/D-5 `phrase_set_digest` definition) | yes (computed) |
| qualified timeline identity | from the asset's qualification record (K0 keeps it) | **no**: needs a stored qualification record |
| bundle id | digest(asset version \| map version) | yes (computed) |

**Map compatibility with an asset.** A map is compatible if it was built for that asset version, **or** if its asset has the same qualified timeline and the same phrase set (K0).

**Classes:**

| Class | Meaning | E-1A status |
|---|---|---|
| K0 | timeline-preserving asset change | allowed by the contract |
| K1 | map re-timing on the same asset | allowed by the contract |
| K2 | different timeline | **blocked** |
| K3 | different phrase set | **blocked**; positions require reconciliation (PA-CD-31) |

## 2. Legacy clients: enforcement through what they already consume

Verified on `main` (E1A-0 F-6):
- Old web and mobile builds fetch `GET /books/:id` (presigned audio URL, 12 h) and `GET /books/:id/sync-map` (cached for 1 h, plus up to 24 h stale-while-revalidate) **independently**.
- They read no compatibility field.
- When the map is missing (404, or no phrases), both fall back to text, with no phrase highlight.

The contract is therefore enforced by **what the server serves to them**:
- the legacy audio bundle;
- the legacy map: present, or absent (404).

It never relies on a new field.

| Transition | Legacy-serving plan | Why coherent |
|---|---|---|
| K0 / K1 | one atomic switch of (audio, map) | a cached old map stays compatible with the new audio (same timeline and phrases), or an old audio URL with the new map (same asset) |
| K2 (**blocked**; specified for review) | **A:** map → absent; audio stays old, for ≥ 25 h (map cache + SWR). **B:** audio → new; map still absent, for ≥ 12 h (URL TTL). **C:** map → new | no client can hold the new audio together with an old cached map, or an old audio URL together with the new map |
| K3 | blocked | — |
| Rollback | the reverse plan of the same class (K0/K1 atomic; K2 drained) | simulated |

**Evidence (simulation of legacy clients with independent caches and URL lifetimes):**
- A **naive atomic K2 switch produces incoherent pairs**: `test_naive_k2_switch_breaks_legacy_clients`.
- The drained plan produces **none** over 5 seeds: `test_k2_blocked_but_drain_plan_is_coherent`.
- K0/K1 atomic switches produce none.
- Rollback plans produce none.

**Open verification (UNVERIFIED).** The claim "audio still plays without highlight when the map is absent" is read from the code (map fetch is `.catch(() => null)`, with a text fallback). It needs an instrumented check on each client during implementation.

**Mobile downloads (F-6).**
- The downloaded map lives indefinitely, but downloaded books load no audio today, so no incoherent audio/map pair arises.
- Saved indices are still resolved against the downloaded map, so PA-CD-31 applies.
- Any future offline-audio feature must store the bundle id together with both files.

## 3. New clients (protocol 2; proposed endpoints)

| Endpoint | Response | Caching |
|---|---|---|
| `GET /books/:id/bundle` | `{bundleId, assetVersion, mapVersion, phraseSetId, timelineId, audioUrl, mapUrl, compatibility}` | `no-cache` |
| `GET /books/:id/bundles/:bundleId/map` | the map, immutable | `immutable`, long max-age |

- The audio URL is bound to the bundle's asset version.
- A client always holds a coherent, bundle-addressed pair.
- A bundle change during a session follows seek-controller §5, case 4.

## 4. Safe cache transition and reference-safe retirement

An asset or map may be **retired** only when all of these hold (`retirement_ok`, tested):
1. it is not the current bundle for new clients;
2. it is not served to legacy clients, and the last time it was served is older than max(map cache 25 h, URL TTL 12 h);
3. no stored position references its bundle, unless that position has been reconciled;
4. the rollback window has ended (proposal: 7 days).

## 5. What needs persistence (hence STOP)

These cannot be implemented without stored state, which means a schema change:
- bundle history;
- the legacy-serving state with phase times;
- the qualified timeline record;
- retention reference counts.
