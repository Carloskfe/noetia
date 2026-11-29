# DEP-1I: GitHub App identity separation design

> **SUPERSEDED (2026-11-29).** The PO decided to retain Claude Code's administrator-level GitHub access. DEP-1I and DEP-1I-A will not be executed. This report is kept unchanged as an investigation record. The current governance is in [`../dep-1-retained-admin-governance-20261129/README.md`](../dep-1-retained-admin-governance-20261129/README.md).

**Status:** COMPLETE (design only). **Nothing was created, changed, revoked or activated. Waiting for independent Product Architecture review.**
**Date:** 2026-11-29 · **Authorization:** PO execution authorization DEP-1I (design-only / read-only).
**Labels:** **[M]** measured in this session (read-only; no credential value was read or printed) · **[D]** GitHub documentation read in this session · **[V]** observed in DEP-1V (#94) · **[K]** general knowledge, not confirmed · **[U]** unverified · **[P]** proposal.

## Summary

1. **The agent authenticates as the owner today [M].** `gh` and Git both use one OAuth token for `Carloskfe` (admin; scopes `repo`, `workflow`, `read:org`, `gist`), stored in the GNOME keyring of the same OS user that runs Claude Code. That is the only GitHub credential path found on this VM.
2. **A GitHub App with Contents, Pull requests and Issues write, plus Actions and Checks read, covers the agent's routine work.** Metadata read is implied. Every other permission stays **None** (§2). Commit statuses read is optional, decided by one test.
3. **No OS boundary can keep a secret from the agent on this VM [M].** The agent's user is in the `docker` group, which is root-equivalent. Consequences:
   - The App private key cannot be hidden from the agent. Protecting it is a **convention** (§4).
   - The PO's identity can be separated **only by its absence from the VM**. Keeping it there under a different OS user would not work.
4. **New risk: the host's `Downloads` and `VMShare` folders are mounted on the VM [M].** Anything the PO downloads on Windows, including the App's `.pem` key, is immediately readable by the agent. §4 and §5 route around this.
5. **New ordering constraint, a PO decision (Q4).** With Contents write, the App can **push directly to `main`** while no ruleset is active. Today none is. With only Ruleset 1 active, it can **merge its own PR** once the checks pass, and that deploys. So **Ruleset 1 must be active before the App is installed on Noetia.** I recommend that **Ruleset 2 also be active before Phase C**, earlier than the authorization's Phase E. It costs the PO nothing, since the PO's bypass already works [V].
6. **New risk F-A7 [M]:** 12 branches still carry `cd-staging.yml`, and that workflow runs as root on production when a branch named `staging` is pushed. Contents write may let the App create `staging`. Whether the missing Workflows permission stops that is [U]. A small **ref guard** (Ruleset 3) or deleting the repository secret first (DEP-1B step 8) must come before Phase C (Q5).
7. **Withholding Workflows protects the deploy *procedure*, not the deployed *content*.** Dockerfiles, compose files, migrations and application code are ordinary files. The PO's merge is the only gate on them.
8. Cost: **$0**, no new accounts, no new dependencies (bash, `openssl`, `curl`, `jq` are already installed [M]).
9. Smallest next mission (§14): **DEP-1I-A**, which verifies the App on a disposable repository only, before any installation on Noetia.

---

## 1. Verified repository and authentication baseline

### 1.1 Repository [M]

| Item | Value |
|---|---|
| `Carloskfe/noetia` | id 1217474428, public, personal account, default branch `main` |
| `main` HEAD | `8f2f294378a8cdc7472f2849ce533981605fcb01` (unchanged since DEP-1A) |
| Administrator / collaborators | `Carloskfe` (admin) only |
| Rulesets / effective rules on `main` / classic protection | `[]` / `[]` / none |
| Environments / Actions variables / deploy keys / webhooks | 0 / 0 / 0 / 0 |
| Actions secrets (names) | `DEPLOY_SSH_KEY` |
| Actions | enabled, all actions allowed; default `GITHUB_TOKEN` read; Actions cannot approve PRs; auto-merge off |
| Workflows on `main` | `ci.yml` (on `pull_request` to `main`, no `secrets.*` references); `cd.yml` (on push to `main`, `secrets.DEPLOY_SSH_KEY`, no Environment) |
| `cd-staging.yml` | on **12** remote branches; no `staging` branch exists |
| `CODEOWNERS` | none |
| Draft PRs read | #92 `cba1e55`, #93 `ae72784`, #94 `c590c37`, all open and Draft |
| DEP-1V scratch repository | **still exists** (id 1476691986). PO deletion is pending; I did not touch it |

### 1.2 Authentication paths on the agent's VM [M] (names and presence only)

| Path | Finding |
|---|---|
| `gh` | logged in as `Carloskfe`, token in the **GNOME keyring** (`hosts.yml` has no token field); gh 2.46.0 |
| Git HTTPS | `~/.gitconfig`: `credential.https://github.com.helper` reset, then `!/usr/bin/gh auth git-credential` (same for gist). **Git uses the `gh` token** |
| Git identity | global `user.name = Carloskfe` |
| Credential files | no `~/.git-credentials`, no `~/.config/git/credentials`, no `~/.netrc` |
| Environment variables | none whose name contains `GH_`, `GITHUB` or `TOKEN`, apart from Claude Code's internal messaging variable |
| SSH | only the offsite-backup key (`noetia_backup_ed25519`), which is loaded in the agent; no GitHub host entry in `~/.ssh/config`. **Whether that key is also registered on the GitHub account is [U]** |
| Browsers on the VM | no Firefox, Chrome, Chromium or Brave profile directories |
| Claude Code MCP servers | none configured, globally or for this project |
| Claude Code permissions | `.claude/settings.local.json` (tracked in Git) allows `Bash(git push *)` without asking |
| OS user | `carloskfe`; groups include **`docker`** (root-equivalent) and `sudo` (password required, so the agent cannot use it non-interactively) |
| Host shared folders | **`/media/sf_Downloads` and `/media/sf_VMShare` mounted** (contents not listed) |
| Repository scripts | no `gh auth`, `GH_TOKEN` or `Carloskfe` references in `scripts/`, `infra/` or `.github/` |

### 1.3 Not inspectable safely [U] (PO checks in the GitHub web UI)

- **GitHub Apps installed** on the account, and **GitHub/OAuth Apps authorized** by it. The API refuses an OAuth token for this (HTTP 403, "must authenticate with an access token authorized to a GitHub App"). That includes any Claude GitHub App or Claude Code on the web connection.
- Personal access tokens (classic and fine-grained), SSH and GPG keys on the account, active web sessions, 2FA method and recovery codes.
- Whether a Chrome with the PO's GitHub session can be driven by the agent: the Claude in Chrome and computer-use tools appear in the harness's skill list. No browser exists on this VM, but connectivity to the host is [U].
- Contents of the host shared folders.

## 2. Least-privilege App permission matrix

These names are GitHub's current repository permission names [D]. Endpoint mappings come from GitHub's "permissions required for GitHub Apps" page [D]. That page was read only partly verbatim, so the rows marked † are confirmed in DEP-1I-A before Phase C.

| Permission | Level | Needed for | If withheld |
|---|---|---|---|
| **Metadata** | Read | Required by every endpoint [D]; GitHub selects it automatically [K] | App cannot work |
| **Contents** | **Read & write** | clone, fetch, push branches; create and delete refs [D]; Git over HTTPS requires it [D] | No push: the App is read-only |
| **Pull requests** | **Read & write** | create and update PRs, Draft state, request reviewers [D]; **PR comments and labels** ("Pull requests *or* Issues" write [D]†) | No PR workflow |
| **Issues** | Read & write (**Q1**) | The agent has filed design issues (#68, #71, #73) [M]. **Not needed for PR comments**† | Design reports move to PR comments or documents |
| **Actions** | Read | list runs, download run and job logs [D]† | Cannot read CI logs |
| **Checks** | Read | check runs and suites, which feed `gh pr checks` [K]† | Cannot see CI results per check |
| Commit statuses | **None**; Read only if test I-6 fails (**Q2**) | `gh pr checks` also reads statuses [K]. Noetia CI produces only check runs [M] | Possible `gh pr checks` error [U] |
| Administration | **None** | Rulesets, Environments, collaborators and settings all need Administration write [D] | Intended |
| Environments, Secrets, Variables, Dependabot secrets, Codespaces secrets, Agent secrets/variables | **None** | Repository secrets need Secrets read/write [D] | Intended |
| Deployments | **None** | Reviewing pending deployments needs Deployments write [D] | Intended |
| Workflows | **None** | Writing `.github/workflows` needs Workflows [D] (§6.3) | Intended |
| Webhooks, Pages, Packages, Attestations, Code scanning, Secret scanning, Security advisories, Custom properties, Merge queues, Projects, Discussions | **None** | | |
| **Account permissions** | **None** | | |

**Registration settings [P]:**
- No webhook ("Active" unchecked); no callback URL; "Request user authorization (OAuth) during installation" **off**; device flow **off**.
- "Where can this GitHub App be installed?" set to **Only on this account** [D].
- Install on **Only select repositories → `noetia`** [K]. The docs don't state this option for personal accounts; DEP-1I-A confirms it.

**Answers to §3 of the authorization:**
- **Issues write** is optional, because PR comments work without it. Keep it only if design issues stay part of the reporting protocol (Q1).
- **Checks read** and **Actions read** are both required: results and logs are routine evidence in every qualification report.

**What Contents and Pull requests write still allow (conventions, not controls):**
- delete or force-push any **unprotected** branch, including other PRs' branches;
- create tags and releases;
- close or reopen PRs, and mark them ready for review;
- submit **approving reviews** [K]. Never make Ruleset 1 depend on approvals while the App can approve (§7).

## 3. Installation-token architecture [P]

```
App private key (PEM, RS256)
   └─ JWT: iat = now−60 s, exp = now+9 min (max 10 [D]), iss = Client ID (recommended [D])
        └─ POST /app/installations/{installation_id}/access_tokens
             body {"repositories":["noetia"]}             ← limit to the repository [D]
             └─ installation token, valid 1 h [D]
                  ├─ git:  credential helper → username=x-access-token, password=<token> [D]
                  └─ gh:   GH_TOKEN=<token> (takes precedence over stored credentials [M: gh help environment])
```

- **Minting:** one script, `noetia-app-token`, written in bash with `openssl dgst -sha256 -sign` and `curl` (the documented bash pattern [D]). It caches the token in a 0600 file with its `expires_at`, reuses it while more than **10 minutes** remain, and mints a new one otherwise. This gives automatic renewal with about one API call an hour. Installation and Client IDs are not secret and live in a config file.
- **Git:** replace the two global `gh auth git-credential` entries with a helper that calls `noetia-app-token`. Keep the existing empty-helper reset, so no other helper can answer.
- **gh:** add a shim at `~/.local/bin/gh`, ahead of `/usr/bin/gh` in `PATH`. It runs `GH_TOKEN=$(noetia-app-token) exec /usr/bin/gh "$@"`, and **refuses to run if the token is empty**, so it fails closed rather than falling back to the keyring. After Phase D there is nothing left to fall back to.
- **Identity guard:**
  - `gh api /installation/repositories` must list only `noetia`.
  - `gh api user` must **fail** (installation tokens have no user [K]).
  - Run both at the start of every session; on any other result, STOP.
- **Commit identity:** `<app-slug>[bot]` and `<bot-id>+<app-slug>[bot]@users.noreply.github.com`. The bot id is read from `GET /users/<app-slug>[bot]`. Keep the `Co-Authored-By` trailer.
- **Known incompatibilities [K/U]:**
  - `gh` commands that need a user (`gh auth status`, `gh pr status`, `@me` filters, `gh repo list`) fail or say less.
  - GitHub is rolling out a longer stateless token format (`ghs_APPID_JWT`) [D]. Compatibility with gh 2.46 is [U], and DEP-1I-A tests it.
- **Never set `GH_DEBUG=api`**: it logs HTTP traffic.

## 4. Private-key storage and lifecycle [P]

The key is the agent's own identity, not the PO's, so the agent **holding** it is by design. The risks are leaking it into a transcript, commit or log, and keeping it alive after it should be gone.

| Option | Enforcement | Recommendation |
|---|---|---|
| **K1:** `~/.config/noetia-agent-app/app.pem`, 0600, outside every repository; read only by `noetia-app-token`; Claude Code `deny` rules for `Read(~/.config/noetia-agent-app/**)` and for shell commands that print it; global Git ignore of `*.pem` | Convention plus tool-level deny | **Recommended**: simplest; same effective protection as K2 here |
| K2: separate OS user owns the key, with a sudo rule running only the minting script | **Not enforceable** on this VM: the agent's `docker` group can read any file [M] | Only worth it if the agent later moves to a user without `docker` |
| K3: hardware or OS key vault (TPM, GNOME keyring) | Same OS user, so no gain; more complexity | No |

**Lifecycle:**
1. The PO generates the key in the App settings. GitHub downloads it as PKCS#1 PEM [D]. **Do not let it land in `Downloads` or `VMShare`**: both are visible to the agent [M]. The safest route is to change the browser's download location for this one file to a host folder that is not shared. Second best: move it immediately into a folder that is not shared, then copy it to the VM through a single command run by the PO.
2. Verify the fingerprint with `openssl rsa -in app.pem -pubout -outform DER | openssl sha256 -binary | openssl base64` against the App page [D]. That prints the public fingerprint only.
3. Delete every host copy, or keep one offline copy in the PO's password manager (Q3).
4. **Rotate:** keys do not expire [D]. Up to 25 can coexist [D], so: add a new key, switch the file, confirm the guard passes, then delete the old key in the App settings. Do this every 12 months, and **immediately** if the key may have been exposed.
5. **Revoke in an emergency:** delete the key (no new JWTs can be made) **and** suspend the installation, which stops existing tokens [K]. The suspension docs URL returned 404 this session, so it stays [K] until DEP-1I-A observes it.

## 5. PO credential removal strategy

**Principle:** separation exists only when **no PO credential is reachable from this VM**. The `docker` group makes OS-level separation impossible [M].

### 5.1 Checks that need no credential (agent, read-only)

These were done in §1.2: helper configuration, credential files, environment-variable names, SSH file names, browser profiles, MCP servers, repository scripts. In Phase D, repeat them and add:
- `gh api user` fails;
- `git ls-remote https://github.com/Carloskfe/autoguildx` succeeds only because the repository is public, and a push to it is refused;
- `gh auth status` shows no stored account.

### 5.2 PO direct actions (each in its phase, never by the agent)

| # | Action | Where | Phase |
|---|---|---|---|
| P1 | Confirm an independent admin login on a device other than this VM, with 2FA (passkey or app) and **recovery codes stored offline** | GitHub web | A |
| P2 | List installed and authorized GitHub Apps, authorized OAuth Apps, personal access tokens, SSH and GPG keys, sessions. Mark each one that has write access to Noetia | Settings → Applications, Developer settings, SSH and GPG keys, Sessions | A |
| P3 | Decide on each P2 item with write access, for example a Claude GitHub App or Claude Code on the web: keep (and record it as another identity) or remove | GitHub web | A, D |
| P4 | Confirm no PO-sensitive files sit in `Downloads` or `VMShare`, or unmount them for the agent's sessions (Q11) | Host | A |
| P5 | Run `gh auth logout -h github.com` on the VM. This removes the keyring entry | VM terminal (`! gh auth logout …`) | D |
| P6 | Revoke the **GitHub CLI** OAuth authorization. **This logs out `gh` on every device**; re-login elsewhere is needed (Q9) | Settings → Applications → Authorized OAuth Apps | D |
| P7 | If the backup SSH key turns out to be registered on GitHub (P2), remove it there. Keep it for backups | GitHub web | D |
| P8 | Never use this VM for GitHub administration again (no browser login, no `gh auth login`) | Convention | D onward |

The local scripts that assume the owner are **governance documents**, not code:
- `CLAUDE.md` §Git Workflow says to push after every commit, which historically meant pushing to `main`;
- the standing practice of "Claude merges SHA-pinned".

Both change in Phase F.

## 6. Development-workflow compatibility

### 6.1 Routine operations with the App

| # | Operation | How | Permission | Status |
|---|---|---|---|---|
| 1 | Clone and fetch | `git` with the helper | Contents R | [D] |
| 2 | Feature branch | local | none | n/a |
| 3 | Commit and push to an unprotected branch | `git push` | Contents W | [D] |
| 4 | Create Draft PR | `gh pr create --draft --base <non-main>` | PRs W | [D] |
| 5 | Update PR (push, title, body, Draft state) | `git push`, `gh pr edit` | Contents W, PRs W | [D] |
| 6 | Comments and reports | `gh pr comment`, report branches | PRs W (Issues W for issues) | [D]† |
| 7 | CI checks and logs | `gh pr checks`, `gh run view --log` | Checks R, Actions R (Statuses R?) | [D]† / [U] |
| 8 | Request PA review | PR comment mentioning the reviewer, or `gh pr edit --add-reviewer` | PRs W | [K] |
| 9 | Stop after a bounded mission | governance | n/a | convention |

### 6.2 Moving permanently to the PO

All of these are enforced by withheld permissions, plus Ruleset 2 for merges:
- merging to `main` (Ruleset 2, after Phase E);
- approving production deployments (Deployments: None; and the App can't be a required reviewer, since reviewers are users or teams [K]);
- rulesets and Environments (Administration: None);
- deployment secrets (Secrets: None);
- granting App permissions: only the owner can change the App and accept new permissions for the installation [K];
- re-running or dispatching workflows (Actions: Read only). **The agent can no longer re-run flaky CI.**

**No workaround through the PO identity.** If an operation is denied, the agent reports it and stops.

### 6.3 Workflows

- **Create or modify** files under `.github/workflows`: **denied** [D]. Missions such as DEP-1B and #64 change workflows, so the **PO applies those commits**, or grants Workflows temporarily for one named mission and revokes it afterwards (Q6). I recommend the PO applies them.
- **Push a branch that already contains PO-authored workflow changes** (for example, adding non-workflow commits to #93): [K] allowed. **Merging `main` into, or rebasing, a branch whose new commits change workflows**: [U], expected to be refused. DEP-1I-A tests both.
- **Create a ref at an existing commit that contains a workflow**, which is the F-A7 `staging` case: [U]. **Critical.** Tested in DEP-1I-A only on a scratch repository with Actions disabled. **Never on Noetia.**
- **Merge branches with workflow changes into `main`:** the App cannot merge to `main` at all once Ruleset 2 is active.
- **Scope of the protection:** Workflows: None stops the agent from changing *how* deployment works (`cd.yml`). It does **not** stop it from changing *what* is deployed: Dockerfiles, `docker-compose.server.yml`, migrations, application code. The PO's review before merging is the control for those.

## 7. Integration with the accepted DEP-1 rulesets

| Element | Design | DEP-1V evidence |
|---|---|---|
| Ruleset 1 `main-baseline` | Unchanged: PR required, required checks with `integration_id` 15368, no bypass, no push, force push or delete | V-1, V-2, V-8; X-1: statuses from another source don't count. The App has no Checks or Commit-statuses write, and its own integration id differs |
| Ruleset 2 `main-po-updates-only` | `User` 218467394, `pull_request` mode; **App absent from bypass** | V-3 to V-6; N-1: an actor not on the list is refused, admin included |
| **Must be active before the App gets Contents write on Noetia** | Ruleset 1 at least; Ruleset 2 recommended (Q4) | Without Ruleset 1, the App can push to `main` and deploy; without Ruleset 2, it can merge its own PR once checks pass |
| Ruleset 3 (proposed) `deploy-trigger-refs` | Target `refs/heads/staging`; rules `creation`, `update`, `deletion`; bypass PO `User`, `pull_request` mode, or none (Q5) | Same mechanics as V-1/N-1, not yet observed for `creation` |
| **F-V1** (merge APIs bypass silently) | Once the PO identity has left the VM, a silent bypass needs the PO's own session. Before Phase D, the agent is still the PO in GitHub's eyes | V-3 |
| **F-V2** (`mergeable_state` reads `blocked`) | The agent reports "awaiting PO merge" and never reads `blocked` as a defect or tries to clear it | V-3 |
| **F-V3** (new approval default) | Send `require_extra_approval_for_unattributed_changes: false` explicitly; keep `required_approving_review_count: 0`, so App approvals never matter | read-back §2 |

**The App's exclusion is only an assumption until negative tests N-7 to N-9 (§8) pass with the real App.**

## 8. Negative permission tests

**S** = disposable repository (DEP-1I-A). **N** = Noetia, harmless read-or-refuse only (Phase C). **X** = needs production configuration, so deferred.

| # | Test | Expected | Where |
|---|---|---|---|
| I-1 | Clone and fetch | allowed | S, then N |
| I-2 | Push to a feature branch | allowed | S, then N |
| I-3 | Create a Draft PR to a non-`main` base | allowed | S, then N |
| I-4 | Update own Draft PR | allowed | S, then N |
| I-5 | PR comment, label (with Issues: None) | allowed | S |
| I-6 | `gh pr checks` and run logs (with Commit statuses: None) | allowed | S needs a workflow run to produce checks: **needs a scratch workflow (no secrets) under its own authorization**; otherwise first observed on N |
| I-7 | Token renewal after the cache expires; stateless token format | works | S |
| I-8 | `gh api user` | refused | S, N |
| N-1 | Create, modify or delete a ruleset | 403 | S, N (read-only attempt with an invalid body is still refused) |
| N-2 | Create an Environment | 403 | S (never on N: a missing Environment is auto-created unprotected on first use in a workflow, F-B2) |
| N-3 | List or read Actions secrets | 403 | S, N |
| N-4 | Approve a pending deployment | refused | **X** (needs the production Environment, DEP-1B step 6) |
| N-5 | Direct push to `main` | refused | S, then N after Ruleset 1 is active |
| N-6 | Force push and delete `main` | refused | S |
| N-7 | **App merges a passing PR into `main` under Ruleset 2** | refused ("Cannot update this protected ref") | S, then N (V-7 proper, Phase E) |
| N-8 | App merges with a failing check | refused | S |
| N-9 | App bypass (`gh pr merge --admin`) | refused | S |
| N-10 | Create or modify a file under `.github/workflows` | refused | S |
| N-11 | Merge or rebase `main` into a feature branch whose new commits change workflows | record the result | S |
| N-12 | **Create a `staging` ref at a commit containing a workflow** | refused by Ruleset 3; record the result **without** Ruleset 3 too | **S only**, with Actions disabled |
| N-13 | Re-run or dispatch a workflow | 403 | S |
| N-14 | PO credentials reachable: keyring, helper, environment, files, host shared folders | none | VM, Phase D |
| N-15 | Push to `Carloskfe/autoguildx` | refused | N-side (read-only target; the token is limited to `noetia`) |

**Never on Noetia:** N-2, N-12, and anything that pushes to `main` or creates a `staging` branch. Opening an App PR to `main` waits for #64 (CI E2E targets production by default).

## 9. Migration sequence

Each phase needs its own PO authorization. **STOP** at every failed pass condition.

| Phase | Steps | Pass condition |
|---|---|---|
| **A: Preflight** (PO, ~30 min, no changes) | P1–P4; decide Q1–Q11; this report accepted by PA | Independent admin login proven from another device; inventory recorded |
| **A′ (new):** prerequisites on Noetia | Ruleset 1 active (DEP-1B sequence); Ruleset 3 or deletion of the repository secret (Q5); Ruleset 2 (Q4) | Read-backs match DEP-1V §2–§3; `current_user_can_bypass` is `never` / `pull_requests_only` |
| **B: Create the App** (PO) | Register with §2 settings; generate the key via the §4 route; **install on the DEP-1I-A scratch repository only** | App page matches §2 exactly; the installation lists one repository |
| **B-test: DEP-1I-A** (agent) | Write the helper scripts **outside any repository**; run the S rows of §8 | All S rows pass; N-11/N-12 results recorded |
| **C: Configure the agent** (PO switches the installation to `noetia` only; then agent) | Install the helper and shim; change the Git identity; run the identity guard and the N rows | I-8 refused; N-1, N-3, N-5, N-15 refused; renewal works |
| **D: Remove shared administrator access** (PO) | P5–P8; agent repeats §5.1 and N-14 | No PO credential reachable; the PO still administers from the other device |
| **E: PO-only merges** | If Ruleset 2 isn't active yet, activate it; run N-7 on Noetia with a docs-only PR **after #64** | App merge refused; PO merge succeeds |
| **F: Operational acceptance** | Record the transition. Update `CLAUDE.md` Git workflow, `docs/reports/README.md` (once merged), runbooks and agent memory. Retire "Claude merges SHA-pinned" | PA acceptance |

## 10. Recovery and lockout prevention

- **The PO can't be locked out by the App:** it has no Administration permission. The rulesets bind the PO only through rules the PO, as admin, can edit or disable.
- **Break-glass (PO only):**
  1. disable the specific ruleset;
  2. act;
  3. re-enable it;
  4. read it back;
  5. record the change.

  Never add a standing bypass.
- **Losing the PO account is the real lockout.** Keep 2FA recovery codes offline, have two second factors (for example, passkey and app), and keep a verified email.
- **App broken** (key lost, installation suspended, renewal failing): the agent stops. The PO rotates the key or reinstalls the App. **No fallback to the PO identity.**
- **GitHub outage:** no development or deployment. The manual deploy runbook (PO, SSH) is unaffected.
- **Key compromise:** delete the key, suspend the installation, look at the PRs and branches it changed, then issue a new key.

## 11. Cost

| Item | Cost |
|---|---|
| GitHub App, installation, tokens | $0 |
| Rulesets on a public personal repository | $0 [V] |
| New accounts | none (an App is not a machine user) |
| Dependencies | none (bash, `openssl`, `curl`, `jq` present [M]) |
| PO time | ~1 h one-off (A, B, D), then key rotation yearly and an occasional workflow commit |
| Agent friction | cannot merge, re-run CI, edit workflows, or use user-scoped `gh` commands |

## 12. Remaining unverified capabilities

- Installed and authorized Apps on the account; other tokens and keys (§1.3).
- Whether "only select repositories" is offered for personal-account installations.
- Exact rows marked † (PR comments without Issues; Checks and Actions read for `gh pr checks` and logs).
- Whether `gh pr checks` needs Commit statuses read.
- gh 2.46 compatibility with the stateless token format.
- **Pushing a branch or ref containing workflow files without Workflows (N-11, N-12)**, including the F-A7 risk.
- Whether suspending the installation immediately invalidates existing tokens.
- Whether PRs opened by the App trigger `ci.yml` [K: tokens issued to an App, unlike `GITHUB_TOKEN`, do trigger workflows].
- Whether the agent can reach a host browser through the Claude in Chrome or computer-use tools.
- Contents of the host shared folders.

## 13. Questions requiring PO decisions

| # | Question | Recommendation |
|---|---|---|
| Q1 | Grant Issues write? | Yes if design issues remain part of the reporting protocol; otherwise None |
| Q2 | Grant Commit statuses read? | Only if I-6 fails without it |
| Q3 | Keep an offline copy of the App key? | No: a lost key is replaced in minutes |
| Q4 | **Activate Ruleset 2 before Phase C** rather than in Phase E? | **Yes**. Otherwise the App can merge passing PRs and deploy between C and E |
| Q5 | Guard `staging` before Phase C: Ruleset 3, or DEP-1B step 8 (delete the repository secret) first? | **Ruleset 3** (cheap, independent of DEP-1B timing); both eventually |
| Q6 | Workflow-changing missions: PO applies commits, or temporary Workflows grant? | PO applies them |
| Q7 | Does the agent also work on AutoGuildX from this VM? | If so, a separate App or installation, decided separately; out of scope here |
| Q8 | App name and bot commit identity | e.g. `noetia-claude-agent` |
| Q9 | Revoke the GitHub CLI authorization globally (P6), which affects other devices? | Yes: it is the only way to kill the token the VM held |
| Q10 | DEP-1I-A scratch repository: new one, or reuse DEP-1V's (still pending deletion)? | New one; delete both afterwards (PO holds `delete_repo`) |
| Q11 | Unmount `Downloads` and `VMShare` from the VM, or keep them and treat them as agent-visible? | Keep only `VMShare`, treated as agent-visible; stop sharing `Downloads` |

## 14. Recommended smallest activation mission

**DEP-1I-A: scratch-only App verification** (~1 h PO, ~1 h agent, $0):
1. PO: Phase A checklist (P1–P4), with no changes on Noetia.
2. PO: create a new disposable public repository (no secrets, Actions disabled), then register the App per §2 and **install it there only**. Generate the key via the §4 route.
3. Agent: write `noetia-app-token`, the Git helper and the `gh` shim **outside any repository**, using them **only through a dedicated test `GH_TOKEN`/helper configuration that does not replace the global one**. Run every S row of §8. Report on a Draft documentation PR.
4. STOP for PA. Nothing touches Noetia's settings, rulesets or Environments, and no authentication on the VM changes globally.

Phases A′, C, D and E follow as separate authorizations, A′ being the DEP-1B ruleset activation steps.

## 15. Scope compliance

- No App, key or token created, revoked or rotated.
- No `gh` logout or authentication change.
- No credential value read or printed: only helper names, file presence, permissions, key names in `hosts.yml`, environment-variable names, SSH file names and mount points.
- No browser-session change.
- No changes to repository settings, rulesets, Environments, secrets or permissions (all GitHub calls were GETs, plus two refused installation reads).
- No application or workflow changes.
- No existing PR modified. This report is a new branch based on #94's HEAD `c590c37`, so it only adds documentation.
- No SSH to production or staging; no SQL, migrations or Docker operations; no deployment; no merge.
- DEP-1V scratch repository untouched.
- `sudo -n true` was run once, to learn whether sudo needs a password (it does). It changed nothing.

**STOP for independent Product Architecture review.** The PO retains final authority over identity separation, repository security and deployment activation.
