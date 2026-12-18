# The public repository — one-time setup

> Adapted from Draft's `docs/internal/PUBLIC_REPO_SETUP.md`: the public repository
> **github.com/amalgative/Sequence** is CI's home, the installers and update feeds are its
> GitHub Releases, the web version is its GitHub Pages site at **sequence.amalgative.com**,
> and copies already installed reach the new feeds through a redirect on
> `dl.amalgative.com`. This file is internal (`handoff/`, not in the public copy).
>
> Each step is marked **[assistant]** — an assistant session may run it once the owner
> has said go in chat (it changes repository settings, but holds no secret) — or
> **[owner]** — only the owner: secrets, DNS and the hosting account.

## The order

The workflows run the moment they exist on `main`, so settings that a run depends on come
first, and the ones that need `main` to exist (branch protection) come after the first push.

1. Actions settings (§1) — before the first push.
2. The secrets (§2) — before the first `v*` tag; the gate needs none.
3. Pages (§3) — before the first push, so the first gate on `main` can deploy.
4. The first push of the snapshot to `main` and the `v0.6.5` tag.
5. Branch protection (§4) — after the first push, once the gate has run once and its
   check name exists.
6. DNS (§5) — any time; the site is not reachable at the domain until it is done.
7. The redirect on `dl.amalgative.com` (§6) — after the first release has written the
   `updates-release`, `updates-rc`, and `updates-beta` feeds.

## §1 Actions [assistant]

The workflows use only GitHub's own actions (`actions/checkout`, `setup-node`, `cache`,
`upload-artifact`, `download-artifact`, `upload-pages-artifact`, `deploy-pages`), so only
GitHub-owned actions are allowed.

```sh
R=amalgative/Sequence
gh api -X PUT "repos/$R/actions/permissions" -F enabled=true -f allowed_actions=selected
gh api -X PUT "repos/$R/actions/permissions/selected-actions" -F github_owned_allowed=true -F verified_allowed=false

# The default token READ-ONLY; each workflow asks for more per job (only the two publish
# jobs and the Pages deploy do). And Actions may not approve pull requests.
gh api -X PUT "repos/$R/actions/permissions/workflow" -f default_workflow_permissions=read -F can_approve_pull_request_reviews=false
gh api -X DELETE "repos/$R/immutable-releases"

# Check
gh api "repos/$R/actions/permissions"
gh api "repos/$R/actions/permissions/workflow"
```

Pull requests from forks: keep GitHub's default, *"Require approval for first-time
contributors"* (Settings → Actions → General → "Approval for running fork pull request
workflows from contributors"). A fork's pull request never receives secrets whatever this
says, and the gate reads none.

⛔ Do NOT turn on **release immutability** (Settings → General → Releases, "Enable release
immutability"). It forbids changing a published release's assets, and the update feeds are
assets of the standing `updates-<channel>` releases that every publish REPLACES. A version's own
assets are already immutable by `publish.mjs`'s refusal.

## §2 Secrets [owner]

Repository secrets (Settings → Secrets and variables → Actions), by NAME only — never paste
a value into a session. Read by `linux.yml` and `windows.yml`'s build jobs only; no workflow
a pull request runs reads any.

| name | what | needed |
|---|---|---|
| `TAURI_SIGNING_PRIVATE_KEY` | the updater signing key's private half (key id `83e84bd295b481eb`) | yes: without it the bundles are unsigned, the run is red, and `publish.mjs` refuses them |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | its passphrase | yes, if the key has one |

In the owner's own terminal (each reads the value from a file or a silent prompt, not the
command line):

```sh
gh secret set TAURI_SIGNING_PRIVATE_KEY --repo amalgative/Sequence < ~/.amalgative-keys/sequence-updater.key
gh secret set TAURI_SIGNING_PRIVATE_KEY_PASSWORD --repo amalgative/Sequence
gh secret list --repo amalgative/Sequence        # names only — [assistant] may run this to check
```

⛔ Do NOT run `tools/setup-signing-key.sh` for the public repo — the key must be the SAME
key whose public half is `plugins.updater.pubkey` in `src-tauri/tauri.conf.json` (key id
`83e84bd295b481eb`), which 0.6.3 trusts. A different key strands every installed copy.

Not needed any more: the hosting secrets (`DREAMHOST_*`, `AMED_S3_*`). They live only in
the PRIVATE repository or local config; never add them to the public one.

## §3 GitHub Pages and the custom domain [assistant], then [owner] for DNS

The Pages source is **GitHub Actions** (`web-deploy.yml` uploads with
`upload-pages-artifact` and deploys with `deploy-pages`). For a site deployed by a workflow
GitHub IGNORES a `CNAME` file; the custom domain is the repository setting below.

```sh
R=amalgative/Sequence
gh api -X POST "repos/$R/pages" -f build_type=workflow             # create the site, source = Actions
gh api -X PUT  "repos/$R/pages" -f cname=sequence.amalgative.com  # the custom domain
gh api "repos/$R/pages"                                           # check: build_type workflow, cname, status

# After §5's DNS change has propagated and GitHub has issued the certificate
# (`gh api repos/$R/pages` shows "https_certificate": {"state": "approved"}):
gh api -X PUT "repos/$R/pages" -F https_enforced=true
```

Creating the site with `build_type=workflow` also creates the `github-pages` environment,
which by default deploys only from the default branch (`main`).

If `amalgative.com` is not yet verified for the organization (Organization settings → Pages →
Add a domain → `amalgative.com`), verify it so no other repository can claim a subdomain
pointing at GitHub.

## §4 Branch protection for `main` [assistant]

After the first push, once the gate has run on `main` at least once. The required check is
the gate job, whose name is **`npm run gate`**; 15368 is the GitHub Actions app.

```sh
gh api -X PUT repos/amalgative/Sequence/branches/main/protection --input - <<'EOF'
{
  "required_status_checks": { "strict": false, "checks": [ { "context": "npm run gate", "app_id": 15368 } ] },
  "enforce_admins": false,
  "required_pull_request_reviews": null,
  "restrictions": null,
  "allow_force_pushes": false,
  "allow_deletions": false
}
EOF
gh api repos/amalgative/Sequence/branches/main/protection        # check
```

## §5 DNS for sequence.amalgative.com [owner]

| record | name | value |
|---|---|---|
| CNAME | `sequence` (sequence.amalgative.com) | `amalgative.github.io.` |

Remove every other record for `sequence.amalgative.com` (its A and AAAA records to the old
web host). `dl.amalgative.com` is NOT changed — it keeps serving the old downloads and the
redirect below.

Check (any machine; [assistant] may run it):

```sh
dig +short sequence.amalgative.com CNAME     # amalgative.github.io.
dig +short sequence.amalgative.com           # GitHub Pages' addresses (185.199.108–111.153)
curl -sI https://sequence.amalgative.com/ | head -5
```

## §6 The redirect on dl.amalgative.com [owner]

Copies of Sequence up to 0.6.3 poll `https://dl.amalgative.com/sequence/beta/<target>-<arch>.json`;
that address is compiled into them. This file, put on `dl.amalgative.com` as
`sequence/.htaccess`, sends each of those requests to the same feed on GitHub
(`updates-release/<target>-<arch>.json`, plus `updates-rc` and `updates-beta`), which
`tools/publish.mjs` writes and 0.6.5+ release builds poll directly (`updates-release`). It is `dlRedirectHtaccess()` in `tools/releaseLayout.mjs`, and
`src/releaseLayout.test.ts` holds that this copy is byte-identical to it and that every
old feed address lands on the right new one.

```apache
# dl.amalgative.com/sequence/.htaccess
# Sequence's update feeds moved to GitHub Releases. Copies installed before 0.6.4
# poll sequence/<channel>/<target>-<arch>.json here; each request is sent to the same feed on
# GitHub. Generated by tools/releaseLayout.mjs (dlRedirectHtaccess); change it there.
RedirectMatch 302 "^/sequence/(beta|rc|release|dev)/((linux|windows|darwin)-[A-Za-z0-9_]+\.json)$" "https://github.com/amalgative/Sequence/releases/download/updates-$1/$2"

# The download pointer the old publisher wrote. amalgative.com's buttons read it from
# another origin until they are pointed at GitHub; nothing rewrites it any more.
<IfModule mod_headers.c>
  <Files "latest.json">
    Header set Access-Control-Allow-Origin "https://amalgative.com"
    Header set Cache-Control "no-cache"
  </Files>
</IfModule>
```

Steps:

1. **After** the first release has published to GitHub (so `updates-release` and `updates-beta`
   exist and name 0.6.5). Before then the redirect would send 0.6.3 copies to a 404, which
   they report as a failed check rather than "no update".
2. Download the current `sequence/.htaccess` from `dl.amalgative.com` and keep it (it is the
   rollback). Upload the text above in its place. Leave the old feed files and the version
   folders where they are: the redirect is matched before any file is served, and the
   version folders are what 0.6.3's own feed names.
3. Check ([assistant] may run these):

   ```sh
   curl -sI https://dl.amalgative.com/sequence/beta/linux-x86_64.json | grep -iE '^(HTTP|location)'
   #   HTTP/... 302
   #   location: https://github.com/amalgative/Sequence/releases/download/updates-beta/linux-x86_64.json
   curl -sL https://dl.amalgative.com/sequence/beta/windows-x86_64.json | head -c 300   # the 0.6.5 feed
   curl -sI https://dl.amalgative.com/sequence/0.6.3-beta/ | head -1                   # NOT redirected
   ```

## After the move — what is left on the old hosting [owner]

- `sequence.amalgative.com`'s old web host: nothing deploys there any more; remove it once
  §5 is done and the Pages site serves.
- `dl.amalgative.com` keeps the version folders (0.6.3 and earlier), the redirect and
  `sequence/latest.json` until `amalgative.com` is pointed at GitHub Releases.
- macOS: the Mac builds `v0.6.5` and publishes its bundles with `node tools/publish.mjs`
  run there, with `gh` logged in as the owner (it writes the `darwin-*` feeds into
  `updates-release`, `updates-rc`, and `updates-beta` and uploads to the same version's release).
