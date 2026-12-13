# PRIV-02: privacy commitments and how they are enforced

**Status: REVIEW. STOP for independent PA review.** Draft PR stacked on PR #107 (`04fc9fd`), which stays as it is. Reference `main` `8f2f294`.
**Not legal advice:** passing tests do not show legal compliance. No new policy is introduced: every change below quotes a sentence already published.

## 1. What Noetia promises (repository texts at `8f2f294`)

| Source | Explicit commitment |
|---|---|
| Privacy policy §4 (`lib/legal/privacy-policy.ts`) | "You may disable profile analysis at any time … If you disable it, your data will not be used for profile calculations or aggregate audience statistics." |
| Privacy policy §5 | "Computed reader profile: deleted when you delete your account **or disable Noetia Insights**." Behavioural events: 2 years. |
| Privacy policy §6 | Profile data shared with authors only aggregated, and only from 50 users |
| Privacy policy §2 | Theme tags on each fragment and behavioural events are listed as collected data, without a condition |
| Terms §5/§6 | Theme tagging is done "to build your reader profile"; "see the Privacy Policy for … opt-out options" |
| Settings, Insights (web, en) | "… Disable to opt out of **all analytics**." (es: "optar por no participar en los análisis") |
| Settings, four sharing switches | describe the *on* state only: progress visible to club members; library visible; name and avatar visible; saved passages visible |

Inferred, not stated: whether "profile analysis" covers the theme tagging itself; what happens to a profile after opting back in.

## 2. Preference to enforcement

| Preference | Stored | Consumed by | Exposed to others | On change | Before PRIV-02 | After |
|---|---|---|---|---|---|---|
| `allowInsights` | `users."allowInsights"` | profile job, admin endpoints | nothing to others; admins see profiles | §4/§5: no profile use; profile deleted | **not met**: admin per-person recompute ignored it; switching off deleted nothing; admin view showed any profile | met in application code (§3) |
| `shareReadingProgress` | yes | **nothing** | no surface shows another person's progress | — | no disclosure found | unchanged, decision P-6 |
| `shareLibrary` | yes | **nothing** | no surface shows another person's library | — | no disclosure found | unchanged, P-6 |
| `shareFragments` | yes | **nothing** | only cards the person shares explicitly (`/s/<id>` shows quote and book, not the sharer) | — | no disclosure found | unchanged, P-6 |
| `shareProfile` | yes | **nothing** | club surfaces show members to each other without consulting it | — | **contrary to the switch's meaning when off** | unchanged, decision P-5 |

## 3. Findings and corrections

| # | Finding | Confirmed | Correction |
|---|---|---|---|
| F-1 | Nightly job selects `u.allow_insights`; the column is `"allowInsights"` (migration 061) | yes, by schema | **none** (fixing it would activate the job; it fails closed) |
| F-2 | Every per-person read query uses column names that do not exist (`user_id`, `book_id`, `minutes_read`, `phrase_index` on camel-case tables) | yes, by schema | none: every computation fails before writing |
| F-3 | `UserPersona` entity maps `userId`, the table has `user_id`: the admin profile view cannot read | yes, by schema | none (activation) |
| F-4 | Admin per-person recompute ignored `allowInsights` | yes | **checked first; nothing of an opted-out person is read or written; 409 for the admin** |
| F-5 | A switch-off during a computation could be overtaken by its write | yes, by code | **write only under the person's row lock, re-checked (`FOR SHARE`)** |
| F-6 | Switching Insights off kept the computed profile (§5 says it is deleted) | yes | **deleted in the same transaction as the switch-off; failure fails the request** |
| F-7 | A profile left from before is shown to admins | yes | **not shown for an opted-out person** |
| F-8 | Theme tags and `fragment_created` / `fragment_shared` events are produced for everyone, before any preference | yes | none: §2 lists them unconditionally; the settings text says "all analytics". Decision P-1 |
| F-9 | Author analytics counts readers per book from all progress rows | yes | none: whether a count is an "aggregate audience statistic" is P-4 |
| F-10 | Sharing switches have no consumer | yes | none (no invented feature) |
| F-11 | Club surfaces disclose more than the switches describe | yes | **not described here** (public repository, §10). Evidence held locally; needs its own mission |
| F-12 | Later-arriving older PATCH can overwrite a newer choice | yes, by code | none possible without a server ordering design. See §5 |

Because of F-1 to F-3, **no profile can currently be produced at all**. The corrections make the code respect the opt-out the day it is activated; they activate nothing.

## 4. Decisions for PA and PO (STOP)

| | Question |
|---|---|
| P-1 | Settings say "opt out of **all analytics**"; the policy promises less (profile and aggregate statistics). Change the copy, or stop tagging and event collection for opted-out people? |
| P-2 | Derived data after opt-out: keep theme tags on fragments and themes in events (2-year retention), remove, or anonymise? |
| P-3 | Profiles of people who opted out **before** this change: a one-off removal is a data operation, not authorised here (likely none exist, because of F-2, unverifiable without production access) |
| P-4 | Does a per-book reader count for authors count as "aggregate audience statistics" that must exclude opted-out readers? |
| P-5 | `shareProfile` off: what do club members see instead (hidden, initials, "a reader")? |
| P-6 | The three switches without a consumer: keep (with copy saying "when available"), hide, or define |
| P-7 | Opting back in: is a new profile computed from all past activity, or only from activity after opting in? |
| P-8 | Ordering of preference updates (§5) |

## 5. Update ordering

The server keeps the last request it processes (`PATCH /users/me`, no version, no precondition, `users` has no revision column).
An opt-out that times out and an older opt-in still on its way can therefore end with Insights **on**; with F-6 the profile was
already deleted and would be computed again later. No enforceable ordering exists without a server design (a revision or
precondition). Not created here. The PRIV-01 interface stays truthful: an unanswered change is shown as **unconfirmed** with the
value the server reports, in both languages (PR #107 tests, unchanged).

## 6. Qualification

| Case | Where | Result |
|---|---|---|
| Stored opt-in / opt-out | `persona-computer.service.spec` | written / nothing read, nothing written |
| Unknown person, non-boolean value | same | treated as not taking part |
| Nightly eligibility | same | only participants written; skipped ones not logged as failures |
| Admin recompute and view | `personas.controller.spec` | 409 for an opted-out person; leftover profile not shown; non-admins refused |
| Change during processing | service spec | nothing written |
| Existing profile after opt-out | `users.service.spec` | deleted with the switch-off, same transaction; a failed deletion fails the request |
| Repeated updates | users spec | each switch-off deletes, harmlessly |
| Delayed / ambiguous outcomes, account replacement, en/es | PR #107 web tests (unchanged, 492 pass) | unconfirmed shown truthfully; no other person's values |
| Sharing surfaces | code inspection (§2) | no consumer; F-11 held locally |

| Check | Result |
|---|---|
| API suite | 1308/1308 tests; one suite cannot load the native `bcrypt` module from the shared install, also on PR #107. Branch coverage 69.4% (global gate 80%, already failing on `main`) |
| Web suite | 492/492, unchanged |
| Mutation | 11/11 noticed (`evidence/mutation-check.txt`) |

**Database cases, specified, not executed (BLOCKED: no database is authorised in this mission):**
DB-1 a switch-off committing while a computation holds `FOR SHARE`: the switch-off waits, then deletes the new row;
DB-2 a computation starting after an uncommitted switch-off: it waits, re-checks, writes nothing;
DB-3 switch-off and deletion roll back together; DB-4 account deletion removes the profile (existing `ON DELETE CASCADE`).

## 7. Activation restrictions

Do not correct F-1 to F-3 without a product activation decision; before activation, DB-1 to DB-4 must pass on an isolated database.
Do not add an administrator override.

## 8. Residual register (not touched)

STAT-01 (statistics read `req.user.sub`), LANG-01 and the heartbeat findings stay open as recorded by PRIV-01. SEC findings stay with SEC-01.
