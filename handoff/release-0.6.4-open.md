# Sequence 0.6.4 B: release day for the first open-source release

Internal. `handoff/` is left out of the public snapshot (`tools/public-snapshot.mjs` EXCLUDE).
Written 2026-10-18 from `main` at `1fe33fcc` (Luke: "Plan the release day"). This is a plan. It
does not record what happened. ⚠ Re-measure every "today" line before you act on it. Each one
says how to measure it again.

**Who**
- **LUKE**: anything that needs his passphrase, his Apple or GitHub org access, billing, a push,
  a deploy, or his go.
- **SESSION**: prepares, verifies and dry-runs. A session never types the signing passphrase,
  never pushes, never passes `--yes` to `deploy-web.mjs`, and never starts an Action.
- **MAC**: the Redline Mac session on Luke's Mac (Luke types the passphrase and the Apple
  credentials).

Each step gives **who · command · checks · proof · rollback**.

---

## Rulings of 2026-10-18 (Luke)

- **When:** "Prepare now, release when ready" — sessions finish every session-side step now; Luke
  picks the day and does his steps (P7, P8, C1, S5/S6, B1, B2, U2, X2) in one sitting.
- **The tag (P9):** ~~(a) — disable the private `release.yml`, then tag privately; Mac script unchanged.~~
  **Superseded 2026-10-20 (Luke: "Yes, on main"):** `release.yml` on `main` is manual-only, so a
  tag push starts nothing, private or public. P9 is no longer needed: push the tag privately with
  nothing disabled; Mac script unchanged.
- **AppImage licences rehearsal (P10/S7):** BOTH — a local Ubuntu 22.04 container first, then one
  dispatched Linux build on the public repo's Actions as the final check.
- **Installers:** Windows and Linux on the public repo's Actions; macOS on the Mac (Luke's passphrase
  and Apple ID), as B1/B2 describe.

## 0. Facts that shape the plan (measured 2026-10-18)

| | today | re-measure with |
|---|---|---|
| Version | `version.json` 0.6.3, channel `beta`. The cut writes `0.6.4-beta`, tag `v0.6.4-beta`, shown as `0.6.4 B` | `cat version.json` |
| Live downloads | `latest.json` = `0.6.3-beta` with **five** keys: linux-appimage, linux-deb, linux-rpm, windows, **macos** | `curl -s https://dl.amalgative.com/sequence/latest.json` |
| Live update feeds | `beta/linux-x86_64`, `beta/windows-x86_64`, `beta/darwin-aarch64` all `0.6.3` | `curl -s https://dl.amalgative.com/sequence/beta/<target>.json` |
| Where installed copies look for updates | `https://dl.amalgative.com/sequence/beta/{{target}}-{{arch}}.json`, signed with key id `83e84bd295b481eb`. **Unchanged since `v0.6.3-beta`**: the only diff in `tauri.conf.json` reorders an icon line | `git diff v0.6.3-beta -- src-tauri/tauri.conf.json` |
| Public repo | `github.com/amalgative/Sequence` exists, is public, and is **empty** (size 0, no refs). Draft, Redline, Server and GeoK are also empty | `curl -s https://api.github.com/repos/amalgative/Sequence` |
| Public snapshot at `1fe33fcc` | **NOT READY**. (a) one excused owner-name form, `tools/generate-icons.mjs` (Draft's body text). (b) leak scan 0 hits. (d) `npm ci` passes, `npm run build` passes, `npm test` **6069 tests, 6033 pass, 2 fail, 34 skipped** | `node tools/public-snapshot.mjs <new-empty-dir>/Sequence --full` |
| Docs registry (`docs/sequence-0.6.4`) | **13** entries say "Flip to shipped when 0.6.4 is live". The brief said 11; the two added later are `licensing` and `githubIssues` | see D2 |

**The two `npm test` failures in the snapshot** are both in `src/hostingConfig.test.ts`: "the
local file is IGNORED by git" and "no TRACKED file names a hosting account". Both call `git`
(`check-ignore --no-index`, `ls-files`) in the snapshot folder, and that folder has no `.git`. So
`--full` **cannot exit 0 as built**. In a real clone with the files *staged*, both tests have a
repository to ask. That is why S4 runs the suite there. Fixing the test or the tool is P3.

**What "the old location" means for updates.** Installed 0.6.3 copies poll **dl.amalgative.com**,
not GitHub. The public repo changes nothing for them, provided two things hold:
1. `publish.mjs` still writes `dl.amalgative.com/sequence/beta/*.json`.
2. Every build is signed with **the same key**. The public repo's `TAURI_SIGNING_PRIVATE_KEY` must
   be the existing Sequence key.

⛔ If either changes, every installed copy checks forever and never installs anything. Re-check
the repointing builder's diff against both before the cut (P1).

**Why CI cannot finish the publish alone.** CI has no Mac. `latest.json` already lists `macos`,
and `publish.mjs`'s platform-loss guard refuses to drop it. Since 2026-10-01 the guard runs
**before the first upload**. So B1's `release.yml` run (Run workflow, with the tag) builds and
signs Linux and Windows, then **turns red at "Publish" with nothing uploaded**. That red is expected. The Mac then
publishes all five platforms in one run (U1–U2). 0.6.3 went the same way.

**0.6.3 copies never check by themselves.** Only Help ▸ Check for Updates… makes them look.
Automatic checking starts with 0.6.4.

---

## 1. Preconditions: all before the cut

| # | Item | Who | State re-measured 2026-10-20 (main `0ddaf47d` + local ROADMAP commits) |
|---|---|---|---|
| P1 | Repointing to the public repo is on `main` | SESSION | **done**. `publicRepo` is `https://github.com/amalgative/Sequence`; `git diff v0.6.3-beta -- src-tauri/tauri.conf.json` shows no `plugins` change (dl endpoint, same pubkey, `com.amalgative.sequence`). The only private-repo names left are in files the snapshot excludes |
| P2 | Draft's generate-icons line fixed in Draft, re-ported here | — | **done**. `EXEMPT_AFTER` is empty; the snapshot's (a) reports 0 excused |
| P3 | Snapshot `--full` can pass | SESSION | **done**. `public-snapshot … --full` on main: ready; npm ci, npm test (6,098 tests, 6,062 pass, 0 fail, 36 skipped, each with a reason) and build all pass in the copy |
| P4 | Leak-scan leftovers row | SESSION | **done**. (b) shows 0 hits in every class; `release-doc.mjs` says plainly it needs the registry. (`coverage-remainder.mjs` refuses on its own control drift in the private tree too — a tooling row in ROADMAP, not a leak) |
| P5 | amalgative.com legal and download pages generated | MAC | **open**, not visible from Linux. ROADMAP: "⛔ blocks 0.6.4" |
| P6 | Docs branch current with support `main` | SESSION | **done**. `docs/sequence-0.6.4` at `0e743d5`: 0 behind `origin/main`, 10 ahead; check.mjs clean. verify.mjs reports one failure that comes from support `main` itself (Draft's `draft.3dm` evidence path) |
| P7 | Actions can run on the `amalgative` org | LUKE | **unconfirmed** (billing is not visible from a session) |
| P8 | Secrets on `amalgative/Sequence` | LUKE | **unknown**: the repo exists, is public and empty; `gh secret list` is refused (403) to this account |
| P9 | The tag and the private repo | — | **not needed** since 2026-10-20 (Luke: "Yes, on main"): `release.yml` is manual-only, so a tag push to either repo starts nothing. Disabling the private `release.yml` is no longer a step |
| P10 | Rehearse the AppImage licences step on Ubuntu | SESSION | **done locally** 2026-10-18 (`63f104e5`, Ubuntu 22.04 container, all links 200). The Actions run is S7 |
| P11 | Local gate and release dry run green on `main` | SESSION | **done 2026-10-20, on the host**: gate 6,098 tests, 6,098 pass, 0 fail, 0 skipped, all six steps; `release: DRY RUN — every check passed. 0.6.3-beta -> 0.6.4-beta would be cut.` (42 actions + 2 settings added, none removed) |

Not blocking unless Luke rules otherwise. These are open in ROADMAP but nothing marks them ⛔:
- the bundle audits' substring matching ("excel" in "excellent"): a family decision
- whether the hub adopts Draft's `licence/tools/notices.mjs`: Luke's call

### P1: the repoint (read the other builder's report; do not edit its files)
- **Checks.** These must still hold after the repoint:
  - `src-tauri/tauri.conf.json` `plugins.updater.endpoints` still names `dl.amalgative.com/sequence/beta/…`
  - `plugins.updater.pubkey` is unchanged
  - `identifier` is still `com.amalgative.sequence`
  - `release.yml` still publishes with `tools/publish.mjs` over SSH to dl
  - `src/licensing/eula.ts` `publicRepo` is `https://github.com/amalgative/Sequence`
- **Command.** `git diff v0.6.3-beta -- src-tauri/tauri.conf.json` must show no `plugins` change.
  Then `npm test` (no pipe), and read the counts off your own run.
- **Proof.** Save the key-id script below to scratch and run
  `node <scratch>/keyid.mjs https://dl.amalgative.com/sequence/beta/linux-x86_64.json` from the
  repo root. Expect `same key … 83e84bd295b481eb`. (Measured 2026-10-18: same key. From Draft's
  root it prints `DIFFERENT KEY` and exits 1, so the check can fail.)
- **Ask the builder** what it found about the old location. The ROADMAP row warns that "installed
  0.6.3 copies look for updates at the old location". The measurement above says that location
  is dl, and dl does not move.

```js
// keyid.mjs — compare a Tauri .sig's (or a feed's) signing-key id with this app's pubkey.
// node keyid.mjs <file.sig | update-manifest URL>   (run from an app root)
import { readFileSync } from "node:fs";
const conf = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8"));
const idOf = (b64) => Buffer.from(Buffer.from(b64.trim(), "base64").toString("utf8").split("\n")[1], "base64").subarray(2, 10).toString("hex");
const want = idOf(conf.plugins.updater.pubkey);
const arg = process.argv[2];
const sigs = /^https?:/.test(arg)
  ? Object.entries((await (await fetch(arg, { cache: "no-store" })).json()).platforms).map(([k, p]) => [k, p.signature])
  : [[arg, readFileSync(arg, "utf8")]];
let bad = 0;
for (const [k, s] of sigs) { const got = idOf(s); console.log(`${got === want ? "same key" : "DIFFERENT KEY"}  ${k}  sig ${got}  app ${want}`); if (got !== want) bad++; }
process.exit(bad ? 1 : 0);
```

⚠ This compares the key **id**, not the signature itself. That is enough to catch a wrong key on
the public repo. The updater does the full check (A3).

### P2: generate-icons
- **Who.** The Draft session fixes its own `tools/generate-icons.mjs` (the line after
  `**TWO MARKS, CHOSEN BY PIXEL SIZE — `). LUKE pushes Draft. Then a SESSION here re-ports it.
- **Proof.** The `EXEMPT_AFTER` entry in `tools/ownerNameSource.mjs` reports stale and is
  deleted. A fresh snapshot's (a) prints `none  the owner's name forms that guard EXCUSES … 0 in 0 file(s)`.

### P3: the two tests that need a git repository
- **Choices for LUKE:**
  - (a) A session makes both tests skip, with a reason, when `REPO` has no `.git`, the same
    pattern as `publicCopySkip`. ⚠ The skip must not fire in the private tree. The repo's
    "break it, watch it go red" rule applies.
  - (b) `--full` runs `npm test` inside a throwaway `git init` + `git add .` of the copy. That
    is scratch only, never the public folder.
  - (c) Leave both alone and rely on S4, which runs the suite in the real clone with the files
    staged.
- **Proof.** For (a) or (b), `public-snapshot … --full` prints `public-snapshot: ready` and exits 0.

### P5: amalgative.com legal and download pages (MAC builds, LUKE deploys in X2)
- `legal/amalgative-sequence-beta-2026-08/` shows the Apache-2.0 text. Per Luke 2026-10-13 there
  is no archive of the old agreement and no separate licence page.
- `legal/amalgative-manage-beta-2026-08/` **redirects** to it (the old-name address).
- The legal index says "Open source".
- `software/sequence/` says open source, nothing to accept.
- ⚠ The Linux checkout of `amalgative.com` is on `login-and-admin` (`fa823cb`). The Mac's local
  branch cannot be seen from here. **Do not generate or deploy the site from Linux.**

### P7: Actions billing (LUKE)
- **Check.** Open GitHub org `amalgative` ▸ Settings ▸ Billing and plans. Confirm Actions are not
  blocked: no failed payment, and a spending limit or included minutes in place.
  - GitHub-hosted standard runners are documented as free for public repositories. ⚠ Confirm it
    on that page anyway. On 2026-08-11 a failed payment refused every job before it started
    ("recent account payments have failed"), and on 2026-10-10 billing was blocking runs.
  - The private repo's Actions are billed to Luke's own account, which is a separate account.
- **Proof.** The first dispatched run (S7) *starts*. A job that never started shows the same
  red ✗ as one that failed. `gh run view <id>` shows the annotation that tells them apart.

### P8: secrets on `amalgative/Sequence` (LUKE, in his own terminal)
- ⛔ **Do NOT run `tools/setup-signing-key.sh` for the public repo.** It generates a NEW key and
  rewrites `pubkey`, which strands every installed copy. Set the secrets from the **existing**
  key file instead (the setup script's default was `~/.amalgative-keys/sequence-updater.key`;
  the location is Luke's):
  - `gh secret set TAURI_SIGNING_PRIVATE_KEY --repo amalgative/Sequence < <the existing key file>`
  - `gh secret set TAURI_SIGNING_PRIVATE_KEY_PASSWORD --repo amalgative/Sequence` (no `--body`;
    gh prompts for the value, so Luke types it)
- The dl upload: `bash tools/setup-dreamhost.sh`, **choice 2** (dl only), run from the public
  clone so its repo default is `amalgative/Sequence`. Or `gh secret set` by hand from the
  existing dl deploy key. The five names are `DREAMHOST_SSH_HOST`, `DREAMHOST_DL_SSH_USER`,
  `DREAMHOST_DL_SSH_KEY`, `DREAMHOST_DL_PATH` and `DREAMHOST_KNOWN_HOSTS`.
- ⚠ Do **not** set the web-preview secrets (`DREAMHOST_SSH_USER`, `DREAMHOST_SSH_KEY`,
  `DREAMHOST_WEB_PATH`) on the public repo. The web app deploys by hand (W1–W2).
- **Proof.** `gh secret list --repo amalgative/Sequence` shows those 7 names. The real proof
  that the key is right is the key-id check on S7's or B1's `.sig` files.

### P9: the tag and the private repo — NOT NEEDED since 2026-10-20
- **Superseded 2026-10-20 (Luke: "Yes, on main").** `release.yml` on `main` has no `push`
  trigger any more: only Actions ▸ release ▸ Run workflow starts it. GitHub reads a tag push's
  workflows from the tagged commit, and the cut tags a `main` commit that carries the change, so
  pushing `v0.6.4-beta` to the private origin starts nothing. Nothing needs disabling. The
  record below is what P9 was while the tag push fired the workflow.
  - Re-measure: `git show v0.6.4-beta:.github/workflows/release.yml | sed -n '/^on:/,/^permissions:/p' | grep -E '^  [a-z_]+:'`
    prints only `workflow_dispatch:`.
- ⚠ (Before 2026-10-20.) Pushing `v0.6.4-beta` to the **private** origin fired the private `release.yml` (`on: push:
  tags: v*`). That cost billed minutes for a run that ends in the same macOS refusal, or that
  refuses "already exists" if the Mac published first.
- ⚠ Redline's `tools/macos-release.sh --app sequence` fetches tags from the Mac's **private**
  clone (`MAIN=$HOME/Developer/amalgative/<private clone>`; `git fetch --tags origin`). So the
  Mac needs the tag somewhere it looks.
- **Choices:**
  - (a) LUKE disables the private `release.yml` on GitHub (Actions page, or
    `gh workflow disable release.yml --repo <private>`), then pushes the tag privately. The
    Mac script works unchanged.
  - (b) The Redline Mac session points the script's Sequence source at a public clone. That is
    Redline's file, so its session makes the change.
  - (c) Push the private tag only after U2, and accept one billed or refused run.
- **DECIDED 2026-10-18 (Luke): (a)** — disable the private `release.yml`, then tag privately; the public repo gets its own tag (S5).
- **SUPERSEDED 2026-10-20 (Luke: "Yes, on main"):** `release.yml` is manual-only. Tag privately
  with nothing disabled; the public repo still gets its own tag (S5).

### P10: rehearse the AppImage licences step on Ubuntu (SESSION, no Actions)
- **Why.** `tools/tauri.mjs` runs `tools/appimage-licences.mjs --appimage` after every Linux
  build. It extracts the AppImage, attributes about 165 bundled libraries through **dpkg** on
  Ubuntu, repacks and re-signs. Its failure is the build's failure. CI builds on
  `ubuntu-22.04`, and the dpkg adapter has never run on a real Ubuntu build.
- **Command.** In a fresh `ubuntu:22.04` distrobox, not someone else's box: install the packages
  `linux-build.yml` installs, then `npm ci` and `npm run tauri build`. With no signing key the
  stale `.sig` is deleted, which is expected. That is enough to prove attribution and repacking.
  Optionally run `node tools/appimage-licences.mjs --appimage <file> --dry-run` on its own first.
- **Proof.** Exit 0, and the line `appimage-licences: N bundled files → … attributed to … Ubuntu 22.04 … packages`.
- **Rollback.** None needed, because nothing is published.
- The authoritative rehearsal is S7, on the real runner.

### P11: local gate and dry run (SESSION)
- **Command.** In the main checkout, ON THE HOST (not inside the box):
  `npm run gate && node tools/release.mjs patch --dry-run`
  - ⛔ Since 2026-10-18 the cut runs on the host: inside `sequence-build` every sibling fetch
    fails (no credential helper), and release.mjs now fetches the siblings first (step 1b) and
    REFUSES when one fails, or when it finds itself in the box. Both tools send only their cargo
    steps into the box themselves. `tools/fetchSiblings.mjs` has the account.
  - ⚠ Call `node tools/release.mjs` directly. `npm run release patch --dry-run` hands
    `--dry-run` to npm, not to the script.
- **Checks.** release.mjs steps 1–6:
  1. clean tree, on `main`
  1b. every present sibling fetched (`git fetch origin main`); a failed fetch refuses
  2. version and notices in sync (the notices census needs cargo; with none on the host it runs in the box)
  3. RELEASE.md agrees with the registry
  4. licence (3b): Apache-2.0, LICENSE and NOTICE
  5. changelog has notes
  6. `0.6.3-beta → 0.6.4-beta`, and the surface report shows no unannounced removal

  The gate step is skipped on a dry run, so run `npm run gate` as well (first command above).
- ⚠ Step 3 reads `../amalgative-support/site/status.json`, which today is the main support
  checkout on an old branch, and RELEASE.md agrees with it. **Do not move that checkout onto
  `docs/sequence-0.6.4` before the cut.** Its 13 new `partial` entries are not in RELEASE.md's
  roster, and the cut would refuse. Alternatively set `AMALGATIVE_REGISTRY` to a copy of support
  `origin/main`'s `site/status.json`.
- **Proof.** The last line reads `release: DRY RUN — every check passed. 0.6.3-beta -> 0.6.4-beta would be cut.`
  `npm run gate` reports all six steps passed.

---

## 2. The cut

**C1 · LUKE (his go), on the HOST — not in the build box.**
```
cd "/var/home/lrose/Dev/Amalgative Sequence" && git switch main && git pull --ff-only && npm run release patch
```
- ⚠ Changed 2026-10-18: the cut now runs on the host. It fetches every sibling first (step 1b) and
  refuses if a present sibling cannot be fetched; inside the box `git fetch` has no credentials, so
  the cut refuses there ("Cut on the HOST"). Only the notices census goes into `sequence-build`.
- **Checks** (release.mjs, in order):
  1. working tree clean, on `main`
  2. generated files current
  3. RELEASE.md vs the registry
  4. licence guard (3b)
  5. changelog notes
  6. version plan
  7. surface report against `v0.6.3-beta`
  8. **the full local gate**: npm test, production build, bundle audit, cargo test, cargo check, notices

  Only after all of those does it write `version.json`, the CHANGELOG heading
  `## 0.6.4-beta — <today, studio zone>`, the version-sync targets and `COMMAND_REGISTER.html`.
  Then it commits `release: 0.6.4-beta`, tags `v0.6.4-beta`, and runs the build and bundle audit.
- **No passphrase is needed here.** release.mjs signs nothing. Signing happens at the desktop
  build (B1, B2).
- ⚠ The commit uses `git add -A`. `.git/info/exclude` on this machine has `.claude/worktrees/`
  (checked 2026-10-18), so agent worktrees stay out. **Ask every session to stop writing to the
  main checkout** for the minutes the cut runs. A file saved in that window lands in the release
  commit.
- ⚠ `releasedOn` is the cut's date. Cut on the day you publish.
- **Proof.** The last line reads `release: 0.6.4-beta is tagged and built, and NOTHING IS PUBLISHED YET.`
  Also:
  - `git show --stat v0.6.4-beta`
  - `cat version.json` shows 0.6.4 and today's date
- **Rollback** (only while nothing is pushed or published): `git tag -d v0.6.4-beta`, then
  `git reset --hard HEAD~1`. Do this only if no other commit landed after the release commit.
  Then fix and re-run. This is release.mjs's own advice.

**C2 · SESSION: verify the tagged commit.**
- `git rev-parse v0.6.4-beta^{commit}` equals `git rev-parse HEAD`.
- `npm test` (no pipe): read pass/fail/skip off the run; skip must be 0 in the private tree.
- `git show v0.6.4-beta:CHANGELOG.md | grep -n '^## 0.6.4-beta — '`.
- **Proof.** All three hold.

**C3 · LUKE: push the release commit to the private `main`, then the tag.**
`git push origin main` starts no workflow: `gate.yml` and `couplings.yml` are dispatch-only, and
`web-deploy.yml` waits on a gate run. Then push the tag privately, `git push origin v0.6.4-beta`,
where the Mac script fetches it. It starts nothing: `release.yml` is manual-only (P9, superseded).

---

## 3. The public repository

Order note: the brief put "build" before "public repo". The builds run **from** the public repo
on Actions, so the public repo comes first. In the local-build fallback (end of section 4) the
order does not matter.

**S1 · SESSION: two snapshots from the tagged commit.**
1. `git worktree add --detach /var/home/lrose/Dev/release-0.6.4/src v0.6.4-beta`. A detached,
   clean tree at the tag. The tool reads HEAD and refuses a dirty tree.
2. From that worktree:
   - `node tools/public-snapshot.mjs /var/home/lrose/Dev/release-0.6.4/proof/Sequence --full`
     is the **proof copy**. `npm ci` and the build leave `node_modules/` and `dist/` in it.
   - `node tools/public-snapshot.mjs /var/home/lrose/Dev/release-0.6.4/commit/Sequence` is the
     **pristine copy** that gets committed.
- **Checks.** Both print `HEAD <tag commit>` and the same file count. The proof copy shows:
  - (a) both guards pass and the excused-forms line reads `none`
  - (b) 0 hits
  - (c) every skip carries a reason
  - (d) `npm ci`, `npm test` and `npm run build` pass, unless P3 chose (c), in which case expect
    exactly the two `hostingConfig` failures and nothing else
- **Proof.** `public-snapshot: ready`, exit 0. Or, with P3(c), only those two `not ok` lines.
- **Rollback.** Delete the folders. The tool never writes anywhere else.

**S2 · SESSION (prepare) / LUKE (decides): clone the public repo.**
- `git clone https://github.com/amalgative/Sequence /var/home/lrose/Dev/public/Sequence`.
  Expect "You appear to have cloned an empty repository".
- ⚠ Use a folder **not directly under `~/Dev`**. A `~/Dev/Sequence` beside `~/Dev/Amalgative
  Sequence` folds to the same sibling key (`src/model/siblingRepo.ts`), and
  `siblingRepoNames.test.ts` flags that layout in the family's gates.
- Identity for **this repository only**, never `--global`. In the clone:
  - `git config user.name "Amalgative"`
  - `git config user.email "support@amalgative.com"`
  - `git switch -c main`, or `git branch -M main` after the first commit if the clone's default
    branch is not `main`
- ⛔ **Never `git init` in a rebuilt folder.** The clone is the repository. The docstring in
  `public-snapshot.mjs` still shows `git init` in the snapshot folder. Luke's rule supersedes it:
  clone, then copy in.

**S3 · SESSION: copy the pristine snapshot in.**
```
rsync -a --exclude=.git /var/home/lrose/Dev/release-0.6.4/commit/Sequence/ /var/home/lrose/Dev/public/Sequence/
```
- **Checks.** No `--delete` is needed (the clone holds only `.git`), and no `node_modules/` or
  `dist/` exists in the pristine copy.
- **Proof.** Run `git -C /var/home/lrose/Dev/public/Sequence add .` (in the public clone, the
  first commit IS the whole snapshot). Then
  `git -C /var/home/lrose/Dev/public/Sequence diff --cached --name-only | wc -l` must equal the
  snapshot's file count.

**S4 · SESSION: run the suite in the clone, with the files staged, before the commit.**
`cd /var/home/lrose/Dev/public/Sequence && npm ci && npm test`, with no pipe.
- **Checks.** The two `hostingConfig` tests now have a repository: `git ls-files` lists the
  staged files.
- **Proof.** Fail 0. Read pass and skip off the run: skips are internal documents and absent
  siblings, each with a reason. Then `git status --porcelain` lists only the staged additions.
  `node_modules/` and `dist/` are ignored, and no new untracked file may appear.

**S5 · LUKE: the first commit and the tag.**
- Commit and tag:
  - `git commit -m "Amalgative Sequence 0.6.4 B — first public release"`
  - `git tag -a v0.6.4-beta -m "0.6.4-beta — <releasedOn from version.json>"`
- **Proof.** `git log -1 --format='%an <%ae>'` and the tagger both read `Amalgative <support@amalgative.com>`.
  Also check `git show v0.6.4-beta:version.json`.

**S6 · LUKE: first public push, main only.**
- `git push -u origin main`. No workflow fires (no push triggers).
- Then `gh workflow disable web-deploy.yml --repo amalgative/Sequence`. A new repo has it
  enabled, and it would run after any dispatched gate. Without web secrets it only warns, but
  it should be off, as it is in the private repo.
- In the repo settings, confirm **Issues** are on. Help ▸ Open an Issue on GitHub… opens
  `/issues/new`.
- **Proof.**
  - `git ls-remote origin` shows `main` equal to the local commit.
  - `https://api.github.com/repos/amalgative/Sequence` has `size` > 0.
  - The page shows README, LICENSE and NOTICE.
- **Rollback.** ⛔ None. A public push cannot be recalled (forks, caches, the events API). If a
  leak is found, rotate the credential first, then push a fixed snapshot, and treat the old one
  as public. That is why S1 is a gate.

**S7 · LUKE's go (an Action): rehearse the Linux build on the exact commit, before the tag.**
- `gh workflow run linux-build.yml --repo amalgative/Sequence --ref main`. Optionally run
  `windows-build.yml` too.
- **Checks.** AppImage, deb and rpm are built; the **AppImage licences step on Ubuntu 22.04**
  (first real run); a `.sig` beside the AppImage.
- **Proof.** The run is green. The log has the `appimage-licences: … attributed to …` line. A
  SESSION downloads the artifact and runs `node keyid.mjs <…AppImage.sig>`, which prints `same key`.
- **If red.** Nothing is published and no public tag exists yet. Fix at source on the private
  `main`. Then either re-cut 0.6.4 (delete the private tag first; precedent: `v0.5.1-beta` was
  re-cut) and push a second public commit, or accept 0.6.5. Luke's call.

---

## 4. Building the desktop artefacts, and signing

**B1 · LUKE's go (an Action): push the public tag, then Actions ▸ release ▸ Run workflow with tag `v0.6.4-beta`.**
1. `git -C /var/home/lrose/Dev/public/Sequence push origin v0.6.4-beta`. This starts nothing:
   `release.yml` is manual-only since 2026-10-20.
2. On `github.com/amalgative/Sequence`: Actions ▸ release ▸ Run workflow, branch `main`, tag
   `v0.6.4-beta`, `pointer_only` unticked. The builds and the publish checkout use the tag
   input, not the branch.
- **Checks.**
  - The `windows` job builds NSIS + MSI and fails without a `.sig` beside both.
  - The `linux` job builds AppImage + deb + rpm, runs the licences step, and fails without a `.sig`.
  - In `publish`:
    - tools come from `origin/main`
    - the guard checks that the tag is `v` + `canonicalOf(version.json)`
    - all secrets are present
    - the dry run prints `WOULD REFUSE … macos`
    - the real Publish step **REFUSES** with nothing uploaded
- **Proof.**
  - `gh run view <id> --repo amalgative/Sequence`: both build jobs green, `publish` red at
    "Publish" with the macOS message.
  - Artifacts `amalgative-sequence-windows-unsigned` and `amalgative-sequence-linux-unsigned` are
    listed (kept 14 days).
  - `curl -s https://dl.amalgative.com/sequence/latest.json` still reads 0.6.3-beta.
  - `https://dl.amalgative.com/sequence/0.6.4-beta/` returns 404.
  - A SESSION downloads the artifacts and runs the key-id check on every `.sig`: `same key`.
- **Rollback.** Nothing is published. An infrastructure failure is fixed by Run workflow again
  with `tag: v0.6.4-beta`. A source failure goes back
  to the S7 "if red" choice; deleting the public tag is Luke's call
  (`git push origin :refs/tags/v0.6.4-beta`).

**B2 · MAC (Luke types the update-signing passphrase and uses his Developer ID).**
- In Redline's checkout, after C3's private tag push: `bash tools/macos-release.sh v0.6.4-beta --app sequence`.
  Keep the Mac awake; the script runs `caffeinate`.
- **Checks.** It builds the tag in a scratch worktree, signs, notarises and verifies, and ends
  with a publisher **dry run**. Artefacts are saved outside `target/` in
  `~/Developer/amalgative/macos-artifacts/sequence-v0.6.4-beta/`.
- **Proof.** The script's verification passes. The `…_aarch64.dmg`, `…_aarch64.app.tar.gz` and
  its `.sig` exist. The key-id check on the `.sig` says `same key`.
- **Rollback.** None needed, because nothing is uploaded.

**Local-build fallback (if Actions cannot run): incomplete, stated plainly.**
- Linux can be built in `sequence-build` with `TAURI_SIGNING_PRIVATE_KEY_PATH` set and Luke
  typing the passphrase.
  - That AppImage bundles **Fedora's** libraries (the rpm route of the licences step, not
    Ubuntu 22.04's), so it is a different artefact from every earlier release.
  - The NVIDIA note in NEXT_SESSION applies.
- **There is no Windows build on this machine.** The loss guard then refuses unless
  `--drop-platform windows` is typed, and that removes the Windows button and update. Treat the
  fallback as a decision for Luke, not as a plan.

---

## 5. Publishing, so installed 0.6.3 copies are offered 0.6.4

**U1 · MAC SESSION: assemble all five platforms in one bundle directory, then dry-run.**
1. Make a worktree at `v0.6.4-beta` **first**. The stale-artefact guard refuses artefacts older
   than `version.json`.
2. Put the hosting settings in that worktree's root: copy the untracked
   `tools/hosting.local.json` there, or export `DREAMHOST_*`.
3. `gh run download <B1 run id> --repo amalgative/Sequence --dir <worktree>/src-tauri/target/release/bundle`.
4. Copy B2's Mac files into the same directory.
5. `node tools/publish.mjs --finish-uploaded --dry-run`.
- `--finish-uploaded` because it covers both states: anything already on the server is
  downloaded and verified (size + SHA-256 + `.sig`), and anything absent is uploaded.
- **Checks.** All refusals run: licence guard, artefacts that do not match `tauri.conf.json`,
  incomplete Linux set, stale artefacts, two artefacts claiming one key, update targets without
  `.sig`, platform loss.
- **Proof.** No refusal. The `latest.json` preview line names `0.6.4-beta` with **5** files.
  Targets are `linux-x86_64`, the three windows keys, and `darwin-aarch64`.

**U2 · LUKE's go: the same command without `--dry-run`.**
- **Proof (SESSION, from Linux, as `release.yml`'s verify step does):**
  - `curl -s -H 'Origin: https://amalgative.com' -D - https://dl.amalgative.com/sequence/latest.json`
    gives canonical `0.6.4-beta`, 5 files, and `access-control-allow-origin: https://amalgative.com`.
  - Every file URL answers 200.
  - `beta/linux-x86_64.json`, `beta/windows-x86_64.json` and `beta/darwin-aarch64.json` read
    `"version": "0.6.4"`, with a signature and url in each entry and `Cache-Control: no-cache`.
  - `node keyid.mjs https://dl.amalgative.com/sequence/beta/<target>.json` prints `same key` for
    all three.
- **Rollback.** Version folders are immutable. **The rollback is a forward fix: 0.6.5.**
  - `node tools/publish.mjs --pull 0.6.4-beta` exists only for a build that must not be
    installed. It deletes the folder, then exits 3 naming every pointer still aimed at it, and
    those pointers then need repairing from the previous build.
  - ⚠ A copy already updated to 0.6.4 is never offered a lower version.

---

## 6. Web app, website and documentation

**W1 · SESSION: web app dry run** (from the private main checkout, which holds `tools/hosting.local.json`).
- `node tools/deploy-web.mjs --build --ref v0.6.4-beta --dry-run`
- **Proof.** It builds the tag in a scratch worktree, passes the artefact checks, and shows what
  rsync would change.

**W2 · LUKE: web app deploy.**
- `node tools/deploy-web.mjs --build --ref v0.6.4-beta`, then type `deploy`.
- ⛔ A session never passes `--yes`.
- **Proof.** The tool's live checks pass: the index names the new entry, the font is served as a
  font, and `sw.js` is uncached JavaScript. A fresh browser shows About as `0.6.4 B` with no
  agreement screen.
- **Rollback.** Re-deploy `--ref v0.6.3-beta` the same way. Old assets are kept.

**D1 · SESSION: docs branch current** (`/var/home/lrose/Dev/amalgative-support-seqdocs`, branch `docs/sequence-0.6.4`).
- `git fetch origin && git merge origin/main`, then `npm run build`.
- **Proof.** `git status -sb` is not behind `origin/main`, and `docs/` matches a fresh build.

**D2 · SESSION: after U2 (0.6.4 is live), and not before.**
- `site/content/sequence/changelog.md`: change `## 0.6.4 B — in preparation, not yet released`
  to `## 0.6.4 B — <d Month yyyy>`, the shape of `## 0.6.3 B — 1 October 2026`.
- `site/status.json`: flip all **13** entries carrying "Flip to shipped when 0.6.4 is live" from
  `partial` to `shipped`, and delete their `gap`. Count them again on the day.
  - The 13: `licensing`, `githubIssues`, `taskEditing`, `splitTasks`, `findReplace`,
    `formatPainter`, `criticalPathTools`, `templates`, `resourceLoad`, `lookaheadViews`,
    `costWidgets`, `windowsAnalysis`, `keyboardAccess`, each prefixed `sequence.`.
  - Check whether each also keeps or loses any detail that lived only in its `gap`.
- `products.sequence`: its `note` says "0.6.4 B is in preparation"; restate it as published.
  Set `verifiedAt`. Leave `publicRelease` null unless Luke rules: `build.mjs` prints it as
  "Public release X".

**D3 · SESSION: the open-source page, from the tagged commit.**
- `node site/tools/notices.mjs --sequence=/var/home/lrose/Dev/public/Sequence`, then the same
  with `--check`.
- The tool records the commit it read. The public clone's SHA is the one a reader can find. It
  refuses a checkout whose notices or `package.json` carry uncommitted changes.
- **Proof.** `--check` exits 0, and the page names the public commit.

**D4 · SESSION: build, check, verify, commit.**
- `npm run all` runs build, check and verify. Verify reads `../Amalgative Sequence` at or after
  the tag.
- Commit with explicit paths.
- **Proof.** All three are green, and verify reports every substantiable claim substantiated
  with nothing newly unverifiable.

**D5 · LUKE: merge to support `main` and push** (each support push needs his OK).
- ⚠ The push starts `docs.yml` on GitHub (on every push).
- After it lands, `../amalgative-support`'s registry no longer has the 13 partials. Future cuts
  are unaffected, because shipped entries are not in RELEASE.md's roster.

**The docs site does not deploy itself.**
- It is **not** served by GitHub Pages: the README describes that as an option, and it is not
  enabled.
- `amalgative.com/tools/sync-docs.mjs` copies `amalgative-support/docs/` into `amalgative.com/docs/`
  (and `rmSync`s first), and the site deploy publishes it.
- So the docs reach readers only through X1–X2.

**X1 · MAC: the website tree for release day** (its local branch, with P5's pages).
- After D5, run `node tools/sync-docs.mjs` and then `node tools/sync-docs.mjs --check`.
- Run `node tools/deploy.mjs --manifest` to show what would ship.
- **Proof.** `--check` passes, and the manifest lists the legal pages, `software/sequence/` and
  `docs/sequence/`.

**X2 · LUKE: deploy amalgative.com, together with 0.6.4.**
- `node tools/deploy.mjs --bundle` (upload the zip through the panel; this is the route that has
  actually been used).
- Or `--rsync --dry-run`, then `--rsync`. ⚠ That has never run against the real host.
- `deploy.mjs` never deletes; `software/versions.json` lives only on the server.
- **Proof (SESSION, curl):**
  - `legal/amalgative-sequence-beta-2026-08/` contains "Apache License".
  - `legal/amalgative-manage-beta-2026-08/` redirects there.
  - `software/sequence/` says open source and offers 0.6.4 (it reads `latest.json`).
  - `docs/sequence/changelog.html` has `0.6.4 B — <date>`.
  - `docs/sequence/license.html` exists.
- **Rollback.** Re-upload the previous bundle.

---

## 7. After

**A1 · SESSION: internal records, explicit paths.**
- NEXT_SESSION.md's "The download site is at" paragraph, in the same commit as the facts.
- A HANDOFF entry.
- ROADMAP ticks: Cut 0.6.4 B, Publish the docs, The public repo, the legal pages.
- RELEASE.md header: 0.6.4 B published, next 0.6.5 B.

**A2 · LUKE / PM: tell the Draft and Redline sessions.**
- Sequence 0.6.4 B is public at `github.com/amalgative/Sequence`.
- The snapshot's EXCLUDE list in `tools/public-snapshot.mjs` is the shared reference.
- The first public commit was cloned, copied and committed, never `git init`, with the per-repo
  identity.
- The Mac script's Sequence source is unchanged: it fetched the private tag pushed at C3 (P9 superseded 2026-10-20).
- The two git-dependent snapshot tests (P3) apply to any app that copied `hostingConfig.test.ts`.
- The 13 registry flips are done.

**A3 · SESSION: an installed 0.6.3 is offered 0.6.4** (Linux, `DISPLAY=:96`, scratch HOME).
1. Download 0.6.3's AppImage from `https://dl.amalgative.com/sequence/0.6.3-beta/` (the name is
   versioned in that folder) and run it.
2. Accept its old agreement screen.
3. Use Help ▸ Check for Updates…, because 0.6.3 never checks by itself.
- **Proof.** It offers 0.6.4. Optionally let it install and relaunch: About shows `0.6.4 B` and
  it opens with no agreement. This is the updater's full signature check, the one the key-id
  check stands in for.

**A4 · SESSION: the public repo builds for a stranger.**
- Fresh clone into a folder named `Sequence` (for example
  `/var/home/lrose/Dev/public-verify/Sequence`), then `npm ci && npm test`, with no pipe.
- **Proof.** Fail 0. Report pass and skip from the run. Compare them with S4's counts; a
  difference needs an explanation.

**A5 · SESSION: cleanup.**
- `git worktree remove /var/home/lrose/Dev/release-0.6.4/src`.
- Delete the snapshot folders once A4 passes.

---

## Order at a glance

```
P1..P11 (preconditions; P5, P7 and P8 are Luke's; P9 not needed since 2026-10-20)
  → C1 cut (Luke) → C2 verify → C3 push private main, then the private tag (Luke; starts nothing)
  → S1 snapshots → S2 clone → S3 copy → S4 test staged → S5 commit+tag (Luke) → S6 push main (Luke)
  → S7 Linux rehearsal on Actions (Luke's go)
  → B1 push public tag (starts nothing) → Actions ▸ release ▸ Run workflow, tag v0.6.4-beta
       → release.yml builds, publish refuses on macOS as expected (Luke's go)
  → B2 Mac build + notarise (Mac, Luke's passphrase)
  → U1 assemble + dry run (Mac) → U2 publish (Luke's go) → verify feeds + key id
  → W1/W2 web app        D1..D5 docs (D2 only after U2)        X1/X2 website (with D5)
  → A1..A5
```
