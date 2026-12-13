# PRIV-03: approved privacy decisions, enforcement contract and corrections

**Status: REVIEW. STOP for independent PA review.** Continues Draft PR #109 (branch `privacy/priv02-enforcement`), stacked on
Draft PR #107. Both stay Draft. Nothing merged, deployed or migrated; no database, production data or storage touched;
the profile job stays inactive.
**Not legal advice:** passing tests do not show legal compliance. No legal text is changed: proposed wording is in §10.

| Baseline (verified live 2026-12-13) | Commit |
|---|---|
| Reference `main` | `8f2f294378a8cdc7472f2849ce533981605fcb01` |
| PR #107 (PRIV-01) | `04fc9fd807c9446fbf17056751c481b98397c983` (unchanged) |
| PR #109 before PRIV-03 | `e03d10101c75c55b0fe31d116d6653266a5a0d63` |
| PRIV-03 code | `5651cb9` (this report is the next commit, see PR) |

Why PR #109 and not a successor: PRIV-03 builds directly on the PRIV-02 enforcement in the same files, and the PO
instruction named PR #109. PRIV-01 and PRIV-02 reports are kept unchanged.

## 1. Approved decision register

| Decision | What PRIV-03 did | State |
|---|---|---|
| **PO-PRIV-01** optional analytics separated from essential processing | Theme tagging and the two analytics events are classified optional (they feed only the reader profile, §2) and are no longer produced for a person who has Insights off. Settings text no longer says "all analytics" | **implemented** (§3), legal copy proposed (§10) |
| **PO-PRIV-02** personal knowledge kept, not profiled | Fragments, notes, progress, own reading statistics stay. Theme tags are **not** personal knowledge: no web or mobile surface shows them to the reader (searched: only the privacy policy mentions them), so they are optional derived data | **implemented** for new data; existing tags and events: decision D-2 |
| **PO-PRIV-03** historical profiles of people who opted out | Procedure with eligibility, dry run, safeguards, rollback limits and verification (§7). Not executed | **design only** |
| **PO-PRIV-04** author audience analytics exclude opted-out readers | Per-book reader count counts only readers who take part; the share count is no longer incremented by them. No financial, licensing or entitlement report exists in the author module (searched: the only revenue code is `causes`, not author-facing) | **implemented** (§3); historical share counts: D-6 |
| **PO-PRIV-05** club profile visibility | Assessed (§8). Implementation is not done: the same club surfaces carry a security finding that must be corrected first, in its own mission | **STOP, decision D-1** |
| **PO-PRIV-06** hide switches nothing enforces | Reading progress, library and saved-passage switches hidden on web; stored values untouched. The profile switch stays (an existing disclosure is corrected by enforcement, not by hiding it) | **implemented** |
| **PO-PRIV-07** renewed consent uses only new activity | The schema cannot tell when consent began. Specification with one new column (§5) | **specification only, STOP** |
| **PO-PRIV-08** server-authoritative ordering | Existing row-version facilities can enforce it without a schema change; design in §6. Not implemented: it changes the API contract and the PRIV-01 client already reviewed by PA | **design, decision D-4** |

## 2. Processing and enforcement matrix

Status of each commitment: **E** explicit existing commitment (policy/terms/settings at `8f2f294`), **N** newly approved decision (PO-PRIV-xx),
**U** unresolved interpretation.

| Processing path | Purpose | Data used | Preference | Current enforcement point (after PRIV-03) | Required enforcement point | Storage dependency | Evidence | Basis |
|---|---|---|---|---|---|---|---|---|
| Fragments, notes, combine | Personal knowledge | fragment text | none (essential) | — | — | `fragments` | existing suites | E |
| Reading progress, resume | Essential | `reading_progress` | none | — | — | existing | existing suites | E |
| Own reading statistics (streak, goals) | Personal knowledge | `reading_stats` | none | — | — | existing | existing suites | E |
| Theme tags on new fragments | Optional profiling input | fragment text | `allowInsights` | `FragmentsService.create` (flag read with the request) | same | `fragments.themes` | unit + mutants P01, P03, P04 | N (PO-PRIV-01/02) |
| `fragment_created` event | Optional profiling input | fragment id, themes, length | `allowInsights` | `FragmentsService.create` | same | `events` | unit + P02 | N |
| `fragment_shared` event | Optional profiling input | fragment id, platform, themes | `allowInsights` | `SharingController.share` | same | `events` | unit + P05–P07 | N |
| Explicit share (card, invite page, `shares` row) | Explicit social sharing | quote, book | none: the person's own act | — (always done) | — | `shares` | unit "still shares" | E |
| Reader profile computation | Optional profiling | fragments, events, stats, progress, discussions | `allowInsights` | PRIV-02 gate + row-locked re-check (job inactive, F-1..F-3) | + consent boundary (§5) before activation | `user_personas`; boundary needs new column | PRIV-02 unit; DB-1..3 not run | E + N (PO-PRIV-07) |
| Profile deletion on opt-out | Retention | `user_personas` | `allowInsights` | `UsersService.update`, same transaction (PRIV-02) | same | existing | PRIV-02 unit; DB-3 not run | E (§5) |
| Admin profile view / recompute | Administrative access | `user_personas` | `allowInsights` | PRIV-02 controller (409, hidden); no override | same | existing | PRIV-02 unit | E |
| Author per-book reader count | Optional audience analytics | `reading_progress` rows | `allowInsights` | `AuthorsService.getAnalytics` (join condition) | same | existing | unit + P08; DB-5 not run | N (PO-PRIV-04) |
| Author share count | Optional audience analytics | book counter | `allowInsights` | not incremented by opted-out sharers | historical part: D-6 | `books.shareCount` (no per-person record) | unit + P05 | N |
| Author "types of readers" statistics, ≥ 50 users | Audience analytics | profiles | `allowInsights` | **no such surface exists** | threshold to be enforced when one is built | — | code search | E (§4, §6) |
| Club member identity (name, avatar) | Club profile visibility | users | `shareProfile` | **none** | club read surfaces + live session room | existing | — (§8) | E + N (PO-PRIV-05) |
| Reading progress / library / passages to others | Social sharing | — | `share*` (3) | no surface discloses them; switches hidden | when a feature is built | existing columns kept | web tests + P09 | N (PO-PRIV-06) |
| Derived data already stored (tags, events) of opted-out people | Retention | `fragments.themes`, `events` | `allowInsights` | excluded from profiling by the gate; kept 2 years (§5 policy) | D-2 | existing | — | U |
| Consent-period boundary | Renewed consent | — | `allowInsights` | **not representable** | new column (§5) | migration needed | — | N (PO-PRIV-07) |
| Preference ordering | Integrity of choices | `users` row | all | last write wins | conditional update (§6) | none (xmin) or new column | — | N (PO-PRIV-08) |
| Cookie analytics | Optional analytics | browser | cookie consent (separate banner) | out of scope | — | — | — | E |

## 3. Corrections implemented (`5651cb9`)

| # | Change | Files |
|---|---|---|
| C-1 | A person who does not take part gets no theme tags and no `fragment_created` event; the fragment is saved as always. Anything but a stored `true` counts as not taking part | `fragments/fragments.service.ts`, `fragments/fragments.controller.ts` |
| C-2 | Sharing still returns the invite page and image; for a person who does not take part, the book's share count is not incremented and no `fragment_shared` event is written | `sharing/sharing.controller.ts` |
| C-3 | Author per-book reader count only counts readers whose `allowInsights` is true | `authors/authors.service.ts` |
| C-4 | Web privacy settings show the profile switch and Noetia Insights only; the other three values stay stored and are never sent | `web/components/PrivacyTab.tsx` |
| C-5 | Web Insights text (en/es) describes what the switch now does, without "all analytics" or recommendations (§10, row S-1) | `web/lib/i18n/en.ts`, `es.ts` |

Known window: the flag is the one the auth guard read for this request. An opt-out that commits during a fragment or share
request lets that one request still tag/record. Under the consent boundary of §5 such data falls in the opted-out period and is
not used. Accepted, recorded.

## 4. PRIV-02 preserved, and its transactions reviewed

All PRIV-02 behaviour is unchanged (its tests pass; mutants V01–V11 are still in its report). Review of the boundaries:

- **Lock order is the same on both paths**: the profile write locks the `users` row (`FOR SHARE`) then the `user_personas` row; the
  opt-out updates the `users` row then deletes the `user_personas` row. No deadlock cycle between the two.
- **Re-check after waiting**: at READ COMMITTED, PostgreSQL re-evaluates `"allowInsights" = TRUE` on the newest row version after a
  `FOR SHARE` waits, so a write waiting behind an opt-out finds no row and writes nothing (DB-2 verifies this on a real database).
- **Account deletion**: `user_personas.user_id … REFERENCES users(id) ON DELETE CASCADE` (migration 059) (DB-4).
- **Read race, accepted**: the admin view checks participation, then reads the profile, without a transaction. An opt-out committing
  between the two can show a profile for an instant; it is deleted in the same transaction as the opt-out.
- Mocked tests show call order only; **no database behaviour is claimed** until §9 runs.

## 5. Consent-period specification (PO-PRIV-07, specification only)

Today `users` stores only the current value of `allowInsights` (and a general `updatedAt` changed by any write), so the start of the
current consent period cannot be known. It is not inferred.

**Proposal (migration, not written):** `users."insightsConsentSince" TIMESTAMPTZ NULL`.

| Event | Rule (one statement, under the row lock of the update) |
|---|---|
| Opt-out | `allowInsights = false`, `insightsConsentSince = NULL` (same transaction as the profile deletion) |
| Opt-in from off | `insightsConsentSince = now()` only on the transition: `CASE WHEN "allowInsights" THEN "insightsConsentSince" ELSE now() END` |
| Repeated opt-in | unchanged (no reset of the period) |
| New account | `now()` at creation (the default is on) |
| Existing participants at migration | **decision C-1**: there is no history, so any earlier date would be invented. Recommended: the migration time (only later activity is used). Alternative: account creation for everybody, which wrongly includes periods of anyone who opted out and back in before |

Profile computation then reads only rows at or after the boundary: `fragments."createdAt"`, `events."createdAt"`,
`reading_stats.date`, `club_discussions."createdAt"`. **Limit, decision C-2:** `reading_progress` is one current-state row per book;
a row updated after the boundary still carries position reached earlier. Options: exclude progress from the completion rate, or
accept it. The boundary is a **precondition for activating** the profile job, together with F-1..F-3 and §9.

## 6. Server-authoritative ordering design (PO-PRIV-08)

**Invariant:** a privacy change is applied only if the `users` row has not changed since the version the client last saw;
otherwise the server refuses it and nothing is written. A delayed older request can then never replace a newer accepted choice.

| Option | Schema change | Exactness | Notes |
|---|---|---|---|
| **A. PostgreSQL `xmin` of the row** (recommended) | none | exact: every committed update gives the row a new `xmin` | opaque token; a dump/restore changes it (clients only get a conflict and reload) |
| B. `users."updatedAt"` (exists, `timestamptz`) | none | microsecond value; two transactions starting in the same microsecond could share it | must travel as text, not as a JS `Date` (milliseconds would break equality) |
| C. New `privacyRevision INT` | migration | exact and only for privacy | would need a migration: STOP if chosen |

Protocol (A or B): `GET /users/me` returns the token (`ETag`); a `PATCH /users/me` that contains any privacy key **must** carry
`If-Match` (428 without, so an older client cannot bypass it); the update is `… WHERE id = $1 AND xmin = $2`; zero rows → 412 with
the current values and token. The opt-out deletion stays in the same transaction. The web client sends one privacy change at a
time per page; an unanswered change keeps the PRIV-01 *unconfirmed* state and re-reads before sending again.

| Situation | Result |
|---|---|
| Two devices | the later one holds an old token: 412, it shows the server's value |
| Ambiguous outcome (timeout) | re-read; whatever committed is shown; no blind retry |
| Repeated changes, same page | sequential, each with the token from the previous answer |
| Unrelated write to the user (onboarding, name, Stripe customer id) | next privacy change gets 412 once and re-reads. Few code paths write to `users` |

**Decision D-4:** token A/B/C, and whether a refused **opt-out** should be retried automatically after re-reading (it moves
toward privacy, but it is still a change the person made on stale information).

## 7. Historical-profile removal procedure (PO-PRIV-03, design only; not executed)

Production execution is not authorised; production data was not inspected. Because of F-2 the job has probably never produced a
profile, so the expected count is 0, but that is unverified.

1. **Eligibility:** a `user_personas` row whose user has `"allowInsights" IS NOT TRUE`. After §5 exists, also rows with
   `computed_at < "insightsConsentSince"` (computed before the current consent).
2. **Before:** Contabo snapshot (CLAUDE.md, destructive operation); PO authorisation naming this procedure; no deploy running.
3. **Dry run (read only):**
   `SELECT count(*), min(p.computed_at), max(p.computed_at) FROM user_personas p JOIN users u ON u.id = p.user_id WHERE u."allowInsights" IS NOT TRUE;`
   Report only the count and dates, no identifiers.
4. **Execution, one transaction:** `BEGIN; SELECT … FOR UPDATE` on the eligible users rows (no opt-in can commit meanwhile);
   `DELETE FROM user_personas p USING users u WHERE u.id = p.user_id AND u."allowInsights" IS NOT TRUE;` compare the row count with
   the dry run; on any difference `ROLLBACK` and stop; else `COMMIT`.
5. **Verification:** the dry-run query returns 0; the admin view returns 404 for a sampled eligible user (by id supplied by the PO).
6. **Rollback limits:** deleted profiles are not copied anywhere (a copy would defeat the purpose). The snapshot and offsite
   backups still hold them until they rotate; restoring either brings them back and needs this procedure again. Theme tags and
   events are not touched (D-2).

## 8. Club anonymity assessment (PO-PRIV-05)

Surfaces that show one member to others: club list and club page (owner), member list, chat messages, phrase discussions,
session list (host), and the live session room. **None consults `shareProfile` today.** Every surface also carries the person's
account id, used by the clients ("is this me?") and by moderation (role change, remove, ban address members by account id).

| Element | Effect on anonymity |
|---|---|
| Name and avatar | the direct identifiers the switch describes |
| Account id | the same id in every club links one person's activity across clubs |
| Owner of a public club / host of an author event | anonymity conflicts with the purpose of an author event |
| Moderation | moderators must act on a member they cannot name |

**Additional finding, held locally (public repository, mission §9):** the same club surfaces have a security finding beyond the
switch. Its detail is not published here. It should be corrected in its own security mission **before** anonymity is implemented,
so that the anonymity work does not reveal it and is built on corrected surfaces.

**Decision D-1 (returned to PA/PO):** (a) "A reader", no avatar, real account id kept (simple, linkable across clubs);
(b) per-club pseudonymous id resolved by the server for moderation (not linkable; moderation endpoints change);
(c) as (b) but admins and moderators of that club see the name. Plus: does the switch apply to owners of public clubs and to
author-event hosts? Nothing was disabled in the meantime.

## 9. Database qualification plan (DB-1..DB-5, not executed)

Mocks are not a substitute; these remain **unqualified**. No existing approved database test resource exists in the repository
(`services/api/tests` contains unit tests only).

- **Engine:** PostgreSQL 16, image `postgres:16-alpine` as in `docker-compose.yml` and `docker-compose.server.yml`
  (local image digest `sha256:93d55776…c84f`; the local dev container reports 16.13).
- **Environment (needs authorisation):** one disposable container on `tmpfs`, port bound to `127.0.0.1` only, no production or dev
  data, all migrations applied from the PR head; removed with its volume after the run, and its absence checked.
- **Fixtures:** synthetic users A (in), B (out), C (deleted), one book, one sync map, fragments and progress rows; ids generated.
- **Barriers:** two separate connections; a test waits until session 2 shows `wait_event_type = 'Lock'` in `pg_stat_activity`
  before releasing session 1. Statements are the ones the services issue (the profile write path is run as written, because
  F-2 stops the full computation before the write on a real schema).

| Case | Steps | Expected |
|---|---|---|
| DB-1 opt-out during a profile write | S1 `FOR SHARE` + upsert (open); S2 `UsersService.update(A, off)` waits; S1 commits | S2 then deletes: A off, 0 profile rows |
| DB-2 computation after an uncommitted opt-out | S2 opt-out open; S1 `FOR SHARE` waits; S2 commits | S1 finds no row, writes nothing |
| DB-3 rollback | a test-only trigger makes the profile `DELETE` fail for A | request fails; A still on; profile still there |
| DB-4 account deletion | `deleteAccount(C)` | profile gone (cascade) |
| DB-5 author reader count (PRIV-03) | A and B both have progress on the book | count = 1; the generated SQL joins `users` on `"userId"` |

**One consolidated request to PA and PO:** authorise a single disposable local PostgreSQL 16 container for DB-1..DB-5 with the
limits above (synthetic data only, loopback only, removed afterwards), or name an existing approved resource to use instead.

## 10. Proposed copy changes (for PO review; legal texts not changed)

| # | Where | Current (en) | Proposed (en) | Proposed (es) | Status |
|---|---|---|---|---|---|
| S-1 | Settings, Insights | "…build your reader profile and improve recommendations. Disable to opt out of all analytics." | "Noetia can use your reading activity and the fragments you save to build a reader profile, and can count you, never by name, in the reader statistics authors see. Switch it off to stay out of both. Your books, fragments and progress are kept either way." | "Noetia puede usar tu actividad de lectura y los fragmentos que guardas para construir tu perfil de lector, y puede contarte, nunca por tu nombre, en las estadísticas de lectores que ven los autores. Desactívalo para quedar fuera de ambos. Tus libros, fragmentos y progreso se conservan igual." | **in the Draft PR** (C-5), awaiting PO |
| L-1 | Policy §2, theme analysis | "assigned to each fragment you save" | "assigned to the fragments you save while Noetia Insights is on" | "asignadas a los fragmentos que guardas mientras Noetia Insights está activado" | proposal |
| L-2 | Policy §2, behavioural events | event types listed unconditionally | add: "Fragment events are recorded only while Noetia Insights is on." | "Los eventos de fragmentos solo se registran mientras Noetia Insights está activado." | proposal |
| L-3 | Policy §4, uses | "Internal personalisation: recommending books…" | remove until a recommendation feature uses the profile (none does) | eliminar hasta que exista | proposal, PO |
| L-4 | Policy §4, opt-out | "…not be used for profile calculations or aggregate audience statistics." | add: "If you switch it on again, only activity from that moment on is used." | "Si vuelves a activarlo, solo se usa la actividad desde ese momento." | after §5 exists |
| L-5 | Terms §5 | tags "to build your reader profile" | "…to build your reader profile, if Noetia Insights is on" | "…si Noetia Insights está activado" | proposal |
| L-6 | Settings, profile switch | "Your name and avatar are visible to other users." | unchanged until D-1 is implemented; then describe the chosen "off" presentation | — | after D-1 |

No `¡`/`!`, "tú" form, sentence case, "Fragmentos" as the canonical term. Legal review is still required before any policy change.

## 11. Qualification

| Check | Result |
|---|---|
| API suite | **1331/1331** tests; 76/77 suites. The auth controller suite cannot load native `bcrypt` (see below) |
| Same suite with an already-built `bcrypt@5.1.1` (read only, scratch jest config) | **8/8** → 1339 API tests pass, 0 fail |
| Web suite | **496/496** (31 suites) |
| Mobile | not run: no mobile change |
| Targeted mutation check | **11/11 killed**, none compile-rejected, no equivalent mutants (`evidence/mutation-check.txt`, harness in `harness/`) |
| Database behaviour | **unqualified**: DB-1..DB-5 (§9) |

**bcrypt limitation:** this worktree links to a shared install (pnpm 10.33.2) whose `.modules.yaml` lists `bcrypt@5.1.1` under
`ignoredBuilds`: pnpm 10 does not run install scripts unless allowed, so `bcrypt_lib.node` was never compiled. The code is not
at fault (8/8 against a built copy of the same version). Not fixed: rebuilding changes a shared install other worktrees use.
Details: `evidence/suites.txt`.

New tests: `fragments.controller.spec.ts` (new file), additions in `fragments.service.spec.ts`, `sharing.controller.spec.ts`,
`authors.service.spec.ts`, `PrivacyTab.spec.tsx` (two existing counts changed from 5 to 2 switches).

## 12. Decisions remaining (STOP)

| | Question |
|---|---|
| D-1 | Club anonymity model (a/b/c, §8), owners and author events; sequencing after the club security mission |
| D-2 | Existing theme tags and events of people now opted out: keep for the 2-year retention (excluded by the gate and §5), clear tags on opt-out, or delete events? |
| D-3 = C-1/C-2 | Consent boundary for current participants; progress rows (§5). Authorise the migration as a separate step |
| D-4 | Ordering token A/B/C and refused opt-outs (§6) |
| D-5 | Legal copy L-1..L-6 (legal review) and acceptance of S-1 |
| D-6 | Existing `shareCount` values include opted-out sharers and cannot be separated (no per-person record before the `shares` table). Keep, or derive author share counts from `shares` going forward |
| D-7 | Authorise the database run (§9) |
| D-8 | Authors will see lower reader counts once deployed; whether to tell them |

## 13. Not touched

F-1..F-3 (job stays inactive), STAT-01, LANG-01, heartbeat findings (PRIV-01), SEC-01 items, club security finding (local,
own mission), repository visibility, any production system.
