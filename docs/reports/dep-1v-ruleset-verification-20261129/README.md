# DEP-1V: isolated GitHub ruleset verification

**Status:** COMPLETE, with one open cleanup item (§10). **Nothing was activated on Noetia. Waiting for independent Product Architecture review.**
**Date:** 2026-11-29 · **Authorization:** PO execution authorization DEP-1V (isolated verification, no production access).
**Labels:** **[M]** measured in this session, against the scratch repository only · **[D]** GitHub documentation, or prior reports DEP-1A/1B · **[U]** unverified.

## Summary

1. **V-4, the decisive test, PASSES [M].** With the required check failing, the PO's Ruleset 2 bypass did **not** allow a merge. Five merge paths were refused, including `gh pr merge --admin` (the explicit bypass) and GraphQL `mergePullRequest`. All returned *"Required status check … is failing"*.
2. **A `User` bypass actor is accepted on a personal repository [M].** Read-back returns `current_user_can_bypass: pull_requests_only`. This closes the main open question in DEP-F1.
3. **Bypass is per ruleset [M].** With Ruleset 2 active, Ruleset 1 still refused direct pushes, force pushes and deletion. `pull_request` mode did not grant direct pushes either (*"Cannot update this protected ref"*).
4. **V-7 is UNVERIFIED.** Only one GitHub identity exists. The PO and the agent are the same login (`Carloskfe`), so **in production, Ruleset 2 cannot tell the agent apart from the PO**. Identity separation stays an **activation gate** for Ruleset 2.
5. **Three new findings affect the production design (§11):**
   - **F-V1:** the REST merge endpoint applies the bypass **without any opt-in**.
   - **F-V2:** `mergeable_state` reads `blocked` even when the PO can merge.
   - **F-V3:** GitHub adds a new default to the PR rule, `require_extra_approval_for_unattributed_changes: true`. It had no observable effect here.
6. **X-1 [M]:** pinning a required check to `integration_id: 15368` (GitHub Actions) stops a user-posted status from satisfying it. The DEP-1A Ruleset 1 design depends on this.
7. **Cleanup is blocked [M].** Deleting the repository needs the `delete_repo` token scope, which the agent's token lacks. As §10 of the authorization requires, I did **not** expand credentials. **The PO needs to delete the repository (§10).**
8. **Noetia was not touched [M]** (§12).

---

## 1. Scratch repository identity

| Item | Value [M] |
|---|---|
| Name | `Carloskfe/dep1v-ruleset-verification-scratch` |
| URL | https://github.com/Carloskfe/dep1v-ruleset-verification-scratch |
| Repository ID | `1476691986` |
| Owner / type | `Carloskfe` (user id `218467394`), personal account |
| Visibility | public (free rulesets) |
| Created | 2026-11-29T14:11:08Z |
| Actions | **disabled** at repository level (`enabled: false`), 0 workflows |
| Secrets / webhooks / Environments | 0 / 0 / 0 |
| Content | synthetic one-line text files only (`README.txt`, `control.txt`, `v4.txt`, `n1.txt`). No Noetia code, configuration or reports |
| Default branch | `default-holder`, so `main` is **not** the default branch. GitHub always refuses to delete the default branch, and that refusal would have masked the `deletion` rule in V-2 |

**Preflight [M]:** I read the DEP-1A report (PR #92) and the DEP-1B report (PR #93, HEAD `ae72784`). `gh` was authenticated as `Carloskfe` with scopes `repo, workflow, read:org, gist`, and had admin on both repositories. The name returned 404 before creation; the account owned only `noetia` and `autoguildx`. Before every settings operation, a guard checked the triple *(id 1476691986, full name, owner)* and stopped on any mismatch. It passed every time.

## 2. Accepted Ruleset 1 configuration (`main-baseline`, id 28338029)

Submitted payload (`evidence/rs1.json`). It is the DEP-1A §3.1 design with one difference: the required check is the synthetic context `dep1v/synthetic`, with **no** `integration_id`, so that statuses posted through the API can satisfy it.

```json
{"name":"main-baseline","target":"branch","enforcement":"active",
 "conditions":{"ref_name":{"include":["refs/heads/main"],"exclude":[]}},
 "bypass_actors":[],
 "rules":[{"type":"deletion"},{"type":"non_fast_forward"},
  {"type":"pull_request","parameters":{"required_approving_review_count":0, "...all false"}},
  {"type":"required_status_checks","parameters":{"strict_required_status_checks_policy":false,
    "required_status_checks":[{"context":"dep1v/synthetic"}]}}]}
```

The read-back has the same fields, plus defaults the server added [M]:
- `pull_request.required_reviewers: []`
- `pull_request.allowed_merge_methods: ["merge","squash","rebase"]`
- **`pull_request.require_extra_approval_for_unattributed_changes: true`** (F-V3)
- `required_status_checks.do_not_enforce_on_create: false`

`current_user_can_bypass: never` for the admin owner.

## 3. Accepted Ruleset 2 configuration (`main-po-updates-only`, id 28338042)

```json
{"name":"main-po-updates-only","target":"branch","enforcement":"active",
 "conditions":{"ref_name":{"include":["refs/heads/main"],"exclude":[]}},
 "bypass_actors":[{"actor_type":"User","actor_id":218467394,"bypass_mode":"pull_request"}],
 "rules":[{"type":"update"}]}
```

GitHub accepted this on the first attempt, with no substitution [M]. The read-back is identical, with `current_user_can_bypass: pull_requests_only`. The administrator-role alternative (`RepositoryRole`, id `5`, `pull_request`) was tested **separately**, then reverted (§8). The final state is the `User` design.

## 4. API read-back evidence (V-8)

| Read-back | Result [M] | File |
|---|---|---|
| Ruleset 1 after creation | matches submission plus the defaults in §2 | `11-rs1-readback.json` |
| Ruleset 2 after creation | identical | `31-rs2-readback.json` |
| Effective rules on `main` | `deletion`, `non_fast_forward`, `pull_request`, `required_status_checks` → 28338029; `update` → 28338042 | `32-effective-rules-main.json` |
| End-of-test list | exactly the two rulesets, both `active` (the temporary X-1 ruleset was deleted) | `95-final-list.json` |
| End-of-test normalized diff, submitted vs read-back | **no difference** for either ruleset, after removing the server-added defaults listed in §2. This is after Ruleset 2 went User → `[]` → User → admin role → User | `96-*.json`, `97-*.json` |

## 5. Results V-1 to V-8

Every attempt below was made as `Carloskfe`, the repository owner and admin. Full output is in `evidence/`.

| Test | What was attempted [M] | GitHub response [M] | Result |
|---|---|---|---|
| Control C-1 | direct push to `main` **before** any ruleset | accepted (`58e26b0..ef1133f`) | baseline |
| **V-1** | `git push` fast-forward; REST `PATCH git/refs/heads/main` (`force=false`); REST `PUT contents` on `main` | refused: GH013, 422, 409. *"Changes must be made through a pull request"*, *"Required status check … is expected"* | **PASS** |
| **V-2** | `git push --force`; REST ref update `force=true`; `git push :main`; REST `DELETE git/refs/heads/main` | refused: *"Cannot force-push to this branch"*, *"Cannot delete this branch"* (GH013 / 422). Control C-2: deleting an unprotected branch was accepted | **PASS** |
| **V-3** | PO REST merge of PR #1 with a passing check, Ruleset 2 active | **merged** (`b969431`), `merged_by: Carloskfe`. Rule-suite log: `bypass` | **PASS** |
| **V-4** | PR #1 with **no** status, then with a **failing** status, Ruleset 2 bypass available: REST merge (merge and squash), `gh pr merge --admin`, GraphQL `mergePullRequest`, `gh pr merge --auto` | all refused. Pending: *"…is expected"* (405). Failing: *"…is failing"* (405, or GraphQL UNPROCESSABLE). `--auto`: *"Auto merge is not allowed"* (repository setting). PR not merged; `main` unchanged | **PASS** |
| **V-5** | same PR after a `success` status | merged, as in V-3 | **PASS** |
| **V-6** | with **both** rulesets active, repeat V-1 and V-2 | all refused. The messages now also include *"Cannot update this protected ref"* (Ruleset 2), so `pull_request` mode does not cover direct pushes | **PASS** |
| **V-7** | merge or bypass by an unauthorized identity | **not executable**: no second identity exists, and I created none. Proxy N-1 below | **UNVERIFIED** |
| **V-8** | read-back after creation and after every change | matches (§4) | **PASS** |

**Proxy N-1 for V-7 [M].** I emptied Ruleset 2's bypass list (a stricter setting), then had the PO try to merge PR #2 with a passing check. REST merge and `gh pr merge --admin` were both refused with *"Cannot update this protected ref"*. The `update` rule therefore does refuse an actor that is not on the bypass list, **admin included**. What N-1 does not show is how GitHub treats a *different* identity: a GitHub App, a collaborator, or a bot.

## 6. Does Ruleset 2's bypass affect Ruleset 1?

**No [M].** In V-4, the bypass removed only the `update` restriction. The refusal message lists only the failing check, and Ruleset 1's check still blocked the merge by both REST and GraphQL. In V-6, every Ruleset 1 rule still applied to the bypass actor. This matches the documented behaviour that bypass lists belong to a single ruleset [D], and it is now measured.

## 7. Personal-repository compatibility

| Question (DEP-1B §6) | Finding [M] |
|---|---|
| `User` actor accepted on a personal repository | **Yes** |
| `pull_request` mode with the `update` rule | **Works.** Merging through a PR bypasses `update`; direct pushes do not |
| Which merge calls honour the bypass | REST `PUT /pulls/{n}/merge` and GraphQL `mergePullRequest` both do. **Neither needs an explicit opt-in** (F-V1). Auto-merge is disabled at repository level, so it was not testable |
| Audit trail | Each bypassed merge shows up as `result: bypass` in rule suites (`90-rule-suites.json`). Refused attempts show `fail` |
| `mergeable_state` | `blocked` even for a PO who **can** merge (F-V2) |

## 8. Administrator-role fallback

`RepositoryRole` id `5` (admin) with `pull_request` mode was **accepted** [M], and read back with `pull_requests_only`.

| Case | Result [M] |
|---|---|
| A-1/A-2: failing check, then REST merge / `--admin` | refused (*"…is failing"*) |
| A-3: passing check | merged (`8dc5b18`), logged as `bypass` |

On this repository its behaviour equals the `User` actor. The difference is scope: the role covers **every** admin, including any added later; the `User` actor covers only the PO. Since `User` is accepted, the fallback is **not needed**.

## 9. Remaining limitations

1. **V-7 unverified:** a single identity (above). **Identity separation (DEP-1A §7) remains a hard activation gate for Ruleset 2.** Until the agent stops using the PO's login, Ruleset 2 lets the agent merge, because GitHub sees the PO.
2. Required checks were satisfied by **commit statuses**. Noetia CI produces Actions **check runs**. X-1 shows that `integration_id` binding is enforced against statuses; I did not test a real Actions check run, because workflows were forbidden here.
3. Tests used the REST and GraphQL APIs and `gh`. The **web UI** merge button and its bypass checkbox were not exercised.
4. Not tested: `strict` mode (off in Phase 1), merge queue, auto-merge (off in Noetia), tag rules.
5. F-V3's new default had no effect with 0 required approvals. Its effect under other settings is [U].
6. This was observed on 2026-11-29 on a public personal repository. GitHub may change ruleset behaviour later.

## 10. Cleanup result — **INCOMPLETE, PO action required**

- All test cases are complete or explicitly UNVERIFIED. The report and evidence are saved outside the scratch repository: in this branch, and in the agent's scratchpad.
- Deletion was attempted once, after the identity guard passed: `DELETE /repos/Carloskfe/dep1v-ruleset-verification-scratch` → **HTTP 403** *"Must have admin rights to Repository"*. The CLI hint was *"needs the `delete_repo` scope"*.
- As §10 of the authorization requires, I did **not** run `gh auth refresh -s delete_repo` and made **no** other credential change. The repository **still exists**: unarchived, public, with Actions disabled, synthetic content only, two rulesets, and closed PR #3.
- **PO step:** open *Settings → General → Danger Zone → Delete this repository* for **`Carloskfe/dep1v-ruleset-verification-scratch`**, confirm repository ID **1476691986** via `gh api repos/Carloskfe/dep1v-ruleset-verification-scratch -q .id`, and delete it. Then confirm `gh api repos/Carloskfe/dep1v-ruleset-verification-scratch` returns 404. The repository holds no secrets, so leaving it up for a while carries no exposure.

## 11. Recommended final production ruleset design

**Ruleset 1 (`main-baseline`):** adopt the DEP-1A §3.1 payload unchanged, including `integration_id: 15368` on every required check (X-1 shows that this is what stops anyone with status-write access from forging a check). Two additions:
- Send `require_extra_approval_for_unattributed_changes` **explicitly** as `false`, and check it in the read-back, so the payload states every parameter (F-V3). If the PO prefers GitHub's default, record `true` deliberately.
- Read-back pass condition: `current_user_can_bypass: never` for the owner.

Ruleset 1 needs no other condition and can be activated independently, as DEP-1A planned.

**Ruleset 2 (`main-po-updates-only`):** **the design is confirmed. Do not reject it.** V-4 passed, so the bypass cannot skip Ruleset 1's checks. Keep the **`User`** actor (`218467394`, `pull_request`) rather than the admin role. Activation conditions:
1. **Identity separation must be complete first** (DEP-1A §7 option 2). Then repeat V-7 against the real agent App, on a scratch repository or as a negative test in the activation sequence. Before separation, Ruleset 2 adds no control against the agent.
2. **F-V1:** every merge by the PO identity is a silent bypass of `update`. Anything holding that identity (the agent today, any token or connector) can merge without a confirmation step. This strengthens gate 1; it does not change the design.
3. **F-V2:** tooling and runbooks must not treat `mergeable_state == "blocked"` as "cannot merge" once Ruleset 2 is active. Use the merge call's own refusal message instead.
4. Use the rule-suite `bypass` entries as the release audit trail.

## 12. Confirmation: Noetia and production untouched

| Check | Before [M] | After [M] |
|---|---|---|
| `Carloskfe/noetia` rulesets | `[]` | `[]` |
| Effective rules on `main` | `[]` | `[]` |
| Classic branch protection | "Branch not protected" | "Branch not protected" |
| Environments | 0 | 0 |
| `main` SHA | `8f2f294` | `8f2f294` |
| Latest workflow runs | — | none new (latest CI 2026-11-25, `a169e7c`) |

- No SSH, server, Docker, SQL, staging or production access.
- No secrets or tokens created.
- No paid services used.
- No changes to Noetia settings, source, workflows or Environments.
- PRs #64 and #78–#93 were not modified. This report is a **new** branch based on #93's HEAD `ae72784`, so it only adds documentation.
- Every settings write targeted repository ID `1476691986`.
- No Noetia merge, and no deployment.

**STOP for independent Product Architecture review.** The PO keeps final authority over activation.
