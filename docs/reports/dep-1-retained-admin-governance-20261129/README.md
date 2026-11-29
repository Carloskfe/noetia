# DEP-1: governance update under the retained-administrator model

**Status:** COMPLETE (documentation only). **Waiting for independent Product Architecture review.**
**Date:** 2026-11-29 · **Authority:** PO decision of 2026-11-29, *"Retain Claude Code's administrator-level GitHub access"*.
**Mission ID:** none assigned. This file uses a descriptive name; the PO may assign an ID.
**Base:** stacked on #95 (`d875cce`) so the DEP-1A/1B/1V/1I reports it cites are in the tree. **Never retarget to `main`.**
**Labels:** **[M]** measured in this session (read-only) · **[V]** observed in DEP-1V (#94) · **[D]** from the DEP-1A/1B design reports · **[U]** unverified · **[P]** proposal.

## 1. The PO decision and what it supersedes

| Item | New status |
|---|---|
| **DEP-1I** (#95, GitHub App identity design) | **SUPERSEDED** by the PO decision. The report is kept unchanged as an investigation record, apart from a supersession banner added on this branch |
| **DEP-1I-A** (scratch-only App verification) | **CANCELLED / SUPERSEDED** at the PO setup gate. The Phase 1 preflight and Phase 2 instructions (#95 comment 7259311317) are historical only. **Nothing was created [M]:** `Carloskfe/dep1i-app-verification-scratch` is 404, App slug `noetia-claude-agent` is 404, `~/.config/noetia-agent-app/` does not exist; the account owns only `noetia` and `autoguildx` |
| DEP-1A §7 (identity separation), steps 10–11 of its activation sequence; DEP-1B §10 | **Superseded** (§3) |
| Agent GitHub authentication | **Retained unchanged [M]:** `gh` and Git use the `Carloskfe` OAuth token (scopes `repo`, `workflow`, `read:org`, `gist`; no `delete_repo`) from the GNOME keyring. Nothing was revoked, rotated or modified |
| Independent PA review | **Unchanged and still required** |

**Admin access is not authorization.** Holding the owner's administrator token gives no standing authority to merge, deploy, change repository settings, modify secrets, or pass any STOP gate (§4).

## 2. Control reassessment

Under this model, GitHub sees **one identity**: every action by the agent is indistinguishable from an action by the PO. Two facts follow:
- **Every GitHub-side control is admin-mutable.** The agent's token could edit, disable or delete it. A control is "effective" only in the sense that it blocks any action that does **not first change a setting**, and changing a setting is itself STOP-gated (§4).
- **Audit records do not distinguish the agent from the PO.** The security log, ruleset history and deployment approvals all show `Carloskfe`.

**Classes:**
- **E-ID:** effective **regardless of GitHub identity**; it binds the server, the runner or every actor alike.
- **E-ADM:** binds **everyone, including the admin**, unless a setting is changed first. Effective against accidents and against unintended actions.
- **PROC:** relies only on procedural compliance; GitHub cannot tell the agent from the PO here.

| # | Control (source) | Class | Why |
|---|---|---|---|
| C-1 | Ruleset 1: no direct push, force push or deletion of `main` (DEP-1A §3.1) | **E-ADM** | Empty bypass list; refused for the admin [V V-1, V-2] |
| C-2 | Ruleset 1: PR required | **E-ADM** | Same |
| C-3 | Ruleset 1: required checks pinned to `integration_id` 15368 | **E-ADM** | A failing check blocks even `--admin` and GraphQL merges [V V-4]; user-posted statuses can't satisfy it [V X-1]. Strongest GitHub-side control left |
| C-4 | **Ruleset 2** (only the PO may update `main`) | **PROC; no separation value** | The bypass actor *is* the agent's identity. The REST merge applies the bypass silently [V F-V1], so it adds no friction for the agent; it only adds `mergeable_state: blocked` noise [V F-V2]. Its DEP-1B activation gate (identity separation, V-7) **can no longer be met** |
| C-5 | Environment `production`, required reviewer = PO (DEP-1A §4) | **E-ADM as a second step; PROC as an approval** | It changes "merge = deploy" into "merge **and** approve = deploy": an accidental merge no longer deploys by itself. But the agent can approve through `POST …/pending_deployments` as the PO, so **an approval record does not prove a human acted** [D] |
| C-6 | Environment admin bypass (force deploy) disallowed | **E-ADM** | Blocks deploying without an approval step; a setting change re-enables it |
| C-7 | Deployment branches = Selected `main` (F-B1) | **E-ID** | Branch policy applies to every run, whoever pushed it |
| C-8 | Key only in the Environment; repository secret deleted (DEP-1A step 8) | **E-ID** against branch workflows; **PROC** against the agent | Workflows on other branches can no longer read the key. The admin token can still write repository or Environment secrets through the API |
| C-9 | Key fingerprint and host fingerprint checks in `cd.yml` (DEP-1B §7) | **E-ID** | Run on the runner, no GitHub identity involved |
| C-10 | Exact SHA = tip of `main`; server lock, clean tree, fast-forward, migration and env-file guards (DEP-1B §3) | **E-ID** | A runner/server check; but a workflow edit merged to `main` could remove it (C-15) |
| C-11 | Concurrency group, `flock`, stale-run refusal | **E-ID** | Same |
| C-12 | Ruleset 3 guarding `refs/heads/staging` (DEP-1I Q5 / F-A7) | **E-ADM** | Now **more important**: with retained admin, the agent can still create `staging`, and `cd-staging.yml` on 12 branches would run as root on production with the repository secret. Ruleset 3 or deleting the repository secret (C-8) closes it |
| C-13 | **DEP-1C forced-command deploy key** | **E-ID** | A stolen or misused CI key could only redeploy the tip of `main`. **The strongest remaining control. Priority rises** |
| C-14 | Token lacks `delete_repo` [M][V] | **E-ID** (scope) | The agent can't delete repositories. Everything else an admin can do remains possible |
| C-15 | Workflow-change review (DEP-1A §10) | **PROC** | The token's `workflow` scope means the agent can author `.github/workflows` changes; only the PO's review before merge controls them |
| C-16 | Draft status, "DO NOT MERGE" titles, SHA-pinned merges, PA review, STOP gates | **PROC** | Conventions |
| C-17 | Attribution of GitHub writes | **PROC (detective only)** | Same login for both. Attribution relies on the agent's PR comments and reports and its `Co-Authored-By` trailers |
| C-18 | Claude Code permission rules | **Absent today [M]** | `.claude/settings.local.json` (tracked) allows `Bash(git push *)`; no `deny` or `ask` rules exist in project or user settings. See P-2 |

**Summary:**
- **Still effective:** C-1/2/3, C-6, C-7, C-9–C-11, C-12, C-13, C-14 hold against accidents, and against any action that skips a settings change. C-7, C-9–C-11, C-13 and C-14 hold regardless of identity.
- **Procedural only:** C-4, C-5 (as approval evidence), C-8 (against the agent), C-15–C-17.
- **Lost entirely:** the DEP-1A "after separation" column. Agent merges and agent deployment approvals **cannot be prevented by GitHub**; only C-3 (failing checks) and C-5 (an explicit second step) slow them.

## 3. Effect on the DEP-1A/1B activation sequence [P]

No existing PR is changed here. When DEP-1B (#93) is next revised under its own authorization:
1. **Keep** steps 0–9 of DEP-1A §8 (Ruleset 1 → Environment → new key → workflow → reject/approve → delete repository secret → remove old key).
2. **Drop** step 10 (GitHub App) as superseded.
3. **Step 11 (Ruleset 2): recommend not adopting it (D-1).** It provides no separation and adds noise.
4. **Add Ruleset 3** (`staging` creation/update/deletion, no bypass) before or with step 1, or advance step 8. Either closes F-A7.
5. **Raise DEP-1C** (forced-command key, runner `ssh` with pinned `known_hosts`) to the next production-protection mission after activation.
6. Rewrite DEP-1B §10 and the DEP-1A §10 "after separation" column to the classes above. Negative tests N-5/N-6 (agent refusals) become **not applicable**: they would pass only because of conventions.

## 4. Operating rules for the agent (procedural; binding per the PO decision)

1. **Explicit instruction required.** Each of these needs a PO instruction naming the action and its target (PR number **and** SHA, ruleset, Environment or secret name):
   - merge to `main`; approve or reject a deployment; re-run or dispatch a workflow that deploys;
   - any change to repository settings, rulesets, Environments, secrets or variables, collaborators, Apps or tokens, visibility, or webhooks;
   - creating a `staging` branch or pushing directly to `main`.

   Mission approval alone is not enough.
2. **Never use bypass.** No bypass of any kind (`--admin`, the bypass checkbox, disabling or editing a ruleset to get a merge through) without an explicit break-glass instruction that names it. Record every use.
3. **Never approve deployments.** The agent does not call `pending_deployments`. The PO approves in the GitHub UI.
4. **A blocked state is not a defect.** When a gate or control refuses an action, the agent reports and stops. It never works around a refusal through another endpoint or by changing a setting.
5. **Record every GitHub write.** Each write (push, PR, comment, merge, settings call) goes into the mission report or a PR comment, so attribution survives the shared login (C-17).
6. **STOP gates and independent PA review are unchanged.** Passing tests, a commit, a merge or a deploy completes nothing by itself.
7. **Gates win over tools.** When the token permits something a gate forbids, the gate wins.

## 5. Residual risks

| ID | Risk | Sev. | Note |
|---|---|---|---|
| RA-1 | Compromise of the agent's VM or OS user exposes the **owner's admin token**: settings, secrets and rulesets can be changed, and malicious code can be merged and deployed | **High** | The agent's user is in `docker` (root-equivalent) [M, DEP-1I]. 2FA does not protect an issued OAuth token |
| RA-2 | **Prompt injection.** On a public repository, anyone can write issues, PR comments and branch content that the agent reads while holding an admin token | **High** | Mitigated only by rules 1–4 and P-2 |
| RA-3 | Deployment approvals and merges cannot be proven human | Medium | C-5, C-17 |
| RA-4 | F-A7: `staging` push runs as root on production | **High until C-12 or C-8** | Unchanged from DEP-1I |
| RA-5 | Host shared folders (`Downloads`, `VMShare`) readable by the agent | Medium | PO keeps sensitive files out of them [M, DEP-1I] |

## 6. Proposals and PO decisions

| # | Decision | Recommendation |
|---|---|---|
| D-1 | Adopt Ruleset 2 anyway? | **No.** No separation value; noise (F-V2) |
| D-2 | Ruleset 3, or advance step 8, to close F-A7? | **Ruleset 3**, in the same settings window as Ruleset 1 |
| D-3 | Raise the priority of DEP-1C? | **Yes**, next after activation |
| P-1 | Close #95 as superseded, or keep it open as a Draft record? | Keep it open as a Draft until PA has reviewed this PR, then close it **without merging**. The report stays reachable through the branch |
| P-2 | Add Claude Code `ask` rules for `gh pr merge*`, `gh api *merge*`, `gh api *rulesets*`, `gh api *environments*`, `gh api *pending_deployments*`, `gh secret *`, `gh variable *`, `git push * main`, `git push *:main`, `git push * staging`; and stop auto-allowing `git push *` | **Yes**, as a speed bump. Not a security boundary: the agent can edit its own settings files [U whether the harness gates that], and other commands could reach the API. Needs its own PO instruction |
| P-3 | Record the operating rules (§4) in `CLAUDE.md` (Engineering Mission Governance) in a later docs change | Yes, after PA review of this text |

## 7. Changes and scope compliance

**This branch changes:**
- adds this report;
- adds a one-paragraph supersession banner to the top of the DEP-1I report. The rest of that report is unchanged.

**Not done:**
- No GitHub App, repository, key, token, credential or installation was created.
- No authentication was revoked, rotated or modified.
- No repository settings, rulesets, Environments, secrets or variables were changed.
- No existing PR was edited, retargeted, merged or closed. The only change to an existing PR is a pointer comment on #95.
- No workflow or application change. No merge, deployment, SSH, SQL or production operation.

**Checks run:** GETs against the GitHub API (repository, app slug, repository list, token scopes); local reads of the Claude Code permission files and the key directory.
**Tests:** none applicable (documentation only).

**STOP for independent Product Architecture review.** The PO retains final authority over deployment protection activation and any settings change.
