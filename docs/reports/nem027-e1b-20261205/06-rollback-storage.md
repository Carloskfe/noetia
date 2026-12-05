# E-1B-P0 · 6. Rollback and recovery architecture; storage and resource assessment

## 6.1 Four rollback kinds

| Kind | Safe? | Conditions |
|---|---|---|
| **1. Application rollback** (API back to code without protocol 2) | **yes, with conditions** | Old code reads and writes `phraseIndex` only. The **readingRev trigger** keeps revisions correct for its writes. New columns and tables are ignored and preserved (candidates, audio positions, reconciliations survive). Old code applies **all** legacy writes (it does not know `legacyOnly`), so during the rollback window protocol-2 ownership is not enforced: a known, bounded regression. Protocol-2 clients must detect the missing endpoints (404) and fall back to the legacy progress endpoint (client protocol requirement) |
| **2. Schema rollback** (drop new columns or tables) | **only before any protocol-2 data exists** | After the first claim or write, dropping `position_candidates`, `position_reconciliations` or the audio columns **destroys user progress**. **Forward fix only**: disable features, keep the schema. Dropping empty, never-used objects right after a failed migration is acceptable |
| **3. Data rollback** (restore a snapshot) | **last resort** | Loses every progress write after the snapshot (all users). Use only for corruption. Prefer targeted repair with a verified dump of the affected tables |
| **4. Bundle-serving rollback** | **yes** | Re-point `books.currentBundleId` to the previous, non-retired bundle (protocol 2). The legacy pair is unchanged under withhold. A K0/K1 legacy switch rolls back with one transaction restoring the previous `audioStreamKey` + `sync_maps` content, which must be retained, e.g. as a map version |

**Required before the migration** (none executed or authorized here):
- **Snapshot:** a Contabo server snapshot (CLAUDE.md rule for schema changes).
- **Backup:** `pg_dump` of `reading_progress`, `sync_maps`, `books`.
- **Verification:** a test restore on a copy.

**Recovery point:** the snapshot time. Additive DDL itself loses no data.

**Preflight:**
- row counts;
- `NOT VALID` constraints validated on a restored copy;
- `lock_timeout` set;
- no long-running transactions;
- no protocol-2 code deployed.

**Post-migration invariant checks:**
- every new CHECK validated;
- `SELECT count(*)` unchanged for existing tables;
- every `readingRev = 0` and `legacyOnly = true`;
- no rows in the new tables;
- the triggers present.

**Forward-fix triggers:**
- any data present in the new objects;
- any protocol-2 client active;
- a constraint violation discovered after activation.

## 6.2 Storage estimates

Measured facts are labelled [M]; assumptions [A]; scenarios [S].

| Object | Per-row estimate (heap + indexes) | Basis | Growth |
|---|---|---|---|
| `reading_progress`, legacy row (unchanged) | about 90 B heap + about 50 B unique index | [M] column types; [A] PostgreSQL tuple header 24 B, alignment | existing |
| `reading_progress`, fully populated protocol-2 row | about 420 B heap + 50 B index | [A] 2 × 65 B phrase-set ids, 2 × 37 B owner ids, 2 × 37 B op ids, 7 × 4 B integers, 8 B double, 16 B uuid | one per (user, book) |
| `position_candidates` | about 260 B heap + about 160 B (PK + UNIQUE) ≈ **0.4 KB** | [A] | ≤ (devices × 2 streams + 1 legacy) per record. **Unbounded path: device ids per reinstall** (UX-5 retention) |
| `position_reconciliations` | about 290 B + about 160 B indexes ≈ **0.45 KB** | [A] result jsonb about 80 B | one per offline session. **Unbounded without retention** → bounded technical retention proposed (30 days) |
| `playback_bundles` | about 0.4 KB | [A] | one per publication per book (operationally bounded) |
| `bundle_relations` | about 0.3 KB + mapping jsonb (phrase mapping: about 8 B per phrase) | [A] | one per qualified relation |
| `sync_map_versions` | raw JSON 32.5 KB – 1.74 MB per version [M local dev]; TOAST-compressed [A, roughly 3–5×] | [M] `01-current-schema.md` §1.5 | one per map publication. The initial versions of all current maps are recorded at the first publication. **Grows with re-seeds** (bounded by operations; not retired automatically) |

**Scenarios** [S]:
- 10,000 users × 10 books = 100,000 progress rows ≈ **47 MB** worst case, including indexes, plus candidates at 1 per 10 records ≈ 4 MB.
- About 63 books [A, from project notes, not verified] × 1–3 map versions × about 300 KB ≈ 20–60 MB raw, about 10 MB compressed.

**Infrastructure:** the existing server (400 GB SSD; PostgreSQL 16) is **sufficient**. **No expansion recommended.**

**Retention:**
- disposable technical records get bounded retention (proposal);
- **unresolved user candidates are kept until an approved policy permits retirement** (UX-5);
- map versions and bundles are retained while referenced.
