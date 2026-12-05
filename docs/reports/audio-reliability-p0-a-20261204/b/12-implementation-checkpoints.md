# NEM-027 Checkpoint B — 12. Proposed implementation checkpoint specifications

> **Checkpoint B.1 notice (2026-12-04).** the sequence is superseded by [`../b1/10`](../b1/10-implementation-dependency-matrix.md) (PA-B03: no activation before the compatibility release and its drain). The text below is kept unchanged as historical evidence.

**Proposals, not authorizations.** Each checkpoint ends with a STOP for PA review; production actions need explicit PO instruction. Refinement of the brief's C–H sequence: a read-only **G0** moves to the front, and a narrow **E-1** fast track is offered for the PO to consider.

| CP | Scope | Inputs | Outputs / exit criteria | Writes | Depends on |
|---|---|---|---|---|---|
| **G0** (read-only, PO-run) | P-6, P-7, G0-1…G0-5 (`09` §2) with corrected tools | qualified tools (`diagnostic-followups.md` §6) | identity facts (which Genesis record is wrong; Eph/Phil byte identity; null-key classes; dependant counts; overlap baselines; storage headroom) | none | PA acceptance of B; PO instruction |
| **C** Packaging | frame-accurate repackager + manifest + A1 fallback; content-addressed keys for new ingestion; per-book chapter selection; local qualification on Filipenses + synthetic | local objects | AT-M1…M6 pass on L/B; tool rejects malformed inputs; unit tests mirrored (CLAUDE.md) | repo only | B |
| **D** Sync | aligner v2 (anchored LIS + banded DP) on frozen phrases; re-merge with asset boundaries; identity fence (I-1…I-6) on all map write paths; validators M-*, T-1; benchmark | committed transcripts, local maps | AT-S1…S5 on Marianela/James locally; S4 = 0; identity tests | repo only | B (parallel with C; uses C's boundary table for F30, can start with archive offsets) |
| **E-1** *(optional fast track)* | mobile uses `audioStreamUrl` (F02) + cached-path audio init (F03); web listener lifecycle (F04/F05), 2× (F08), flush (F09) — no contract or schema change | — | unit tests; web jsdom harness; device check at F | repo only | B; D-9 review of #14 before `ReaderScreen.tsx`; G-4 for #72 |
| **E** Contract | `playback` descriptor, `/audio-url`, ETag maps, shared `reading-sync` module (vendored ×2 + golden vectors), D-1/D-2 navigation, seek confirmation, D-6 recovery; persistence v2 (D-3/D-4) with additive migration | BP-1…BP-10 decisions | AT-C1…C15 on L/B; migration reviewed | repo; migration **not run** | B; PO decisions; separate authorization for migration/API change |
| **F** Integrated + native | Safari + Android + iOS on repackaged + realigned pilot assets (non-production backend); P-5 | C, D, E builds; test account | AT-M3/M4, AT-C* on S and N | non-prod only | C, D, E |
| **G** Library recovery | `09` stages per book; pilot Filipenses → James → Marianela; then identity repairs; then batches | G0 facts | per-book acceptance + activation; rollback rehearsed on pilot | production storage/DB (per-book authorization) | F |
| **H** Release | deploy E (and migration) under DEP-1 rules; supervised verification; observation window; retire originals | — | post-deploy checks; Σ1/Σ3 trend | production | G pilot accepted; deploy authorization |

**Parallelism:** C ∥ D ∥ (E design, E-1). F needs all three. G requires F for the pilot; identity repairs (R-C/R-D) can start right after the pilot. H can ship E before all of G completes, because E's clients degrade safely on unrepaired assets (D-6), and repaired assets work with old clients (they only fix the header).

**Dependencies on other PRs (from `a1/dependency-map.md`):** #64 before any NEM-027 PR targets `main`; #72 overlaps `useAudioPlayer.ts` (G-4); #14 overlaps `ReaderScreen.tsx` (D-9 review first); #81/#88 strings. Not incorporated automatically (brief §2).

**Recommended sequence:** PA review of B → G0 → C ∥ D (∥ E-1 if approved) → E → F → G (pilot, identity repairs, batches) → H.
