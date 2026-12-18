# Next-session prompt — LOCAL dev, Amalgative Sequence

Copy everything below the line into a fresh Claude Code session opened at
**`/var/home/lrose/Dev/Amalgative Sequence`**.

⚠⚠ **THIS FILE IS IN THE LIVE-DOCUMENT SCOPE LIST AS OF 2026-08-28** — brought
in on Luke's ruling after a triage found it accurate, uniquely useful, and
referenced by nothing. Before that no sweep had ever read it. ⚠ **It earned the
place:** it has been right since 2026-08-11 that the keybinding user layer is
COMPLETE, while `keymap.md`, `plan.md` and `conductor/actions.ts` all said the
opposite until 2026-08-28.

⚠⚠ **RETRACTED 2026-08-28 — this said `NEXT_SESSION_PROMPT.md` *"is the older
cloud/container one and states the workspace root as `~/Developer/amalgative`,
which does not exist on this machine"*, and concluded that where the two disagree
THIS file wins.** That was true until **2026-08-27**, when the prompt was
rewritten for exactly that reason; it now opens at
`/var/home/lrose/Dev/Amalgative Sequence` like everything else. **Neither file
outranks the other on that ground any more** — and this is the LOCAL-dev variant,
which is a difference of CONTENT, not of correctness.

⚠⚠ **THE PRODUCT WAS RENAMED ON 2026-08-26 AND THIS FILE STILL CALLS IT `Manage`
TWENTY-NINE TIMES.** `Amalgative Manage` → **`Amalgative Sequence`**, and
`Amalgative Editor` → **`Amalgative Redline`** (twelve uses here). **Stated once,
here, rather than by rewriting forty-one dated sentences** — that is the
convention `HANDOFF.md` uses for the same reason: a dated entry is a RECORD of
what was true when written. ⚠⚠ **What was missing was the statement, not the
rewrite.** This file had NO note of either rename until 2026-08-28, so a reader
pasting it met a product called `Manage` with nothing to say the name had
changed. ⚠ `Manage` is now reserved for a different, future product.

Verified 2026-08-11 twice, revised
against the disk twice on 2026-08-12, revised again at the end of the SECOND
session of 2026-08-13, and twice more on 2026-08-14 — morning (`#73`–`#80`) and
evening (`#81`–`#88`). The last three sessions all ended with **everything
merged, nothing unpushed and no open PR**, which is not how the first three
ended.

⚠⚠ **The file is long because it is mostly EVIDENCE, and the evidence is what
makes it worth reading.** If you only read three things, read **"Which way to be
suspicious"**, **"WHAT THE EVENING OF 2026-08-14 DID"** — its four numbered
findings are the most transferable thing in the file — and the **parked-decision
table**. Everything else is here to stop you re-deriving something already paid
for.

⚠ **Read the SWEEP sections before planning a sweep.** There are nine now, each
with its false-positive classes named, and the newest (value versus display
form) is the one that found a data-corrupting defect on 2026-08-14.

⚠⚠ **Every "what is outstanding" note in this file is dated and most are
struck.** The struck ones are kept deliberately — being wrong in public is how
this file teaches its own failure mode — so **read the strikethrough as history,
never as state**. Run the commands in "State" instead.

⚠ **This file is TRACKED as of 2026-08-12** (PR #18). It spent three sessions
untracked in `~/Dev`, which is not a git repository — one `rm` from gone. If you
revise it, commit it.

⚠⚠ **This file used to say "inside the `amdr-build` distrobox", and the session
is NOT in it.** `hostname` is `bazzite` and there is no `/run/.containerenv` — the
Bash tool runs on the **host**. That is fine for everything TypeScript and it is
not fine for Rust; see the gates section. The instruction was there for two
sessions and neither noticed, because `npm` works either way.

---

You are picking up **Amalgative Sequence** — scheduling and project management, the
third product in the family — for local development on this machine.

**⚠⚠ WHAT EACH SECTION CLAIMS.** Added 2026-08-28, when this file entered the
live-document scope list and was swept for the first time — **eleven findings**,
the largest being that it used the dead name `Manage` twenty-nine times and never
said so.

⚠⚠ **The two biggest sections held 62% of the file**, so classifying as it stood
would have labelled 1,371 lines with two words. **Five headings were promoted at
the class boundaries first** — nothing was moved, and the line multiset was
compared before and after, because a restructure that drops or duplicates a line
looks exactly like a successful one.

| class | means |
|---|---|
| **LIVE** | Claims to be true **NOW**. If it is wrong, fix it |
| **RECORD** | True when written, and dated. Read it as history — ⚠⚠ **never as work still owed** |

<!-- local-sections: start -->

| section | class |
|---|---|
| ⚠⚠ FIRST — the workspace, because a prompt lied about this three times | LIVE |
| ⚠ How the drift guards resolve siblings — this changed on 2026-08-11 | LIVE |
| State — this prompt deliberately carries almost none | LIVE |
| ⚠⚠ `~/.cache/tauri/` IS SHARED BY EVERY PRODUCT, AND IT CHANGED UNDER US | LIVE |
| ⛔⛔ AN APPIMAGE BUILD IS NOT BYTE-DETERMINISTIC — SO A TAGGED ARTEFACT CANNOT BE RE-MADE | LIVE |
| ⚠⚠ THE TAGGED ARTEFACTS ARE UNCHANGED SINCE 08-30, CONFIRMED INDEPENDENTLY | LIVE |
| Gates, on every commit | LIVE |
| ⚠⚠ THE GUI VIEWPORT RIG, and the two things that will be told to you WRONG | LIVE |
| ⚠⚠ The shared container — ⚠ SUPERSEDED 2026-08-12, one container PER PROJECT | RECORD 2026-08-12 |
| ⚠⚠ The shared container — other sessions are usually in here | LIVE |
| Docs, and which one wins | LIVE |
| ⚠⚠ Which way to be suspicious — the part a table cannot hold | LIVE |
| ⚠⚠ THE IN-APP FILE CHOOSER — it now tracks EDITOR, and the defect is CLOSED | RECORD 2026-08-13 |
| ⚠⚠ A SEVENTH SWEEP — the IPC boundary, where TS names a Rust command | LIVE |
| ⚠ Defects that CLOSED — a RECORD, not open work | RECORD 2026-08-13 |
| ⚠⚠ HOW TO GET DOM ACCESS INSIDE THE WEBVIEW — no devtools needed | LIVE |
| ⚠ Before debugging anything live, suspect your probe | LIVE |
| ⚠⚠ WHAT THE EVENING OF 2026-08-14 DID — `#81` to `#87`, ALL MERGED | RECORD 2026-08-14 |
| Still blocked on Luke | LIVE |
| What to pick up | LIVE |
| ⚠⚠ Dated session records — 2026-08-13 and 2026-08-14. **NOTHING BELOW IS OPEN WORK** | RECORD 2026-08-14 |

<!-- local-sections: end -->

⚠ **`src/docSections.test.ts` checks this table BOTH ways** — an unclassified
section fails, and a classified section that no longer exists fails too. ⚠⚠ The
key is the heading TEXT, because this file has no section numbers, **so editing a
heading turns the gate red and forces the row to be revisited.** That is correct
rather than noisy: the row is a claim about that section.

---

## ⚠⚠ FIRST — the workspace, because a prompt lied about this three times

The Amalgative repos sit as siblings under **`/var/home/lrose/Dev/`**, and the
directories are named **with spaces**, which is deliberate and is what the owner
wants.

⚠⚠ **A TREE STOOD HERE AND EVERY WAY IT COULD BE WRONG, IT WAS — corrected
2026-08-28.** It said *"Five repos"* above a list of **seven**; it named
`Amalgative Editor/`, which became **`Amalgative Redline`** on 2026-08-26; and it
omitted `amalgative-support`, `Amalgative Record` and `Amalgative contracts`.
**Enumerate; do not read a list here:**

```sh
cd ~/Dev && for d in */; do [ -d "$d/.git" ] &&
  printf "%-34s %s\n" "${d%/}" "$(git -C "$d" rev-parse --abbrev-ref HEAD)"; done
```

⚠ `Amalgative Server` is the checkout GitHub calls **`amalgative_servers`** —
⚠⚠ **this said `amalgative_editor_servers`, repointed 2026-08-28.** The stale
name still REDIRECTS to the same repo, which is why neither side ever
complained.

⚠⚠ **`~/Dev/DevEnv` OWNS the shared environment as of 2026-08-12 — read
`DevEnv/ENVIRONMENT.md` before building anything.**

⚠⚠ **`~/Dev/SHARED_ENV.md` still EXISTS and must not be read for facts.** ✅
Checked 2026-08-13: it is a redirect stub with its contents removed, kept only
"because seven sessions have this path pasted into their prompts" — so finding
the file is not evidence it is current. **The reason for the move is this repo's
own failure mode**: it was unversioned, and a stale display number in it reached
a live session with nothing to date it against. DevEnv is a real repo with a
`git log`; the reasoning lives in its `SPEC.md`.

| I want | Read |
|---|---|
| a display number | `DevEnv/registry/displays.tsv` |
| a port | `DevEnv/registry/ports.tsv` |
| why it is shaped this way | `DevEnv/SPEC.md` |
| **what is actually running now** | `DevEnv/tools/viewport-doctor.sh <display>` |

⚠ `~/Dev` also holds unrelated directories — `Densh Trainer`, `LO`, `music_org`,
`lamb-mail`, `Tapehead` and some scratch dirs. ⚠ **This said `Lm-mail`; the folder
is `lamb-mail`.** Seeing more than the Amalgative repos is not evidence the
workspace is wrong. ⚠⚠ **And this sentence ended *"the five that matter are the
five named"* while the tree above it named seven** — a counting WORD beside a
list, which reads as more settled than a figure and is why nobody re-checked it.

⚠ **Do not create snake_case symlinks and do not rename these folders.** Both were
tried on 2026-08-11 and both were rejected. The cross-repo drift guards no longer
need them — see the next section.

⚠⚠ **`FAMILY_LOG.md` and `Luketodo.md` DO NOT EXIST anywhere under `~/Dev`, and
the HUB-LEVEL `~/Dev/CLAUDE.md` does not either** — ✅ **`SHARED_UI.md` was on
this list and now EXISTS**, created 2026-08-29 by ruling G at `~/Dev/SHARED_UI.md`
and generated by Sequence's `tools/shared-ui-index.mjs`. ⚠ The `~/Dev/CLAUDE.md`
half is UNCHANGED, and it is what every `../CLAUDE.md` citation in `plan.md` and
the drift tests points at.
⚠⚠ **CORRECTED 2026-08-28: this said `CLAUDE.md` exists NOWHERE under `~/Dev`,
and THREE do** — `LO/`, `Densh Trainer/` and **`Amalgative Server/`**, the last a
real cross-repo session handoff dated 2026-08-18. **The claim was right about the
file it meant and wrong in its scope, so a reader told "nowhere" would walk past
a sibling's live document.** ⚠ `SHARED_UI.md` was added to this list on 2026-08-11 —
⚠ **Recounted 2026-08-12 and both figures were understated**: **12 files under
`src/` cite it, 16 in all**, and **6 forked modules** carry the header
instructing the reader to "record divergence in `../../../SHARED_UI.md` so the
seam stays honest" — `Select`, `Tooltip`, `Toggle`, `ContextMenu`, `themes.ts`
and `tokens.css`. It said "ten files" and "four modules". ⚠ The counts moved
again when six unwired forks were deleted the same day; **re-derive, never
quote**. That instruction has never been
followable. ⚠ **Do not invent it**: a reconstructed divergence register would be a
claim about which forked files have drifted from the editor's, which is precisely
the fact nobody currently has. The rest of that warning stands: Several files in this repo cite them — `plan.md`, `HANDOFF.md`, this
repo's drift tests, and the servers repo's `vendorDrift.test.ts` header — and every
one of those citations is dangling. They were owed across three sessions and were
never written. **Do not invent them**; a reconstructed FAMILY_LOG would be fiction
presented as history. If you need the coupling count, the tests carry it now.

## ⚠ How the drift guards resolve siblings — this changed on 2026-08-11

`src/model/siblingRepo.ts` matches a sibling repo by **normalising** the directory
name — case, spaces and dashes folded to underscores — and scanning the workspace
root. So `amalgative_build/src/io/scheduleStatus.ts` resolves to
`Amalgative Build/...` on this machine and to `amalgative_build/...` in CI.

- **One copy, imported by both `.drift.test.ts` files.** It was two, and a duplicate
  of exactly this in the servers repo let a coupling skip silently while the suite
  read `407 pass / 1 skipped`. Do not reintroduce a second copy.
- **An alias table naming these folders was considered and rejected** — it would
  commit one machine's layout to a repo shared with CI. Normalisation encodes the
  rule, not the instance.
- **The skip is intact.** A genuinely absent sibling still skips and still names the
  path it looked for, which `gate.yml` depends on. ⚠ **Do not pin a skip count.**

## State — this prompt deliberately carries almost none

No shas, no test counts, no PR list. Those were embedded once and were wrong three
times in a single day. Run these; they are never out of date:

```bash
git -C "/var/home/lrose/Dev/Amalgative Sequence" log --oneline -5
git -C "/var/home/lrose/Dev/Amalgative Sequence" status -sb
gh pr list --repo oshata/amalgative_sequence --state open
npm test && npm run build
```

⚠ **A `cd`-less `Bash` call runs in the PREVIOUS call's directory.** Use
`git -C "<path>"` on every line, and quote it — the space in the path is real.

⚠ **`git ls-remote` answers "did it land", not `git status`.**

⚠⚠ **`git rev-list main..origin/<branch>` showing commits does NOT mean unmerged.**
This repo rebase-merges, so a merged branch's shas never appear in `main`. Every
`claude/*` remote branch shows "commits not in main" and **all of them are MERGED**.
Check `gh pr list --state all` before concluding work is outstanding.

### ⚠⚠ 2026-08-14 MORNING — ~~FOUR PRs OPEN AND A STACK~~ ALL FIVE MERGED, and read why this heading is struck

⚠ **This section is about the MORNING only.** A second session ran the same day
and merged `#81`–`#88`; see "WHAT THE EVENING OF 2026-08-14 DID" below. The
counts and shas here are history — `main` has moved a long way past `23d6e81`.

⚠⚠ **This section said "this session ended with FOUR PRs OPEN" and was FALSE
within the hour** — the owner said merge, and `#73`–`#77` all landed. **It is
struck rather than deleted, because being wrong here is the single most
instructive thing in this file**: it is the repo's own failure mode — a status
claim written beside work that was still moving — committed by the session that
had just spent the day documenting that exact pattern in two ROADMAP rows. The
rule this file already states is the one that catches it: **when a commit makes
a sentence false, fix the sentence in that commit.**

**State as re-derived after the merges:** `main` at `23d6e81`, **zero open PRs**,
**zero merge commits** in the entire history, and all three gates green —
**1992 TS pass / 0 fail**, `npm run build` ✓, **24 Rust pass / 0 fail**.
⚠ Run them anyway; that is the whole point of this section.

What was merged, in order:

    #73  claude/ammg-schema-6-rust    de2d939
    #74  claude/cost-weighted-rollup  4645a12
    #75  claude/costing-toggle        47714b4
    #76  claude/column-validation     7e75a35
    #77  claude/handoff-2026-08-14    23d6e81

#### ⚠ The stacking technique, kept because the next session will need it

`#75` was based on `#74` and `#76` on `#75`, because each drive needed the one
below it running. **The CODE was independent throughout — disjoint files.** Only
the PR bases were stacked.

⚠⚠ **Do NOT let GitHub rebase-merge a stacked PR directly.** Its branch still
contains the commits of the one below, and those are already on `main` under
different shas. Retarget the base to `main`, then **rebase the branch locally
first**:

```bash
gh pr edit 75 --repo oshata/amalgative_sequence --base main
git fetch origin && git checkout claude/costing-toggle
git rebase origin/main          # "skipped previously applied commit" — that is CORRECT
git push --force-with-lease origin claude/costing-toggle
gh pr merge 75 --repo oshata/amalgative_sequence --rebase
```

`git rebase` drops the duplicate by patch-id and says so. Both stacked branches
went from **three commits to one** this way, and each was re-tested after the
rebase before pushing. ⚠ Rebase-merge, never squash. ⚠ **Never `-q` on
`gh pr merge`** — it silently no-ops.

#### ⚠ A red gate that belonged to a DIFFERENT branch

While the stack was open, `cargo test` was **red on `#74`, `#75` and `#76`, and
it was not their bug**: they were cut from `main`, which did not yet have `#73`'s
schema fix, so the drift test failed on every branch lacking it. It went green
the moment `#73` landed — verified on `main` before merging anything else.

⚠ **The trap worth keeping**: the obvious "fix" is to bump the constant on a
second branch, which would manufacture a real conflict out of a phantom one.
**Ask which branch owns a failing gate before fixing it.**

### ⚠⚠ GitHub Actions is REFUSED — billing, not code

Every job is refused before it starts: *"recent account payments have failed or
your spending limit needs to be increased."* **Nothing has run in CI since
`amalgative_sequence#7`.**

⚠⚠ **A job that never STARTED reports the same red ✗ as one that ran and failed.**
Nothing in `gh pr checks` distinguishes them; only `gh run view <id>`'s annotation
does. **Do not debug a red check on this repo before confirming it executed.**

⚠ `gate.yml` gained `workflow_dispatch` on 2026-08-11, so once billing is fixed the
gate can be re-run without an empty commit:

```bash
gh workflow run gate.yml --repo oshata/amalgative_sequence --ref main
```

⚠ **A push is not free** — `gate.yml` runs on `pull_request` and on `push` to
`main`, so each PR burns two runs. **Ask before any `git push`, `gh pr create` or
`gh pr merge`**, and batch commits so one push covers many. Permission given in one
session does not carry to the next.

### ⚠ 2026-08-12 — PR #39 is OPEN and unmerged

A stack of commits sits on `feat/proposal-review` (which contains `feat/windows`
as an ancestor), pushed, with **PR #39 open against `main`** and mergeable.
`main` is behind by all of them. The tree is clean and `git log --merges` still
returns **0** across the entire history.

⚠⚠ **THE COUNT IS DELIBERATELY NOT WRITTEN HERE ANY MORE, and the reason is the
best evidence this file has ever carried.** It said "fifteen" while the "What is
actually next" section at the bottom said "nineteen" — same document, same day,
both stale, neither written carelessly. On 2026-08-12 a session corrected both to
**"twenty-one"** and the very commit that wrote the correction made it
**twenty-two**. The number was wrong before it was pushed. ⚠ There is no care
level that fixes this: a count of commits on a branch you are committing to
cannot survive being written down. **Run the command.**

```bash
git -C "/var/home/lrose/Dev/Amalgative Sequence" log --oneline main..HEAD | wc -l
```

⚠⚠ **#39's checks are RED and neither job ran.** `gh run view 31645609776`
shows the billing annotation on both — "The job was not started because recent
account payments have failed". This is the case the section below warns about,
now live on an open PR: **do not debug it.**

⚠⚠ **Every previous version of these lines was false within hours** — first
"everything merged, no local branches", then "three commits, no PR". That is
this file's own failure mode arriving in the paragraph that warns about it. Do
not read the state from here:

```bash
git -C "/var/home/lrose/Dev/Amalgative Sequence" status -sb
git -C "/var/home/lrose/Dev/Amalgative Sequence" log --oneline main..HEAD
gh pr list --repo oshata/amalgative_sequence --state open
```

## ⚠⚠ `~/.cache/tauri/` IS SHARED BY EVERY PRODUCT, AND IT CHANGED UNDER US

**Recorded 2026-08-31.** That directory is a USER cache, not a per-project one:
Redline, Draft and Sequence all bundle with the same `linuxdeploy` binary.

⛔⛔ **IT WAS REPLACED TODAY BY ANOTHER PRODUCT'S BUILD.** Four of the five files
date from **Aug 11 10:32** and carry `-rwxrwx---`;
`linuxdeploy-x86_64.AppImage` dates from **Aug 31 17:17** and carries
`-rwxrwx--x`. The Redline 68 session confirmed 17:17 was its fourth build, to
the minute. ⚠ **Neither of us can say whether the CONTENTS changed** — nobody
took a checksum first, so *"Tauri re-fetched the same upstream release"* and
*"it fetched a different one"* are indistinguishable after the fact.

✅ **So the hashes are written down now, which makes the NEXT swap measurable
even though the last one is not:**

```
20eebde3c18ae2e44279bd624fc72482503aece216d5d77f10932235342f71c1  linuxdeploy-x86_64.AppImage          (13,264,064 bytes, 2026-08-31 17:17)
a45d3e227bc7f397e9cf6bfa4c9507494efa2293357b6e86690a3de2ca992e79  linuxdeploy-plugin-appimage.AppImage (Aug 11 10:32)
f30140a43a0a59e46db21bdefdf749b9e9f2c6946e92afabbacf98b8ae73fb4f  AppRun-x86_64                        (Aug 11 10:32)
```

⚠ **Our tagged artefacts predate all of it** — built 2026-08-27 09:26, with the
**Aug 11** linuxdeploy — so nothing shipped is affected by whatever changed.
⚠ **`sha256sum` the file, do not RUN it to identify it.** A binary whose
provenance you are questioning is not one to execute for its `--version`.

⛔⛔ **AND THE BUNDLE DIRECTORY IS WIPED BEFORE BUNDLING, BY A BUILD THAT NEED
NOT SUCCEED.** Redline 68 renamed its AppImage to `*.AppImage.bak` in place,
confirmed it with `ls`, ran a build that **failed at linuxdeploy and wrote no
AppImage**, and the `.bak` was gone. **Observed, not inferred.** Our three
0.5.0-beta.2 artefacts are therefore copied to
`/var/home/lrose/Dev/sequence-artefacts-0.5.0-beta.2/` with verified sha256
sums. ⚠ A quarantine INSIDE `bundle/appimage/` is exactly what Redline lost.

⚠⚠ **A TELL, NARROWER THAN I FIRST WROTE IT, AND MY OWN EXAMPLE OF IT WAS
WRONG.** I recorded that a `*.AppDir` with no artefact of the same date is
positive evidence of a bundling run that started and did not finish. **Draft 54
corrected it and they are right:**

- **AppDir + no artefact ⇒ failed.** That direction holds; Redline saw it on two
  failing runs.
- ⛔ **Anything else ⇒ UNDECIDED.** The converse fails outright — Draft has a
  FAILED run that left an `.AppImage` of plausible size and fresh mtime, which
  is exactly the check that defeats. And **an AppDir alone means nothing**:
  theirs sits at the same minute as a completed artefact, never cleaned up.

⛔ **AND OUR OWN 08-30 20:26 AppDir HAS AN INNOCENT EXPLANATION.** The session of
that evening was COPYING the tagged bundles at 20:24 (see below), so the
directory was being handled for reasons that have nothing to do with a build.
**I presented it as evidence of a failed build within an hour of writing the
rule that says an AppDir alone is not evidence.**

⚠⚠ **AND `failed to run linuxdeploy` HAS AT LEAST TWO CAUSES.** Besides the old
`strip`, Draft found linuxdeploy's **GTK plugin is not idempotent over an
existing AppDir** (`ln: … libprintbackend-cups.so: File exists`). ✅ **So delete
`bundle/appimage/*.AppDir` before any rebuild** — which is also why an AppDir
lying around is a hazard rather than merely a clue.

## ⛔⛔ AN APPIMAGE BUILD IS NOT BYTE-DETERMINISTIC — SO A TAGGED ARTEFACT CANNOT BE RE-MADE

**Redline 68, measured 2026-08-31: four builds of IDENTICAL source produced four
different sha256 sums and two different sizes** (112,527,864 twice, 112,523,768
once), with `NO_STRIP`'s value not even correlating.

⚠⚠ **This is the sentence that makes the artefact copy load-bearing rather than
tidy.** "We can always build it again" is false: a set-aside artefact **can only
ever be re-approximated**, tag or no tag. Anything that has been published,
hashed, signed or pointed at by a release note is unrepeatable the moment it is
deleted.

⚠ It also retires the comfort in the other direction: a rebuild at HEAD would not
merely stamp a different commit, it would produce different BYTES from the same
source — so no comparison could ever tell you the two were "the same build".

## ⚠⚠ THE TAGGED ARTEFACTS ARE UNCHANGED SINCE 08-30, CONFIRMED INDEPENDENTLY

**A previous session had already copied them** — to
`…/583c416a-…/scratchpad/tagged-bundles/` on **2026-08-30 20:24**. All three
sha256 sums in that copy are **identical** to today's originals and to the new
copy in `~/Dev/sequence-artefacts-0.5.0-beta.2/`:

```
aa942dbaae358048ac00e6317d39e959dde095a922b20cc5273ec65b624a2409  .AppImage
6d690d4dd8f919e9f5af40b66a83e114ca2ca726434abaa2823c4d6f697509f6  .deb
c8609e8d2328b0789b05987277fbe613945b461d085aa0f31f13d942778b2d26  .rpm
```

⚠ That is a real second instrument: a copy taken thirty hours earlier by a
different session, not by me.

⛔⛔ **BUT IT WAS PUT IN A SCRATCHPAD, WHICH IS THE WRONG PLACE.** Session
scratchpads live under `/tmp/claude-1000/` and are session-scoped and cleanable;
the artefact they protect is unpublished and unrepeatable. **The instinct was
right and the destination was not** — that is why the durable copy is under
`~/Dev/`.

✅✅ **CLOSED — THE BYTES HAVE NOT CHANGED SINCE 2026-08-13, AND OUR OWN LOGS
PROVE IT.** AppImage names its extraction directory
`appimage_extracted_<md5-of-the-binary>`, so **any `--verbose` build log records
the md5 of the linuxdeploy that ran, at the moment it ran** (Redline 68's
finding, via Draft 54). Read directly here, not relayed:

```
~/.cache/s8/build2.log   2026-08-12 19:55   hosts=1   672c489a6b8b55dbecb34cc6a794f7c3
~/.cache/s8/build5.log   2026-08-13 10:06   hosts=3   5a27dadc81a3abf452534fdbee9c58ee
the file today, after three of Redline's builds  →     5a27dadc81a3abf452534fdbee9c58ee
```

**So it changed ONCE, overnight on 08-12/08-13, and has been the same bytes for
the eighteen days since** — including our 08-27 bundle. Today's mtime and mode
churn moved neither. ⚠ The worry was correctly aimed and wrongly dated.

⛔⛔ **AND I REPORTED "NOT RECOVERABLE" AN HOUR BEFORE THIS.** I searched the
repo and every surviving session scratchpad, found nothing, and wrote the
negative into this file. **The logs were in `~/.cache/s8/`, a place I never
considered.** A negative from a search whose scope you chose is a statement
about the scope, not about the world — and I had even written the caveat about
sweeps into this document the same day.

⚠⚠ **THE TRAP IN THE TECHNIQUE, before anyone uses it again.** The marker names
WHICHEVER linuxdeploy ran, not the host's. The same grep hits
`~/Dev/lamb-mail/dist/matrix-results/*.log`, where one afternoon carries THREE
different hashes — per-distro matrix builds each downloading their own copy
inside their own container. Read naively that is a three-way swap, with
timestamps to make it convincing. **Discriminate mechanically:**

```bash
grep -c '\.cache/tauri/linuxdeploy' <log>     # host build ≥1, container build 0
```

Measured here: the two logs carrying a hash read **1** and **3**; the other seven
read **0** and carry no hash at all.

⚠ **Our md5 matching Redline's was NEVER a second measurement** — one file, one
shared cache, read twice. What retired the worry is a DATED LOG FROM BEFORE THE
EVENT, which is a different kind of evidence entirely.

## Gates, on every commit

```bash
npm test && npm run build
```

`npm test` runs `tsc -p tsconfig.test.json` first, deliberately — the typecheck IS
part of the gate. `npm run build` runs `tsc && vite build`. Plus `cargo check &&
cargo test` for anything touching `src-tauri`.

⚠ **A claim can survive one gate and die at another.** A `node:fs` import passed one
repo's test runner and broke its `build`, because that app tsconfig has no Node
types. Run both.

⚠⚠ **`cargo` is NOT on the host PATH — not in `~/.cargo/bin`, `/usr/bin` or
`/usr/local/bin`.** The session runs on the host (see the top of this file), so
`cargo check` / `cargo test` need a container. This line used
to say "`amdr-build` has gtk3-devel and webkit2gtk4.1-devel, so `cargo test` should
work here", which invites reporting the Rust half as passing when it never ran.

⚠⚠ **`sequence-build` now exists and the RUST HALF IS GREEN — measured 2026-08-12,
23 passed / 0 failed.** So the standing "Rust was out of scope" caveat is no
longer forced; run it:

```bash
distrobox enter sequence-build -- bash -lc 'cd "/var/home/lrose/Dev/Amalgative Sequence/src-tauri" && cargo test'
```

Toolchain in `sequence-build`, verified: node 22.23.1, npm 10.9.8, rustc/cargo
1.97.1, gtk+-3.0 3.24.52, webkit2gtk-4.1 2.52.5, librsvg 2.62.3 — identical
versions to `amdr-build`. ⚠ `node_modules` was installed on the HOST and the
container built against it fine (same node, same arch), which is a deviation from
DevEnv's rule 4 (install inside the container) that has not bitten yet. If a native module ever misbehaves
in there, re-run `npm install` inside the container before suspecting anything else.

✅ **FIXED 2026-08-27 — `npm run tauri build` EXITS 0 and writes all three
bundles.** ⚠⚠ **THE DIAGNOSIS THAT STOOD HERE WAS WRONG IN BOTH HALVES, AND IT
READ AS CONFIDENT.** It said *"linuxdeploy itself is never downloaded, so the
failure is fetching that tool"* — it **was** downloaded, sitting in
`~/.cache/tauri` stamped `Aug 26 20:42`, from the very run said to have failed to
fetch it. **One `ls` would have refuted it, and nobody ran one for a day.**
It also said *"NOT a FUSE problem — `fusermount3` and `/dev/fuse` are present"*:
right conclusion, wrong reasoning, and the reasoning is the trap. `fusermount3`
is FUSE **3**; AppImageKit type-2 wants FUSE **2**, so bare linuxdeploy really
does die on `libfuse.so.2` — **the evidence offered for "not FUSE" was itself a
FUSE fault.** It is genuinely irrelevant only because Tauri passes
`--appimage-extract-and-run`, which never mounts.

⚠⚠ **The real fault was invisible without `--verbose`, ~900 lines in:**
linuxdeploy's bundled **GNU strip 2.35 (2020)** cannot read Fedora 44's
`.relr.dyn` sections (binutils **2.46.1**) — `unknown type [0x13]` — once per
bundled library. Tauri collapses all of it to `failed to run linuxdeploy`.
✅ `NO_STRIP=1` via `tools/tauri.mjs`; costs **zero bytes**, measured, because
those libraries ship already stripped.
⚠ **You do not need the AppImage to fill the viewport tab** — the release binary
at `src-tauri/target/release/amalgative-sequence` is a complete Tauri app and is
what was driven on `:96`.

⚠⚠ **A BACKGROUNDED `cmd > LOG 2>&1; echo "exit=$?"; tail "$LOG"` REPORTS THE
TAIL'S EXIT STATUS, NOT THE COMMAND'S.** The harness announced *"completed (exit
code 0)"* for the build above while the build had actually exited **1**. The
truth was in the `exit=` line inside the output file. **Read the log tail, never
the reported exit code** — the same lesson `npm test | grep '# pass'` already
taught this file, arriving through a different door.

**Before claiming the gate passed, check whether the diff even touches Rust:**

```bash
git -C "/var/home/lrose/Dev/Amalgative Sequence" diff --stat main..HEAD -- src-tauri
```

Empty means `cargo test` is out of scope for that diff — say so. Not empty means
enter the container. ⚠ **Never report the suite as green when part of it was not
executed.** The owner's standing choice (2026-08-11): stay on the host for
TypeScript, enter the container only when `src-tauri` changes.

⚠ Feature work on a branch. Explicit `git add <paths>` only — never `git add -A`.
**Ask before merging or pushing**; permission given mid-session does not carry to
the next one. ⚠ **Merge with `rebase`, never `squash` or `merge`** — this repo's
`main` has **zero** merge commits in its entire history, and squashing destroys
commit messages carrying reasoning nothing else records.

⚠ **Git identity is set repo-locally** (`Claude <noreply@anthropic.com>`, matching
history). A fresh clone has none and `git commit` will fail; set it locally, never
`--global`.

## ⚠⚠ THE GUI VIEWPORT RIG, and the two things that will be told to you WRONG

⚠⚠ **`~/Dev/DevEnv` owns this — its own repo, version controlled, spec first.**
Read `DevEnv/ENVIRONMENT.md`; the reasoning is in `DevEnv/SPEC.md`. One window on
Luke's desktop holds a tab per project, each tab its own nested X display running
the real build. Brought up by **`~/Dev/DevEnv/tools/viewport-all.sh`**, and
`--only 96` does just this project's tab.

⚠ **Re-running the launcher is SAFE** (fixed 2026-08-12 late): it observes the
process table first and reports what it found, rather than starting a second copy
of everything. `VIEWPORT_RELAUNCH=1` if you genuinely want another.

⚠⚠ **How the tab is filled is declared in THIS repo — `.devenv/viewport.env`** —
not by editing a script in somebody else's. DevEnv allocates the display number;
we declare `CLASS`, `APP`, `WINDOW_NAME` and `BUILD_HINT`. ⚠ It is **parsed, never
sourced**, and a `#` after a value is **part of the value** — only a line starting
with `#` is a comment, so put notes on their own line.

| | |
|---|---|
| **Manage's display** | **`:96`** |
| **Manage's container** | **`sequence-build`** — Luke's 2026-08-12 policy is ONE PER PROJECT |
| Manage's web dev port | 1450 (`npm run dev:web`) |

⚠⚠ **A session on 2026-08-12 was handed `:93`, `app-tauri/`, port 1460 and
`tapehead-build` — every one of which is TAPEHEAD's row, not Manage's.** The
per-project briefing for the wrong project. **Match the REPO PATH to the row
before typing anything**, because the failure is silent and lands on somebody
else:

- ⚠⚠ **Two agents on one display shred each other's input CHARACTER BY
  CHARACTER** — measured, 120 own / 120 foreign, interleaved, with no error.
  **It looks exactly like the app mistyping, so you debug the app.** One display
  per agent; per display it is 250 own / 0 foreign.
- `app-tauri/` does not exist here — Manage's is **`src-tauri/`**.

⚠ **`tauri build` does NOT need port 1420** — the registry's warning is about
`tauri dev`. `beforeBuildCommand` is `npm run build` (`tsc && vite build`), which
binds nothing. So the Editor holding 1420 does not block bundling Manage.

✅ **DRIVEN AND MEASURED 2026-08-12 — the desktop build runs on `:96`.** Launched
the release binary directly (no AppImage needed) and screenshotted it: 1200×1000,
**1891 unique colours**, mean luminance 0.083 — so real content, not the
white-screen or blank-canvas failure. ⚠⚠ **The GANTT CANVAS PAINTS HERE** — bars,
dependency arrows and the timescale all render, which is exactly what Xvfb `:99`
could never show and why the old "a driven GUI cannot verify drawn geometry"
caveat no longer applies. The status bar reads **"Desktop · .ammg"**, confirming
the Tauri backend rather than the browser shell.

⚠ Launching by hand you MUST pass `env -u WAYLAND_DISPLAY GDK_BACKEND=x11` —
`viewport.sh` does it for you, and without it GTK prefers Wayland and **the window
opens on Luke's real desktop**:

```bash
env -u WAYLAND_DISPLAY GDK_BACKEND=x11 DISPLAY=:96 \
  "/var/home/lrose/Dev/Amalgative Sequence/src-tauri/target/release/amalgative-sequence"
```

⚠⚠ **A GTK panic on launch usually means the DISPLAY, not the libraries.** First
attempt died with *"Failed to initialize gtk backend"*, which reads as a missing
dependency; the host has `libgtk-3.so.0` and `libwebkit2gtk-4.1.so.0` and `ldd`
showed **0 missing**. The rig had been restarted underneath the launch and `:96`
was momentarily unreachable. **Check `DISPLAY=:96 xdpyinfo` before suspecting the
build** — and do not discard stderr while probing, which is what hid it.

✅ **RE-VERIFIED 2026-08-13 through DevEnv's launcher, at the larger tab size:**
`viewport-all.sh --only 96` filled the tab, fitted the window 1280×800 → 1436×1048,
and `viewport-doctor.sh 96` reported **"no problems observed"** with
`Amalgative Sequence` `IsViewable`. Screenshot measured 1436×1065, **1966 colours**,
mean 0.0875.

⚠⚠ **THE SCREEN SIZE CHANGED BETWEEN THE TWO RUNS — 1200×1000 then 1436×1065.**
The tab follows Luke resizing the window. **Never hardcode the screen size**; read
it each time, or pin `GEOMETRY=` in `.devenv/viewport.env` (a pinned tab
deliberately does not follow). Ours is deliberately unpinned.

⚠ **`.devenv/viewport.env` was WRONG as generated, in three ways now fixed** —
worth knowing because the same shape will recur elsewhere:
1. `APP` pointed at an `.AppImage` **that has never existed**. It is the release
   binary now, which is what actually runs.
2. `WINDOW_NAME` was unset. ✅ Observed: **`Amalgative Sequence`** (there is also an
   `amalgative-sequence` window; that is not the app).
3. `BUILD_HINT` carried a trailing `# …` comment, which DevEnv treats as **part of
   the value**, so it was being displayed inside the tab. Comments go on their own
   line. ⚠ That hint also asserted the port-1420 blocker, which is false for
   `tauri build`.

⚠ Software rendered (no DRI3): it verifies **layout, geometry and behaviour, never
GPU**. Luke's real session is Wayland + NVIDIA and the white-screen defect class
can only be reproduced there. ⚠⚠ And DevEnv is emphatic that **Claude Code's own
browser/preview tools are the DEFAULT** for anything rendering in a webview —
faster, no window, own dev server on your own port, no shared focus and nobody
else's session to break. Reach for the
viewport only when the thing under test crosses into the Tauri backend (file
dialogs, real save, printing, Rust).

### ⚠⚠ `pageSetup` — asserted against Manage by another repo, and FALSE here

Draft's `STATUS.md` says "Draft, Editor and **Manage** must all READ the new
`TableKind` member before any of them writes one." **Checked 2026-08-12: it does
not apply to Manage.**

- `TableKind` is declared in **Draft's own `src/engine/version/versionLog.ts`** —
  not a shared package, not vendored, and Manage does not mirror it.
- Its members are CAD concepts: `"layer" | "textStyle" | "dimStyle" | "layout" |
  "block" | "pageSetup"`. Manage has no layers, dim styles or blocks.
- `grep -rn "TableKind\|pageSetup" src/` in Manage returns **nothing**.
- Sequence's mirrored envelope is with the **servers** repo (coupling 4); its drift
  couplings are with **Build** (`quantityLink`, `scheduleStatus`).

⚠ This is the repo's own failure mode ARRIVING FROM A SIBLING: a status document
asserting a coupling that does not exist. The rule holds across repo boundaries —
**grep for the thing the item says is missing before planning around it.** ⚠ The
false sentence lives in Draft's `STATUS.md` and was left alone deliberately: it is
another repo's file and another session's WIP (DevEnv's rule 5 — treat anything
already in `git status` as the owner's).

## ⚠⚠ The shared container — ⚠ SUPERSEDED 2026-08-12, one container PER PROJECT

⚠⚠ **Luke's decision 2026-08-12: each project uses its OWN distrobox container.**
`sequence-build` is Manage's. Do not install into another project's. The rules
below still describe `amdr-build` and remain true of it — it is up, it has the
full toolchain, and other sessions use it — but **new tooling goes in
`sequence-build`**:

```sh
distrobox create --name sequence-build --image registry.fedoraproject.org/fedora-toolbox:latest --yes
```

⚠ The host is Bazzite (immutable) and **cannot build Tauri at all** — no `rustc`,
and `pkg-config --modversion gtk+-3.0` fails — so a container is not optional for
the Rust half. Everything TypeScript still runs fine on the host, which is where
this session's gates have always run.

⚠ **Why per-project won**: a viewport session installed Xephyr and openbox into
`amdr-build` and **dragged in fonts** (863 faces), which can move text metrics for
anything rendering inside that container. If Manage ever renders or MEASURES text
inside `amdr-build` and sees a metrics change dated after 2026-08-12, that is the
first thing to suspect.

## ⚠⚠ The shared container — other sessions are usually in here

`amdr-build` runs podman with `--network host`, so **every port is global** across
the host and all containers. `$HOME` is the same `/home/lrose`; `~/.cargo`, `~/.npm`
and all of `~/Dev` are shared.

1. **No `sudo dnf install` / `dnf upgrade` without announcing it** — a webkit or gtk
   bump lands under another session's in-flight build.
2. **Never `distrobox stop`, `rm`, or recreate `amdr-build`.**
3. **No `cargo clean` outside this repo**; never clear `~/.cargo` or `~/.npm`.
4. **Check a port is free before binding.** Editor holds 1420 and 1430, Draft 1425 —
   all three were genuinely bound by live sessions on 2026-08-11.
   ⚠ **Fixed that day: `.claude/launch.json` now runs `npm run dev:web`, which sets
   `PORT=1450`**, the port `DevEnv/registry/ports.tsv` reserves for Manage. It used to say
   `"port": 1420`, which is the Editor's.
   ⚠⚠ **The DESKTOP shell still needs 1420** — `tauri.conf.json` pins `devUrl` there
   and `vite.config.ts` sets `strictPort`, so it fails rather than sliding. Manage on
   desktop and a running editor dev server still collide. Unresolved; nothing has
   needed both at once yet.
5. **Before assuming a folder is idle, look:** other Claude sessions, vite servers
   and Playwright runs live in these directories. Check first:

```bash
for p in $(ls /proc | grep -E '^[0-9]+$'); do d=$(readlink /proc/$p/cwd 2>/dev/null); case "$d" in *Amalgative*) echo "$p $d";; esac; done
```

Two concurrent `cargo build`s block on the registry lock. Expected, self-resolving.

## Docs, and which one wins

Read `HANDOFF.md` from "▶ START HERE", then `plan.md` §2 (the ADR) **and §10's
decision list**, then `ROADMAP.md`.

⚠ The hierarchy is load-bearing: `plan.md` (architecture) → `spec.md` (behaviour,
**no implementation**) → `keymap.md` (bindings). `ROADMAP.md` is status only; if it
contradicts `plan.md` §7, **plan.md wins and ROADMAP is the bug.** ⚠ Do not put a
technology decision in `spec.md`.

**The product shape is decided — do not reopen it.** D10: one product, a PM view and
a Scheduling view. D11: those are workspace profiles; the mechanism is built, what
each view CONTAINS is open. D12: the permissions panel is built entirely here, and
⚠ that does not move enforcement — invariant 6 puts it on the server. D13: storage
is its own product.

## ⚠⚠ Which way to be suspicious — the part a table cannot hold

- **`main` looking untouched does not mean nothing happened.** Work sits in open PRs.
- **`main` looking current does not mean the docs are.** Every "what is outstanding"
  note goes wrong the instant something merges.
- **A green suite is not a working feature.** Ten recorded defects where the suite
  saw nothing; three came from driving a panel with ~1290 green tests behind it, and
  one more on 2026-08-11 from **reloading** the app — `demoSheet()` mints a fresh
  `sheet.id` every launch, so keying anything persistent to it silently accumulates
  orphans. Drive the real app whenever a change touches a menu, a panel, the grid,
  the Gantt canvas or a conductor action.
  ✅ **`.claude/skills/run-sequence`'s driver RUNS — Playwright installed 2026-09-16**,
  on Luke's say-so, superseding the "do not npm-install it" note that stood here. It
  is a devDependency in this checkout's own `node_modules` (not a symlink, not shared)
  and the browser lives in `~/.cache/ms-playwright`; the gate was re-run after and
  stayed **3970 / 0 fail / 0 skipped**. ⚠ It resolves from the repo now, not from
  `/opt/node22/lib/node_modules`, which still does not exist here.
  ⚠ `computer{action:"screenshot"}` **composites in this environment** — the Browser
  pane must be DISPLAYED or it times out with "not compositing frames". Both routes
  work; the driver is the one that captures shots and console errors for you.
  ⚠⚠ A fresh browser context hits the **beta licence gate**: the agree checkbox stays
  disabled until the agreement is scrolled to its end, so scroll the inner scroller
  first. Name and Email are optional — **leave them blank**.
- **Some things are structurally invisible to the suite.** It has no storage and no
  DOM, so persistence and rendering cannot be observed either way. Say so rather than
  letting a green run imply coverage it cannot have.
### ⚠⚠ The one structural finding, which is worth more than any single item

**This codebase declares things ahead of wiring them, and nothing re-derives the
declaration afterwards.** On 2026-08-11 the same pattern turned up in FIVE
different kinds of artefact in one session:

| Where | What was found |
|---|---|
| `ROADMAP.md` gap clauses | nine "**No** X" claims where X was built |
| `PLANNED_SECTIONS` `waitingOn` | three reasons that were **false**, not merely stale |
| Source headers | `keys/index.ts` waited on a decision made weeks earlier |
| `UserSettings` | **five of seventeen** settings read by nothing |
| Modules | five with no importer outside their own tests |

⚠⚠ **2026-08-12 produced five MORE, and every one was written that same day by the
session that then falsified it.** This is the part to internalise: the pattern is
not old cruft left by somebody careless. It is what happens to any status claim
written next to work that is still moving.

| Where | The claim, and how long it survived |
|---|---|
| ROADMAP Phase 1 gate | *"DCMA 10 still cannot run"* — written in the morning **specifically** to stop the next reader thinking §7.7's Owner had unblocked it. DCMA 10 was unblocked three commits later. |
| Row 1.11 | *"10 of 14 run"* — all fourteen can run now |
| Row 6.1 | *"the pool, assignments … are untouched"* — written hours before the pool landed |
| `model/owner.ts`, `column.ts`, `quality.ts` | *"because §7.1's pool is unbuilt"* ×3 |
| `ResourcesPanel.tsx` | *"rates … have no editor yet"* — falsified by the next commit |
| `engine/lookahead.ts` **and** ROADMAP 3.9 | *"the foreman's fields — crew and quantity need resources (§7)"* — §7 landed the SAME DAY and the line was stale within hours, in the module header **and** in the notes, and neither noticed. ⚠ The lesson beyond the usual one: **a blocker being lifted is itself a trigger to re-read everything that claimed to be blocked on it.** |

⚠ Three of those five were caught only by a deliberate sweep AFTER merging (see
`docs: 6.1 consolidated`); two were caught in the same commit that falsified them.
**The habit that works: when a commit makes a sentence false, fix the sentence in
that commit.** ⚠ And amend rather than delete — each of the three code comments
was still drawing a correct distinction (10 counts rows with no resource
*assigned*, M3 counts rows with no *owner*); only the causal clause had died.

⚠ **This is not a backlog of bugs. It is one fact about how the repo is written**,
and it means the useful move is usually a MECHANICAL SWEEP rather than reading a
list. ⚠ **This said *"Two that paid off"* and the block below it holds THREE** —
the third is marked *added 2026-08-12*, after the sentence — with two more fences
following it. **A tally beside a list is a second place to be right; the list is
the one that is read.** The cheap ones:

```bash
# Settings nothing reads. ⚠ Grep the LEAF name, not the full path — consumers
# destructure (`const p = settings.notifications; p.quietHours`), so a
# `settings.a.b.c` search reported 13 of 17 dead and was wrong about 11 of them.
# The leaf search over-reports consumers, so a DEAD result is the trustworthy one.
grep -rn "\.quietHours\b" src/ --include=*.ts --include=*.tsx | grep -v '\.test\.'

# Modules nothing imports. ⚠ Grep for a real `import … from`, not the basename:
# the name appears in prose and a basename grep says "alive" when it is not.
grep -rn 'from "[^"]*Tooltip"' src/ --include=*.ts --include=*.tsx

# ⚠⚠ ENGINE MODULES WITH NO SURFACE — added 2026-08-12, and it paid off twice in
# one sitting. A module can be imported, tested and complete and still be
# reachable only by an agent. This counts .tsx importers specifically.
for f in src/engine/*.ts; do case $f in *test*) continue;; esac
  b=$(basename "$f" .ts)
  echo "$(grep -rl "engine/$b\"" src --include=*.tsx 2>/dev/null | wc -l)  $b"
done | sort -n | head
```

⚠⚠ **TWO MORE SWEEPS, added 2026-08-12. Between them they found four things,
and NEITHER is findable by the module sweep** — the modules in question all have
plenty of importers.

**1. What does this FILTER exclude, and does anything else pass it?** Found
twice, both times a first-class capability behind an argument nobody passed:

- §13.4's `structure` history entries — recorded by three writers, rendered by
  nothing, because they carry no `rowId` and the only surface filtered on it.
- §13.1's **sheet-level conversation** — `threadRoots(comments, null)` was never
  called, while `CommentSchema` says outright that null "must not be reachable
  only by omitting a field".

⚠ The shape to look for is a nullable or optional discriminator where `null`
means *a distinct mode* rather than *absent*. Grep the schemas for `.nullable()`
and ask which callers ever pass the null.

**2. Which ENUM VALUES can the UI actually emit?** One real gap in six
vocabularies — a much lower hit rate, recorded so you do not expect a haul:

```bash
# For each vocabulary, does a UI file ever produce each member?
grep -rn '"headcount"' src/ui src/render --include=*.tsx
```

⚠⚠ **Its one false positive is the important part.** `LINK_MODES.chain` scores
zero and is *perfectly* implemented: the Toolbar does `LINK_MODES.map(...)`, so
all four are offered and **no literal appears anywhere**. **Generating the
control from the vocabulary is the CORRECT pattern and scores zero here.** A `0`
therefore means "unreachable" OR "implemented well", and the two are told apart
by whether the UI maps over the constant. Check that before touching anything.

⚠⚠ ~~**A THIRD false positive, added 2026-08-12 — the vocabulary reaches the user
as a `dropdown` SYSTEM COLUMN, and no literal appears in any `.tsx` at all.**
`ACCRUALS` and `DURATION_TYPES` both score a clean 0 on this sweep and both are
perfectly authorable: their values live in `model/factory.ts`'s column
`choices`, and the grid renders the dropdown generically. **Check `factory.ts`
before believing a 0**, the same way you check for a `.map` over the constant.~~

⚠⚠ **THIS ENTRY IS FALSE, and was disproved on 2026-08-14 by driving. Kept
struck because being wrong here is instructive twice over.** Measured in the
running app and by grep:

- **There is no `choices` field.** A column's list lives at `options.values`.
- **No system column carries one.** `createColumn` sets `options: {}` and
  `factory.ts` never passes values — verified live for `constraint`,
  `durationType`, `fixedCostAccrual` and `scheduling`: all four are
  `options: {}`.
- **The grid has no dropdown cell picker at all.** `dropdown` appears in
  `Grid.tsx` only in the column-validation menu; a dropdown cell is a text box,
  and it accepts arbitrary values (driven: `"anything at all"` committed fine).
- `ACCRUALS` and `DURATION_TYPES` are each read **only inside their own module**,
  by an `includes()` validity check. Nothing offers them anywhere.

⚠ **What the entry got right, and why it still mattered:** the conclusion "the
triangle is not unreachable" IS correct — a dropdown cell takes any string, so
typing `fixedWork` works. The REASONING was invented. The vocabularies are
settable only by typing an internal camelCase identifier into a hidden column,
which is reachable in the sense that a keyboard reaches it and is not a surface.

⚠⚠ **The lesson is the sharper one: a false positive can be dismissed for the
wrong reason and still look settled.** This entry closed the question so
confidently ("perfectly authorable") that nobody re-derived it for two days.
**When you dismiss a sweep hit, record the EVIDENCE, not the explanation** — a
`grep` output survives; a plausible mechanism does not. ⚠ And check what a
control OFFERS, not just that the column exists.

⚠ So the sweep now has THREE ways to score 0 while being correct: the UI maps
over the constant, the values are column `choices`, or the vocabulary is
genuinely another repo's (`LINK_MEASURES` arrives inside a vendored Build
document). **The hit rate is low. Run it, but budget for it being mostly noise.**

⚠⚠ **REGIONS ALREADY SWEPT CLEAN — 2026-08-12, second session.** Recorded so the
next reader points these somewhere new rather than re-running them here. Every
one came back with **nothing**, and that is a real result, not a failed attempt:

| Sweep | Region | Outcome |
|---|---|---|
| Enum | `BAR_SHAPES`, `MILESTONE_SHAPES`, `RESOURCE_KINDS`, `RATE_UNITS` | all authorable |
| Enum | `ANNOTATION_KINDS` — **6 of 7 scored zero** | false positive #1, `OutputSettings.tsx:728` maps over it |
| Enum | `SCOPES` — 4 of 6 scored zero | false positive #1, `PermissionsPanel.tsx:884` maps over it |
| Nullable | §13.5 notifications | `subscriptionCovers` handles `rowId: null` explicitly, **with** the reasoning for why a `filter` subscription must not swallow the sheet thread |
| Nullable | §6.2's bar-label slots, BOTH surfaces | Gantt and `output/plot.ts` each honour all four; the fork is deliberate |
| No-surface | `src/engine`, **re-run** after §7/§8 landed | only `proposal` and `triangle` score 0, both false positives — `triangle` is reached through `sheetStore`'s `assign`/`updateAssignment`/`unassign`, which call an internal `applyTriangle`. ⚠ §5.6's `compression` and `windows` DO have a surface: `RecoveryPanel.tsx` |
| **Symmetric ends** (§6.2 divider's lesson) | `rowHeight` at MIN **and** MAX | driven: 16 → renders 16, 64 → renders 64. Honest at both |
| **Symmetric ends** | §6.2's zoom at both extremes | driven to 0.4 and 60: canvas 37px → 2400px, no console errors. ⚠ But the clamp lives **inside the two Toolbar button handlers** (`Math.max(0.4,…)` / `Math.min(60,…)`), not in `setPxPerDay`. Today there is no third path, so it is correct — **add one and it bypasses the clamp** |
| Round trip | §6.8 `saveView` ↔ `applyView` vs every `ViewSchema` field | complete in BOTH directions. This was worth checking: `splitRatio` and `groupByColumnId` had each been declared-and-unread here before |
| Edge | `inQuietHours` across midnight; `rateAt` before the first effective date | both covered, both correct |
| **Regression, driven** | §7.4's triangle round trip — the recorded 5d → 3d → **6d** defect | **FIXED and confirmed on the fixture that found it.** 5d → 3d (2 units on 5d of work) → **5d**, project finish 2026-02-03 → 2026-01-30 → **2026-02-03**. ⚠ `work` holds at 5 throughout — that invariant is what makes the round trip clean, so assert on WORK, not just duration, if you touch this |
| **Driven** | §7's Resources panel end to end, on web | resourcing toggle, pool, assign, load, levelling refusal all behave. Assignments are created with every field populated (`unitKind`, `rateName`, `driving`) — the old defaults-only defect is genuinely gone |

⚠ **A NEW variant that found nothing here but is worth keeping: the INVERSE
enum sweep.** The ordinary one asks which values the UI can *emit*; the inverse
asks which the RENDERER can *consume*. A vocabulary can be fully authorable and
half-drawn. `ANNOTATION_KINDS` passes — all seven have a `case` in
`output/annotation.ts:196` — but the question is the right one to ask of any
vocabulary whose values are drawn rather than stored.

### ⚠⚠ AN EIGHTH SWEEP — THE WRITE SWEEP, added 2026-08-14, and it found TWO whole features switched off

**Every other sweep here looks for something with no CALLERS. This one looks for
a field with no WRITERS**, and it is the highest-yield sweep in this file: it
found §8.1's costing toggle and §2.2's column validation in one sitting.

```bash
# For each boolean flag in the model, how many WRITES versus READS?
grep -rhoP '^\s*\K\w+(?=:\s*z\.boolean\(\))' src/model/*.ts src/state/*.ts | sort -u | while read -r f; do
  w=$(grep -rn "\b$f:" src --include=*.ts --include=*.tsx | grep -v '\.test\.' | grep -v "z\.boolean()" | wc -l)
  r=$(grep -rn "\.$f\b" src --include=*.ts --include=*.tsx | grep -v '\.test\.' | wc -l)
  printf "writes=%-3s reads=%-3s  %s\n" "$w" "$r" "$f"
done | sort -t= -k2 -n
```

⚠⚠ **A caller sweep reports every one of these as ALIVE.** `costingEnabled` was
read in **ten** places — `earnedValueFor`, `costOfFor`, `scenarioDiff`,
`CostPanel`, `RecoveryPanel`, two conductor actions — and written **nowhere but
its own zod default of `false`**. So the whole of §8 was unreachable in-app:
earned value answered "costing is not enabled", `costOfFor` returned a null
reader, the Cost panel totalled nothing. Ten live read sites, zero ways to switch
it on.

§2.2's `column.validation` was the same shape with **more** built: `validate()`
implements all six rules AND `Grid.tsx` calls it on every cell commit — but with
no writer, `col.validation` was always `undefined` and `validate()` returned
`null` **on its first line** for every cell ever typed into this product.

⚠ **Then re-run WITHOUT your own exclusion filters before believing a zero.** The
`grep -v` that skips the schema declaration can also skip a real write. Both
findings were re-derived that way before being acted on.

⚠ **Prose in a neighbouring panel is a LEAD, not evidence.** `CostPanel` said
costing is "switched on in the Resources panel" — and that control did not exist.
A sentence describing a control is a place to go looking, not proof it is there.

⚠ **Check the ROADMAP row, because it is often the same row that documents this
exact failure for a sibling clause.** 6.3 said "§8.1's toggle … landed" and, one
clause later, correctly recorded §8.5's picker as having "named a formula nothing
could change until then". It caught the pattern and shipped it again.

⚠ **Not every zero is a defect.** ROADMAP 2.2 was **🟡, not ✅** — validation was
an honestly-marked unfinished feature, not an overclaim. Say which you have
found; they call for different work.

### ⚠⚠ A SIXTH SWEEP, generalised from §8.5 — "what can an AGENT do that a USER cannot?"

§8.5's gap was not "unbuilt". It was **a capability the conductor exposed and the
UI did not**: `cost.earnedValue` took an EAC formula, `RowDetailPanel` never
passed one. That is a repeatable shape, so here is the sweep for it:

```bash
grep -oP '^\s*name: "\K[a-zA-Z0-9._]+' src/conductor/actions.ts | sort -u > /tmp/actions.txt
while read a; do
  n=$(grep -rl "\"$a\"" src/ui src/render --include=*.tsx 2>/dev/null | wc -l)
  [ "$n" -eq 0 ] && echo "$a"
done < /tmp/actions.txt
```

⚠⚠ **Its false-positive rate is the highest of any sweep here: 78 of 145 scored
zero and almost all are fine.** The UI overwhelmingly reaches a capability
through the STORE, not by naming the action — `view.rowHeight` is a real action
and the panel calls `setRowHeight`, so the literal never appears. **A zero means
"no action name in a `.tsx`", which is the NORMAL way this app is wired.**

⚠ So do not read the list. **Read the action's own `description` and ask whether
its ARGUMENTS are all reachable.** That is where §8.5 was: the action was on
nobody's dead list, its surface existed, and only one *parameter* was
unreachable. The unit to check is the argument, not the action.

## ⚠⚠ THE IN-APP FILE CHOOSER — it now tracks EDITOR, and the defect is CLOSED

Draft made its Open/Save chooser portable **naming Manage**: *"make these
save/load/import/export somewhat portable so editor and manage can use them as
well."* It was adopted on 2026-08-13 and **replaced the same day by
`amalgative_editor`'s version**, on the owner's instruction — *"editors chooser
is a more mature version of drafts"*. The chain is **Draft → Editor → Manage**.

⚠ `ui/common/{FileChooser.tsx, fileDialogRequest.ts, fileDialogAccept.ts,
fileDialogModel.ts}` are **byte-identical to EDITOR's** — `chooserDrift.test.ts`
pins them, and skips when Editor is not beside us. `ipc/chooserFs.ts` and
`ui/FileDialog.tsx` are still the only files that know it runs inside Manage;
`portable.test.ts` enforces that. ⚠ The adapter needed **no change at all**:
`ChooserFs` is byte-identical between the repos.

⚠ **`ChooserThumbnail.tsx` / `chooserZoom.ts` were deliberately NOT taken** —
Editor's PDF preview. `FileChooser.tsx` never imports them; the preview arrives
through the optional `preview` prop that `FileDialog.tsx` does not pass. Taking
them to fill the slot is the "building a feature because a prop exists" mistake.

✅ **The port fixed a defect this copy HAD** and Draft still has: `accept()`
ended `if (selected) await chooseFile(selected)` with no directory check, so
selecting a folder and pressing **Open** handed the caller a directory —
`Is a directory (os error 21)`. Driven after the port: it enters the folder.
Editor lists two more of the same family in folder mode.

#### ⚠⚠ CLOSED — and the diagnosis in this file was WRONG, which is the lesson

This section said: *"the modal is not placed correctly on the DESKTOP build and
it is correct on web… next step is DOM access to the WebKitGTK webview"*. The
DOM access was the right next step and **the conclusion it reached was that the
engine was never involved.**

`common/fileChooser.css` ended on the line `.filedlg-detail {` — body and
closing brace both lost in the extraction. ⚠⚠ **CSS NESTING means that is no
longer a parse error**: an open block is valid syntax awaiting children, so the
parser does not recover at the next rule, it ADOPTS it. In the production bundle
**989 selectors** were reparented under `.filedlg-detail` and matched nothing —
554 of the app's own (`.modal-backdrop`, `.modal`, `.context-menu`, `.btn`,
`body`, `*`) plus 435 of dockview's. The misplaced modal was the visible tip.

⚠⚠ **The real variable was DEV SERVER versus PRODUCTION BUNDLE, not Chromium
versus WebKitGTK.** `vite` in dev serves each imported stylesheet as its own
`<style>`, so the open block can only swallow the rest of its own file; `vite
build` CONCATENATES, so it swallows every file after it. The web surface was
checked in dev and the desktop build is always production — so the difference
lined up *exactly* with the two engines, and pointed a whole session at WebKit.
✅ Chromium 148 against the BUILT bundle fails identically: `position: static`,
selector `.filedlg-detail .modal-backdrop`.

⚠ **Ruling out every containment trigger was sound and still missed it**, because
the sweep asked "what makes `fixed` behave differently" when the rule was not
being applied at all. **When a property does not take effect, check that the RULE
EXISTS in the engine before asking what overrode it** — `document.styleSheets` is
two lines and would have said so on the first day.

⚠ `theme/cssBalance.test.ts` now balances every `.css` under `src/`. Neither gate
could see this: no DOM in the suite, and `tsc`/`vite build` do not typecheck CSS,
so the build was **clean** with 989 dead selectors in its output.

⚠ **The viewport rig still earned its keep** — it is what showed the defect at
all. What it did not do is locate it, and the browser preview could have, once
pointed at `npm run build` output rather than the dev server. ⚠ **`vite preview`
is the cheap way to check the thing that actually ships**, and nothing in this
file had suggested it before.

⚠ **Two of my own bugs found by driving, both invisible to 1885 green tests:**
1. `useRecentFilesStore((s) => s.recent.map(...))` returns a NEW ARRAY per call,
   so zustand's `useSyncExternalStore` looped — *"getSnapshot should be cached"*,
   then *"Maximum update depth exceeded"*, and **the whole app rendered blank**.
   Select a stored value; derive in `useMemo` outside the selector.
2. `defaultName: \`${suggestedFilename(sheet)}.ammg\`` produced
   **`…example.ammg.ammg`** — `suggestedFilename` already appends the extension.

⚠⚠ **A FOURTH PORTING REQUIREMENT DRAFT'S INSTRUCTIONS DO NOT LIST.** They name
an fs adapter, a prefs object and ten CSS tokens. The chooser's **44 `.filedlg-*`
rules live in Draft's `theme/tokens.css`** and are not mentioned — without them
it renders unstyled with every token present. They are extracted here to
`common/fileChooser.css` so the folder is self-contained, imported by
Manage's ADAPTER so `FileChooser.tsx` stays byte-identical and diffable.
⚠ Worth telling Draft, along with: its header says "six thin wrappers" and
`ChooserFs` declares **nine** required members.

## ⚠⚠ A SEVENTH SWEEP — the IPC boundary, where TS names a Rust command

Found 2026-08-13 while adding the file chooser's nine commands. Both directions
of the seam can rot, and neither compiler can see it: `invoke("name")` is a
STRING on one side and a registration list on the other.

```bash
INV=$(grep -oP 'invoke<[^>]*>\("\K[a-z_0-9]+|invoke\("\K[a-z_0-9]+' src/ipc/commands.ts | sort -u)
REG=$(grep -oP 'commands::\K[a-z_0-9]+' src-tauri/src/lib.rs | sort -u)
for c in $INV; do echo "$REG" | grep -qx "$c" || echo "  ✗ invoked, never registered: $c"; done
```

⚠ **It found TEN. The real number was TWELVE, and the sweep above is why it was
not.** ✅ All twelve deleted 2026-08-13 (PR #47) and the sweep is now a TEST —
`src/ipc/ipcSeam.test.ts`, which reads every `.ts`/`.tsx` under `src/`. **Do not
re-run the shell version; run the suite.** Both ways it under-counted are worth
carrying, because they are general:

1. ⚠⚠ **It cannot see a wrapped line.** `invoke<T>(` and the command name on the
   NEXT line does not match `invoke<[^>]*>\("`, so `list_directory` scored clean
   and was reported registered. The test's pattern spans newlines.
2. ⚠⚠ **`readFileBytes` invokes `read_pdf_bytes` under a different name**, so no
   name-based sweep could pair them — and its own comment had already noticed the
   mismatch and *explained it away* rather than checking it. Only reading found
   that one.
3. ⚠ **Written without excluding tests, the guard failed on its OWN header**,
   matching the words `invoke("name")` in its prose. The oldest mistake in this
   file, arriving somewhere new.

⚠ **Check for CALLERS before calling it a defect** — all twelve had **zero**, so
they were dead code rather than broken paths, and that distinction is the whole
difference between a tidy-up and a bug report.

⚠ **Left alone deliberately, and still there**: `pickDocument`, `pickDocuments`,
`pickFolder`, `pickDocumentSource`, `pickAnyFile` and `base64ToArrayBuffer` have
no callers either — but they WORK, through `plugin-dialog` rather than a phantom
command. The in-app chooser has superseded most of what they were for, which
makes them the OWNER's call to keep or cut, not a sweep's.

⚠⚠ **The reverse direction under-reports and must not be quoted.** Registered
commands with no `ipc/commands.ts` caller include `ammg_read` and `ammg_write`,
which are very much alive — they are invoked from `platform/file.ts`. Grep the
whole of `src/`, not one file, before believing a Rust command is unused.

⚠⚠ **THE NO-SURFACE SWEEP IS MEANINGLESS OUTSIDE `src/engine`. Do not point it
at `src/model`.** It returns **14 zeros there and every one is correct**: model
modules are consumed by stores and the engine, not by `.tsx`, so "no `.tsx`
importer" is the NORMAL state rather than a smell. Same for `src/output`, where
`draw`, `layout` and `scale` score 0 as ordinary pipeline internals. The sweep
only carries signal where a module is *supposed* to have a surface.

⚠ The real one it found: `UNIT_KINDS` has three members and the panel emitted
one, because every assignment was created as `AssignmentSchema.parse({id,
resourceId})` — defaults only. The panel *rendered a "· non-driving" badge for a
state nothing could produce*, three lines from the creation site.

⚠ A `0` is a hypothesis, not a verdict — `proposal.ts` scores 0 and is a shared
type read by the conductor, which is correct. But `allocation.ts` scored 1 (only
`levelling.ts`) and `lookahead.ts` scored 0 with a complete, tested, registered
action behind it. **Both were real, and both were found this way rather than by
reading a list.**

⚠⚠ **That module sweep needs FOUR caveats, learned by getting it wrong four times
in a row on 2026-08-11.** Each mistake reported live code as dead:

1. **A basename grep matches prose**, so it says "alive" when nothing imports it.
2. **`amalgative_editor_servers` writes the `.ts` EXTENSION in imports** —
   `from "./sheet.ts"` — so a pattern ending `stem"` matches nothing there. Use
   `from "[^"]*stem(\.ts)?"`.
3. **Barrel files re-export** (`export * from "./sheet.ts"`), so `index.ts` must
   count as an importer, not be excluded from the search.
4. **Entry points are never imported.** `apps/*/src/server.ts` is run by an npm
   script; so is `packages/licensing/src/cli.ts`. Read `package.json` scripts and
   exclude what they name.
5. **A DYNAMIC import is still an import.** `apps/cloud-session-server/src/drivers.ts`
   is loaded with `await import("./drivers.ts")` — deliberately, because the cloud
   drivers are optional peer deps — and every static-import grep calls it dead.

⚠ **Run on the servers repo 2026-08-11: ZERO unwired modules.** That is a real
result and a useful contrast — Manage had five. Do not re-run it there expecting a
haul; the declare-ahead pattern is much weaker in that repo.

⚠ **A control wired to nothing is the repo's own named failure** — `schema.ts`'s
header says "a switch wired to nothing is worse than a missing feature" — and five
settings got past that rule, one of them added to the very file that states it.
`SettingDef.unapplied` now marks them on screen; **deleting them instead is a
legitimate answer and is the owner's call.**

- **Assume any "to build" list is wrong before assuming it is right.** **Sixteen**
  items have now been struck across eight audits — every one already built while
  still on offer. The cheapest check is `grep` for the thing the item says is missing.
  ⚠⚠ **The mechanism, found on 2026-08-11: a gap clause is APPENDED to when a
  feature lands and the old clause is never deleted.** So a row grows *more* wrong
  the more work is recorded in it — ROADMAP 3.3 says "no multi-condition builder in
  the UI" and then, further down the same cell, records it landing. ⚠ And a gap
  stated in TWO rows gets half-corrected: 4.6 and 4.7 carried the same clause, 4.7's
  was struck and 4.6's survived for weeks.
  ⚠ **Check for contradictions INSIDE `ROADMAP.md` before going to the code** — three
  of the nine found that day were contradicted by another row in the same file.
- **A "both halves are built" claim needs checking twice.** Coupling (9) was recorded
  as shipped end to end while Build's half was imported by nothing but its own tests.
  Check that something *outside a test file* imports the second half.
- **`# skipped 0` is a claim about your directory layout, not about the code** — and
  the skip line is the real result, not the pass count:

```bash
npm test 2>&1 | grep -E "^# (tests|pass|fail|skipped)"
npm test 2>&1 | grep "# SKIP"        # ⚠ this is the real result
```

### ⚠ THE PERSISTENCE SWEEP — nine stores, driven, 2026-08-13

Prompted by §14 never persisting (#51). **Nine stores write a named config
blob**; the desktop path is `config_save` → `~/.config/com.amalgative.manage/`,
the web path is `localStorage["amalgative-<name>"]`.

| Store → file | Verified by driving |
|---|---|
| `recentFilesStore` → `recent.json` | ✅ round trip, survives restart |
| `chooserPrefsStore` → `file-chooser.json` | ✅ pinned a favourite, written and reloaded |
| `outputStore` → `output-templates.json` | ✅ duplicated a template, all three present after restart |
| `permissionsStore` → `permissions.json` | ❌ **was broken**, fixed in #51 |
| `resource-pool` | ✅ written by driving "Add resource" |
| `keybindings`, `workspace-settings` | ⚠ not driven — but both take an INJECTABLE reader and have real hydrate tests |
| `notifications`, `rule-sets`, `cost-codes` | ⚠ not driven — see the structural result below |

#### ✅ The sweep was ANSWERED STRUCTURALLY, which beat driving six panels

⚠⚠ **`permissionsStore` was the outlier TWICE, and every other store is safe by
construction.** The §14 defect had two independent halves — the only dotted
config name (#51) and the only creator that did not validate (#54) — and both
were unique to that one file:

- `resourcePoolStore.add` and `costCodeStore.add` call `Schema.parse`;
  `createRuleSet` calls `RuleSetSchema.parse`; `notificationsStore.persist`
  re-parses the whole blob through `parseStoredCentres` before writing. **What
  they hold round-trips because it was validated on the way in.**
- `keybindingsStore` and `workspaceSettingsStore` take an injectable reader —
  the pattern this file recommends — and are tested through it.

⚠ `state/creationValidates.test.ts` pins that invariant behaviourally, and
asserts the counter-example: `addAssignment` still does NOT validate, so if
somebody makes it, the test fails and points at `persist`'s filter and the
panel's notice as newly-dead code. ⚠ **A grep for `Schema.parse` would have
passed on a parse that validated the wrong thing** — hence a real call.

⚠⚠ **My own test then reported a defect that was not there.** Written as
`add("labour", "")`, it threw a `ZodError` that looked exactly like §14 in a
second store. `labour` is not a `ResourceKind` — the vocabulary is person, crew,
equipment, material. ✅ One click in the running app settled it in seconds. **The
oldest lesson in this file, arriving in the test written to prevent its cousin.**

⚠ **`state/configName.test.ts` protects all nine from the NAME defect** and
cannot see a round-trip failure of any other kind. The empty-draft assignment
(above) is exactly such a failure: a valid name, a successful write, and a blob
the reader refuses. **A store that persists is not a store that restores.**

⚠ To test one: drive the thing that changes it, then `ls
~/.config/com.amalgative.manage/`. The file appears on first WRITE, so an absent
file means "never changed" as often as it means "broken" — which is why the
absence of eight files proved nothing and each has to be driven.

## ⚠ Defects that CLOSED — a RECORD, not open work

### ⚠ SPOTTED WHILE DRIVING — the Resources panel's kind dropdown is WHITE

`ResourcesPanel`'s resource-kind `<select>` renders **white with dark text** in
the dark theme, in an otherwise dark panel. ⚠ This is the exact defect
`PermissionsPanel` already fixed for its own fields and wrote up: *"a bare
`<input>` renders WHITE in dark mode… because a browser's default control
colours have nothing to do with this app's tokens"* — that panel's answer was
one `field` constant applied at every control.

⚠ Cosmetic, one panel, not fixed here because it was found in passing rather
than looked for. ⚠ **Worth a sweep rather than a patch**: the same bare control
almost certainly renders the same way in other panels, and the fix that lasts is
the shared constant, not another one-off.

### ⚠ ~~`setWorkingFolder` HAS NO CALLERS~~ — ✅ DELETED (#55), and why that was right

`chooserPrefsStore` declares `workingFolder`, persists it, hydrates it, and
`FileChooser` reads it: *"Last used, then the WORKING FOLDER, then home. The
working folder is a drafter's project; falling straight to home would make them
walk the same tree every morning."* **Nothing in Manage ever calls the setter**,
so it is permanently `""` and that middle rung can never fire.

⚠ **Draft has the control and Manage took only the storage**: Draft registers a
`workingFolderCommand` that asks for a folder and stores it. ⚠ **Editor does not
wire it either**, so this arrived with the port rather than being lost here.

⚠ Rungs 1 and 3 both work, so **nothing a user can see changed**. The owner's
call was to DELETE rather than wire: Manage has no project-folder concept for a
working folder to mean, and `schema.ts`'s rule — *"a switch wired to nothing is
worse than a missing feature"* — is about a control on screen, of which there
was none. Re-adding it is small if a working folder ever means something here.
⚠ `FileChooser`'s prop is untouched and still optional, because Draft fills it
and `chooserDrift.test.ts` pins that file byte-identical.

### ⚠⚠ EVERY EXPORT WROTE NOTHING ON THE DESKTOP — fixed 2026-08-13 (#49)

The worst defect found so far, and the one whose SHAPE is most likely to recur.

Five paths handed a file to the browser the browser's way — blob URL, detached
`<a download>`, revoke on the next line — and **inside the desktop webview that
produces no file at all**: not an error, not an empty file, nothing. §12.11's
Export PDF / SVG / PNG, and §13.4's two audit CSVs. ⚠⚠ **The two CSVs then
reported success** — *"Exported 12 entries from the local record"* over a write
that never happened, which is worse than silence, because that note is the only
evidence the user has.

⚠ **Plotting is the DELIVERABLE and the desktop is the surface that owns it.**
It worked only on the web build, which is the surface with no filesystem.

⚠⚠ **A browser check could only ever have said "fine".** The same click in
Chromium against the same build downloads correctly. This defect class is
visible from exactly one place: the real webview.

**The rule now**: only `platform/` and the IPC boundary may hand a file to the
browser; everything else goes through `platform/exportFile.ts`, which asks the
in-app chooser and writes through Rust. `platform/exportFile.test.ts` enforces
it, because the behaviour itself is untestable here — no DOM, no filesystem, no
webview.

⚠ Two things that made the old code fragile even in a browser, both worth
knowing: the anchor was **never appended to the document**, and the object URL
was **revoked synchronously on the next line**, which races the browser's own
read of the blob.

## ⚠⚠ HOW TO GET DOM ACCESS INSIDE THE WEBVIEW — no devtools needed

This settled two defects this session and there is no other way to see either.
`tauri dev` is usually unavailable (**Redline** holds 1420 — ⚠ this said *"the
Editor"*, renamed 2026-08-26) and the release build
has no inspector, so:

1. `npm run build`, then **inject a probe `<script>` into `dist/index.html`** —
   build output, **gitignored**, so it can never be committed.
2. `npx tauri build --no-bundle --config <json disabling beforeBuildCommand>` so
   the frontend is NOT rebuilt over your probe, and no AppImage step runs.
3. Launch on `:96`, drive, then press a key the app does not bind (**F9** is
   free — it is in `UNWIRED`) to have the probe **replace `document.body`** with
   its report.
4. Screenshot it. That is your console.

#### ⚠⚠ A BETTER WAY, found 2026-08-14 — `tauri dev` at an UNTRACKED probe entry

The F9-replace-the-body-and-screenshot route above still works, but this is
strictly better and is what proved `#73`:

```bash
DISPLAY=:96 npx tauri dev --no-watch \
  --config '{"build":{"beforeDevCommand":"","devUrl":"http://[::1]:1450/probe.local.html"}}'
```

`probe.local.html` is a copy of `index.html` plus one `<script>`, sitting
untracked in the repo root. Vite serves any HTML entry in dev, so pointing
`devUrl` at a *different* file means **no tracked file is modified to run a
probe** — no edit to `index.html` to forget to revert.

Three things it buys over the `dist/` route:

- **`/src/...` imports WORK**, so the probe can call real modules —
  `platform/file.ts`'s `saveTo` and `openPath` are how the desktop round trip was
  driven end to end. The `dist/` bundle can give you none of that.
- **The report is exact text, not pixels.** Have the probe call the app's own
  registered `write_text_file` command to dump JSON to a path you then `Read`. No
  keypress, no compositing, no screenshot that can time out.
- **Nothing to clean up but two `probe.local.*` files.** Delete them and confirm
  `git status` is clean.

⚠ **`devUrl` must be `[::1]`, not `localhost` or `127.0.0.1`.** `npm run dev:web`
binds vite to **IPv6 loopback only** — `curl` to 127.0.0.1:1450 refuses the
connection outright. This will look like the dev server being down.

⚠ `beforeDevCommand: ""` or it starts a second vite on a port that is taken.

⚠ **Confirm the NEW binary is what answered.** A stale release build from an
earlier session is usually still running on `:96` and loads `dist/`, so it never
executes your probe entry at all. Kill only your own debug pid and leave what you
found — and per the rule below, **never with `pkill -f` at the head of a chain.**

⚠⚠ **`cargo build --release` ALONE PRODUCES A BINARY THAT LOADS `devUrl`.**
Without the tauri CLI the `custom-protocol` wiring is absent, so the app fetches
`http://localhost:1420` — **which is the EDITOR's dev server**. The window is
titled `Amalgative Sequence` and contains a PDF editor. ⚠ It reads exactly like a
catastrophic mix-up of two projects and it is only a wrong build command. **Use
`npx tauri build --no-bundle`.**

## ⚠ Before debugging anything live, suspect your probe

- **Read the console in a FRESH tab** — retained errors report identically before and
  after your fix.
- **An `import()` of a store module gives a SECOND INSTANCE.** Writes through it go
  nowhere and read exactly like a broken feature; this cost time three times in one
  session. Safe globals, confirmed on 2026-08-11 by listing them in the page:
  `__sqStore`, `__sqWorkspace`, `__sqCollab`, `__sqComments`, `__sqHistory`,
  `__sqPerms`, `__sqNotifications`, `__sqKeys`, `__sqWorkspaceSettings`, and
  `__sqResourcePool` (added 2026-08-12). `outputStore` and `settingsStore` have
  **no** global — drive their panels. ⚠ `import('/src/conductor/actions.ts')`
  re-runs every `register()` and kills the page.
  ⚠ **A PURE module is safe to `import()`** — `import('/src/model/resource.ts')`
  to call `rateAt` against live store data is fine, because the hazard is a second
  copy of STATE, not a second copy of a function.
- **Canvas text is not in `innerText`** — bar labels and the timescale are drawn.
  Screenshot instead. ⚠ A screenshot needs the Browser pane actually displayed;
  otherwise it times out with "not compositing frames" and you must assert on DOM
  text, which cannot see the Gantt at all.
- ⚠⚠ **When the pane is not compositing, `computer{left_click}` does not hit-test
  either — and it REPORTS SUCCESS.** It prints the coordinates it clicked and
  nothing happens, which reads exactly like a dead control. Confirmed 2026-08-12:
  the same button did nothing via `computer` and worked immediately via
  `javascript_tool` + `.click()`. **Reach for `javascript_tool` first.** What
  works there: `.click()` for buttons and checkboxes; `pointerdown, mousedown,
  mouseup, click` for the menu bar; the native value setter plus a dispatched
  event for `input`/`select`; stubbing `window.prompt` before a menu item that
  uses one (Schedule ▸ Set the data date…). Find panels by `aria-label`.
- ⚠⚠ **The GRID cannot be driven this way at all.** Cell selection and cell
  editing both resisted every approach on 2026-08-12 — `F2` opened an editor once
  and the commit never registered. **Anything needing a selected row is
  unreachable**, which means a panel whose verb acts on the selection can only be
  half-driven. Say which half, and cover the rest with a test; do not contort.
- ⚠⚠ **`innerText` read in the SAME TICK as a click is STALE** — React has not
  re-rendered. Wait ~400ms. This produced three false "defects" in one session:
  a settings section that looked unrendered, a badge that looked stuck, and a rail
  that looked like it ignored a hide. All three were correct moments later.
- ⚠⚠ **`sheetStore.assign(rowId, assignment)` takes a full `Assignment` OBJECT, not
  a resource id — and it does not validate.** Passing a bare id string from the
  console pushes the string straight into `sheet.assignments[rowId]`, and the next
  render throws *"Each child in a list should have a unique key … from
  ResourcesPanel"* and blanks the panel. ⚠ **That reads exactly like a
  ResourcesPanel bug and is not one** — TypeScript covers this path; only a
  console bypass reaches it. Build the object properly: `model/assignment.ts` is
  PURE, so `import('/src/model/assignment.ts')` is safe, then
  `AssignmentSchema.parse({id, resourceId})`. ⚠ Recovering needs a page reload;
  deleting the bad key is not enough once React has thrown.
- ⚠ **The rail panels carry NO `role=region`** — only the dock's `Schedule` and
  `Detail` do. A probe enumerating `[role=region]` after clicking a rail button
  sees nothing change and reads as a dead rail. It is not: check
  `__sqWorkspace.getState().workspace.rail.open` and the trigger's
  `aria-pressed`. The rail panel is the ~320px column (`rail.width`).
- ⚠⚠ **`common/Select` splits the two events, and the split is the trap.** The
  TRIGGER is `onClick` (`Select.tsx:212`), each OPTION is `onMouseDown`
  (`Select.tsx:264`). So `btn.click()` opens the popup and `option.click()` does
  **nothing at all** — the options render, the click reports success, the value
  never changes, and it reads exactly like a control wired to nothing. Confirmed
  2026-08-12 on §8.5's picker, where the component was correct throughout.
  ⚠ And do not "fix" a failed open by sending BOTH events to the trigger:
  `md(btn); btn.click()` toggles it open and straight back shut, so the next
  query sees zero options and reports the popup as missing. One event each:
  `btn.click()`, then `mousedown` on the option.
- ⚠⚠ **The menu bar opens on `onMouseDown`, not `onClick`.** `button.click()` and the
  harness's own click do nothing to it, which reads exactly like a broken menu.
  Dispatch `new MouseEvent('mousedown', {bubbles: true, cancelable: true})`. This
  cost real time on 2026-08-11 and the menu was fine throughout.
- ⚠⚠ **`common/ContextMenu` items fire on `onPointerDown`** — a THIRD variant,
  found 2026-08-14. `.click()` on a `[role=menuitem]` does nothing at all and
  reads exactly like a dead menu item. **There is no single rule here, so read the
  handler in `src/ui/common/` rather than guessing** — that is faster than the
  guess and this is now the third time the guess was wrong:

  | Control | Fires on |
  |---|---|
  | menu bar (File, Edit, …) | `mousedown` |
  | `Select` trigger | `click` |
  | `Select` option | `mousedown` |
  | **`ContextMenu` item** | **`pointerdown`** |
  | checkboxes, ordinary buttons | `click` |

  Open a context menu with a dispatched `contextmenu` MouseEvent, then fire the
  item with `new PointerEvent('pointerdown', {bubbles: true, cancelable: true})`.
  Items carry `role=menuitem`, which is the reliable selector.
- ⚠⚠ **A test that CANNOT FAIL is worse than no test.** There is no `localStorage`
  in Node, so any store test that goes through `configLoad` gets an empty result
  whatever the code does — a concurrency test written that way passed against the
  bug it was written to catch. **Inject the reader** (`hydrate(read?)`), on
  `historyStore`'s precedent, and assert on what actually landed. Before trusting a
  new test, break the code on purpose and watch it go red.
- ⚠⚠ **React StrictMode runs effects TWICE in dev**, so `if (get().applied) return`
  followed by an `await` and then `set({applied:true})` is check-then-act across a
  suspension point — both calls pass. Claim the flag SYNCHRONOUSLY. This shipped
  once and doubled every user key binding on every launch; unit tests calling the
  function once could not see it, and driving the app could.
- **A React-controlled input ignores `el.value = x`.** Set through
  `Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set` and
  dispatch an `input` event, or the store never hears about it.
- **A test that has never gone red proves nothing.** Mutate it, watch it fail, and ⚠
  **confirm the mutation actually APPLIED** — one that silently did not match reads
  exactly like a passing test. Worked example from 2026-08-11: removing a field from
  the vendored schema turned exactly one coupling test red, then it was reverted and
  `git status` confirmed clean.
- **When a test fails, suspect your invocation first.** Running a drift test with
  `node --test` instead of `node --import tsx --test` fails with `ERR_MODULE_NOT_FOUND`
  and looks exactly like broken code.
- ⚠⚠ **`pkill -f "PORT=1450"` MATCHES YOUR OWN SHELL and kills the command before
  the rest of the chain runs.** ⚠⚠ **This warning did not stop it happening
  again on 2026-08-13**: `pkill -f "target/release/amalgative-sequence"` at the
  head of a launch-and-screenshot chain killed the chain (exit 144) because the
  Bash tool's own command line contains the pattern. **Reading the warning is
  not enough — the shape to avoid is `pkill -f <anything>` in a chain you need
  to survive.** Resolve pids first and filter out the shells:
  `for p in $(pgrep -f '<pat>'); do case "$(tr '\0' ' ' </proc/$p/cmdline)" in *bash*) ;; *) kill $p;; esac; done` On 2026-08-12 a `pkill … && git commit` exited 144
  and the commit never happened — and the tool reported only the exit code, so it
  read like the commit had failed for some git reason. **Find the pid
  (`ss -ltnp | grep :1450`) and `kill` it**, and never put a `pkill` in front of
  something you need to run.
- ⚠ **A backgrounded `A && B && C > log &` backgrounds the WHOLE chain**, so the
  dev server it ends with survives the tool call and holds port 1450. The next
  `npm run dev:web` then dies with "Port 1450 is already in use" and its error
  CLOBBERS the log file of the server that is actually running. Start the server
  in its own call.
- ⚠⚠ **When 1450 is already held, the answer is usually to ATTACH, not to free
  it.** Confirmed 2026-08-12: it was another live session's vite, from a
  backgrounded chain exactly as above. **Walk the process tree before doing
  anything** — `ps -o pid,ppid,cmd -p <pid>` up to the `claude` process shows
  whose it is, and the scratchpad path in the command line carries that session's
  UUID, so you can tell it from your own:

```bash
ss -ltnp | grep :1450        # the pid
p=<pid>; while [ "$p" != 1 ]; do ps -o pid=,ppid=,cmd= -p $p; p=$(ps -o ppid= -p $p | tr -d ' '); done
```

  A vite serves the WORKING TREE from disk, so another session's server on the
  same checkout serves your edits with HMR and is fully usable: call
  `preview_start` with `{url: "http://localhost:1450"}`, which opens a browser
  tab and starts nothing. ⚠ **Do not "fix" this by editing `.claude/launch.json`**
  — `autoPort: true` undoes the deliberate 1450 correction (`DevEnv`'s
  `registry/ports.tsv` reserves it for Manage) and commits a tracked-file change for a transient
  condition; `autoPort: false` means killing somebody's server.
- ⚠ **The Browser pane can wedge**, and it did on 2026-08-12: `navigate` timed
  out after 300s and two `javascript_tool` calls after it timed out at 30s each,
  while `curl localhost:1450` answered 200 in 12ms. **Check the server with
  `curl` before believing the app is broken** — then `tabs_create` and navigate
  the new tab, which recovered it immediately. ⚠ HMR replaces the DOM, so any
  element you stashed on `window` between calls is stale after an edit; re-find
  it rather than trusting the handle.
- ⚠ **Rail buttons do not always carry a `title`.** A probe selecting on
  `button.title === 'Quality check'` found nothing after a remount and looked like
  a missing panel; selecting on the glyph text (`'✓'`, `'☰'`) worked. The panel was
  fine both times — suspect the selector before the component.
- ⚠⚠ **`xdotool key --window <id>` DOES NOTHING to this app.** It sends
  XSendEvent, which GTK and WebKit ignore. Drop `--window` so it goes through
  XTEST: `xdotool windowactivate --sync $W; xdotool key ctrl+o`. ⚠ And the
  keystroke needs focus INSIDE the webview — click a grid cell first, or the
  chord silently does nothing. This looked exactly like an unbound key twice.
- ⛔⛔ **MEASURED 2026-09-01: THE BROWSER PANE DELIVERS NO INPUT TO THIS APP AT
  ALL — POINTER *OR* KEYBOARD.** This file already said rects are zero; the
  keyboard half is new and it is the half that looks like it works.
  `computer {action: "key"}` returns *"pressed Down x2"* and **a capture-phase
  `keydown` listener on `document` sees NOTHING**. `read_page` returns
  *"(empty page)"* with **viewport 0x0**, so there are no refs to click either,
  and `computer {action: "screenshot"}` fails with *"the Browser pane is not
  displayed, so the page is not compositing frames"*.
  ⚠⚠ **The tool REPORTS SUCCESS for every one of those keypresses.** An
  `Escape` and three `ctrl+z` were sent to close an editor and undo an edit;
  neither happened, and it was a page RELOAD that restored the state. **Prove
  the keystroke arrived — this file's own rule — with:**

  ```js
  window.__keys = [];
  document.addEventListener('keydown', (e) => window.__keys.push(e.key), true);
  // ...send keys, then read window.__keys. Empty means they never arrived.
  ```

- ⚠⚠ **SO "DRIVE IT" IN THE BROWSER PANE MEANS *OBSERVE IT*, NOT *OPERATE IT*.**
  What still works, and is genuinely worth doing: `javascript_tool` reads the
  real DOM and computed styles, `element.click()` on a real button works, and
  **`await import('/src/…​.ts')` pulls the app's OWN module through vite** — so
  engine behaviour can be exercised in the BROWSER runtime rather than only
  under `tsx` in node. That closed today's three window-crash fixtures against
  the running app.
  ⛔ **What it cannot do is answer a question about INTERACTION.** A synthetic
  `mousedown`/`click`/`dblclick` on a grid cell opened an editor bound to
  **another row's Task name** in a *Predecessors* cell.
  ✅✅ **SETTLED THE SAME DAY ON THE DESKTOP RIG: IT IS NOT A DEFECT.** A real
  `xdotool` double-click on Blinding's Duration cell opened an editor containing
  **`2d` — that cell's own value** — with the detail panel correctly reading
  *"Row 3 — Blinding"*. **The synthetic events were the cause.** ⚠ Recorded here
  rather than deleted, because the next session to synthesise a `dblclick` will
  see the same thing and needs to know it has already been chased down.
- ⛔⛔ **`Esc` CLOSES THE ACTIVE DOCK PANEL, AND IT LOOKS EXACTLY LIKE A CRASH.**
  Click a grid cell, press `Escape`, and **the whole schedule disappears** — grid,
  Gantt and all — leaving whatever panel is behind it. ⚠⚠ **THIS IS CORRECT AND
  RULED**: `keymap.md`'s *Esc ladder*, rung 4, implemented in `App.tsx` as
  `api.removePanel(active)` and argued at length there (ruled 2026-08-27). It is
  not a toggle, so pressing `Escape` again does nothing.
  ⚠ **`Ctrl+1` does NOT bring it back and that is also correct** — `View ▸ Grid`
  / `Gantt` / `Board` / `Calendar` are view MODES *inside* the schedule panel, so
  with the panel closed there is nothing for them to switch. ⛔ **The way back is
  the RAIL** — first icon, `schedule` — which reopens it as a tab. `View ▸ Reset
  layout` did not visibly restore it either.
  ⚠⚠ **Both of these were chased as suspected defects and neither is one.**
  Written down so the next session recognises the shape in seconds instead of
  spending an hour on it.
- ✅✅ **THE WHOLE 2026-09-01 ENGINE PASS WAS CONFIRMED IN THE DESKTOP PRODUCT**,
  through real `xdotool` input, not through the suite. Typing `2SS` into
  Blinding's Predecessors cell and `400d` into Excavate's Duration built **this
  morning's crash shape** — a 400-day row (past the 350d boundary that threw)
  with an **SS** successor. It scheduled: finish `2027-07-16`, no panic, no
  `RangeError`. ⚠ And the Quality panel then showed five of the six check-4 kills
  at once: **`Relationship types (FS share) · 83.3% fail · ≥ 90% · row 3`** — the
  real share rather than 100, judged against `≥ 90`, naming the **SS** row and
  not the compliant ones. Check 12 reported *"Added 660d … project finish moved
  to 2030-01-25"*, a ~1,060-day schedule carrying the link type that crashed.
- ⚠⚠ **`pgrep -f '<pattern>'` IN A KILL LOOP MATCHES YOUR OWN SHELL.** This file
  already says it for `pkill -f`; `pgrep` in a `for` loop does it too, and the
  command died mid-cleanup with exit 144. **Bracket a character** —
  `pgrep -af 'target/debug/amalgative[-]sequence'` — or the check reports your own
  command line back at you as a running process.
- ⚠⚠ **THE DESKTOP RIG IS THE ONE THAT ANSWERS INTERACTION QUESTIONS, AND IT
  TOOK ~4 MINUTES.** Re-measured 2026-09-01, incremental (`src-tauri` unchanged,
  so cargo relinked rather than rebuilt):

  ```bash
  distrobox enter sequence-build -- bash -lc '
    cd "/var/home/lrose/Dev/Amalgative Sequence"
    DISPLAY=:96 GDK_BACKEND=x11 npx tauri dev --no-watch \
      --config "{\"build\":{\"beforeDevCommand\":\"\",\"devUrl\":\"http://[::1]:1450/\"}}"'
  ```

  ⚠⚠ **A STALE INSTANCE IS ALREADY ON `:96` AND IT IS NOT YOURS.** On 2026-09-01
  it was pid `1216411`, started **Aug 30 17:37**, `/proc/<pid>/exe` reading
  **`(deleted)`**, parented to `systemd --user`. **Check the inode, leave it
  alone**, and identify your own by the `--config` string in `pgrep -af`.
  ⚠ Kill yours by **explicit pid**, never `pkill -f` — the pids are visible on
  the host with the same numbers, distrobox shares the namespace.
  ✅ **`tauri dev` does NOT bundle**, so ruling A is not at risk — verified by
  sha256 before and after: all three artefacts in
  `~/Dev/sequence-artefacts-0.5.0-beta.2/` unchanged, and
  `target/release/bundle/appimage/` still stamped `08-27 09:26:52`.
  ✅ **It persisted NOTHING**: `~/.config/com.amalgative.sequence/` still held only
  `license.json`, and nothing under `~/.config` was written during the run.
- ⚠⚠ **WINDOW-RELATIVE COORDINATES ARE NOT SCREEN COORDINATES, AND `import
  -window` GIVES YOU THE FORMER.** The window sat at **(1,18)**, so a menu at
  screenshot `y=21` needed `xdotool mousemove 320 39`. Clicking `y=22` landed
  above the menu bar and looked exactly like *"the View menu does not open"*.
  **Add the window origin to every screenshot coordinate**, and re-derive the
  origin each launch.
- ⚠⚠ **Real X clicks DO work on the desktop app**, unlike the Browser pane's
  hit-testing. Menus, buttons and the chooser all drive fine with
  `xdotool mousemove X Y click 1`. Screenshot with `import -window root`.
- ⚠⚠ **RE-DERIVE THE WINDOW GEOMETRY EVERY TIME.** Launched by hand it is a
  floating **1280x800 at (78,171)**; through `viewport-all.sh --only 96` it fills
  the tab at **1436x1113 at (0,17)**. Coordinates from one do not work in the
  other — a click meant for a toolbar button landed on the modal backdrop and
  closed the dialog instead. `eval $(xdotool getwindowgeometry --shell $W)`.
- ⚠ **`npx vite preview --port 1450` serves the BUILT bundle**, which is the only
  way to check in a browser what the desktop build will actually get. The dev
  server is a different artifact — see the unclosed-CSS section, where that
  difference cost a session.
- `curl localhost:PORT/src/…` says what is actually being served now.

## ⚠⚠ WHAT THE EVENING OF 2026-08-14 DID — `#81` to `#87`, ALL MERGED

Seven PRs, `main` clean and fully pushed, **zero merge commits** still. The
session began with the §6.3/§6.4 sweep and every later piece fell out of the one
before it — worth reading as a chain, because none of it was planned:

    #81  the board keyed lanes on the DISPLAY form      (a checkbox board)
    #82  nine View-menu items greyed over live features
    #83  the other eight menus audited                  (found the deadline gap)
    #84  §4.5's deadline can be SET                     (ROADMAP 1.6's ✅ made true)
    #85  §4.5's eight constraints have a surface
    #86  §3.4's sort, and File ▸ New's stale view
    #87  §2.2's column conversion, guarded + its renderer

### ⚠⚠ The four findings that generalise

**1. A vocabulary where most members round-trip by accident hides the one that
does not.** `formatCell` is lossy for exactly one of §6.3's four groupable
column types, so three of them made the wrong thing look right and a checkbox
board had two unreachable lanes and a drop that wrote the string `"✓"` into a
boolean cell. **The NINTH SWEEP is: is this keying on the value, or on what the
value looks like? And if the key is ever written BACK, what value does it
become?** That second question is what turned a labelling complaint into a
data-corruption finding.

**2. "Greyed" is not the same as "unbuilt", and only reading tells them apart.**
`menuActions.test.ts` said so all along and nobody had read the menus. **Eleven
dead doors in front of working features**, across two passes. ⚠ The near-miss is
the keeper: `Tools ▸ Automate ▸ Rules…` looks like it should point at the fifteen
live `rules.*` actions and MUST NOT — those are §3.5's conditional formatting,
the item is §11's automation. **Two features shared a word, and a mechanical
name-matcher would have wired it to the wrong capability.**

**3. A guard without a renderer turns a working capability into a preview of
one.** `schedule.setDataDate` shipped guarded with nothing to render its
proposal and was a DEAD CONTROL — "the product could not set its own data date".
§2.2's conversion was one commit from repeating it exactly; driving caught it.
**Ship the accept surface in the same breath as the guard.**

**4. A false positive dismissed for the WRONG REASON still looks settled.** The
old "false positive #3" said `ACCRUALS`/`DURATION_TYPES` were "perfectly
authorable — their values live in `factory.ts`'s column `choices`". There is no
`choices` field, no system column carries values, and the grid has no dropdown
picker at all. Its CONCLUSION was right and its reasoning was invented, so it
closed the question for two days. **When you dismiss a sweep hit, record the
EVIDENCE, not the explanation** — a grep output survives, a plausible mechanism
does not.

### ⚠ Three of my own claims were wrong before the code was

The file's standing advice held again, and all three were mine:

- **"Constraints work by clicking"** — committed in `#83`, corrected in `#85`.
  True only of someone who had read the source and would type
  `startNoEarlierThan` into a hidden column. **Check what a control OFFERS, not
  just that the column exists.**
- **A mutation that was a NO-OP and passed.** `date ?? null` still clears when
  `date` is `undefined`, so the "asap leaves a stale date" mutation tested
  nothing. ⚠ **A guard is only proven red when the mutation both TYPECHECKS and
  actually changes behaviour** — this file already had the first half.
- **A test expectation, not the code**: `emphasis` is `false` for a coerced
  sample, not `undefined`.

⚠ And one probe reading: an already-open menu meant the first `mousedown`
toggled it SHUT, so `View ▸ Grid` looked dead. The code was fine.

### ⚠ What is left, in the order I would take it

- **`calendar`** — the same shape as `deadline` was: `bridge.ts` reads it into
  `calendarId` on every row and no column has ever existed. **Genuinely blocked**
  — a sheet cannot hold a calendar DEFINITION yet — so it is a real feature, not
  a wiring job. `factory.test.ts`'s `KNOWN_UNBUILT` names it.
- **`freeFloat`** — computed by the engine and surfaced nowhere. `totalFloat` has
  a column and this does not. Small.
- **`column.insert`** — ⚠ **nothing anywhere adds a column.** `createColumn`'s
  only callers are sheet creation and the two importers. A genuine product gap.
- **No dropdown cell picker in the grid** — four system vocabularies
  (`constraint`, `durationType`, `fixedCostAccrual`, `scheduling`) are settable
  only by typing an internal identifier. The menu now covers constraints; the
  other three have no surface at all.
- **Roughly 37 menu items remain greyed** and are confirmed genuinely unbuilt —
  there is no `io/export/` at all. Do not re-audit; `menuActions.test.ts` pins
  them.

## Still blocked on Luke

⚠⚠ **GITHUB ACTIONS IS NOT RUNNING — billing.** As of 2026-08-11 every job is
refused before it starts:

> The job was not started because recent account payments have failed or your
> spending limit needs to be increased.

**The jobs report ✗ having never run**, which is indistinguishable from a real
failure unless you read the annotation — `gh run view <id>` shows it. ⚠ Do not
debug a red check on this repo before confirming it actually executed. The gate has
not run in CI since `amalgative_sequence#7`; **re-run it on `main` once billing is
fixed**, since two PRs merged on local evidence in the meantime.

**`SIBLING_REPO_TOKEN`** — a repo-scoped PAT with read on `amalgative_build`,
`amalgative_sequence`, `amalgative_editor` and `amalgative_draft`, added as a secret of
that exact name in **both** this repo and `amalgative_editor_servers`. Until it
exists both `couplings.yml` workflows can only fail — legibly, naming the secret,
which was verified live. With it, add `pull_request:` to the triggers in both and the
guards run automatically. Nothing else in either file changes.

## What to pick up

⚠⚠ **Re-audit before planning from any list, including this one.** Read `ROADMAP.md`
and `plan.md` §10, then `grep` for the thing each item claims is missing.

For §18's settings sections specifically, **the list is no longer maintained by
hand**: `settingsTree.test.ts` reads `spec.md` §18.2.1's table and fails unless every
specified section is either rendered or named in `PLANNED_SECTIONS`. Read that list,
not a prose count — it cannot go stale.

⚠⚠ **A great deal landed on 2026-08-11 — read `ROADMAP.md` before planning.**
Notifications (4.9), the keybinding user layer (`plan.md` D4 and `keymap.md` open
item 1, both now COMPLETE), §18.2.1's General ▸ Shortcuts, §12.8's progress line on
the page, §18.1's workspace scope rung (enforced, not merely authored), and
`View ▸ Panels`, which was entirely dead. Several rows that read ⬜ that morning
are 🟡 now.

⚠ **§18.1's ladder deliberately has FOUR rungs, not five.** `user` is not on it:
§18.1 splits `user` by CONTEXT (screen versus deliverable) rather than by
specificity, and `spec.md` §21 keeps that boundary open for units, number
formatting and week numbering. **Do not add `user` to `LADDER` to make something
typecheck** — that answers an open question by accident. `effectiveValue` is where
it will have to be answered, when the first deliverable-affecting setting exists.

⚠ **§13.5's notifications landed 2026-08-11 and ROADMAP 4.9 is 🟡, not ⬜.** The
centre, subscriptions, quiet hours, the per-hour cap, the settings section,
workspace-level persistence **and §5.3's seven schedule alerts** are built. **Email
and digest DELIVERY are not** — both need a server, and the panel says so rather
than showing controls for a channel that cannot send.
⚠ **Amended 2026-08-12:** the alerts had no RECIPIENT until §7.7's Owner landed —
every one was filed to whoever was at the keyboard, while §5.3 says "notify the
owner and the PM". They now file to both, deduped.

⚠⚠ **ROADMAP 6.5 (§11's automation) is still ⬜ and that is deliberate.** §5.3's
alerts ship "as ready-made rules a project can switch on" — the RULES landed, not
the triggers/conditions/actions BUILDER. Do not read the working alerts as an
automation engine. ⚠ An earlier version of this very paragraph said the alerts were
blocked on §11; they were not, because §5.3's inputs all existed. **Check the claim
before planning around it** — that is the whole lesson of the section above.

⚠ One question was deliberately left open rather than answered by an implementation:
**§13.5 asks for per-workspace quiet hours; §18.2.1 scopes the section to the user.**
It is in `spec.md` §21. §18.1's ladder has only `user` and `workspace` built, so it
is unbuildable either way today.

### ⚠ Decisions PARKED with the owner, none blocking

None of these is blocked on code. Each was surfaced deliberately rather than
decided, and each is one sentence from being closed:

| | |
|---|---|
| **Five settings read by NOTHING** | `theme.scale` and four of six under Agent ▸ AI. Marked with `SettingDef.unapplied` and rendered in red. **Delete or implement — the owner's call.** |
| **`theme.scale` specifically** | shell `zoom` demonstrably works (a menu went 25px → 32px), but the Gantt canvas hit-tests from `getBoundingClientRect` and a zoom shifts exactly that. Unverified. |
| **2.4's fill preview** | ⚠⚠ the ROADMAP filed it as a GAP; `Grid.tsx` calls it a DECISION ("deliberately an outline"). Corrected to a decision. `planFillSeries` is extracted if it is ever overturned, so a preview and the commit cannot disagree. |
| ~~**`SHARED_UI.md` does not exist**~~ ✅ **IT DOES, 2026-08-29** | Closed by ruling G: `~/Dev/SHARED_UI.md`, GENERATED by Sequence's `tools/shared-ui-index.mjs` and gated by `src/sharedUiIndex.test.ts`. It is an **INDEX** — which file, from where, how far apart — and deliberately not the divergence *log* the headers promise. ⚠⚠ **This row's own advice is what settled it: *re-derive, never quote*.** Every figure it carried had rotted — the set is **nine** forked files, not six or eight, because `mcp-server/server.mjs` sits outside `src/`. ⚠ *Do not invent the file* was right for as long as it stood: what was built is derived from the tree at runtime, not reconstructed from prose. |
| **Build's MCP bridge** | `Amalgative Build/src/conductor/mcpBridge.ts` exports `startMcpBridge` and nothing calls it — the exact defect Manage fixed on 2026-07-28. Wire it or delete it. |
| **Alert on/off switch + thresholds UI** | §5.3 wants rules "a project can switch on". PROJECT scope, which §18.1's ladder does not reach — the same blocker three `PLANNED_SECTIONS` rows carry. |
| **⚠⚠ Multi-sheet within a project** | **The biggest one.** `sheetStore` holds exactly ONE `Sheet`, and that single fact blocks §7.5's heatmap, §7.7's My Work, §8.6's change control and §12.1 — four items previously filed as four unrelated gaps. Named in `ROADMAP.md` as **the one-sheet ceiling**. Wants a `plan.md` §10 decision entry, not an implementation. |
| ~~**§15.2's preview/apply split**~~ | ⚠⚠ **CLOSED 2026-08-12 — decided and built. See the row in the section below.** Kept because the reasoning it got wrong is the useful part: this row claimed the web surface "shows a refusal" AND that the panel "is a dead control in a browser", **in one sentence** — the ROADMAP 3.3 self-contradiction arriving in this file. Driving settled it: the control was never dead, it refused legibly. ⚠ **That mattered to the outcome.** Framed as "a dead control" the answer looks like a repair; framed correctly it is a CAPABILITY question — is *showing* a proposal consequential? — and the answer was no, so preview opened. **Get the framing wrong and you build the wrong thing or nothing at all.** |
| **XLSX export** | §5.5 and §3.10 both want it; it needs a library the project does not carry. Add the dependency or strike the clause. |
| **⚠ `costWeightedPercent` is STILL uncalled** — added 2026-08-14 | §4.8's cost weighting now reaches the rollup (`#74`) but does **not** go through this function. It answers a different question — one figure across a SET, returning the `excluded` count so a caller can say "weighted across 40 of 47" — and a single percentage in a grid cell has no channel for that count. **Keep it for a report, or cut it. Do not "wire it up" to the rollup**: the rollup deliberately falls back to duration on partial costing, and this function deliberately weights the priced subset. They disagree on purpose. |
| **⚠ `document.schemaVersion` is written and never read** — added 2026-08-14 | `ammg_write` stores it from the frontend's doc; `ammg_read` takes the `schema_version` TABLE instead. The two **diverged during the schema-6 bug** — the key held 6 while the table held 5. Documented in place rather than changed, because deciding which record is authoritative is a file-format call. The table is, per its own DELETE-and-restate. |
| **⚠ `autoCalculate` — §4.3's manual calculation mode** — added 2026-08-14 | Declared in `scheduleSettings.ts` with `default(true)` and appearing **nowhere else in `src/`**. No reader, no writer. There is no manual mode; the app always recalculates. ⚠ Not claimed as landed anywhere — ROADMAP 1.5's ✅ covers the passes, not this. Build it or strike the field. |
| **⚠ `hourPrecision` — §4.2** — added 2026-08-14 | Same shape: declared, `default(false)`, referenced by nothing. The spec itself says most programmes are day-grained, so deferring is defensible — but the field asserts a per-sheet setting that does not exist. |
| ~~**⚠⚠ §4.5's DEADLINE is built end to end and cannot be SET**~~ — found and **CLOSED 2026-08-14, same day** | **The finding:** the engine implemented §4.5's deadline completely — `TaskInput.deadline`, the "never moves the schedule, raises a flag when passed" rule, `deadlineMissed { deadline, byDays }`, a test pinning it — **and `App.tsx` RENDERED the badge**, so the product was ready to display a missed deadline it could never be told about. No system column, and `bridge.ts` never populated the field. **Every reader, no writer — the WRITE SWEEP's shape, and the third instance after §8.1's costing toggle and §2.2's column validation.** ROADMAP 1.6 said **"✅ incl. deadlines"** throughout. **The fix:** column + one `bridge.ts` line + a `schedule.deadline` action, which the greyed menu item had named all along. Driven end to end; the finish does not move. ⚠⚠ **The durable part is the GUARD, not the feature.** `varianceColumns.test.ts` already asserted "declared name, real column" and said it existed "so the next one cannot be half-added the same way" — **scoped to four columns, so the next one was half-added exactly that way.** `factory.test.ts` now checks every name in `SCHEDULE_SYSTEM_COLUMNS` with a `KNOWN_UNBUILT` allowlist that must carry a reason, plus a reverse assertion so an exception cannot outlive its reason. ⚠ **Three real gaps it made visible**: `calendar` (the SAME shape — `bridge.ts` reads it, no column has ever existed, blocked on sheets not holding calendar definitions), `freeFloat` (computed, surfaced nowhere) and `successors` (a name with nothing behind it). **`calendar` is the next of these to fall, once a sheet can hold one.** |
| ~~**⚠ Invariant 9 gaps the audit surfaced**~~ — **ALL CLOSED 2026-08-14** | ~~the eight `schedule.constraint.*`~~ **done** — one `schedule.constraint` action with the type as a param, all eight menu items live, driven. ⚠⚠ **And the premise was wrong in a way worth keeping: "the `constraint` dropdown column sets all eight" overstated it.** The column's `options.values` is EMPTY, no system dropdown in this product carries values, and **the grid has no dropdown cell picker at all** — so setting a constraint meant typing `startNoEarlierThan` into a hidden column. See the struck false-positive #3 above, which this disproved. ~~Still open: `data.sort` and the seven `column.type.*`.~~ **Both done the same day** — `view.sort`/`view.clearSort`, and `column.convertType` **guarded** (`guard: "proposal"`), which is the one that needed it: sorting and constraints are reversible ways of LOOKING, a conversion destroys cells. ⚠⚠ **And its renderer shipped in the same commit, because `schedule.setDataDate` proved what happens otherwise** — that action was guarded with nothing to render its proposal, so consent was asked, the diff came back as JSON and there was no way to accept it: "the product could not set its own data date". **A guard without a renderer turns a working capability into a preview of one.** I was one commit from repeating it. ⚠ Same shape as `view.splitRatio`, which this session registered for exactly this reason — so each wants an ACTION, not a repointing, and wiring the menu item is then free. ⚠ **`column.insert` is different and worse**: `createColumn`'s only callers are sheet creation and the two importers, so **nothing anywhere adds a column** — a genuine product gap, not a dead door. |
| **⚠ `ViewSchema.type` is declared, hardcoded and unread** — added 2026-08-14 | Found by the §6.3/§6.4 sweep. `VIEW_TYPES` has six members; `saveView` writes `type: "gantt"` unconditionally (`sheetStore.ts`), **nothing reads `.type`** — not `applyView`, not `duplicateView`, not `ViewsPanel`, not the servers repo — and no UI maps over the constant. So five of six are unemittable and the sixth is a constant. ⚠⚠ **Do NOT "fix" it by adding a type picker to the save form**: `type` would then be written and still unread, which is a control wired to nothing — the §8.1 costing-toggle defect built deliberately. Making it MEAN something requires `applyView` to open a surface, and the app has no "current view type" to record: the board and calendar are dock panels that coexist, and `viewSurfaces.ts` **deliberately refuses** to keep a second copy of what is open. ⚠ This is the same shape as `pxPerDay`, which ROADMAP 3.8 already parks as "an open question, not an oversight" — and row 3.8 documents three prior instances of declared-and-unread (`groupByColumnId`, `columnIds`, `splitRatio`) without mentioning this fourth. **Decide whether a view pins its surface, or strike the field.** |
| ~~**⚠ Five View-menu items name UNREGISTERED actions**~~ — added and **CLOSED** 2026-08-14 | ⚠⚠ **It was NINE, not five, and the count being wrong is the useful part.** The first pass grepped the View menu's top level and missed the whole `Timescale ▸` submenu. Fixed the same day; ROADMAP 3.5.1's note has the three kinds. **What generalises: `Saved views…` was diagnosed correctly from the rail panel being built, and the timescale items could not have been — they needed the ACTION's params read, not just its name.** A misnaming can hide a second, deeper mismatch (single units against a pair-taking action), so "point it at the real action" looked like the whole fix and was not. ⚠⚠ ~~Roughly forty items across the other eight menus have still never been read name-by-name~~ **DONE the same day — all 48 audited, two more misnamings found and fixed** (`file.exportPng` → `output.exportPng`, `data.conditionalFormatting` → `panel.rules`). ⚠⚠ **The near-miss is the keeper: `Tools ▸ Automate ▸ Rules…` looks like it should point at the fifteen live `rules.*` actions and MUST NOT — those are §3.5's conditional-formatting rules, the item is §11's automation rules. Two features share a word, and a mechanical name-matcher would have wired it to the wrong capability.** The eleven remaining greyed items are confirmed genuinely unbuilt (there is no `io/export/` at all). ⚠ The audit's real prize was not a menu bug — see the deadline row below. |
| **⚠ `shadowedProperties` is superseded, not broken** — added 2026-08-14 | `model/formatting.ts`. Called by **nothing in production** — 10 references, all in its own test. ⚠ **Not a defect**: it is a six-line wrapper around `shadowSources` with the winner names dropped, and its own doc says so ("`shadowedProperties` is this with the winners dropped"). The richer one won and reaches `RulesPanel.tsx` and two conductor actions. **Keep or cut is the owner's call** — the rule this file already states for the six `pick*` helpers: *unused is a judgement and not a defect*. ⚠ Deleting it also deletes its tests, so check `shadowSources` carries equivalent coverage first. |
| ~~**§8.5's EAC formula — where it is remembered**~~ | ⚠ **CLOSED 2026-08-13 by the owner: the SHEET, not a view.** Built as `.ammg` schema 6. ⚠ The Rust half was not updated for two days and `#73` is the fix — see the schema-6 section below for why "no Rust change needed" is exactly what made it drift. |

### ⚠⚠ 2026-08-12 — the recommendation below was ACTED ON, and is now history

Kept rather than rewritten, because the reasoning it got wrong is the useful part.
It said §7 had **"no obvious small slice"**. It had one: §7.7 opens *"Separately
from the resource pool, every row has an Owner"*, and an owner needs none of §7.1.
It also said DCMA 10 was *"the only check that cannot run"* — **all fourteen can
run now.**

**What landed on 2026-08-12** (PRs #15–#19, all rebase-merged):

- §7.7's **Owner** — a `contact`-typed system column, created on new sheets and
  repaired onto existing files by `reconcileSystemColumns`. It gave §5.3's seven
  alerts the RECIPIENT they shipped without: `recordAlerts` had filed every alert
  to `currentIdentity()`, so an alert about a row Bob owns went to whoever was at
  the keyboard, while §5.3 says "notify **the owner** and the PM".
- §5.4's **M3** (rows with no owner), §7.1's **pool** (workspace-level, effective-
  dated rates), §7.2's toggle, §7.3's **assignments** (on the sheet, keyed by row
  id), a **Resources panel** and a **rates editor**. ROADMAP 6.1 is 🟡.
- ⚠⚠ **DCMA 10 RUNS** — the first of the four blocked points to come back, and
  **no check is permanently blocked now**. But it reports `notApplicable` when
  §7.2's resourcing is OFF, because an opted-out project declined the check rather
  than failed it.

⚠ **Re-audit anyway.** This block is a status claim in a document nothing rebuilds
— the failure mode the whole file warns about. Run the gates and read `ROADMAP.md`.

### ⚠ Four §7 rules that look wrong until you know why

Worth reading before touching resourcing, because each was a deliberate choice and
each has a plausible-looking opposite:

1. **`owner` is NOT part of `alertKey`.** Keying on it would re-fire every rule on
   a row the moment somebody typed a name into the Owner cell — filling the column
   in on a forty-row programme would file forty alerts about nothing happening.
2. **DCMA 10 vs M3 are different questions with the same shape.** 10 counts rows
   with no resource *assigned*; M3 counts rows with no *owner*. A programme can be
   fully owned and entirely unresourced, and a test asserts both statuses at once
   so the two readers cannot be collapsed.
3. **§7 DOES change dates now — on a Fixed Work row only.** ⚠⚠ This rule read
   "nothing in §7 so far changes a date… the moment you build the triangle that
   stops being true", and the triangle was built later the same day. It happens
   through the **duration CELL**: `sheetStore.applyTriangle` rewrites it and the
   bridge reads it exactly as a typed edit, so there is no second path into the
   engine. `sheetToScheduleInput` is still untouched, and Fixed Duration is still
   the default, so an ordinary assignment still moves nothing.
   ⚠ Units and the `driving` flag both feed it; a date SUB-RANGE deliberately
   does not, because it changes WHEN somebody is on the row rather than how much
   of them is.
4. **A non-driving assignment still costs and still loads.** §7.3: it
   "contributes cost and workload but never influences duration". `drivingUnits`
   excludes it so adding an inspector cannot shorten a Fixed Work row, and
   `allocation.ts` counts it because it genuinely occupies a person's day.

### ⚠ What is actually next — read this AFTER the gates, not instead of them

⚠⚠ **Everything below was re-derived on 2026-08-12 at the end of a long session.
It will still be stale. Run the gates and the sweeps before believing it.**

**§7's authoring is COMPLETE.** Rates (with per-hour *and* per-day units),
capacity profiles, §7.4's duration triangle, §7.3's date sub-ranges, and the
assignment's own units / unit kind / rate / driving flag. §13.4's sheet history
and §13.1's sheet-level conversation both have panels. The work sits on
`feat/proposal-review` under **PR #39** — ⚠ count it, do not read a number here
or in the PR section above; see why that number is now absent from both.

⚠⚠ **"The two new sweeps are exhausted for now" — WRONG, and struck 2026-08-12
by the next session, which ran the nullable sweep first and found §6.8's saved
view could not record §6.2's divider.** The sentence was written at the end of a
long session about §7 and §13, and what it actually meant was "exhausted against
the areas I had just worked in". The sweeps are not a queue that empties. ⚠ The
correction that generalises: **a sweep is exhausted against a REGION of the
codebase, never in general** — this one had never been pointed at §6.2 or §6.8.

## ⚠⚠ Dated session records — 2026-08-13 and 2026-08-14. **NOTHING BELOW IS OPEN WORK**

### ⚠⚠ STATE AT THE END OF 2026-08-13 — everything below is MERGED, count nothing from here

`main` had **zero open PRs and zero merge commits** when this was written, and
rebase-merging keeps the second true. **Run `gh pr list --state open`** — this
paragraph has been wrong in this exact spot three times.

⚠⚠ **A SECOND SESSION RAN ON 2026-08-13 and merged EIGHT more PRs (#64–#71).**
Everything below this paragraph describes the FIRST one, so read the counts as
history rather than as state. **Run the gates.** The TypeScript half was green
at the end of the second session and `npm run build` was clean.

⚠⚠ **`cargo test` DID NOT RUN AT ALL in the second session**, correctly — no
diff touched `src-tauri`, and every PR said so rather than letting "green" imply
it. ⚠ **That caveat now has a consequence**: `.ammg` moved to **schema 6** and
the desktop write path goes through Rust, so the desktop round trip at 6 is the
one thing this repo now knows it has not checked. See §8.5's row below.

The first session's figures, kept for contrast only: 1954 TypeScript pass,
`cargo test` 23 passed in `sequence-build`, and the production bundle carrying
**0** swallowed selectors.

Landed 2026-08-13, in order: §8.5's EAC picker (#39), §15.2's levelling
preview/apply split (#40), D20 recorded (#41), the `Ctrl+S` keymap correction
(#42), a dead `file.save` guard removed (#43), Draft's chooser adopted (#44),
then **four defect fixes found by driving**:

| PR | What, in one line |
|---|---|
| **#46** | An unclosed CSS block ate **989 selectors** in the production bundle; then Editor's chooser replaced Draft's |
| **#47** | **Twelve** IPC wrappers naming Rust commands that never existed |
| **#48** | Two menu items greyed in front of features that already worked |
| **#49** | **Every export wrote nothing on the desktop**, and two of them said they had |
| **#51** | **§14's permissions never persisted on the desktop** — one config name with a dot in it |
| **#54–#56** | the three parked decisions, answered and built: draft assignments, `workingFolder` deleted, `output.exportPng` added |
| **#60** | 28 uses of two CSS tokens that do not exist — ⚠ and TWO corrections to what I claimed when I found it |
| **#61** | **15 native `<select>`s ignored the theme and rendered white** |
| **#62** | **the EDITOR's stylesheet deleted — 472 rules, 4078 lines → 704**, bundle 188,831 → 125,532 bytes |

⚠⚠ **Four of those five were invisible to a green suite, and the fifth was
invisible to a browser.** The suite has no DOM, no filesystem and no webview;
`tsc` and `vite build` do not typecheck CSS; and Chromium honours an
`<a download>` that WebKitGTK discards. **Every one was found by driving `:96`.**

### ⚠⚠ THE LIGHT THEME SESSION — 2026-08-13, three defects, none of them text

**The light theme had never been looked at, and it was the BACKGROUNDS that were
wrong.** ⚠ Every panel's text passed: a computed-contrast probe over every
rendered text node found **0 failures across 18 rail panels in Light, Dark and
OLED**. That is a real result and it is why the defect survived — the thing
everybody checks was fine.

| # | What, and how it was measured |
|---|---|
| 1 | **`rgba(255,255,255,0.035)` — the "nothing happens here" wash — is invisible on a light background.** §6.2's non-working shading (Gantt canvas AND calendar) and the Gantt's selected-row band. Light weekend cell composited to **rgb(240,242,246)** against a working day's **rgb(239,242,246)**: ⚠⚠ **one level of one channel**, where dark differs by eight. Weekends and the row selection were both simply gone. |
| 2 | **`#fff` on a filled chip fails on DARK's danger** — 3.03:1 on `#ff5c5c`, and 4.83:1 on light's `#d92d20`. ⚠⚠ **Found while driving the LIGHT theme and it is a DARK defect**: the same literal cannot be right in both, and comparing the ends is what surfaced it. |
| 3 | **The Gantt canvas kept the OLD palette after a theme change.** `palette()` reads the CSS variables at DRAW time and a theme switch changes no `sheet`, `selection` or `size`, so nothing redrew. Every token-derived colour was stale, not just the wash. |

⚠⚠ **The trap inside #3, and it cost a full cycle.** Keying the redraw on the
theme SETTING does not fix it *and looks like it does*. `applyTheme` runs in an
effect in `App`; **React runs a CHILD's effects before its parent's**, so a
redraw keyed on the setting reads the variables the theme is about to replace.
Measured with that version in place: still 1 level. **The trigger has to be the
WRITE** — a `MutationObserver` on `documentElement`'s `style`, which also covers
§18's live colour editor and a `custom` preset, neither of which changes *which*
preset is selected.

⚠ **Why #1 and #3 both hid: a fresh LOAD is correct.** The theme applies on mount
before the first draw, and `tokens.css`'s `:root` defaults ARE the dark palette —
so loading in dark is right whatever happens, and only a live switch is wrong.

⚠⚠ **The probe that found all three, and the two ways it lied first.** A
`getImageData` read of the Gantt canvas — but **the canvas is TRANSPARENT where
nothing is drawn**, so ignoring the alpha channel reported every pixel as pure
white in both themes and made the two look identical. And **`getImageData`
returns UNPREMULTIPLIED colour**, so a wash of `230,232,236` at α=13 reads back
as `235,235,235` — which is how the stale palette was identified rather than
guessed. Read alpha, and expect the rounding.

⚠ `theme/themeContrast.test.ts` now holds every preset to the contract: text
readable on all three surfaces, each derived foreground readable on its own fill,
and **the wash visible on every preset**. Each half carries its counter-example,
so reintroducing `#fff` or a white wash fails it. ⚠ **Written without blanking
comments the regression guard failed on its OWN prose** and on `themes.ts`'s,
both of which quote the literal they forbid — this file's oldest mistake, arriving
in the guard written to prevent its cousin.

✅ **VERIFIED ON ALL THREE SURFACES, and the third one mattered.** The fix uses
`rgba(var(--wash-rgb), 0.035)` in CSS, which depends on a `var()` being
substituted **inside a comma-separated function argument list** — the kind of
thing that can differ between engines, and the calendar's shading rides on it.

| Surface | Result |
|---|---|
| dev server (Chromium) | weekend vs weekday **8 levels**, calendar **7** |
| `vite preview` on the BUILT bundle | identical, and **0 swallowed selectors** |
| **desktop `:96` (WebKitGTK 605.1.15)** | `rgba(var(--wash-rgb),0.035)` resolves to `rgba(27, 31, 39, 0.035)` — **substitution OK** — weekend vs weekday **8 levels** |

⚠ And measured in REAL PIXELS off the desktop screenshot rather than computed:
light `#EEF1F5` → `#E7E9ED` and dark `#0F1013` → `#16171A`, **7 levels each**.
Symmetric, which was the whole point. Status bar read `Desktop · .ammg`, so it
was the Tauri backend and not the browser shell.

⚠⚠ **A SECOND PROBE KEY IS WORTH THE REBUILD.** The F9 probe replaces
`document.body` with its report, so it can tell you the numbers and can never
show you the app. Adding **F8 = switch theme and change nothing else** made the
light theme photographable on `:96`. **Report and observe want different keys.**

### ⚠ THE SWEEP FINISHED — output and the Gantt's own graphics, 2026-08-13

The two surfaces the section above listed as unswept were then swept. One more
defect, and two results that are worth as much as the defect because they close
a question rather than open one.

**⚠⚠ The defect: §6.2's `inside` bar label was drawn in `--text-dim`, on top of
the bar.** Three of the four slots sit on the programme background and are right
to use it; `inside` sits ON the bar. Measured: **1.05:1 on dark's accent, 1.15
on dark's danger**, 1.66 and 1.26 in light. After the fix, **6.54:1** and 4.83,
sampled from the canvas. ⚠ **Found by the light sweep and worse in DARK — the
second time this session.** Comparing two ends is what surfaces these.

✅ **`src/output/` reads ZERO theme tokens** — `grep` for `var(--`, `--text`,
`getPropertyValue` returns **nothing**. The plot is paper and is structurally
immune to the screen theme, so an exported PDF does not change with the user's
preference. ⚠ That is worth knowing as a RULE, not just a result: it is why
`OutputPreview.tsx`'s hardcoded `#fff` page is correct and must not be
"fixed" to a token by a future sweep.

✅ **Bar fills, dependency arrows and the summary spine all clear 3:1** — the
WCAG bar for a graphical object, not the 4.5 that applies to text — in all
three presets. Light is the tightest at **3.22:1** for an accent bar and an
ordinary link. Passing, and the number to watch if anyone retunes `--accent`.

### ✅ THE PLOT'S TWIN — decided by the owner and BUILT, 2026-08-13

`output/plot.ts` drew the same `inside` slot with `slot.color ?? palette.text`,
so a template author who switched the slot on without setting a colour got the
same unreadable label **on paper**. Measured: **3.29:1** on the default bar,
3.14 on critical, **2.26 on summary**. Derived: 4.83 / 5.07 / 7.04.

⚠ **Milder than the Gantt's 1.05:1, and the reason generalises**: the plot used
a DARK text colour on a mid-dark bar; the Gantt used a DIM one on a saturated
bar. Same shape, different severity — a readability fix rather than an
invisible-label fix.

⚠⚠ **The decision turned on `null` meaning UNSET.** `LabelSlotSchema.color`
defaults to `null`, never to a colour, so deriving on null fills a gap and
cannot overwrite an author's choice — no schema change, no version bump, no
migration. That is precisely the distinction `template.ts`'s
`LEGACY_UNUSED_BAR_FILL` exists to protect ("the author chose it" versus "the
schema supplied it"), and it falls on the safe side here. ⚠ **Check which side
a default is on before reaching for a migration** — the ceremony is only owed
when the schema supplied a real value.

⚠ `contrastColor` is imported into `src/output/` from `theme/themes`, and that
does **not** break the no-theme-tokens rule recorded above: it is pure
arithmetic. Importing a VALUE would make an exported PDF follow the reader's
screen theme, which is the thing the rule protects.

⚠⚠ **The plot is the surface where the SUITE CAN SEE THIS**, unlike the Gantt.
It emits `DrawOp`s, so the printed colour is an ordinary value — `plot.test.ts`
asserts it directly, finding the bar by CONTAINMENT. ⚠ Not by taking the first
filled rect: that is the PAGE BACKGROUND, and comparing a label against white
reports 1.07:1 and reads exactly like the defect. The first version of that
test failed for a reason that had nothing to do with the code.

⚠ **Proving it red took three attempts**, and the lesson is general: removing
the derived colour left an unused parameter, then an unused import, so `tsc`
failed before the tests ran both times. **A guard is only proven when the
mutation TYPECHECKS** — otherwise you have tested the compiler.

### ⚠ §17 IMPORT/EXPORT — swept 2026-08-13, the region that had never had one

⚠⚠ **The defect was in what the report SAID, not in what any code did**, which
is why no mechanical sweep found it and driving did. `ImportReport.failures` was
documented as "rows that could not be read at all" and **no importer has ever
used it that way** — `csv.ts` reports a bad CELL or an unresolvable predecessor
and keeps the row; `mspXml.ts` never calls `failed` at all; nothing skips a row.
`summarize` printed "2 could not be read" straight after "5 rows from CSV".
Driven with a five-row CSV carrying two bad cells: **all five rows landed** and
the panel announced two unreadable ones. §17.3 exists so an import can be
trusted, and a false report of data loss is the opposite of that.

⚠ **Only the wording changed.** Keeping the row and naming the value is the
right behaviour; losing a row over one unparseable cell would be the real loss.

**What the sweeps returned here, including the clean results:**

| Sweep | Result |
|---|---|
| **Enum**, on `FidelityLevel` | **all four emitted** — `carried` 9, `dropped` 6, `approximated` 3, `preserved` 1. Clean, and the sweep's documented low hit rate holding |
| **No production caller** | ⚠ `needsAttention` has **zero** outside its own test. Not dead by accident: the UI shows the whole report unconditionally, so nothing needs to ask whether it is worth showing. **Wire it or cut it — the owner's call**, on the `setWorkingFolder` precedent |
| **Spec vs behaviour** | §17.3 says the report "is shown **before** the import commits". The action calls `setSheet` and THEN returns the report, so it is shown after. A preview/apply split like §15.2's would be the shape, and that was an owner decision there too |
| **Spec vs behaviour** | §17.3 says the report "is **saved with the sheet**". No field on `Sheet` holds one — unbuilt, not broken |
| **Spec vs behaviour** | §17.3's **opaque columns** ("hidden by default and written back on export") are unbuilt, and `preserved`'s own docstring claimed they existed. ⚠ They cannot be built alone: writing them back needs §17.2's MSP XML and XER **export**, which does not exist |

⚠ **How to drive an import**, because the file input is transient and there is
no conductor global: patch `HTMLInputElement.prototype.click` to capture the
`type=file` input instead of opening a dialog, trigger the menu item, then set
`input.files` from a `DataTransfer` and dispatch `change`. That drives the REAL
menu path end to end. `import('/src/conductor/actions.ts')` still kills the page.

### ⚠ §5's ALERTS — swept 2026-08-13, and the finding is a DOCUMENTATION one

⚠⚠ **Two of §5.3's seven clauses have an unbuilt SECOND HALF, and nothing
anywhere said so.** `model/alert.ts`'s header, ROADMAP 4.9 and 4.9's note all
read as though all seven shipped whole — and 4.9's note is otherwise precise
about what is missing, which is what made the omission convincing.

- **`overdue`** implements "notify" and not "**escalating after N days**".
  There is no escalation threshold and `grep -i escalat` finds nothing in the
  codebase. ⚠ Deliberately NOT built: §5.3 never says what escalating *does* —
  a second notification, a louder one, or one addressed further up — so
  building it would answer an open question by implementation.
- **`staleInProgress`** files a notification rather than §11.4's "**request an
  update**", which is a form sent to a named person "editable without an
  account and without access to the sheet". Phase 6, blocked on document
  control, so the notification is the honest subset.

⚠ **Both are legitimately unbuilt. The defect was the silence**, and that is the
whole finding — there is no code change here beyond saying so in the three
places a reader would look.

**Everything else in §5 came back clean, and the clean results are the point:**

| Sweep | Result |
|---|---|
| **Enum**, on `ALERT_RULES` | all seven emitted, **zero references anywhere else** — ⚠ a false positive of the documented kind: the centre renders `cause`, a sentence, and never the rule id. Nothing is meant to map over this vocabulary |
| **Synthesised value** | `commentId` is minted as `cmt_alert_<rule>` for a notification with no comment behind it. ⚠ Checked the obvious hazard — nothing dereferences it; the panel shows "from the schedule". Inert by design |
| **Filter** (`heldFor`) | quiet hours and the cap **defer, never drop** — held notifications stay in the centre and say why. Confirmed against 4.9's own driven evidence |
| **No production caller** | `pendingDigest` has none outside its test. Not a defect: digest DELIVERY needs a server, exactly like `model/wire.ts`, and 4.9 records it |
| **Threshold defaults** | 9 / 5 / 14 against a spec that says only "N days" — choices, not violations, and the module already records why nothing authors them |

### ⚠ §14's PERMISSIONS — swept 2026-08-13. ALL THREE NAMED REGIONS ARE NOW SWEPT

> ⚠ **THREE MORE REGIONS SWEPT 2026-08-14.** §8's cost and earned value (→ `#74`),
> §4's progress and the data date (→ `#79`), and §3's formatting rules (one parked
> item, no defect). ~~**Still never swept: §6.4's calendar and board.**~~
> ⚠⚠ **SWEPT 2026-08-14, later the same day — every named region now has been.**
> §6.3's board and §6.4's calendar, one real defect (a checkbox board keyed on the
> DISPLAY form: two unreachable lanes and a drop that wrote the string `"✓"` into
> a boolean cell). ROADMAP 3.6's note carries it. **Point the next sweep at a
> region that was never NAMED** — the list of named regions is exhausted, which is
> not the same as the codebase being swept. §6.5's timeline/milestone map, §6.6+,
> §10, §12's dashboards and §16 have never had one.
>
> ⚠⚠ **A NINTH SWEEP, and it is the one that found the above — VALUE versus
> DISPLAY FORM.** Ask of any code that groups, keys, buckets or dedupes by a cell:
> *is it keying on the value, or on what the value looks like?* `formatCell` is
> lossy for exactly one of §6.3's four groupable types, so three of them made the
> wrong thing look right. **A vocabulary where most members round-trip by accident
> is where the one that does not will hide.** ⚠ And its companion question, which
> is what turned a labelling complaint into a data-corruption finding: *if this key
> is ever written BACK, what value does it become?*
>
> ⚠⚠ **Expect roughly ONE genuine finding per four candidates, and confirm every
> one before reporting it.** The four sweeps ran 4, 4, 5 and 12 zero-caller
> candidates and produced 1, 1, 0 and 1 defects. ⚠ The §6.3/§6.4 sweep's twelve
> zero-caller candidates produced **nothing** — the defect came from the value/display
> sweep instead, so budget for the zero-caller scan being the *cheap* half rather
> than the productive one. The false positives, by class —
> these recur, so check for them by name:
>
> | Class | Example |
> |---|---|
> | used INSIDE its own module | `plannedValue`, `signedDays`, `ruleMatches`, `FORMAT_PROPERTIES` |
> | structural type — a param or return | six in §8, `ResolvedFormat`, `PropertyProvenance` |
> | a bad grep | `ACCRUALS` — case-sensitive, the column is `fixedCostAccrual` |
> | consumed by a SIBLING REPO by design | `scheduleStatus.ts` — Manage authors, Build vendors, drift-tested |
> | cell-backed, so it has no code "writer" | `% Physical`, `% Units` — the WRITE sweep sees flags, not cells |
> | superseded but working | `shadowedProperties` — owner's call, not a sweep's |
>
> ⚠ **The per-export sweep excludes the module's own file**, which is what makes
> the first class score 0. That is the single most common false positive: check
> the bare name repo-wide before believing any zero.

⚠⚠ **§14.1's capability table is consulted by nothing.** `can(` appears exactly
once in `model/permissions.ts` — its own definition — and nowhere else outside
its test; `CAPABILITIES` and `MATRIX` exist only to type and feed it. The table
is transcribed, tested and read by no code.

⚠ **Invariant 6 does not explain it away.** Enforcement being the server's means
nothing here should GATE on it — but the server is not given this table either:
Manage's six roles reach the wire **down-mapped to four** through `serverRole`,
which has real callers. So it is local knowledge nothing reads, not a contract
awaiting a server the way `model/wire.ts` is.

✅ **DECIDED AND BUILT — the owner said WIRE IT (#70).** `PermissionsPanel`'s
effective-role block now reads "May read it, export it, comment… / May not edit
structure, manage permissions, invite others…", driven at the rail's real 320px
on all three interesting roles. ⚠ **The DENIED half is the point**: an
administrator checking whether a contractor can delete the programme is looking
for an ABSENCE, and an absence from a list of permissions is not an answer.
⚠ `CAPABILITY_LABELS` is a `Record<Capability, string>` so the compiler refuses
a capability that ships unlabelled. ⚠ It resolves, it does not enforce.

⚠ The precedent that decided it goes both ways — `effectiveRole` sat
with no caller and was WIRED into `PermissionsPanel`; `setWorkingFolder` sat
with no caller and was DELETED. §14.1's own clause is the argument for wiring:
"a permission model that resolves silently is one an administrator cannot
audit." The panel now says which role somebody resolves to and which grant
produced it, and cannot say what that role may then DO.

⚠⚠ **TWO OF MY OWN PROBES LIED IN ONE COMMAND**, both the handoff's documented
caveats arriving at once: a `\bcan\b` grep reported **414 callers** because it
matched the English word "can" in prose, and a `SHAREABLE` grep reported zero
because the regex stopped at the underscore and never saw
`SHAREABLE_FILTER_OPS`. **Count with the call shape (`can(`), and check inside
the defining file separately** — `leastPrivileged`, `RoleSchema` and
`PrincipalSchema` all score 0 outside `permissions.ts` and are alive within it.

| Sweep | Result |
|---|---|
| **Enum**, `CAPABILITIES` | all 11 score 0 in `.tsx`, and the panel does **not** map over them — ⚠ NOT the documented false positive, because nothing consults them at all |
| **Enum**, `ROLES` | all six assignable — `PermissionsPanel.tsx:879` maps over the constant. Clean |
| **Enum**, `SCOPES` | already swept (false positive #1); unchanged |
| **No production caller** | `can` — the finding above. `leastPrivileged`, `RoleSchema`, `PrincipalSchema` all alive inside the module |

### ⚠⚠ THE THREE FINDINGS THAT GENERALISE, worth more than the four fixes

1. **A production bundle is not a dev server, and that difference wore an
   engine's clothes.** The modal defect was filed as *"correct in Chromium,
   wrong in WebKitGTK"* for a whole session. It was `vite` serving each
   stylesheet separately in dev versus CONCATENATING them in a build. ⚠ **Check
   the built artifact** — `npx vite preview --port 1450` serves `dist/` and the
   browser tools can drive it. Nothing in this file had suggested that before.
2. **Registering an ACTION is not wiring a KEY.** There is no generic "the
   registry says X, dispatch X" loop: `Grid`'s `COMMANDS` table handles sixteen
   commands, `CommandPalette` its own chord, `App.tsx` two more. A binding added
   to `keys/defaults.ts` alone does NOTHING — and the menu bar will cheerfully
   display its shortcut, because the label reads the same registry the key does.
   ⚠ I shipped exactly that and the first version of my own test passed on it.
3. **A greyed control is honest for an unbuilt feature and a defect in front of
   a working one, and nothing mechanical tells them apart.** **58 of 131 menu
   items are greyed and 56 are RIGHT to be** *(⚠ figures as at 2026-08-14 and long
since moved — `GREYED` holds 24 today; **read the list, not this sentence**, which
is what the next line already tells you to do)*. The two that were not sat
   invisibly among them. `ui/menuActions.test.ts` pins the inventory so the next
   one arrives as a failure rather than as one more grey item.

### ⚠⚠ THE CSS SESSION — one real defect, one big deletion, and two of my own wrong claims

**The visible defect (#61): a native `<select>` ignores every declaration until
`appearance: none`.** `tokens.css` had styled `button, input, select, textarea`
with the app's tokens all along; WebKitGTK paints the native control and the
rules never reach it. 15 selects across 6 panels were white-on-dark. ⚠ The app's
own `common/Select` is a DIV, so the eleven files using it were always right —
**the correct surfaces and the broken ones look identical in the source**, which
is why review could never have caught it.

⚠⚠ **The caret then vanished, and the cause was a SHORTHAND.** Every panel sets
`background: "var(--bg-app)"` inline on the same control, and `background:`
resets `background-image` to `none` — a colour erasing an arrow. `backgroundColor`
in six panels fixed it. **No amount of `!important` on the colour would have
shown that**, because it was never a specificity problem.

**The deletion (#62): 316 of 375 class names in `tokens.css` were the EDITOR's**
— `bmk-*`, `lyr-*`, `mk-*`, `pages-*`, `props-*`, `sb-*`, `tbx-*`, `text-layer`.
✅ Verified by PIXELS, not by reasoning: Settings, Permissions, the output
preview and Resources screenshotted before and after — identical. `deadCss.test.ts`
keeps it true.

⚠ **Three passes, because the first two deletion rules were wrong**, and each
mistake is waiting for the next person:
1. **Braces inside COMMENTS** broke the file — this stylesheet is mostly prose,
   and the build failed with "Unexpected }". Skip comments and strings, as
   `cssBalance.test.ts` does.
2. **`.menu-title.open` survived on `.open`**, live elsewhere. The PRIMARY class
   decides, not a suffix.
3. **`.live .dead` survived on its ancestor.** Any dead class in a chain means
   the selector matches nothing.
⚠ And the guard itself reported `.org`, from `w3.org` inside the caret's data
URI. **A declaration value is not a selector.**

⚠⚠ **TWO CLAIMS I MADE AND THEN DISPROVED, both worth more than the fixes.**
I found `--bg` and `--bg-hover` undefined (#60) and reported: *"form controls
fall back to browser white"* and *"12 hover rules give no feedback"*. **Both
wrong.** An invalid `background` computes to TRANSPARENT, which on a dark panel
is invisible — the white select was the native control, a separate defect. And
the 12 hover rules gave no feedback because **nothing renders those elements**;
they were dead CSS. ⚠ #60 is still right (an undefined token is a defect waiting
for the first light theme) and it fixed **no visible symptom**. Said plainly in
its own commit rather than dressed up as the fix for what I was chasing.

⚠ **Dead CSS is what made that ambiguous**, which is the best argument for #62:
while 86% of the stylesheet styled nothing, every CSS finding had two possible
explanations.

### ⚠⚠ WHAT THE SECOND SESSION OF 2026-08-13 DID — #64 to #71

Read this before the older list below it, which it partly supersedes.

| PR | What |
|---|---|
| **#64** | The theme's washes were hardcoded white, so **weekends and the selected row were invisible in the light theme**; `#fff` chips; and the Gantt did not repaint on a theme change |
| **#65** | §6.2's `inside` bar label drawn in `--text-dim`, **on top of the bar** — 1.05:1 on dark's accent |
| **#66** | The same defect on the **plot**, where it prints |
| **#67** | The import report **claimed rows were lost when every row had arrived** |
| **#68** | Two of §5.3's seven alert clauses have an unbuilt second half, and nothing said so |
| **#69** | §14.1's capability table consulted by nothing |
| **#70** | …so the effective role now says what that role may **do** |
| **#71** | §8.5's EAC formula remembered **on the sheet**, `.ammg` schema **6** |

⚠⚠ **ALL THREE never-swept regions are now swept** — §17, §5 and §14. The
handoff's line naming them is spent; **point a sweep at a region nobody has
named** (§8's cost, §4's progress, §3's formatting, §6.4's calendar and board),
or take a decision from the table further down.

⚠ **Two of those eight were documentation defects where the CODE was right and
the record was wrong** (#68, #69). That is the same failure mode as a stale gap
clause, arriving in a module header instead of a ROADMAP row — worth expecting
in the regions still unswept.

**⚠ WHAT THE FIRST SESSION SAID TO PICK UP FIRST, and none of it is a defect I know of:**

1. ~~⚠⚠ **DRIVE THE LIGHT THEME**~~ — ✅ **DONE 2026-08-13, and it found three
   defects.** See the section below; the short version is that the light theme's
   *text* was honest everywhere (0 contrast failures across 18 rail panels in
   all three presets) and its **backgrounds** were not. ⚠ **The prediction in
   this item was half right and the wrong half mattered**: it expected undefined
   tokens and contrast, and the real defect class was a **hardcoded colour that
   is invisible on a light background** — which no token guard can see, because
   every token involved was defined and spelled correctly.

2. ~~**⚠ `output.exportPng` does not exist**~~ — ✅ **DECIDED AND BUILT (#56):
   add it, returning base64.** It refuses in a sentence when there is no
   `document`, naming `exportSvg` as the headless alternative, because
   rasterising needs a canvas. ⚠ Driven through the COMMAND PALETTE, which is
   the real dispatch path and a better probe than any global: 299,928 bytes,
   **exactly what the panel's button writes**, so the two surfaces produce one
   artifact rather than two nearly-identical ones.
3. ~~**⚠ A live unhandled rejection on startup**~~ — ✅ **FIXED, #51, and it was
   much worse than a stray log line: §14 NEVER PERSISTED ON THE DESKTOP.**
   `permissionsStore` asked for `"permissions.json"`; Rust appends `.json`
   itself and refuses dots, so role assignments, dynamic views and §13.1's
   mention grants were gone on every launch. Eight other stores had it right.
   `state/configName.test.ts` now checks every name against the Rust rule *and*
   reads `safe_config_name` so the copy cannot drift from the original.
   ⚠⚠ **It uncovered a SECOND defect — ✅ decided and fixed (#54): do not
   persist it, and say so.** `persist` writes only what the reader accepts and
   the row reads "Not saved until you name somebody." until it will.
   ⚠⚠ **The lesson is the predicate, not the fix.** Written first as a
   `safeParse` in the store and a `.trim()` in the panel, which DISAGREE about
   `" "` — the schema's `min(1)` counts a space — so the store would have saved
   a role granted to a space while the row said it had not. **A rule the user is
   told and a rule the code applies must be the same expression**, or the notice
   is a lie in the corner nobody tests. ⚠ And the notice was INLINE at first:
   driving showed it cut off mid-word at the rail's real width, because the four
   controls and the ✕ already fill that row.
4. **Point the sweeps somewhere new.** §12's output region was swept this session
   — the nullable pair (`fitToPages`, `collapseToLevel`) came back clean, both
   fully authorable in `OutputSettings`. ⚠ **A sweep is exhausted against a
   REGION, never in general.** ~~§14's permissions, §17's import/export and §5's
   alerts have never had one pointed at them.~~ ✅ **ALL THREE SWEPT 2026-08-13**
   (#67, #68, #69), so this list is SPENT. The next sweep needs a region nobody
   has named — §8's cost and earned value, §4's progress and the data date,
   §3's formatting rules, §6.4's calendar and board. ⚠ And note what the three
   returned: §17 gave a defect in what a report SAID rather than in any code,
   §5 gave two half-built spec clauses that nothing recorded, and §14 gave a
   vocabulary consulted by nothing. **Two of the three were documentation
   defects with correct code underneath**, which is not what a sweep is usually
   expected to find.

**What is left needs a DECISION from the owner, not code:**

| | |
|---|---|
| **⚠ NEW — Save on the WEB surface** | It works there: `platform/file.ts` hands the browser a `.ammg.json` download and treats that filename as the document's identity. A dead `!hasTauri()` branch that *looked* like it disabled the menu item was removed (#43) — it returned `true` and never disabled anything. **Keep it offered, or grey it?** Greying removes a built feature rather than hiding a missing one. |
| **⚠ NEW — D2, `output/` sharing a pipeline** | **Recommendation recorded 2026-08-13: STANDS ALONE.** `plan.md` §10's D2 row carries the reasoning. Ratify or overturn. |
| ~~**§8.5's EAC formula persistence**~~ | ✅ **DECIDED AND BUILT 2026-08-13 (#71): the SHEET.** `sheet.cost.eacFormula`, `.ammg` schema **6**. See the row further down for the reasoning and the one thing it left untested. |
| **⚠⚠ Multi-sheet — now `plan.md` §10.5, D20** | **The entry it wanted exists as of 2026-08-12, PARKED with a recommendation.** Read D20 before touching anything here. ⚠⚠ **The four features do NOT share a blocker** — §7.5's heatmap and §7.7's My Work need CROSS-project (§1.2, *Beyond*, so nothing unblocks them); only §8.6's change sheet and §12.1 need a second sheet in the SAME project. ⚠⚠ **A16 is already written about PROJECTS**, and the room id is minted `project:<id>` then stored on `sheet.roomId` — so this is code that never caught up with the architecture, not an open architecture question. ⚠ The design content is that §1.1 gives Project the **calendar, data date, baselines and permissions**, and all four are `Sheet` fields today. Recommendation is (a) + D16's staging: **both file and server, server authoritative, built LOCAL FIRST.** Still **not** an implementation. |
| **§11's automation builder** | ROADMAP 6.5 is ⬜ **deliberately**. §5.3's alerts are ready-made RULES, not a triggers/conditions/actions builder. Do not read the working alerts as an automation engine. |
| **§12's XLSX** | §5.5 and §3.10 both want it; it needs a library the project does not carry. Add the dependency or strike the clause. |
| **§13.4's retention window** | The log keeps a fixed COUNT and says how many it dropped. A time-based window is §19 ADMIN scope, which §18.1's ladder does not reach. |
| **Five `unapplied` settings** | `theme.scale` and four under Agent ▸ AI, rendered in red. Delete or implement. |
| ~~**§15.2's preview/apply split**~~ | **DECIDED by the owner and BUILT 2026-08-12.** Levelling may be PREVIEWED on web; only applying is desktop. ⚠ `spec.md` §15.2 was amended, because what a surface may do is behaviour — the clause now names "**applying** a levelling proposal", matching the grammar the list already used for "scenario **merge**" and for plot *setup* vs preview/export. ⚠⚠ **The refusal stayed on the APPLY path in the handler, not in the panel** — the panel only declines to draw a button; an agent dispatching `schedule.level` with `accept` on web still refuses. `app.info` gained `levellingPreview: true` beside `levelling: hasTauri()`, mirroring `plotSetup`/`outputPreview`. |
| **⚠ NEW — §6.2's zoom in a saved view** | `pxPerDay` is `useState` in `ScheduleView` and has **no `ViewSchema` field**, unlike `splitRatio` which had one all along. Adding one decides whether a view pins its own zoom or defers to the `timescale` tiers it already saves — and §6.2 says the tier pair is picked from pixel density, so the two would have to agree. ⚠ **Left local deliberately on 2026-08-12; do not add the field to make something typecheck.** Same trap as `LADDER`'s missing `user` rung. |
| ~~**§8.5's EAC formula — the ONE decision it left**~~ | ✅ **ANSWERED AND BUILT 2026-08-13 (#71): on the SHEET.** `sheet.cost.eacFormula` in a new `CostSettingsSchema`, `.ammg` schema **6**. ⚠ The reasoning lives in `model/costSettings.ts` beside the field: an EAC formula is an ASSUMPTION about the programme, not a way of looking at it (everything else `ViewSchema` remembers is presentation); §8.5's own fear is "a number three people will compute three ways" and per-view storage would institutionalise that INSIDE one file; and §8.5 wants the formula "named on every report", which is produced from sheet + template and never from a screen view. ⚠ **The bump is the case versions 2 and 3 record, not 4 and 5**: `SheetSchema` is `.strict()`, so an older build REFUSES the whole file rather than ignoring the key — and it is a bump *even though the field has a default*, because a default only covers old-file-into-new-build. ⚠ Driven: the picker writes to the sheet, `dirty` flips, **undo restores it and redo reapplies it** (it goes through `commit`). ⚠⚠ **STILL UNTESTED: the DESKTOP round trip at schema 6.** The `.ammg` write path on desktop goes through RUST, and no `cargo` test ran this session because no diff touched `src-tauri`. The TypeScript round trip is proven both directions; the Rust one is not. **That is the first thing to drive on `:96`.** |

⚠⚠ **§7.5's heatmap and §7.7's My Work are BLOCKED, not merely unbuilt.** §7.5 is
"cross-project by default" and My Work is "a per-person **cross-project** view",
while `sheetStore` holds one `Sheet` and cross-project logic (§1.2) is in
*Beyond*. Building either over one sheet ships something calling itself
cross-project that is not.

### ⚠⚠ Seven defects found by driving — six in work shipped HOURS earlier

This is the session's own lesson and it is about method, not about any feature.
Every one passed a green suite first:

- ⚠⚠ **2026-08-12, the seventh, and the only one that was YEARS old rather than
  hours: §6.2's divider reached one extreme and not the other.** The grid pane
  carried a width and no `flex` property, so it defaulted to `flex-shrink: 1` and
  the Gantt's intrinsic content width shrank it — asking for 1.0 rendered
  **0.726**, asking for 0.8 rendered 0.68. ROADMAP 3.12 sat ✅ claiming "either
  extreme" through two audits.
  ⚠ **Why it hid is the transferable part: THE WORKING DIRECTION IS THE ONE
  ANYBODY WOULD TEST.** 0 renders correctly because a zero-width pane cannot be
  shrunk any further, and 0 is the extreme `ScheduleView`'s header names — "how
  you get a standalone Gantt". The broken half had no prose pointing at it.
  **When a control has two symmetric ends, the documented one is the one already
  checked; go and try the other.**

- The triangle's round trip **lengthened the programme** — 5d → 3d → 6d, project
  finish 2026-02-03 → **2026-02-05**, purely from assigning and unassigning. The
  unit test used 10d at 1→2 units, which divides exactly and passed against it.
  **Odd numbers are the fixture that finds rounding bugs.**
- The triangle shipped with **one edge of three** — §7.4's table has three rows.
- `Date.parse("2026-02-31")` is **not `NaN`, it is 3 March.**
- The audit CSV promised "the window it covers" and never stated the filter.
- The kind picker did not scope the export it sat above.
- The author picker offered SESSIONS where the filter matched PEOPLE.

⚠ And one process failure worth copying the fix for: **a typecheck error sat
unnoticed for two runs because the check was `npm test | grep '# pass'`.**
`npm test` runs `tsc` FIRST, so a red typecheck prints no `# pass` line at all
and the grep shows nothing rather than something wrong. **Look at the tail of
the output, not a grep of it.**

### ⚠⚠ WHAT 2026-08-14 DID — #73 to #77, ALL MERGED

⚠ This heading first read "and NONE of them were merged", which was true when it
was written and false an hour later. See the struck section near the top for why
that is worth more than either version of the sentence — and for the stacking
and rebase technique, which is the reusable part.

**The session was handed one task — prove §8.5's EAC formula survives the
DESKTOP round trip — and the first `cargo test` found the answer was "no, but
not for the reason anyone expected".**

#### `#73` — the Rust half of `.ammg` never moved to schema 6

⚠⚠ **The EAC formula was never the casualty. The VERSION STAMP was.** `cost` is
sheet metadata, so it rides in `sheetMeta` verbatim (A15) and needed no Rust
change — the schema-3 case, not the schema-4/5 one. The formula round-tripped
correctly the whole time.

What broke: `ammg_write` **rewrites** `schema_version` from `AMMG_SCHEMA` on
every save and `ammg_read` hands that table's value back — so with the constant
stuck at 5, **every desktop save stamped a schema-6 programme as 5**.
`SheetSchema` and `CostSettingsSchema` are both `.strict()`, so a build predating
`cost` would sail past the version gate and die on an unrecognised key, which is
**the precise failure the bump existed to prevent**. A version whose only job is
to be refusable is worthless when it understates itself.

⚠⚠ **The lesson is about WHEN to run `cargo test`, not about schemas.** The
schema-6 commit touched six frontend files and nothing under `src-tauri`, so the
guard that exists for exactly this — `the_rust_and_typescript_schema_versions_agree`
— never ran. **A diff that touches no Rust is precisely when the Rust gate must
be run**, because that is the only shape of change this guard can catch. "No Rust
change needed" is what made it drift.

⚠ **The number was hardcoded in THREE test assertions besides the constant**, and
two only surfaced after fixing the first. All three make the same claim — "a save
restates the CURRENT version" — which a literal quietly turns into "a save writes
5". One sibling test already carried that reasoning in a comment; it had never
been applied to the others.

#### `#74` — §4.8's cost weighting reached the rollup

`costWeightedPercent` was written 2026-08-12, correct and tested, and **called by
nothing**. ROADMAP 1.9 said ✅ "cost weighting landed" for two days.

⚠⚠ **Cost runs DOWNSTREAM of the schedule** — `rowCosts` takes a `ScheduleResult`
and reads each task's start and finish — so weighting the schedule's own rollup
by computed cost is circular. §4.8 says *budget* cost, and a budget is the
**baselined** figure: stored on the sheet, available before a pass runs, the same
snapshot §8.5's BAC uses via `primaryBaselineId`. That is what makes it possible
at all, and it is the semantically right number rather than a workaround.

⚠⚠ **Partial costing falls back to duration, and this reversed a first attempt.**
Weighting the costed SUBSET would let a summary read **100% complete** with one
priced finished child and one unpriced untouched one. `costWeightedPercent` may
weight a subset because it RETURNS `excluded`; a percentage in a cell has no such
channel.

#### `#75` — §8.1's costing toggle, and `#76` — §2.2's column validation

Both found by the **write sweep** (see its section above). Both were features
that were fully built and could not be switched on.

#### ⚠ THREE OF THIS SESSION'S OWN PROBES WERE WRONG BEFORE THE CODE WAS

The file's standing advice held up again. Every one of these looked like a defect:

- **A case-sensitive grep declared `ACCRUALS` dead.** The column is
  `fixedCostAccrual`, so lowercase `accrual` misses it. It is a live dropdown
  system column — the exact false positive this file already documents, arrived at
  by a new route.
- **`derived` looked permanently stale** after a fixture was installed with
  `__sqStore.setState({sheet})`. That bypasses the action layer that recomputes
  it. On a clean load a real `setCell` recomputes fine (projectFinish 2026-02-03
  → 2026-03-24). ⚠ **`setState` is not an entry point** — it produces things that
  read exactly like a broken app, the same way the `assign()` console bypass does.
- **Two of six new tests were wrong, not the action.** A refusal comes back as
  `{ok: true, result: {error}}`; `dispatch` reserves `ok: false` for an unknown
  action, bad params or a throw. `settingsActions.test.ts` already had the helper.

⚠ And one mutation **proved the compiler rather than the test** — deleting a
bridge line tripped TS6133 unused-variable. It was redone with one that
typechecks. **A guard is only proven red when the mutation COMPILES**, and this
file's warning caught it in the act.

---

Start by confirming the workspace layout, then run the gates and
`gh pr list --state open`, then tell me what you are picking and why before you
build it.
