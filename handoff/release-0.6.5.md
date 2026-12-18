# Sequence 0.6.5 B: release checklist

Internal. `handoff/` is left out of the public snapshot (`tools/public-snapshot.mjs` EXCLUDE, the
entry `{ pattern: "handoff/", kind: "internal-document" }`, re-checked 2026-10-20).
Written 2026-10-20 on `next/0.6.5` at `b6096cb8`, with `main` at `7f040579` (Luke chose this
checklist 2026-10-20). It is a plan, not a record of what happened. ⚠ Re-measure every "today"
line before you act on it. Each one says how to measure it again.

Modelled on `handoff/release-0.6.4-open.md` (the 0.6.4 plan). Read that first: this checklist
gives only what differs, and points to its steps by number (P…, C…, S…, B…, U…, W…, D…, X…, A…)
where a step works the same way.

**Who**
- **LUKE**: anything that needs his passphrase, his Apple or GitHub org access, billing, a push,
  a deploy, or his go.
- **SESSION**: prepares, verifies and dry-runs.
- **MAC**: the Redline Mac session on Luke's Mac. Luke types the passphrase and the Apple
  credentials.

**Hard rules (unchanged from 0.6.4)**
- A session never types the signing passphrase, never pushes, never passes `--yes` to
  `deploy-web.mjs`, and never starts an Action.
- The cut runs **on the host**, not in `sequence-build`: `node tools/release.mjs patch` (from
  `npm run release patch`). release.mjs fetches the siblings first (step 1b) and refuses inside
  the box.
- `release.yml` has been manual-only since 2026-10-20. A tag push starts nothing. The CI build and
  publish is **Actions ▸ release ▸ Run workflow** with the tag.
- Commit with explicit paths. Never `git add -A` by hand. (release.mjs's own commit uses it; see C1.)

Each step gives **who · command · checks · proof · rollback**.

---

## What recurs from 0.6.4, and what does not

0.6.5 is an ordinary release from a public repo that already exists. From the 0.6.4 plan:

| 0.6.4 step | 0.6.5 |
|---|---|
| P1 repoint, P2 icons, P3 snapshot tests, P4 leak leftovers | **one-time, done**. P1's checks recur as a re-check (section 0, U2) |
| P5 legal and download pages | **one-time**. `software/sequence/` reads `latest.json`, so it offers 0.6.5 without a change |
| P7 Actions billing | **recurs as a check**: the first Run workflow must *start* (B1) |
| P8 secrets on `amalgative/Sequence` | **one-time**. The key-id check on B1's `.sig` files is the proof it still holds |
| P9 private `release.yml` | **gone** (manual-only since 2026-10-20) |
| P10/S7 AppImage licences rehearsal | **recurs**: `tools/appimage-licences.mjs` changed on next/0.6.5 (Q3) |
| P11 gate + dry run | **recurs**, after the merge (M4, M6) |
| C1–C3 cut, verify, private push | **recur** |
| S1 snapshots, S3 copy, S4 staged suite, S5 commit+tag, S6 push | **recur**, as a second commit on the existing clone. S2 (clone, identity) is one-time |
| S6 disable `web-deploy.yml`, Issues on | **one-time**. Re-check only |
| B1 Linux+Windows on Actions, B2 Mac | **recur** |
| U1–U2 publish to dl | **recur**. Installed 0.6.4 copies check by themselves |
| W1–W2 web app | **recur** |
| D1–D5 docs | **recur**, on `docs/sequence-0.6.5` |
| X1–X2 website | **recur**, docs only |
| A1–A5 | **recur** |
| — | **new: the Server ships with it** (V1–V3), and **the CHANGELOG merge** (M1) |

---

## 0. Facts (all measured 2026-10-20)

| | today | re-measure with |
|---|---|---|
| Version | `version.json` reads **0.6.3**, channel `beta`, on both `main` and `next/0.6.5`. No `v0.6.4-beta` tag exists. **0.6.4 is not cut yet.** The 0.6.5 cut writes `0.6.4-beta → 0.6.5-beta`, tag `v0.6.5-beta`, displayed `0.6.5 B`, only after 0.6.4's release commit has been merged in (M1) | `cat version.json; git tag -l 'v0.6.4*'` |
| Branches | `next/0.6.5` = `b6096cb8`. `main` = `7f040579`. `git log next/0.6.5..main` shows **2 commits, both ROADMAP-only** (`fa80d8a4`, `7f040579`). `main..next/0.6.5` holds 100 commits: 234 files, +31,283 / −733 | `git log --oneline next/0.6.5..main; git diff --stat next/0.6.5...main` |
| `next/0.6.6` | Same tip as `next/0.6.5` (`b6096cb8`), 0 commits of its own. Its worktree is `/var/home/lrose/Dev/sequence-next-066` | `git log --oneline next/0.6.5..next/0.6.6` |
| Live downloads | `latest.json` = `0.6.3-beta`, five keys (linux-appimage, linux-deb, linux-rpm, windows, macos). `beta/linux-x86_64`, `beta/windows-x86_64` (nsis, plain, msi), `beta/darwin-aarch64` all read `0.6.3` | `curl -s https://dl.amalgative.com/sequence/latest.json` |
| Update endpoint and key | `src-tauri/tauri.conf.json` is **identical** on main and next/0.6.5, so the dl endpoint, the pubkey and `com.amalgative.sequence` are unchanged. The key-id check against the live feed prints `same key  linux-x86_64  sig 83e84bd295b481eb  app 83e84bd295b481eb` | `git diff main next/0.6.5 -- src-tauri/tauri.conf.json` (empty); `node <scratch>/keyid.mjs https://dl.amalgative.com/sequence/beta/linux-x86_64.json` (script: 0.6.4 plan P1) |
| Public repo | `github.com/amalgative/Sequence` is public and still **empty** (size 0), because 0.6.4 has not been published. After 0.6.4's S6 it holds one commit | `curl -s https://api.github.com/repos/amalgative/Sequence` |
| File format | `AMSQ_SCHEMA_VERSION` **8 → 9** (`src/io/amsq.ts:133`). The Rust mirror `AMSQ_SCHEMA` is 9 (`src-tauri/src/commands/mod.rs`). **Every** file 0.6.5 saves is written at 9 (`amsq.ts:190`), not just files that use the new features. 0.6.4 refuses it: *"This file was written by a newer version of Sequence (schema 9; this build reads 8). Update Sequence to open it."* | `grep -n 'AMSQ_SCHEMA_VERSION =' src/io/amsq.ts` |
| Wire | `WIRE_SCHEMA_VERSION` **1.0.0 → 1.3.0** (`src/model/wire.ts:37`). Three new op kinds: `resourceCalendar` (1.1.0), `recurrence` (1.2.0), `column` (1.3.0). Unchanged: `PROTOCOL_VERSION` 1 (`src/sync/protocol.ts:45`), `HANDSHAKE_SCHEMA_VERSION` 1.0.0, `COMMENT_WIRE_SCHEMA_VERSION` 1.0.0. The Server branch's `SHEET_SCHEMA_VERSION` is 1.3.0 (`packages/protocol/src/sheet.ts:43`) | `git grep -n 'SCHEMA_VERSION = \|PROTOCOL_VERSION = ' next/0.6.5 -- src` |
| Dependencies | **No change.** `package-lock.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock` and `src/generated/notices.ts` are identical on main and next/0.6.5. `package.json` differs only in the quoting of the test glob (`'…'` → `\"…\"`). So the third-party notices and the open-source list do not change. D3 still runs, because the page names the commit it read | `git diff --quiet main next/0.6.5 -- package-lock.json src-tauri/Cargo.lock src-tauri/Cargo.toml src/generated/notices.ts && echo same` |
| Build tooling | `tools/appimage-licences.mjs` changed (`31a7daef`, multilib: picks the system copy by ELF identity). The Linux build fails if this step fails. Unchanged: `tools/publish.mjs`, `tools/release.mjs`, `tools/deploy-web.mjs`, `tools/public-snapshot.mjs`, `tools/tauri.mjs` and every workflow file | `git diff --stat main next/0.6.5 -- tools/ .github/workflows/ \| grep -v probes` |
| Workflows | All are `workflow_dispatch` only, apart from `web-deploy.yml` (`workflow_run` on gate, `main`) and the `workflow_call` on the two build workflows. `release.yml`: `workflow_dispatch:` only | `sed -n '/^on:/,/^[a-z]/p' .github/workflows/*.yml` |
| New public files | `CONTRIBUTING.md`, `docs/architecture.md`, `.github/ISSUE_TEMPLATE/{bug_report,feature_request,config}.yml`, `.github/pull_request_template.md`. All are in the snapshot | `ls <snapshot>/.github/ISSUE_TEMPLATE` |
| Snapshot of next/0.6.5 (scan only, no `--full`) | **ready**, 1,384 files. (a) both guards pass, 0 excused. (b) 0 hits in every class. (c) and (d) not run | `node tools/public-snapshot.mjs <new-empty-dir>/Sequence` from a clean next/0.6.5 |
| CHANGELOG | The 0.6.5 notes sit **inside the same `## Unreleased` as 0.6.4's**, in 10 hunks spread through it. **See M1: a plain merge after the 0.6.4 cut files 129 lines of 0.6.5 notes under the 0.6.4 heading, without a conflict** | `git diff main next/0.6.5 -- CHANGELOG.md \| grep '^@@'` |
| Server branch | `protocol/resource-calendar` in `/var/home/lrose/Dev/server-resource-calendar`: `c8cdbdd` resourceCalendar (1.1.0), `3800f62` recurrence (1.2.0), `fe3e967` column (1.3.0), `721d7b4` column-deleted. It is 4 ahead of `origin/main` = `e76f6cf` **as of that worktree's last fetch; not fetched today**. Not pushed. The Server's main checkout `/var/home/lrose/Dev/Amalgative Server` is at `e76f6cf` and belongs to another session | `git -C /var/home/lrose/Dev/server-resource-calendar log --oneline -5` |
| Server drift (2) | It reads `amalgative_sequence/src/model/wire.ts` from the folder in `~/Dev` that folds to that name, which is **the main checkout** `Amalgative Sequence`, never a worktree like `sequence-next-065`. Main's `wire.ts` has none of the three new entity keys and reads `1.0.0`, so (2) is red beside main. ROADMAP (2026-10-19, reported, not re-measured): Server tests 799, 798 pass, 0 fail, 1 skipped beside next/0.6.5 | `git show main:src/model/wire.ts \| grep -c 'column:${op.columnId}'` (0 today) |
| Server release process | **There is no deploy target today.** `dl.amalgative.com/server/latest.json` and `/server/0.1.0-beta/` both return **404**. The README says the zips come from `node tools/package-server.mjs --released <date>` and lists the upload to dl as "Not done (owner)". The Cloud Terraform is "a working starting point, not a turnkey production deploy". The Server's `gate.yml` runs **on every push to main and on every PR**, so a Server push starts an Action. Server version line `0.1.0` | the Server's `README.md` ("Beta package", "Deploy (Cloud)"), `.github/workflows/gate.yml` |
| Docs branch | `amalgative-support` branch `docs/sequence-0.6.5`, worktree `/var/home/lrose/Dev/amalgative-support-seqdocs065`: **local only** (no upstream), tip `0e743d5` = the `docs/sequence-0.6.4` tip, **0 commits of its own**, clean tree. `site/status.json` mentions 0.6.5 **0** times. The 13 "Flip to shipped when 0.6.4 is live" belong to 0.6.4's D2 | `git -C …/amalgative-support-seqdocs065 log --oneline docs/sequence-0.6.4..HEAD` |
| Registry the cut reads | release.mjs step 3 reads `../amalgative-support/site/status.json` by default. That checkout is on `claude/amalgative-docs-website-amxuvu`, 32 behind its origin, with `licence/updates.md` modified. It is another session's | `git -C ../amalgative-support status -sb` |
| Mac script | Redline `tools/macos-release.sh` (last changed `7c5a4b05`, 2026-09-27) builds Sequence from the Mac's private clone, `MAIN=$HOME/Developer/amalgative/amalgative_sequence`. Unchanged | `grep -n 'sequence)' tools/macos-release.sh` in Redline |

---

## 1. Preconditions

| # | Item | Who | State 2026-10-20 |
|---|---|---|---|
| Q0 | **0.6.4 is released and live** | LUKE (0.6.4 plan) | **not yet**: 0.6.3 is live and no v0.6.4 tag exists |
| Q1 | 0.6.4's records are on main (its A1), and its docs landed (its D5) | SESSION / LUKE | not yet |
| Q2 | Tester notes cover mixed versions | SESSION on next/0.6.5, Luke rules | **gap** (see Q2) |
| Q3 | AppImage licences rehearsed on Ubuntu 22.04 with the changed tool | SESSION | not done for 0.6.5 |
| Q4 | User docs written on `docs/sequence-0.6.5` | docs SESSION | being written; 0 commits |
| Q5 | Server branch current and green beside next/0.6.5 | Server SESSION | per ROADMAP 2026-10-19; not re-measured |

### Q0: 0.6.4 is live
- **Proof (SESSION, curl):**
  - `latest.json` reads canonical `0.6.4-beta` with 5 files.
  - All three `beta/<target>.json` read `"version": "0.6.4"`.
  - The key-id check prints `same key` for all three.
  - `git ls-remote https://github.com/amalgative/Sequence` shows `main` and `v0.6.4-beta`.
  - Private `v0.6.4-beta` exists, and `git show v0.6.4-beta:version.json` reads 0.6.4.
- ⛔ Nothing below M1 starts before this holds. Main must stay exactly the checked 0.6.4 until
  0.6.4 is cut and published. That is ROADMAP's rule and the reason `next/0.6.5` exists.

### Q2: tester notes for older peers and an older Server (SESSION drafts on next/0.6.5, Luke rules)
The CHANGELOG already says that files saved by 0.6.5 need 0.6.5 or later, and that new columns
need a Server that knows about columns. **It does not say what an older peer or Server does with
calendars and repeat patterns.** Measured behaviour:
- A **0.6.4 client** ignores any frame it cannot parse and does not advance its clock
  (`transport.ts` `receive`). The three new kinds travel in frames of their own, so a 0.6.4 peer
  still gets every row and cell, including each occurrence row. It never gets:
  - people's calendars
  - repeat patterns
  - column definitions
- Dates are recomputed locally, never sent. So **a 0.6.4 peer schedules without the people's
  calendars, and its dates can differ from a 0.6.5 peer's in the same room**.
- A welcome from an upgraded Server carries `calendars` / `recurrences` / `columns` as optional
  keys. A pre-0.6.5 client drops those keys, not the whole frame (the Server's `sheet.ts`
  SheetState comment).
- A **pre-0.6.5 Server** answers a frame with a new kind with a non-fatal `bad_message`
  (`ws-host/src/host.ts:264`, no disconnect). Calendars, patterns and columns then do not
  travel, and rows and cells still do.
- **Proposed wording** (under `### Changed`, or in the release notes):
  > **Working with someone on 0.6.4, or through an older collaboration server.** Rows, values and
  > each occurrence of a recurring task still reach everyone. People's own calendars, repeat
  > patterns and new columns do not: on 0.6.4 a colleague's dates can differ from yours where a
  > person's calendar moves a task. Everyone on 0.6.5, with a server updated for 0.6.5, sees the
  > same schedule.
- **Proof.** `npm test` stays green (the CHANGELOG has no test of its own; release.mjs step 5
  only needs notes to exist).

### Q3: rehearse the AppImage licences step (SESSION, no Actions)
- **Why.** `31a7daef` changed how `tools/appimage-licences.mjs` picks a system library on a
  multilib host, and B1's Linux job fails if that step fails.
- **Command.** As in 0.6.4 P10: a fresh `ubuntu:22.04` distrobox, the packages `linux-build.yml`
  installs, then `npm ci && npm run tauri build`, from a clean checkout of next/0.6.5 (or of main
  after M3).
- **Proof.** Exit 0, and the line `appimage-licences: N bundled files → … attributed to … Ubuntu 22.04 … packages`.
  Compare N with 0.6.4's rehearsal.
- **Rollback.** None needed. Nothing is published.
- A dispatched `linux-build.yml` on the public repo (0.6.4's S7) is optional. It starts an
  Action, so it is Luke's call.

### Q4: user docs (docs session)
- When the 0.6.5 registry entries are written, give each one a single, countable marker in the
  0.6.4 style ("Flip to shipped when 0.6.5 is live"). D2 then counts and flips them.
- **Do not let these entries reach the registry the cut reads** (see M6 and C1).

### Q5: the Server branch (Server session, or a read-only check from here)
- Re-measure before M3:
  - `git -C /var/home/lrose/Dev/server-resource-calendar fetch origin`
  - `git -C … log --oneline protocol/resource-calendar..origin/main` should be empty.
  - If it is not, the Server session merges `origin/main` into the branch and re-tests.

---

## 2. Landing 0.6.5 on main

### M1 · SESSION: merge main into next/0.6.5, after Q0 and Q1, and fix the CHANGELOG by hand
- **Command** (in `/var/home/lrose/Dev/sequence-next-065`, clean tree):
  `git merge main`, which brings in `release: 0.6.4-beta` and 0.6.4's A1 records.
- ⛔⛔ **The CHANGELOG trap. Simulated 2026-10-20 in a scratch clone.** The cut replaces
  `## Unreleased` with an empty Unreleased block, then `---`, then `## 0.6.4-beta — <date>`
  (release.mjs, at the heading write). Merging next/0.6.5 on top of that gives:
  - **One conflict** at the top, holding the first ~130 lines of 0.6.5 notes.
  - **129 more lines of 0.6.5 notes that merge cleanly INTO the `## 0.6.4-beta` section**,
    including the subsections "Paused tasks in imports and exports", "Keyboard and screen
    readers in the new features" and "Undo and printing", plus lines added inside existing
    0.6.4 subsections.

  Resolving only the conflict would publish 0.6.5 features as 0.6.4's notes, on the docs
  Changelog page too (`site/tools/changelog.mjs` copies released sections).
  - **Fix.** Move every 0.6.5 line under the new `## Unreleased` (`### Added` / `### Changed` /
    `### Fixed` / `### Removed`). The `## 0.6.4-beta` section must be **byte-identical** to the tag's.
  - **Proof** (must print nothing):
    `diff <(git show v0.6.4-beta:CHANGELOG.md | sed -n '/^## 0.6.4-beta — /,$p') <(sed -n '/^## 0.6.4-beta — /,$p' CHANGELOG.md)`
  - Then, to check nothing was lost: `git diff next/0.6.5^1 -- CHANGELOG.md` (against the
    pre-merge tip) may show only the moved block and 0.6.4's heading lines.
- **Other files.**
  - `ROADMAP.md` will probably conflict. Take both sides.
  - `COMMAND_REGISTER.html` merged cleanly in a check of the hunk positions (masthead line 193 vs
    next's rail at 210+), but regenerate it anyway with `npm run register`. Its masthead must
    read `0.6.4 B`.
  - Run `node tools/version-sync.mjs --check`.
- **Commit** with explicit paths (`git add CHANGELOG.md ROADMAP.md …`, never `-A`), as a merge commit.
- **Rollback.** Before the commit: `git merge --abort`. After it, while unpushed:
  `git reset --hard ORIG_HEAD`. That is safe only on next/0.6.5, and only if nothing else landed.

### M2 · SESSION: gate on next/0.6.5, on the host
- `npm run gate`. Read the counts off the run.
- **Proof.** All six steps pass, with **0 skipped** (the private tree has every document).

### M3 · LUKE's go: merge next/0.6.5 into main, then push
- Ask every session to stop writing to the main checkout for these minutes.
- In `/var/home/lrose/Dev/Amalgative Sequence`:
  `git switch main && git pull --ff-only && git merge --ff-only next/0.6.5`
- If main moved after M1, `--ff-only` refuses. Merge main into next/0.6.5 again (M1 again, CHANGELOG
  proof included), re-run M2, and retry.
- **LUKE:** `git push origin main`. It starts nothing (gate, couplings: dispatch-only;
  web-deploy waits on a gate run).
- **Proof.** `git log --oneline next/0.6.5..main` and `git log --oneline main..next/0.6.5` both print
  nothing.
- ⚠ **From this moment the Server's main checkout goes red on vendorDrift (2)** in any local run.
  Main's `wire.ts` now reads 1.3.0 and the Server's main still reads 1.0.0. Tell the Server
  session before M3. V2 turns it green.
- ⚠ From here main is 0.6.5. A 0.6.4 hotfix now ships as 0.6.5, with everything in it. That is
  the rule anyway: every iteration ships.
- **Rollback** (only before the push): `git reset --hard ORIG_HEAD` on main. After the push, fix forward.

### M4 · SESSION: full gate on main, 0 skipped
- On the host, in the main checkout: `npm run gate`.
- **Proof.** All six steps pass, and the count of skipped tests is 0.

### M5 · SESSION: public snapshot, full
- `node tools/public-snapshot.mjs <new-empty-dir-outside-the-repo>/Sequence --full`
- **Proof.** It prints `public-snapshot: ready` and exits 0. (a) 0 excused, (b) 0 hits, (c)
  every skip carries a reason, (d) `npm ci`, `npm test` and `npm run build` pass.

### M6 · SESSION: release dry run, 0.6.4-beta → 0.6.5-beta
- It refuses off `main`, so it **cannot run on next/0.6.5**. It runs here, after M3.
- **Command.** On the host, in the main checkout:
  ```
  git -C /var/home/lrose/Dev/amalgative-support-seqdocs065 fetch origin
  git -C /var/home/lrose/Dev/amalgative-support-seqdocs065 show origin/main:site/status.json > <scratch>/status.json
  AMALGATIVE_REGISTRY=<scratch>/status.json node tools/release.mjs patch --dry-run
  ```
  - Call `node tools/release.mjs` directly. `npm run release patch --dry-run` hands `--dry-run`
    to npm, not to the script.
  - Why `AMALGATIVE_REGISTRY`: the default `../amalgative-support` is another session's
    checkout on an old branch, with local edits. The docs branch's new 0.6.5 entries must not be
    in the registry step 3 reads, because they are not in RELEASE.md's roster (0.6.4 plan P11).
- **Checks.** Steps 1 to 6 as in 0.6.4 P11. Step 6 plans `0.6.4-beta → 0.6.5-beta`. The surface
  report must show no unannounced removal. (Today's `COMMAND_REGISTER.html`: main 329 actions,
  next/0.6.5 352. Expect additions only.)
- **Proof.** `release: DRY RUN — every check passed. 0.6.4-beta -> 0.6.5-beta would be cut.`

---

## 3. The Server ships with it

Order: **Sequence main (M3) → the Server's tests green beside it (V1) → Luke merges and pushes
the Server (V2) → release step (V3)**. All of this happens before U2, so the release notes can
name the Server commit.

### V1 · SESSION (the Server session, or a read-only run here with Luke's OK): Server tests beside Sequence main
- The main checkout `/var/home/lrose/Dev/Amalgative Sequence` must be **at or after the M3 merge**.
  The drift test reads that working tree, not a ref.
- In `/var/home/lrose/Dev/server-resource-calendar`: `npm run typecheck && npm test`, with no pipe.
- **Proof.**
  - `⚠⚠ (2) \`entityKey\` and the sheet version have not drifted from Manage's copy` passes
    (it checks the four entity keys and `WIRE_SCHEMA_VERSION = "1.3.0"`).
  - 0 fail. The skip count matches ROADMAP's 1 or is explained.
- **Rollback.** Nothing changes.

### V2 · LUKE: merge the Server branch into the Server's main, and push
- ⛔ **A push to the Server's main starts its `gate.yml`, and so does opening a PR.** That is an
  Action and needs Luke's go.
  - (a) Merge locally with `--ff-only` and push main: **one gate run**.
  - (b) A PR: one run on the PR and one more on the merge.
- The Server's main checkout belongs to another session. Either Luke merges from the
  `server-resource-calendar` worktree (`git push origin protocol/resource-calendar:main` after
  confirming `--ff-only` holds), or that session pulls and merges. Tell that session either way.
- **Proof.** `git ls-remote origin main` equals `721d7b4` (or the merge commit). The Server's gate
  run is green. The Server's main checkout, pulled, passes vendorDrift (2) beside Sequence main.
- **Rollback.** Before the push, nothing. After it, revert on the Server's main. A pushed commit is
  not recalled.

### V3 · DECIDED 2026-10-20 (Luke: "Merge is the release"): what "deploying the Server" means for 0.6.5
- **DECIDED: (a).** The Server branch is merged and pushed alongside 0.6.5 (V2, one Server gate Action with Luke's go); no packaged Server download for 0.6.5. The release notes name the Server commit calendars, repeat patterns and columns need.
Measured today: there is **no hosted Server and no published Server package** (dl
`/server/` returns 404; the Cloud Terraform is a starting point only). Sequence users point
the **Server address** setting (`collab.serverUrl`) at a server they run themselves. The choices:
- **(a) The merge is the release.** Self-hosters run from a source checkout or the Docker image
  (`apps/self-hosted/Dockerfile`). Sequence's release notes say calendars, repeat patterns and
  columns need a Server at or after `<V2 commit>`. **Recommended for 0.6.5.** It adds no new
  first-time step to Sequence's release day.
- **(b) Publish a Server beta alongside.**
  - Package it: `node tools/package-server.mjs --released <release day>` → `dist/server/`.
  - ⚠ The date starts the 120-day keyless window.
  - It is the Server's **first** upload: `dl.amalgative.com/server/<ver>-beta/`, the page
    `amalgative.com/software/server/`, and a version decision (`0.1.0` stays, or `0.1.1`).
  - That needs its own checklist. Do not fold it into this day unprepared.
- **(c) Cloud** (`terraform plan`): not production-ready by the Server's own README. Out of scope.

---

## 4. The cut

**C1 · LUKE (his go), on the HOST, not in the build box.**
```
cd "/var/home/lrose/Dev/Amalgative Sequence" && git switch main && git pull --ff-only && \
  AMALGATIVE_REGISTRY=<scratch>/status.json npm run release patch
```
- Use the same registry copy as M6, re-taken on the day. The roster must agree with support
  `origin/main`.
- **Checks** (release.mjs): clean tree on main; siblings fetched (1b); generated files; RELEASE.md
  vs registry; licence guard; changelog notes; version plan `0.6.4-beta → 0.6.5-beta`; surface
  report against `v0.6.4-beta`; the full local gate.
- Then it writes `version.json`, `## 0.6.5-beta — <today>`, the version-sync targets and
  `COMMAND_REGISTER.html`. It commits `release: 0.6.5-beta` and tags `v0.6.5-beta`.
- ⚠ The commit uses `git add -A`. Ask every session to stop writing to the main checkout.
- ⚠ `releasedOn` is the cut's date. Cut on the day you publish.
- No passphrase is needed here.
- **Proof.**
  - The last line reads `release: 0.6.5-beta is tagged and built, and NOTHING IS PUBLISHED YET.`
  - `cat version.json` shows 0.6.5 and today's date.
- **Rollback** (only while nothing is pushed): `git tag -d v0.6.5-beta && git reset --hard HEAD~1`.

**C2 · SESSION: verify the tagged commit.** As 0.6.4 C2:
- `git rev-parse v0.6.5-beta^{commit}` = `HEAD`
- `npm test`: 0 fail, 0 skipped
- `git show v0.6.5-beta:CHANGELOG.md | grep -n '^## 0.6.5-beta — '`
- **Added for 0.6.5:** the `## 0.6.4-beta` section is still byte-identical to the 0.6.4 tag's (the
  M1 proof, run against `v0.6.5-beta:CHANGELOG.md`).

**C3 · LUKE: push the release commit to the private main, then the private tag.**
- `git push origin main`, then `git push origin v0.6.5-beta`. Both start nothing.
- The Mac fetches the tag from the private clone (B2).

---

## 5. The public repository (second commit)

**S1 · SESSION: two snapshots from the tag.** As 0.6.4 S1, with `/var/home/lrose/Dev/release-0.6.5/`:
- `git worktree add --detach /var/home/lrose/Dev/release-0.6.5/src v0.6.5-beta`
- the **proof** copy, `…/proof/Sequence --full`
- the **pristine** copy, `…/commit/Sequence`
- **Proof.** `public-snapshot: ready`, exit 0. Both name `HEAD <tag commit>` and the same file count.

**S2 · SESSION: the existing public clone is current and clean.**
- `/var/home/lrose/Dev/public/Sequence` was made in 0.6.4's S2.
- `git -C … switch main && git -C … pull --ff-only`, then `git -C … status --porcelain` must print nothing.
- Check the per-repo identity is still set: `git -C … config user.email` = `support@amalgative.com`.
- ⛔ Never `git init`, and never re-clone into a folder directly under `~/Dev` (0.6.4 S2).

**S3 · SESSION: copy the pristine snapshot in, removals included.**
```
rsync -a --delete --exclude=.git --exclude=node_modules --exclude=dist \
  /var/home/lrose/Dev/release-0.6.5/commit/Sequence/ /var/home/lrose/Dev/public/Sequence/
```
- ⚠ Unlike 0.6.4, **`--delete` is needed**. A file removed between 0.6.4 and 0.6.5 must go from the
  public tree too. (None were removed on next/0.6.5 as of 2026-10-20, but the merge with main can
  change that.) The excludes protect the clone's history and S4's install.
- Stage it in the public clone: `git -C /var/home/lrose/Dev/public/Sequence add .`
  - That is the public clone, where the whole tree IS the snapshot. `add .` stages removals too.
- **Proof.**
  - `git -C … ls-files | wc -l` equals the snapshot's file count.
  - `git -C … status --porcelain` shows no unstaged or untracked line.
  - `git -C … diff --cached --stat | tail -1` is plausible next to `git diff --stat v0.6.4-beta v0.6.5-beta` in the private repo.

**S4 · SESSION: the suite in the clone, staged, before the commit.**
- `cd /var/home/lrose/Dev/public/Sequence && npm ci && npm test`, with no pipe.
- **Proof.** Fail 0. Read pass and skip off the run, and compare with 0.6.4's S4/A4.

**S5 · LUKE: the commit and the tag.**
- `git commit -m "Amalgative Sequence 0.6.5 B"`
- `git tag -a v0.6.5-beta -m "0.6.5-beta — <releasedOn>"`
- **Proof.** Author and tagger both read `Amalgative <support@amalgative.com>`.
  `git show v0.6.5-beta:version.json` reads 0.6.5.

**S6 · LUKE: push main only.**
- `git push origin main`. No workflow fires.
- Re-check that `web-deploy.yml` is still disabled on the public repo: `gh workflow list --repo amalgative/Sequence`.
- **Proof.** `git ls-remote origin main` equals the local commit, and the page shows the new README,
  CONTRIBUTING and the issue templates.
- **Rollback.** ⛔ None: a public push cannot be recalled. S1 is the gate.

---

## 6. Desktop builds and signing

**B1 · LUKE's go (an Action).** As 0.6.4 B1, with the tag `v0.6.5-beta`:
1. `git -C /var/home/lrose/Dev/public/Sequence push origin v0.6.5-beta`. It starts nothing.
2. On the public repo: Actions ▸ release ▸ Run workflow, branch `main`, tag `v0.6.5-beta`,
   `pointer_only` unticked.
- **Checks.** Windows NSIS + MSI and Linux AppImage + deb + rpm are built, each with a `.sig`. The
  Linux job's log has the `appimage-licences: … attributed to …` line (the changed tool, Q3).
  `publish` **refuses at "Publish" with the macOS message and nothing uploaded**. That red is
  expected.
- **Proof.**
  - `gh run view <id> --repo amalgative/Sequence`
  - `latest.json` still reads 0.6.4-beta, and `dl…/sequence/0.6.5-beta/` returns 404.
  - A SESSION downloads the artifacts and runs the key-id check on every `.sig`: `same key … 83e84bd295b481eb`.
- If the run never *starts*, that is billing (0.6.4 P7).

**B2 · MAC (Luke types the passphrase and uses his Developer ID).**
- `bash tools/macos-release.sh v0.6.5-beta --app sequence`, in Redline's checkout, after C3.
- **Proof.** The script's verification passes. The dmg, `.app.tar.gz` and `.sig` are in
  `~/Developer/amalgative/macos-artifacts/sequence-v0.6.5-beta/`. The key-id check prints `same key`.

The local-build fallback is as in the 0.6.4 plan: incomplete, and Luke's decision.

---

## 7. Publishing, so installed 0.6.4 copies are offered 0.6.5

**U1 · MAC SESSION.** As 0.6.4 U1:
- Make a worktree at `v0.6.5-beta` first.
- Put the hosting settings there.
- `gh run download <B1 id> --repo amalgative/Sequence --dir <wt>/src-tauri/target/release/bundle`.
- Add B2's files.
- `node tools/publish.mjs --finish-uploaded --dry-run`
- **Proof.** No refusal. The `latest.json` preview names `0.6.5-beta` with **5** files.

**U2 · LUKE's go: the same command without `--dry-run`.**
- **Proof (SESSION, from Linux):**
  - `curl -s -H 'Origin: https://amalgative.com' -D - https://dl.amalgative.com/sequence/latest.json`
    gives `0.6.5-beta`, 5 files, and `access-control-allow-origin: https://amalgative.com`.
  - Every file URL answers 200.
  - All three `beta/<target>.json` read `"version": "0.6.5"`, with `Cache-Control: no-cache`.
  - **The key-id check**, `node <scratch>/keyid.mjs https://dl.amalgative.com/sequence/beta/<target>.json`,
    prints `same key … 83e84bd295b481eb` for `linux-x86_64`, `windows-x86_64` and `darwin-aarch64`.
- **Rollback.** Version folders are immutable, so the rollback is a forward fix, 0.6.6.
  `publish.mjs --pull` is only for a build that must not be installed (0.6.4 plan U2).

---

## 8. Web app, docs, website

**W1 · SESSION:** `node tools/deploy-web.mjs --build --ref v0.6.5-beta --dry-run`, from the private
main checkout.

**W2 · LUKE:** `node tools/deploy-web.mjs --build --ref v0.6.5-beta`, then type `deploy`.
- ⛔ A session never passes `--yes`.
- **Proof.** The tool's live checks pass. A fresh browser's About reads `0.6.5 B`.
- **Rollback.** `--ref v0.6.4-beta` the same way.

**D1 · SESSION: docs branch current** (`/var/home/lrose/Dev/amalgative-support-seqdocs065`, `docs/sequence-0.6.5`).
- After 0.6.4's D5 has landed on support main: `git fetch origin && git merge origin/main`, then
  `npm run build`.
- ⚠ The branch was cut from `docs/sequence-0.6.4`. Once that has merged to support main, the
  0.6.4 commits come back as already merged.
- **Proof.** `git status -sb` is not behind `origin/main`, `npm run all` is green, and the 0.6.5
  pages are committed.

**D2 · SESSION: after U2, not before.**
- `site/content/sequence/changelog.md`: date the 0.6.5 heading in the shape
  `## 0.6.5 B — <d Month yyyy>`. Or regenerate it with
  `node site/tools/changelog.mjs --sequence=<CHANGELOG.md at v0.6.5-beta>`, which copies only
  released sections.
  - Check that the 0.6.4 section did not change (the M1 trap, seen from the docs side).
- `site/status.json`: flip every entry marked "Flip to shipped when 0.6.5 is live" from `partial`
  to `shipped` and delete its `gap`. **Count them on the day.** Today there are 0, because the
  docs are not yet written.
- `products.sequence`: restate its `note` as 0.6.5 published, and set `verifiedAt`.

**D3 · SESSION: the open-source page from the public commit.**
- `node site/tools/notices.mjs --sequence=/var/home/lrose/Dev/public/Sequence`, then the same
  with `--check`.
- The dependencies are unchanged since 0.6.4 (measured 2026-10-20), so the list should not change.
  The page still names the commit it read, so it must be regenerated.
- **Proof.** `--check` exits 0, the page names the 0.6.5 public commit, and `git diff` on the page
  shows only the commit and date lines. **If any package line changes, stop.** It means a
  dependency changed after 2026-10-20 (in M1's merge, or later), and that needs a look before
  publishing.

**D4 · SESSION:** `npm run all` (build, check, verify; verify reads `../Amalgative Sequence` at or
after the tag). Commit with explicit paths.

**D5 · LUKE: merge to support main and push.**
- ⚠ The push starts `docs.yml`. Each support push needs his OK.

**X1 · MAC:** `node tools/sync-docs.mjs`, then `--check`, then `node tools/deploy.mjs --manifest`.
- No legal or download page changes for 0.6.5. `software/sequence/` reads `latest.json`.

**X2 · LUKE:** `node tools/deploy.mjs --bundle` (or `--rsync`, as 0.6.4 X2).
- **Proof (SESSION, curl):**
  - `docs/sequence/changelog.html` has `0.6.5 B — <date>`.
  - `software/sequence/` offers 0.6.5.
- **Rollback.** Re-upload the previous bundle.

---

## 9. After

**A1 · SESSION: records, explicit paths.**
- NEXT_SESSION.md.
- A HANDOFF entry.
- ROADMAP: tick the 0.6.5 rows and the Server rows (`c8cdbdd`, `3800f62`, `fe3e967`, `721d7b4`
  merged).
- RELEASE.md header: 0.6.5 B published, next 0.6.6 B.

**A2 · LUKE / PM: tell the other sessions.**
- **Server**: the branch is merged, and drift (2) is green beside Sequence main.
- **0.6.6** (`next/0.6.6`): merge main now. Its CHANGELOG notes go under the new `## Unreleased`,
  not into a released section. The same trap applies at 0.6.6's merge.
- Draft and Redline: nothing schema-related. Sequence is on wire 1.3.0, PROTOCOL_VERSION 1.

**A3 · SESSION: an installed 0.6.4 is offered 0.6.5** (Linux, `DISPLAY=:96`, scratch HOME).
- Run 0.6.4's AppImage from `https://dl.amalgative.com/sequence/0.6.4-beta/`. There is no
  agreement screen since 0.6.4.
- 0.6.4 checks by itself. Let it, or use Help ▸ Check for Updates….
- **Proof.** It offers 0.6.5. Optionally install and relaunch: About reads `0.6.5 B`. Then open a file
  that 0.6.5 saved in 0.6.4 and confirm the "written by a newer version" message (Q2's note is true).

**A4 · SESSION: the public repo builds for a stranger.**
- A fresh clone into a folder named `Sequence`, then `npm ci && npm test`.
- **Proof.** Fail 0. Compare the counts with S4.

**A5 · SESSION: cleanup.**
- `git worktree remove /var/home/lrose/Dev/release-0.6.5/src`.
- Delete the snapshot folders and `<scratch>/status.json`.

---

## Open questions and risks (2026-10-20)

1. **The CHANGELOG merge (M1)** is the one silent failure found. A clean-looking merge publishes
   0.6.5 notes as 0.6.4's. The byte-identity proof in M1 and C2 is the guard.
   - Alternative for Luke: before 0.6.4 is cut, a session moves next/0.6.5's notes into one
     contiguous block at the top of Unreleased. That makes the conflict a single, obvious hunk.
     It would change only next/0.6.5's CHANGELOG.md.
2. **V3: there is nothing to deploy the Server to.** DECIDED 2026-10-20 (Luke): (a), the merge is the
   release. A packaged Server beta is a first-time release of its own.
3. **The Server's gate is an Action on push and on PR** (V2). Luke's go is needed for one run.
4. **The Server's main goes red locally between M3 and V2.** Keep the window short, and tell the
   Server session before M3.
5. **Q2: mixed-version tester note** for calendars and repeat patterns is missing. A 0.6.4 peer
   can show different dates.
6. **The registry the cut reads** (`../amalgative-support`) is another session's checkout on an old
   branch with local edits. Use `AMALGATIVE_REGISTRY` (M6, C1).
7. **`appimage-licences.mjs` changed.** Rehearse it on Ubuntu 22.04 (Q3) before B1.
8. **Dependencies: none changed**, so the notices need no work beyond D3's regeneration. Re-check
   after M1, since main's 0.6.4 release commit could in principle carry one.
9. **Not measured here:** the gate counts on next/0.6.5 (M2 measures them), and the Server tests
   today (ROADMAP's 2026-10-19 figures are quoted).

## Order at a glance

```
Q0 0.6.4 live (0.6.4 plan) → Q1 its records + docs on main
Q2 tester note · Q3 Ubuntu licences rehearsal · Q4 docs written · Q5 Server branch current
  → M1 merge main into next/0.6.5, CHANGELOG fixed by hand (byte-identity proof)
  → M2 gate on next (0 skipped)
  → M3 ff-merge into main + push (Luke; tell the Server session first)
  → M4 gate on main (0 skipped) → M5 snapshot --full → M6 dry run 0.6.4-beta → 0.6.5-beta
  → V1 Server tests green beside main → V2 Server merge + push (Luke; one gate Action) → V3 (decided: the merge is the release)
  → C1 cut (Luke, host) → C2 verify → C3 push private main + tag (starts nothing)
  → S1 snapshots → S2 clone current → S3 rsync --delete + stage → S4 staged suite
  → S5 commit + tag (Luke) → S6 push main (Luke)
  → B1 push public tag → Actions ▸ release ▸ Run workflow v0.6.5-beta (publish refuses on macOS, expected)
  → B2 Mac build + notarise
  → U1 assemble + dry run (Mac) → U2 publish (Luke) → feeds + key id
  → W1/W2 web app        D1..D5 docs (D2 only after U2)        X1/X2 website (with D5)
  → A1..A5
```
