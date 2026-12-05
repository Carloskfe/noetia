# NEM-027 Checkpoint B.1 — 10. Revised implementation checkpoint dependency matrix

**Proposals, not authorizations.** Each checkpoint ends with a STOP for PA review; anything touching production needs an explicit PO instruction naming it. It **supersedes** `../b/12-implementation-checkpoints.md`. Main changes: the compatibility release (R1) and its drain (R2) now come **before any activation** (PA-B03); C is a comparative qualification with no pre-selected tool (PA-B05); persistence uses the B.1 protocol (PA-B02); G0 is the B.1 runbook (§10).

## 1. Matrix

| CP | Scope | Hard prerequisites | Produces | Writes | Authorization |
|---|---|---|---|---|---|
| **G0** | B.1 runbook G0-1…G0-5 (G0-6 only on PA request) | PA acceptance of B.1 | identity facts, storage gate values, dependant counts | none in production (operator scratch only) | PO instruction naming G0 checks (PO-B1-01, -02) |
| **C** | Comparative packaging qualification (`07`): A1 vs (optional) A2 on the corpus; per-engine timeline/seek measurements; resource measurement on the largest object | B.1 accepted; operator-provided copies of the long objects (`07` §5) | selected alternative + evidence; K0-provisional classes; engine accuracy `A` | repo + local only | PO (PO-B1-07) |
| **D** | Aligner v2 on frozen phrases; validators incl. M-7 reachability (`06` §5), A-2' identity (`08` §7); identity fence; benchmark | B.1 accepted; C's chapter tables help but are not required (walker output suffices) | candidate-map tooling; S-metrics; M-7 on local maps | repo + local only | PO (PO-B1-08) |
| **E-1** | Client defect fixes without contract change: F02/F03 (mobile URL + cached path), F04/F05/F08/F09 (web) | B accepted (unchanged); D-9 review of #14 before `ReaderScreen.tsx`; G-4 (#72 ordering) | client fixes, unit tests | repo | PO (PO-B3, unchanged) |
| **E-compat** (= release R1 content) | Playback bundles + versioned map/URL endpoints + legacy rule (`05`); unversioned map `no-cache`; position protocol 2 (`04`) with additive migration; shared `reading-sync` module with B.1 golden vectors (`06`); D-6 recovery; app/protocol version header | C and D exit (bundle fields and validators defined); PO decisions PD-1…PD-6, BP-1…BP-10; migration authorization | API + web + mobile (OTA) builds; migration reviewed | repo; migration **not run** until H/R1 deploy authorization | PO + separate migration/API authorization (PO-B1-05) |
| **F** | Integrated verification: Safari + Android + iOS (P-5 class) on K0/K1 pilot candidates served from a non-production backend; Q-4/Q-10/Q-11 on native engines | C, D, E-compat builds | K0 confirmed (or downgraded to K2) per pilot candidate | non-production only | PO (G-2/P-5 approval) |
| **R1** | Deploy E-compat (+ migration) under DEP-1 rules; verify | F passed for the pilot classes; deploy authorization | production API/web; mobile OTA | production | PO deploy authorization |
| **R2** | Drain + verification: ≥ 26 h map-cache drain; read-only smoke; version-header telemetry | R1 verified | legacy-window decision input | none | — (observation) |
| **G-prep** | Candidate preparation G1–G5 off-production (`05` §4.1): copy originals, repackage per C, verify transcripts per `08`, align per D, validate | C, D exit; G0 results; processing location/transfer decided (PO-B1-11) | candidates + manifests | processing host only | PO per wave (copies of production objects) |
| **G-upload** | G6a: upload validated candidates to new keys (serve nothing) | storage gate `03` §6 (G0-4 values re-measured) | candidate objects in MinIO | production storage (new keys only) | PO per wave |
| **G-pilot** | Activate K0/K1 pilot books by CAS: Filipenses → James → Marianela | R2 complete; F passed | active bundles | production DB pointer | PO per book |
| **G-waves** | K0/K1 waves sized by the storage gate; retire originals as `05` §4.4 conditions hold | pilot observation passed (PO-B10/PO-B1-09) | active bundles; retirements | production DB + storage | PO per wave |
| **G-K2** | K2 activations (Genesis pair after G0-3, Eph/Phil split, Exodus…) for protocol-2 clients; legacy rule active | G0-2/G0-3 verdicts; PP-3 interim decision; legacy rule verified | active bundles (K2) | production | PO per book |
| **G-R-E / G-R-F** | Acts (identity change + partial transcription) / Call of the Wild (first transcription) | PO-B7 / PO-B8; G0-5 for Acts | — | production | separate missions/authorizations |
| **R3** | End of legacy window; L3 mitigation; retire K2 originals | PO-B1-04 | — | production | PO |

## 2. Dependency diagram

```
            B.1 accepted
     ┌───────────┼──────────────┬───────────────┐
     ▼           ▼              ▼               ▼
    G0           C              D              E-1
     │           │              │               │
     │           └──────┬───────┘               │
     │                  ▼                       │
     │            E-compat ◄────────────────────┘
     │                  │
     │                  ▼
     │                  F
     │                  │
     │                  ▼
     │                 R1 ──► R2 (≥ 26 h drain, telemetry)
     │                         │
     ├──► G-prep (any time after C, D, G0; off-production)
     │       │                 │
     │       ▼                 │
     │    G-upload (gate) ─────┤
     │                         ▼
     │                     G-pilot ──► G-waves ──► (retire per wave)
     │                                    │
     └──────────────────────────────────► G-K2 ──► R3
```

## 3. Parallelism and critical path

- **Parallel after B.1:** G0 ∥ C ∥ D ∥ E-1.
- **Critical path to the first repaired asset in production:** C + D → E-compat → F → R1 → R2 (26 h) → G-pilot. G-prep and G-upload run alongside E-compat/F/R1, so candidates are ready when R2 ends.
- **What can ship earlier for readers:** E-1 (client fixes) is independent of content repair and can go through its own release after review. It does not activate any asset.

## 4. Planned activation order (within G)

1. Pilot K0/K1: Filipenses (short, reproduced F01) → James (K1 map-only) → Marianela (long; current map fails M-7 locally [AR]).
2. K0/K1 waves, sized by `03` §6, shortest first within a wave, books with many dependants (G0-5) after the pilot has proven position mapping.
3. K2 identity repairs: Genesis pair (after G0-3), Ephesians/Philippians split, Exodus/other bundled books.
4. Acts (R-E) and The Call of the Wild (R-F) under their own authorizations.

## 5. Dependencies on other PRs (unchanged from A.1/B)

#64 before any NEM-027 PR targets `main`; #72 overlaps `useAudioPlayer.ts` (G-4); #14 overlaps `ReaderScreen.tsx` (D-9 review first; **no integration initiated**); #81/#88 strings. None is modified by B.1.
