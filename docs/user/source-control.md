# Source control

T3 Code integrates with GitHub, GitLab, Forgejo, Gitea, Bitbucket, Azure DevOps, GitCafe, Cursor Origin, Linear, and Jira Cloud to clone/publish repos, review and merge pull requests, manage issues, and watch CI.

## Connect an account

Install Git and authenticate on the machine running your T3 Code server (for remote environments, do this on the remote machine), then click **Rescan** in **Settings → Source control & issues**.

| Host                               | Setup                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **GitHub**                         | 1) Save a token in **Settings → Source control & issues → GitHub**, 2) set `GH_TOKEN` (`GH_ENTERPRISE_TOKEN` + `GH_HOST` for Enterprise), or 3) sign in with [GitHub CLI](https://cli.github.com/) 2.81.0+ (`gh auth login`; use `--hostname` for Enterprise). Pick accounts or disable hosts in Settings when multiple `gh` logins exist.                                                                                |
| **GitLab**                         | Install [GitLab CLI](https://gitlab.com/gitlab-org/cli) and run `glab auth login`.                                                                                                                                                                                                                                                                                                                                        |
| **Forgejo / Gitea**                | Install [`fj`](https://codeberg.org/forgejo-contrib/forgejo-cli) (`fj --host https://your-server auth add-token`) or [`gt`](https://gitea.com/gitea/cli) 2.0+ (`gt auth login --host https://your-server`; it replaces the archived `tea`, so sign in again). Prefers `fj`, falls back to `gt` (use `gt` for subpath-hosted servers). Use full URLs when multiple servers exist.                                          |
| **Bitbucket**                      | Save a repo/project/workspace **Access token** or **Atlassian email + API token** (with repo/PR read-write, `read:user:bitbucket`, `read:workspace:bitbucket`) in **Settings → Source control & issues → Bitbucket**, or set `T3CODE_BITBUCKET_ACCESS_TOKEN` / `T3CODE_BITBUCKET_EMAIL` + `T3CODE_BITBUCKET_API_TOKEN` in the server env (or [`service.env`](./background-service.md#configure-the-service-environment)). |
| **Azure DevOps**                   | Install [Azure CLI](https://learn.microsoft.com/en-us/cli/azure/), run `az extension add --name azure-devops`, then `az login`.                                                                                                                                                                                                                                                                                           |
| **GitCafe**                        | Save a token in Settings, set `CAFE_TOKEN` (+ `CAFE_HOST`), or install `@gitcafe/cli` and run `cafe auth login --host https://git.cafe/api`. Line comments are not yet supported; stack merges/updates are native.                                                                                                                                                                                                        |
| **Cursor Origin**                  | Install [Origin CLI](https://cursor.com/docs/origin/cli) and run `origin auth login` (`origin auth setup-git` if push prompts for credentials). Uses private HTTPS repos; GitHub-mirrored PRs stay on GitHub.                                                                                                                                                                                                             |
| **TanStack Source** (private beta) | Set `T3CODE_FEATURE_FLAGS=tanstack_source` and restart the server. Save a token in Settings, set `SRC_TOKEN`, or run `src auth login --web`. Supports live CI logs, private PRs on public repos, and issues.                                                                                                                                                                                                              |

> Note: Git `push` and `clone` still require Git SSH/HTTPS credentials on the server, separate from API tokens.

> Note: With several `gt` servers and no `fj` login, `owner/repo` and newly published repositories go to `gt`'s default server (`gt config set default_host https://your-server`). With several `gt` accounts on one server, pick one with `gt auth switch <user> --host https://your-server`. If an SSH remote uses a different host name than the server's web address, run `gt config set ssh_host <ssh-host> --host https://your-server`.

### Gerrit

Open **Settings → Source Control → Gerrit** in the environment that owns your repository.
Save the Gerrit server URL and an HTTP username and password or token, then test the connection.
When editing a saved connection, leave both HTTP credential fields blank to keep its saved credentials.
Use HTTPS when available: HTTP does not encrypt credentials or protect the downloaded commit hook.
When you select a Gerrit project and clone it over HTTP, T3 Code uses the saved HTTP credentials.
This clone does not use the server machine's Git proxy or custom CA configuration, or proxy and CA
environment variables. It uses Git's default certificate trust. If your network requires a proxy or a
custom CA, use SSH for the clone or configure the default trust and a direct connection. Later Git fetches
use the server machine's existing Git and SSH configuration separately.
To select a project for SSH cloning, configure the SSH host, port, and SSH username on the
connection. The SSH username is separate from the HTTP username. Selected Gerrit clones use a private
sibling directory before publication. If the destination already exists or publication fails, the clone
reports the private checkout path. Inspect both paths before moving the checkout manually. The clone
installs the server's `commit-msg` hook. Git runs that hook when you commit,
so use a server you trust; HTTP does not protect the hook from changes in transit. An SSH checkout
needs a configured SSH host associated with the Gerrit server. If the remote is ambiguous, T3 Code
cannot safely infer its project.

#### Copy a saved credential to configured terminal Git

Saving HTTP credentials does not sync them to terminal Git. To copy one, run this inside the HTTPS
checkout on the **T3 server machine**, as the server's OS user, not on a remote client:

```sh
'<T3-LAUNCHER>' gerrit copy-terminal-credential --base-dir '<T3-HOME>' \
  --installation 'https://review.example.com/' --environment-id '<ENVIRONMENT-ID>'
```

Replace the launcher and home as described below. The environment ID is in
`<T3-HOME>/userdata/environment-id`. It targets `origin`; use
`--remote <name>` for another remote. It copies only this repository/account credential through stdin
to an already configured secure helper. It does not contact Gerrit or change Git configuration or remotes.

Identify the launcher and home from the server's launch command or service configuration:

- **Packaged/custom install:** use the absolute CLI path belonging to that installation. `command -v t3`
  on the server can locate a candidate, but verify it against the installation you launched. Check
  `'/absolute/path/to/t3' gerrit copy-terminal-credential --help`; if unavailable, that binary is too old.
  Use its configured `--base-dir` or `T3CODE_HOME`. Only the default install uses `$HOME/.t3`.
- **Dev worktree:** replace `'<T3-LAUNCHER>'` with
  `node '/absolute/server-checkout/apps/server/src/bin.ts'`. Use
  `--base-dir '/absolute/server-checkout/.t3'`, unless the dev runner was started with another
  `--home-dir`. The dev runner's home flag is `--home-dir`; this CLI command's flag is `--base-dir`.
  Use the same Node installation as the dev server. Keep the working directory in the target Git
  checkout, not the T3 source checkout.

The home is the **parent of `userdata`**, not `userdata` itself. Its `userdata/environment-id` gives
the `--environment-id`; this ID is not a secret. Do not
inspect the secrets directory to locate the home. Quote paths with spaces; in POSIX single-quoted
arguments, spell an embedded apostrophe as `'\''`. The command rejects a different environment ID.

Linux requires an existing system-installed `git-credential-libsecret` and an unlocked Secret Service
keyring. Native Windows, macOS, Git Credential Manager, shell helpers, and plaintext `store` are not
supported. WSL uses the Linux implementation only when T3, Git, libsecret, and Secret Service run inside
one distribution; no credential moves to Windows or another distribution.

Before copying, inspect locally (never post output from custom helpers that may contain secrets):

```sh
git remote get-url --all origin
git remote get-url --push --all origin
git config --show-origin --get-regexp '^credential\.'
git config --global --get credential.useHttpPath
```

The prerequisites are one absolute libsecret executable without arguments, global
`credential.useHttpPath=true` without a matching false override, and an exact repository-scoped HTTP
username. Find the helper path using your system's package tooling; no path is assumed. The following
is **configuration syntax to review**, not a command to run or a block to append blindly:

```gitconfig
[credential]
    helper = /absolute/package-provided/path/git-credential-libsecret
    useHttpPath = true
[credential "https://review.example/gerrit/a/team/repo"]
    username = your-http-username
```

Replace the example URL with the exact remote, including any reverse-proxy path. Review helper entries
from every config origin first: Git sends successful credentials to all matching helpers. Do not
silently clear a chain, append another helper, or delete unrelated host/account rules. Global path
matching affects other repositories, which may need their own path-scoped credentials. It is required
because pathless lookups can retrieve credentials saved for another path. No setting is changed by the
copy command. Conflicting rules require manual review, not a plaintext fallback.

The command rejects trailing/repeated path slashes, encoded paths, URL rewrites, other URL-scoped
credential rules, and differing fetch/push URLs instead of guessing. It never fixes or converts SSH
remotes. The template contains no password. Re-run it for each repository after password rotation.
Removing the T3 connection does not remove the keyring copy or revoke the Gerrit password. Remove the
repository/account entry in your keyring application when no longer needed; revoke or rotate the HTTP
password in Gerrit if required. No RPC or agent MCP tool exports this credential.

Gerrit changes appear in **Pull requests** like reviews from any other host. A change shows its
votes, submit requirements, topic, and work-in-progress and private state. You can vote, set the
topic, mark it ready or work in progress, and make it private or public. The regular review actions
submit, abandon, restore, and rebase the change, and comments on the whole change post as
patch-set-level comments. On web and desktop, choose a patch set and a comparison base to read an
earlier revision; mobile shows the current patch set.

To upload, open **Upload commit for review** from the command palette or the thread's Git actions
(Git sheet on mobile). It pushes HEAD to `refs/for/<branch>` as a new change or as a new patch set of
an existing one, with an optional topic, reviewers, CC, work in progress, or private flag. Like
`git push origin HEAD:refs/for/<branch>`, this also uploads any parent commits Gerrit does not
have yet. The commit needs a Change-Id footer. The uploaded change is linked to the thread.

The `commit-msg` hook adds the Change-Id when you commit. If a checkout is missing it, choose
**Install hook** in **Settings → Source Control → Gerrit** (in the upload sheet on mobile). T3 Code
installs the pinned official hook and never replaces an existing one. Installing it does not fix
existing commits; amend them to add a Change-Id.

If your server asks for signed pushes, save your GPG key passphrase in **Settings → Source Control →
Gerrit**. It is stored on the environment's server and is never shown again; use **Clear
passphrase** to remove it. Uploads sign the push with the checkout's Git signing key. Only OpenPGP
(`gpg`) signing is supported.

Agents use Gerrit through the `read_gerrit`, `act_gerrit`, and `upload_gerrit` tools. They can do
everything you can, including votes, reviewers, comments, submit, and abandon, with the saved
account; the thread's access mode is the only limit. `link_pull_request` and `watch_pull_request`
accept a Gerrit change number. Watched changes wake the thread like any other pull request.

Unavailable checks from the legacy checks integration (Gerrit 3.10.x only) do not mean that checks
passed. You can turn the integration off in the server settings.

## Start, clone, or publish a project

- **New project**: Run **New project** from the command palette (`Cmd/Ctrl+K`) or **Add Project** to initialize a new Git repo in `~/.t3/projects/<slug>` with a README, icon, and first commit (optionally creating a private GitHub repo).
- **Clone**: Use **Add Project** to pick a host (enable non-GitHub hosts in **Settings → Source control & issues**) or paste a Git URL or web page URL. Cloning runs in the background so you can draft your first prompt immediately; falls back to HTTPS if SSH auth fails, and to SSH if GitHub HTTPS auth fails. Enable **Clone into host folders** (**Settings → Threads**, or **Source control** on mobile) for `ghq`-style `<host>/<owner>/<repo>` paths.
- **Publish**: For a local repo without a remote, **Publish Repository** creates the remote, adds `origin`, and pushes commits.

## Review turn changes

A turn's diff shows only that turn's own edits, commits, and conflict fixes—excluding unrelated files brought in by a pull, merge, or rebase. Use the branch comparison to view everything changed against your base branch.

- **Commits view** (web/desktop): Switch the Diff pane source picker to **Commits** to inspect the latest 100 local commits one by one.
- **Commit links**: Links to local commits open in the Diff pane (follows **Settings → Diffs → Open pull requests in T3 Code**; `Cmd/Ctrl+Click` opens in browser).
- **Multi-repo projects**: Use the repository picker in the Diff pane and expand per-repo rows in thread details. See [Projects with several repositories](./multi-repo-projects.md).

## Create, review, and merge pull requests

- **Create**: Commit, push, and open PRs from a thread's Git actions. Configure AI-generated commit/PR writing style in **Settings → Source control & issues → Commits & pull requests** (**Repository conventions** or **Custom instructions**).
- **Review**: Open **Pull requests** to inspect diffs, comments, checks, commits, and request reviewers. Draft line comments stay local until submitted. If new commits are pushed while you review, click **Load new commits** before merging or submitting.
- **Saved views**: Save and update filter/sort setups under **Views → Save current view** (stored per device).
- **Mark files viewed**: Check off files in the **Code** tab to collapse them (reopens as **Changed** on new pushes). Syncs natively with GitHub; stored on your T3 Code server for other hosts.
- **Mobile**: Open **Pull requests** across environments (cached lists, details, guides, and diffs stay readable offline). Tap **Work on PR** to start a worktree thread on the PR's branch.
- **Quick actions & options**:
  - Enable **Remove agent credits when merging** in **Settings → Source control & issues** to strip recognized agent co-author/generated-by trailers on GitHub merge/squash commits (keeps human co-authors).
  - Hold `Shift` in the GitHub PR list (web/desktop) to drag-close multiple PRs (`Esc` cancels).
  - GitHub, GitLab, and Azure DevOps support auto-merge; GitHub also supports approving fork workflows and opening revert PRs.
  - Azure DevOps comments must be edited on the host site; Bitbucket cannot reopen declined PRs.

### Review guides (beta)

Turn on **Settings → Source control & issues → Review guides** to add a **Guide** tab to pull requests. Click **Write guide** to have Claude or Codex read the PR in a temporary read-only checkout and produce an ordered tour of the change (highlighting **Look closely** spots and grouping mechanical changes at the end).

- Customize emphasis/ordering via **Review guide instructions** in **Settings → Source control & issues** (project-overridable).
- On web, select lines in any stop to add review comments or ask an agent about that stop.
- Agents can also generate guides for multiple PRs when asked. Choose **Rewrite guide** from the PR's **⋯** menu after new pushes.

### Pull request sharing across environments

Disabled by default. In **Settings → Environments → Pull request sharing** (**Pull request routing** on mobile), opt in trusted environments to **Read PRs** or **Read and act** so review reads/actions can route through another connected environment signed into the same account on the same host (credentials never leave their machines). Enable on both source and target environments; only grant **Read and act** to environments you control.

## Linked pull requests and watching

Threads can link multiple PRs (even across repos on the same host). Creating a PR via Git actions, `gh pr create`, `glab mr create`, or an agent's `link_pull_request` links it automatically; manage links from **Linked items** or the command palette.
For a custom review URL, give the agent the full URL, repository path, and numeric review ID.
Without a supported hosting integration, the link is saved but its status cannot be tracked.

- **Agent PR tools**: Agents can read, open, update, comment on, and merge PRs in the thread's repo using your configured sign-in (refusing merges if the head moved since last read).
- **Watch / babysit a PR**: Ask an agent to watch or babysit a PR (or toggle it in **Linked items** / click the eye icon in thread details). The server polls every 2 minutes and wakes the agent on failed checks, passed required checks, new comments/reviews from others, conflicts, merge-queue drops, or merge/close.
  - Watched threads stay in the **Working** section while checks run (or until merge/close if the agent is waiting to act) and never auto-settle.
  - Watching stops automatically on merge/close, Stop, settle/archive, 10 comment-only wakes in a row, or 8 consecutive read failures. Subagents cannot watch PRs—the parent thread watches instead.

## GitHub stacks

The Pull requests page displays stack layer positions and navigation:

- **Merge stack**: Merges the selected PR and every open layer below it together, respecting branch rules and merge queues.
- **Rebase stack**: Updates remote branches bottom-to-top without modifying your local checkout (may rewrite history and restart checks).

## Issues

Open **Issues** from the sidebar utility row or **Open issues** in the command palette to browse, filter, search, save views, comment, edit, and transition issues across GitHub, GitLab, Azure DevOps, Forgejo, Linear, and Jira Cloud.

- **Linear**: Connect an API key in **Settings → Source control & issues** and bind one or more teams per project (supports multiple Linear accounts). Agents file new issues in the first bound team unless another is named. An issue linked by its full URL needs no binding: any thread, No project threads included, can open and change an issue from a connected workspace, as far as your Linear account allows.
- **Jira Cloud**: Connect your site (`yourteam.atlassian.net`), account email, and an [API token](https://id.atlassian.com/manage-profile/security/api-tokens) in **Settings → Source control & issues**, then bind Jira projects (supports multiple Jira sites and accounts). Issues move along their workflow's transitions; reactions and linked pull requests are not available, and new issues are filed as a Task. On a Jira Service Management issue, a comment is an **Internal note** the customer never sees unless you switch it to **Reply to customer** before sending.
- **Link to threads**: Click **Link to this thread** on an issue beside a thread (or let agents call `link_issue`) to track it in **Linked items**.
- Remote issue writes require the `source-control:write` scope.

## Troubleshooting

- **Not authenticated**: Run the host's CLI login on the server and click **Rescan** (for Bitbucket/tokens, verify Settings or server env vars).
- **GitHub verification fails**: Upgrade `gh` to 2.81.0+ or save a token in Settings.
- **Push fails**: Check Git SSH/HTTPS credentials separately from API auth.
- **Fork PR badge missing**: Set upstream with `git branch --set-upstream-to=<remote>/<branch>`.
