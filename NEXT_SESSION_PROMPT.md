# Next-session prompt

Copy everything below the line into a fresh session opened in
`/var/home/lrose/Dev/Amalgative Sequence`.

⚠⚠ **THIS FILE HAS NO LIVE/RECORD BOUNDARY — every sentence in it claims to be
true NOW, and that is why it rots hardest.** `NEXT_SESSION.md` has a boundary;
this does not. It has carried a **false blocker** (*"the artefacts are stale,
rebuild first"*), a path that did not exist, sibling repos under dead names, and
a Rust test count off by six. **A prompt is the one document nobody re-verifies
before trusting, because it is read first.**

⚠⚠ **REWRITTEN AGAIN AT THE CLOSE OF 2026-09-01's THIRD SESSION.** The queue it
carried — *"two rulings waiting to be built"* — **is done**: six §18.2.1 sections
shipped, the Output and Advanced groups created, Settings 24 → 35. **The queue is
a SWEEP again**, and it is the code that has never been mutated.
⚠⚠ **And the second session's note, kept because it is the pattern:** the queue
before that — *"sweep `quality.ts` and `levelling.ts`"* — was also done, 41
survivors across two sweeps. **This section has now been right and then finished
three times running; the thing to distrust is not the queue but the FIGURES
beside it.**
⚠⚠ **And the previous rewrite's own note, kept because it is the pattern:**
The body of work it pointed at — **29 located, unclaimed mutation survivors** —
was wrong in both halves. The figure had never been measured (the truth was 41),
and the list it said was *"in `HANDOFF.md` with file and line"* was five rows
there and the rest in a dead session's `/tmp` scratchpad. **Both are fixed:
`MUTATION_SURVIVORS.md` is the list, `tools/mutation-sweep.mjs --verify` is how
you re-measure it. **It stood at 1 open of 111 then and at 1 open of 152 now.**

---

You are working on **Amalgative Sequence**, at `/var/home/lrose/Dev/Amalgative Sequence`.

⚠⚠ **THE SUITE IS FIVE PRODUCTS: Draft, Redline, Sequence, Record, Build.**
This product was `Amalgative Manage` until **2026-08-26** — anything dated before
that calls it Manage, and that was its name then. `Amalgative Editor` is now
`Amalgative Redline`. ⚠⚠ **`Manage` IS NOT A FUTURE PRODUCT.** The product that
took the freed name is **`Amalgative Record`**, created 2026-08-28. ⚠ The folder
was renamed too, late on 2026-08-26 — **because it was spelled `Amalgative
Sequance`, one character off, sending all 31 `sequence.*` registry claims to
`unverifiable` while `verify.mjs` exited 0.**

Read **`NEXT_SESSION.md`** first — ONE boundary, everything above
`# ▶ EVERYTHING BELOW THIS LINE IS A DATED RECORD` claims to be true now — then
**`HANDOFF.md`**'s single `▶` entry.

⚠ **`NEXT_SESSION_LOCAL.md` also exists** — 2,173 lines, the LOCAL-dev variant,
carrying the GUI viewport rig, the container notes and nine sweep scripts with
their false-positive classes named. **Read it before planning a sweep.**

## Verify before trusting any of this

```bash
npm test && npm run build && npm run audit
git ls-remote origin main        # the ONLY answer to "is it pushed"
```

⚠⚠ **NEVER PIPE `npm test` THROUGH `tail`** — the exit code becomes `tail`'s, and
that misread a RED suite as green on the first command of 2026-08-28's last
session. Use `${PIPESTATUS[0]}` or no pipe.
⚠⚠ **`npm run build` AND `npx tsc` BOTH PASS ON A BROKEN TREE. `npm test` is the
gate.** ⚠ Three of the four release gates need `distrobox enter sequence-build`;
only `release:doc` runs on the host.

**Measured at the CLOSE of 2026-09-04, on the host, every line re-run:** suite
**3496 / 0 / 0**, `# skipped 0`, `npm test` exit 0 read with `&&` and never through
a pipe; `build`, `audit` and `doc-audit` exit 0; `register` **196 actions / 47
chords / 16 panels / 39 settings**, checkoff **12 open, 7 shipped**. Mutation
record **892 rows — 207 open · 55 equivalent · 11 unmounted · 1 unreachable · 542
closed · 15 gone · 61 refused**, `verified` **2026-09-04**, read from the JSON
header with its sum checked against the row count.
⛔ **DO NOT COPY THOSE — RUN THEM.** The suite moved 3364 → 3466 → 3473 across the
day. ✅ **PUSHED** — `a16a60a..ca7d3b1`, then `ca7d3b1..e04f084` after sweep
twenty-six landed. ⚠⚠ **The session crossed midnight into 2026-09-05**; every
figure above was measured on **2026-09-04**. ⚠ `git ls-remote origin main` is the
only answer to "is it pushed", and this sentence is already ageing: **run it.**

**The 2026-09-03 → 2026-09-04 arc's close, kept for its own figure:** suite
**3364 / 0 / 0**. ⚠ Its record counts are deliberately NOT repeated here — this
file has no boundary, so a superseded count in it reads as a live claim, and
`doc-audit` flagged exactly that when it was written out. **Superseded counts
belong in `MUTATION_SURVIVORS.md`, which is dated.**

**Measured at the CLOSE of 2026-09-01's THIRD session, on the host, every line
re-run:** suite **3012 / 0 / 0**, `npm test` exit 0 read with `&&` and never
through a pipe; `build` and `audit` exit 0; `surface` **196 actions**;
`register` **196 actions / 47 chords / 16 panels / 35 settings**. ⚠ Re-running
`surface` and `register` left the tree CLEAN, which is the check that they are
genuinely in sync rather than merely passing.
Also measured fresh at that close, from the tree rather than counted by hand:
checkoff **16 open, 3 shipped**; Settings **8 groups, 19 sections, 35 settings,
5 planned**.
⛔⛔ **THE MUTATION RECORD'S COUNTS ARE NO LONGER REPEATED HERE.** This paragraph
carried `3 open · 37 equivalent · … · 290 rows` long after the record passed 400
rows, in a file that has NO boundary and therefore claims everything as current.
**Read the JSON header — it is counted from the rows and cannot drift.**
⛔⛔ **DO NOT COPY ANY FIGURE HERE — RUN IT. The suite moved 3012 → 3056 on
2026-09-02**, 2871 → 3012 in the session before it, and 2802 → 2871 before that;
it stood at **3187** on 2026-09-03.
⚠ **The record line above said `281 rows` for a whole session after sweep
fifteen had made it 290** — the stale-tally failure, in the document read FIRST.
**Take it from `MUTATION_SURVIVORS.json`'s header, which is counted from the
rows.**
⚠⚠ **The record's header used to disagree with its own rows by five** — see
`MUTATION_SURVIVORS.md`. It is now recomputed by `--recount` and `writeRecord`
throws if the two ever differ again. **Quote the header, not a sentence.**
⚠ **`checkoff` went UP, not down**, and that is the register working: three
sections shipped and three subjects §18.2.1 names that they do NOT hold were
recorded as tracked items rather than left implied by an absence.
⚠ **The CONTAINER gates were not re-run and did not need to be**:
`git log --since="2026-09-01" -- src-tauri package.json package-lock.json` is
**EMPTY**. ⛔ Re-run them before publishing anyway.
⚠ **A patch release stays ruled out**: `git log v0.5.0-beta.2..HEAD -- surface.json`
is **11 commits**, and `release.mjs` refuses a patch whose surface changed.
**Run it rather than trusting the 11** — it was 4, then 8, then this, all within
two days. The command cannot go stale; the number always does.

**The first 2026-09-01 session's close, kept for its own figures:** suite
**2802 / 0 / 0**; `build`, `audit` and `release:doc` (**13 roster entries**) exit
0; `surface` 196; `register` 196/47/16/20, checkoff **13 open, 3 shipped**;
`version-sync` and `shared-ui` in sync inside `npm test`.
⚠ **The CONTAINER gates were NOT re-run on 2026-09-01 and did not need to be:**
`git log --since="2026-09-01" -- src-tauri package.json package-lock.json` is
**EMPTY**. ⛔ Re-run them before publishing anyway.

**The 2026-08-31 close, kept for its own figures:** suite
**2755 / 0 / 0**; `build` and `audit` exit 0; `surface` **196 actions**;
`register` **196 actions / 47 chords / 16 panels / 20 settings**, checkoff
**13 open, 3 shipped**; `version-sync` and `shared-ui` (**9 forked files**) in
sync inside `npm test`; `release:doc` **in sync at 13 roster entries**.
⚠ Settings, measured from the tree rather than counted by hand: **6 groups, 12
sections, 20 settings (16 `user`, 4 `workspace`), 0 inert, 12 planned**.
✅✅ **THE CONTAINER GATES WERE RE-RUN ON 2026-08-31 AND CARRY TODAY'S DATE.**
Via `distrobox enter sequence-build`: `cargo test` **34 passed / 0 failed / 1
ignored**, `notices:check` **in sync at 465**, `publish:dry` **exit 0 on all
three artefacts** — **ruling A is still actionable.**
⚠⚠ **The first run of these piped each command through `tail`, so the reported
exit code was TAIL'S and the cargo count was thrown away** — the trap
`NEXT_SESSION_LOCAL.md` records in those words, walked into and then undone.
**Re-run with redirection and real `$?` values.**
⚠⚠ **STILL IN SCOPE AT THE CLOSE**: `git log --since="2026-08-31" -- src-tauri package.json package-lock.json` is **EMPTY**, so nothing that evening's work
touched can have moved them. ⚠ Re-run them anyway if you are about to publish.
⚠ `cargo test` and `notices:check` were **out of scope for today's diff** by
measurement — `git diff 12f5fac..HEAD -- src-tauri` and the same for
`package*.json` are both EMPTY — so these confirm rather than discover.
⛔⛔ **The cross-repo registry check EXITS 1 and WE turned it red** — a staleness
probe said `src/io/export/mspXml.ts` did not exist and now it does. **Patch
written, proven, NOT applied** (that repo has a live session on a branch):
`reconciliation/support-scheduleInterchange-partial.md`.
⛔⛔ **`git ls-remote origin main` IS THE ONLY ANSWER TO "IS IT PUSHED".** No sha
and no count is written here on purpose: work was pushed twice on 2026-08-30 and
more was committed after the second push. ⚠⚠ **This line once read "FOUR commits
ahead" and was wrong when it was written** — the commit carrying it made five.
**A count of unpushed commits is a tally beside a list**; write the command.

⚠⚠ **THE LAST FOUR CAME FROM MUTATION, NOT FROM FEATURES.** Four guards were
true in both states and each was proven so by breaking the code it protects and
watching the FULL suite stay green — link types collapsed onto `PR_FS`, the WBS
flattened, fan-in truncated to one predecessor, and the chrome zoom leaked onto
`.app`. **`HANDOFF.md` `PART TWELVE`. If you are adding a guard here, mutate
first; three of these four were the FIXTURE and not the assertion.**
⚠⚠ **DO NOT COPY THOSE NUMBERS — RUN THEM.** The suite moved **2610 → 2622 in
one day, 2624 → 2639 across the next, 2639 → 2643 → 2655 → 2663 across the
two sessions after that, and 2663 → 2667 → 2676 → 2687 → 2690 → 2694 on 08-31**, and 2540 → 2610 before any
of it. ⚠⚠ **And the registry moved 95 → 96
DURING a session with nothing of ours touching it** — a sibling added an entry
while we worked. **A cross-repo gate changes under you.**

⚠⚠ **THE SUITE WAS RED TWICE ON 2026-08-29 FOR REASONS THAT WERE NOT OURS:** once
on a licence-hub drift with a clean tree, and once **on another session's
UNCOMMITTED edit**, because `publishDrift` was reading a sibling's WORKING TREE.
It reads `git show HEAD:` now.

## ▶▶ THE COMMAND REGISTER — read it before asking what the product can do

**`COMMAND_REGISTER.html`**, generated by `tools/command-register.mjs` from the
live registries: every action, chord, panel and setting, plus what is still open.
`npm run register` rewrites it and `--check` runs inside `npm test`, so **it
cannot go stale**. ⚠ Do not hand-edit the HTML — edit the generator.

⚠⚠ **Open gaps check themselves off.** Each carries a predicate against the live
product; ship it and the suite goes red naming the capability, and regenerating
stamps the version. ⛔ A regression fails and is never quietly un-stamped.
⚠⚠ **Predicates test action NAMES, never descriptions** — the first one matched
`/pert/` inside *"pro-PERT-y"* and checked itself off in ten minutes.

## ▶▶ WHAT IS IN FRONT OF YOU

⚠⚠ **REWRITTEN AT THE CLOSE OF 2026-09-01's THIRD SESSION. THE SETTINGS QUEUE IS
EMPTY.** Luke's three rulings on §18.2.1's planned sections are all built —
`Grid ▸ Dates and units`, then `Scheduling ▸ Defaults` and `▸ Progress` at
workspace scope, then all four REFUSALS with the Output and Advanced groups
created. **Settings 20 → 35, planned sections 12 → 5.**

▶▶ **TWENTY-FIVE SWEEPS ARE DONE. `conductor/actions.ts` AND `src/store/` ARE BOTH
FULLY MEASURED AND FULLY CLASSIFIED.** ⚠ That sentence used to name `conductor/`,
`sync/` and the rest of `model/` as the queue, and then `src/store/`; all of them
have since been swept.

✅✅ **THE FULL `--verify --stamp` IS DONE — all 623 rows, `verified` 2026-09-04.**
Two rows changed status, both `refused` → `closed` and both improvements; zero
regressions, zero dead `equivalent`s, zero newly gone, zero flaky re-runs. ~2
hours. ⛔ **But it left both reclassified rows describing themselves wrongly** —
one `closed` under a "REFUSED — NOT a survivor" note, one `closed` with no note at
all. Both fixed by hand, ✅ **and `--verify` itself is fixed** — `restampChanged()`
banners a status that moves, first, with the superseded argument preserved below
it; controlled differentially in `merge-key-control.mjs` and proven end to end.
⛔ Run `node tools/merge-key-control.mjs` before any stamped pass.

▶▶ **THE QUEUE IS THEREFORE THE NEXT UNSWEPT DIRECTORY — `src/output/` is the
largest, 585 mutants against 20 record rows — or one of the six buildable checkoff
rows.** ⚠ Three rows shipped on 2026-09-04 and the register checked each off itself:
§2.3's **Free float** column, and §18.2.1's **row banding** and **indentation
guides**, which complete that clause's Grid row. §18.2.1's General ▸ General **what opens on launch** shipped too. Checkoff is
**12 open, 7 shipped**.
✅ **AUTOSAVE IS BUILT TOO** — `files.autosaveMinutes`, off by default. ⛔⛔ Its
row's predicate had closed on the FIRST of three clauses and is now fixed to
require both; **a predicate that closes on the first of several clauses stops
watching too early.** ⚠⚠ "Startup behaviour", the fourth clause, is unbuilt,
untracked and UNDEFINED — it needs a ruling before it needs a predicate.
⛔⛔ **Driving the app: check WHOSE dev server you are on.** `curl` on a port
proves something answers, not that it is yours — 1420 is **Redline's** and a
readiness check passed against it. Use **1450** (`npm run dev:web`) and confirm
the tab title. ⚠ `run-sequence`'s Playwright driver does not run here and must not
be installed; the harness Browser pane works, though it does not composite, so
there are no screenshots — DOM inspection only.
⚠⚠ **"No record rows" is NOT the same as "never swept."** The sweep writes only
SURVIVORS and REFUSALS; a killed mutant leaves nothing behind, so a directory swept
clean looks identical to one never touched. **Check the sweep log in `HANDOFF.md`
before claiming a directory is virgin — `src/store/` really was virgin, and it was
checked that way rather than assumed.**
⚠ Still carrying no rows: `panels/`, `licensing/`, `platform/`, `ipc/`, `theme/`,
`updater/`, and `generated/` (which is generated — do not sweep it).

⛔ **Before aiming at any of them, ask what in the suite would fail on ANY edit to
those files** — a byte-compare, an artefact `--check`, a snapshot. That is what
turned three files' 100% into 74%.

⛔⛔ **DO NOT AIM THE NEXT SWEEP WITH A TEST-TO-SOURCE RATIO.** `state/` had the
highest of any unswept directory — **0.93** — and returned **39%, the
second-worst rate recorded**; the prediction that its survivors would sit in the
three modules no test imports was **refuted, 37 of 46 in modules a test DOES
import.** A ratio measures how much test code exists, never what it asserts.
▶▶ **What DID aim sweep thirteen was counting which SYMBOLS no test reaches**,
and that found §3.1's consent prompt before a mutant ran. **Count imports, not
lines.**

▶▶ **THE SHAPE TO LOOK FOR FIRST IN `conductor/`**: sweep fourteen's stores tested
the pure parsing helpers and the interesting event paths, and almost never **that
a write touched the row it was given** — `update` patching every OTHER row,
`remove` deleting everything EXCEPT its target, `find` returning the wrong one.
Half the survivors were that one omission.

⛔⛔ **SWEEP THIRTEEN FOUND THAT §3.1's CONSENT PROMPT HAD NO TEST**, and both its
mutants removed the guard: inverting `guard === "none"` makes `askConsent` return
`undefined` for every GUARDED action — *"nothing to ask, dispatch as-is"* — so a
guarded action dispatches with **no prompt and no consent**. ⚠ **It was predicted
by counting imports before the sweep ran.** `ui/consent.ts` was React-free, had
three callers, and no test file imported it. **Count first; the count is free and
it aims the sweep.**

⚠⚠ **SPLIT A DIRECTORY BEFORE SWEEPING IT.** `ui/` is 17,911 lines and only 1,670
are measurable here — **35 of its 38 React files are imported by no test**, so a
mutant in them is never parsed. **An unloaded module is not untested logic.** One
sweep across the whole of it returns a single high number hiding both:
React-free came out 11%, the React control 92%.

⚠⚠ **AND THE TOOL'S FALSE-POSITIVE CLASS WAS WIDER THAN IT DOCUMENTED** — not
just `type` declarations. `===` → `!==` inside a ternary whose branches have
different types is not type-preserving either. ✅ Every survivor is now run
through `tsc` before being reported, so the class detects itself.

⛔⛔ **READ THIS BEFORE THE NEXT SWEEP, BECAUSE IT IS WHAT THE LAST ONE COST.**
The unreachable survivor was `model/duration.isMilestone` — called by nothing, so
inverting it left the suite green. **Wiring it up surfaced a latent defect within
the hour**, exactly as this record predicts: the first draft read
`isMilestone(days ?? 0)` in both interchange exporters, `days` is `null` when the
duration cell cannot be READ, and `null ?? 0` is `0` — **an unreadable duration
would have exported as a milestone diamond on a row with work in it.** ⚠ The
suite was green on the broken version; **it was caught by reading the diff.**
⚠⚠ **And the rule had SIX copies while the function named after it had none.**
Its own docblock said it was *"a second copy that only LOOKS authoritative"* and
sent the reader to `schedule.ts` as *"the rule to change"* — there were five
others. **A docblock that tells you a duplicate is harmless is worth checking.**

### ⚠⚠ WHAT THE SETTINGS WORK LEFT BEHIND — read this before building any row

⛔⛔ **THE FINDING OF THE SESSION WAS A SETTING THAT PERSISTED CORRECTLY AND DID
NOTHING.** `layout.detailPane` had a working control, reached
`~/.config/com.amalgative.sequence/settings.json`, survived a relaunch — **and
the Detail pane came back below every time.** `App.onReady` builds the dock when
dockview mounts; `settingsStore.hydrate()` is an async IPC read that lands
**after** it, so the startup layout was always decided against
`DEFAULT_SETTINGS`.
⚠⚠ **THE SUITE WAS GREEN AND COULD NOT HAVE BEEN OTHERWISE: every test here sets
the store and reads it back, so none of them has an ORDER.** *A green suite says
nothing about a menu* — met one layer in. It says nothing about **WHEN**.
✅ **The rule, which is the transferable part:** a consumer that RE-READS a
setting on every use needs nothing; one that reads it **ONCE and builds
something** must wait on `settingsStore.hydrated`. The dock's opening layout was
the only one of the second kind. **Found by driving on `:96`, not by the suite.**

⚠⚠ **EVERY ONE OF THE SIX SECTIONS WAS BLOCKED BY A SENTENCE THAT WAS TRUE ABOUT
SOMETHING ELSE.** *"Layout is saved as a workspace profile"* — true, and §18.2.1
asks for the default the shell STARTS from. *"The status bar always shows the
same things"* — a description of the gap, not a reason for it. *"Page size and
resolution belong to a template"* — page size does; the raster scale was the
literal `2` in `OutputPreview.tsx`. *"Nothing reads a date format"* — true, and
the work was building the readers. **A refusal built out of a true sentence about
the NEIGHBOURING feature is indistinguishable from one that answers the clause.**

⛔ **Three subjects §18.2.1 names are TRACKED rather than built**, each with a
`closes()` predicate in `tools/command-register.mjs`:
`progress-data-date-cadence` (§4.7 says the data date is set *explicitly*, and
nothing in the schedule has a cadence), `interface-layout-panel-visibility`
(`workspace.railPanel` already authors it — a settings row would be a SECOND
DOOR) and `output-default-page-size` (every new template is a duplicate, so a
default has no creation path to seed).

⛔ **AND ONE IS UNBUILDABLE, NOT PENDING.** §18.2.1's `Output ▸ Export` cites
*"what a quick export produces (§12.11)"*. **§12.11 is *Fidelity, binding and
export* and defines no quick export; none exists.** Raised in `spec.md` beneath
the table. **Either §12.11 grows the clause or the cell loses the phrase, and
which is Luke's.**

⛔⛔ **THE `Advanced` GROUP IS EMPTY AND CONTRADICTS §18.2.1, KNOWINGLY.** The
clause says *"it does not license an empty tab"*; neither of its sections is
buildable. **Luke ruled it with that conflict put to him.** The clause is NOT
amended — the disagreement is temporary, and amending it would license the defect
generally to settle one case. `model/settingsTree.ts`'s Advanced block is the
only place in that file where the spec and the code knowingly differ.

### ⛔ LUKE'S TO RULE — a session cannot start any of these

| # | what is left |
|---|---|
| **1** | **Publish `0.5.0-beta.2`.** A session CANNOT run it: no `AMED_S3_*`, no `.env`. ⛔⛔ **DO NOT REBUILD FIRST — a rebuild DELETES the tagged artefacts before writing anything**, and the build that does it need not succeed. They are copied to `~/Dev/sequence-artefacts-0.5.0-beta.2/` with verified sums |
| **2** | **XER IMPORT.** Export ships; **nothing it writes has been opened in P6**. Two forwardable asks sit at the foot of `reconciliation/xer-scoping.md` and **NEITHER HAS BEEN SENT** |
| **3** | Whether **Draft 51** may take our `register --check` gate |
| **4** | **`Licence` vs `License`** on one screen — our subtab against the VENDORED panel. Not fixable here |
| **5** | Who applies the **registry patch** to `amalgative-support` (`reconciliation/support-scheduleInterchange-partial.md`; `git apply --check` still passes). ⚠ **The recorded blocker — *"a live session on a branch"* with uncommitted work — was re-measured 2026-09-01 and is NOT VISIBLE:** that repo is on `claude/amalgative-docs-website-amxuvu` with an EMPTY `git status`. **A clean tree is not proof no session is active**, and nothing was written to it |
| **6** | **§18.2.1's `Output ▸ Export` cites *"what a quick export produces (§12.11)"* and §12.11 defines no quick export.** None exists in the product. NEW on 2026-09-01, found while building that very row — **raised, not invented.** Either §12.11 grows the clause or the cell loses the phrase. Recorded in `spec.md` beneath the table |
| **7** | **Whether this suite MOUNTS REACT.** NEW on 2026-09-01. Nothing renders a component today, so **16,241 lines of `ui/` and the whole of `render/` are unmeasurable by any instrument** — the record's 11 `unmounted` rows are that ONE decision, not eleven. ⚠ Not a session's to start: it is a dependency, a CI-time and a house-style choice at once |

### ▶▶ HOW TO AIM A SWEEP — the method, paid for across sweeps thirteen and fourteen

⚠⚠ **COUNT BEFORE YOU MUTATE. Counting is free and it aims the instrument;
mutating is expensive and it proves the aim.** Two instruments were tried on
consecutive sweeps and **only one of them worked**:

| ⛔ does NOT work | ✅ works |
|---|---|
| **A test-to-source ratio.** `state/` had the highest of any unswept directory — 0.93 — and returned **39%**, the second-worst rate recorded. A ratio measures how much test code EXISTS, never what it asserts | **Counting which SYMBOLS no test reaches.** It named `ui/consent.ts` — §3.1's consent prompt, three callers, no test importing it — **before a single mutant ran**, and the sweep then confirmed both its mutants survived. It named `sync/protocol.ts` the same way on 2026-09-02 |

⛔⛔ **AND THE THIRD INSTRUMENT IS COUNTING WHAT THE SWEEP CANNOT MUTATE AT ALL.**
Sweep fifteen: **`sync/protocol.ts` generated ZERO mutants** — it is not a low
number on the coverage line, it is **absent from the line entirely**. The
operators are comparisons, arithmetic and `&&`, and 231 lines of Zod declarations
contain none of them. Two neighbours were the same (`permissionsApi.ts`,
`commentBridge.ts`); both had test files and `protocol.ts` had none.
▶▶ **THE SWEEP MEASURES BRANCHING CODE. A FILE WITH NO BRANCHES COMES BACK
"SWEPT" HAVING NEVER BEEN MEASURED.** Third member of the family after `ui/`'s
unloaded modules and `state/`'s ratio. ⚠⚠ **A rate is per-MUTANT, so a file
contributing none cannot move it in either direction** — read the coverage line
for files that are **ABSENT**, not only for low numbers. ✅ Cheap to check before
you start: count the operator occurrences per file, and give the count a control
(mine read `transport.ts` as 14, exactly the sweep's own "14 of 14").

⛔⛔ **AND A SCAN THAT DOES NOT FOLLOW RE-EXPORTS CALLS A TESTED MODULE
UNTESTED.** The scan reported `sync/serverAdmin.ts` as having no symbol reached by
any test; it is reached through `export { … } from "./serverAdmin"` in
`publish.ts:68`. **Reach is transitive — through re-exports and through the module
that wraps it.**

✅✅ **THE SCAN IS NOW A COMMITTED TOOL, AND IT CARRIES THAT MISS AS A CONTROL:**

```bash
node tools/symbol-reach.mjs src/conductor src/model
```

⚠⚠ **It REFUSES to print a report if any control fails**, because a scan that has
silently stopped resolving reports a clean tree and a tree with no tests
identically. `httpOriginFrom` must come back reached, or nothing prints.
⛔ **It exists as a FILE because the first version lived in `/tmp` and was lost to
a crash mid-session** — the same failure this repo already has on record, where a
survivor list "existed only in a dead session's `/tmp` scratchpad" while three
documents said it was in `HANDOFF.md` with file and line. **An instrument that is
not committed is a finding the next session cannot reproduce.**
⚠ **Read a hit before acting on it.** A sub-schema composed into a tested parent
(`CommentPostOpSchema` inside `CommentOpSchema`) is genuinely covered and appears
only because nothing names it. **The hits worth acting on are WHOLE MODULES on the
path between a person and a consequence** — a consent prompt, a credential store, a
socket that runs actions. That is how `conductor/mcpBridge.ts` was found.

⚠⚠ **AND THE CHEAP INSTRUMENTS BEAT THE EXPENSIVE ONE, MEASURED.** On 2026-09-02
the 77-mutant sweep of `sync/` cost 20–30 min of CPU twice over and found **one**
real gap; counting found **four files no sweep can reach** (three held real gaps)
plus `mcpBridge`, in about a second each. ▶▶ **Count first.**

⛔⛔ **THE QUEUE'S "77 OPERATORS" FOR `sync/` WAS RIGHT AND THE TOOL WAS WRONG —
AND THE FIRST WRITE-UP OF THIS SAID THE OPPOSITE.** The sweep generated **56**,
and I recorded the 77 as a bad estimate. `mutation-sweep.mjs` was calling
`String.replace` with a **`/g`** regex, which replaces EVERY occurrence on the
line: a line carrying an operator twice became ONE mutant with BOTH changed,
under a comment reading *"the FIRST occurrence only"*. ✅ **Fixed 2026-09-02 to
mutate one occurrence at a time — `sync/` now generates exactly 77.**
⚠⚠ **21 positions in `sync/` were therefore never run.** ⛔ **27 of the 290
recorded rows are compound**: a compound survivor is sound, a compound **kill is
not** — the test may have caught one changed position and left the other bare.
▶▶ **WHEN AN ESTIMATE AND AN INSTRUMENT DISAGREE, THAT IS A FINDING. DO NOT
ASSUME THE INSTRUMENT IS THE HONEST ONE** — this session did, and was wrong for
its whole length.

⚠⚠ **AND "MODULE REACHED" IS NOT "SYMBOL EXERCISED".** `collabStore.ts` is
imported by a test and its wire-format guard still had nothing touching it;
`SettingsPanel.tsx` is imported by a test and the only mutant that died there was
in `andList`, a React-free export that has its own unit test. **Ask what reaches
the LINE.**

▶▶ **SPLIT A DIRECTORY BEFORE SWEEPING IT, and report the halves separately.**
`ui/` is 17,911 lines and only 1,670 are measurable here — 35 of its 38 React
files are imported by no test, so a mutant in them is **never even parsed**. **An
unloaded module is not untested logic.** One run across the whole of it returns a
single high number hiding both; split, it read **11% and 92%**.

⚠ **Three shapes to look for first**, all paid for on 2026-09-01:
1. **A boundary the tests approach and never land on.** `coerce.test.ts` asserted
   0 and 5 against `min: 1` and never **1**; `inRange` asserted `23:59:59.000`
   against a bound of `23:59:59.999`. **A test that stops either side of a
   threshold measures the middle of the range, not the rule.**
2. **A twin, one half covered.** Four in one sweep — the legend's guard against
   the title block's, `conversionCaveat` against `conversionAppliedNote`.
   **When a rule appears twice, assert it twice.**
3. **A write nobody checks landed on the right ROW.** Half of `state/`'s 46:
   `update` patching every OTHER row, `remove` deleting all but its target.
   ⚠⚠ **Sweep fifteen found shapes 2 and 3 in ONE expression, written twice.**
   `client.ts`'s "is this the conflict for that cell" is a conjunction over
   THREE identities, appearing as a `find` and a `findIndex`, and **both halves
   survived** — every existing fixture put its conflicts on a single cell, where
   `&&` and `||` cannot be told apart.
   ⛔⛔ **AND THE FIRST FIXTURE WRITTEN TO KILL IT PASSED AGAINST THE MUTANT.**
   It dismissed the FIRST of two conflicts — which is also the one the `||`
   wrongly matches — so the correct row was removed **by accident**. Target the
   SECOND. **A fixture that is right by accident proves nothing, and only running
   the mutant says which kind you have written.**

⛔ **A guard over TWO identities needs THREE fixtures.** For
`a === prevA && b === prevB`, *one changed* separates the `||` mutant and *both
changed* separates the `!==` one. The first draft of each such test had one of
the three and killed neither.

⚠⚠ **AND `tsc` CATCHES TESTS THE BARE RUNNER PASSES.** A `const before = …` in a
new test shadows `node:test`'s own hook and infers circularly (TS7022):
`node --import tsx --test <file>` was green, `npm test` was red. **Iterate with
the bare runner if you like, but the gate is `npm test`.**

⚠⚠ **AND YOUR OWN SCRIPT WILL BE WRONG.** Three ad-hoc instruments failed on
2026-09-01, and two more on 2026-09-02 — a case-matcher anchored to line start
given a one-line sample, and a `node -e` regex whose `\\s` reached the RegExp as
a literal backslash, returning `null` for BOTH sides of a comparison and passing.
**Both were caught by their controls, neither by reading.** Earlier: a React-detector that missed `<div`, a duplicate-anchor locator that
silently skipped a row `tools/mutation-sweep.mjs` handles correctly, and a regex
written `r'\\b'` that matched a literal backslash. **Give every scan a known
positive and assert it finds it.**

### ✅ A SESSION CAN START THIS — a NEW SWEEP, because the old list is finished

⚠⚠ **TWENTY-SIX MUTATION SWEEPS. 892 rows — 258 OPEN, 55 equivalent, 11 unmounted,
1 unreachable, 496 closed, 15 gone, 61 refused**, `verified` **2026-09-04**.
⛔⛔ **THE OPEN COUNT WENT 1 → 258 IN ONE MERGE** — sweep twenty-six, `src/output/`,
260 survivors of 585 (44%). **That is the instrument working, not a collapse**:
the directory read as ZERO open beforehand because nothing had ever been run
against it. ⚠ Roughly four sessions of classification, not one.
⛔⛔ **DO NOT COPY THAT LINE — READ IT OUT OF `MUTATION_SURVIVORS.json`.** It has
been wrong in this file before, and this very paragraph carried a self-contradiction
for a week: it announced the stamp as 2026-09-03 and then said *"its `verified`
stamp reads 2026-09-02"* two sentences later. **A number copied into prose is a
number that will be wrong.**

⚠⚠ **THE STAMP IS EARNED FOR THE ROWS IT COVERED AND NO LONGER COVERS THEM ALL** —
a full `--verify` re-ran every row then extant (517), the closed ones included, and
**no kill regressed and no `equivalent` died**. **The record now holds 623.** ⛔ Do
not advance the stamp without another full pass: it names when the mutants were
last RUN, and
sweep twenty-four's rows were added afterwards and closed by individual controls.
⛔⛔ **BUT A FULL PASS IS NOT INFALLIBLE, AND THE LAST TWO EACH CARRIED ONE FALSE
KILL.** `trial` reads any non-zero runner exit as *"the mutant was killed"* and
cannot tell a caught mutant from an unrelated FLAKY TEST — **and the kill is the
OPTIMISTIC direction, so a flake writes a gap down as coverage.** ✅ The flake is
found and fixed (`ui/composerFocus.test.ts`), and the tool now re-runs a kill once
before believing it, but only when the kill is an IMPROVEMENT.

⛔⛔ **"ONE OPEN" MEANS THE RECORD IS CLASSIFIED, NOT THAT THE CODE IS TESTED** — it
counts mutants GENERATED AND RUN. `conductor/actions.ts` is now fully measured and
fully classified, but **whole directories have never been swept at all.** Read the
number as "nothing is unclassified", never as "nothing is left."
⛔⛔ **AND A PIN CAN MANUFACTURE A PERFECT SCORE.** `common/chooserDrift.test.ts`
byte-compares three `fileDialog*.ts` files against Redline's copies, so every
mutation to them "dies": the same 35 mutants scored **100% with the pin in and 74%
with it out**, hiding nine real gaps and one entirely untested export. ⚠ It only
bites when Redline is a SIBLING CHECKOUT, so the same sweep is honest on one
machine and meaningless on another. **Before trusting any rate, ask what else in
the suite would fail on ANY edit to the file.** Use `EXCLUDE=<regex>`.
⛔⛔ **THE DUPLICATED IDIOM IS THE MOST EXPENSIVE SHAPE IN THAT FILE.** Four more
were found — the optional-field spread (2 sites), the id-or-name lookup (**6**),
`durationChanged` (2, only one covered) and the `deleted:` tombstone (2) — **every
one by a control refusing a NON-UNIQUE ANCHOR, none by reading.** ⚠⚠ And the sweep
recorded `durationChanged`'s `unassign` copy while the test written for it
asserted on `assign`: **a test aimed at the wrong copy of a duplicated idiom
passes, proves nothing, and reads as coverage.**
⚠ A lookup twin is NOT symmetric — BY ID short-circuits and can never see the name
half inverted — and its fixture needs TWO of whatever it looks up, or the inverted
`find` returns undefined and gets the right answer anyway.

▶▶ **`sync/` IS NOW SWEPT AT ITS TRUE 77**, twice: sweep fifteen ran the 56 the
buggy generator produced, and sweep sixteen re-ran the four files whose counts
changed once it was fixed. `presence.ts` 18, `serverAdmin.ts` 6 and `diff.ts` 12
came back **0 survivors**; the other five files had identical counts before and
after, so no line in them carries a repeated operator and their mutant sets are
provably unchanged.
⛔⛔ **THE ONE GAP THE RE-RUN FOUND WAS IN A TEST WRITTEN THAT SAME MORNING** —
`client.ts:318`, a conjunction over three identities whose COMPOUND kill proved
less than it read as. See the compound-mutant note above. **What is left
unmutated is `conductor/` and the rest of `model/`.**

⚠⚠ **AND THE CHEAP INSTRUMENTS FOUND MORE THAN THE SWEEP DID ON 2026-09-02.**
Counting which files generate ZERO mutants took minutes and produced four files
no sweep can ever reach — `sync/protocol.ts` (the wire envelope),
`engine/settings/schema.ts` (24 numeric bounds and 49 `.catch()` fallbacks, in
the directory three documents called FULLY SWEPT), `model/sheet.ts` (23 defaults,
no test file) and `state/secretsStore.ts` (a security claim asserted in three
docblocks and tested by nothing). **Three of the four held real gaps.** The
77-mutant sweep found one. ▶▶ **Count first; it is cheaper and it has been more
productive.** ⚠⚠ **This line has now been stale TWICE**: it said *"193 recorded — 1
OPEN"* for a whole session after sweep twelve added eighteen, and *"211 — 19
OPEN"* after sweep thirteen. **It is the tally-beside-a-list failure in the one
document read first — take the figure from the JSON header, which is counted from
the rows and cannot drift.** ▶▶ **THE ENGINE, THE DATA LAYER AND `ui/` ARE
SWEPT.** A survivor is a change to the product **the entire suite does not
notice**.

✅ **SWEEP TWELVE'S 18 ARE CLASSIFIED AND CLOSED** — 17 killed, 1 proved
equivalent, every kill re-verified by re-applying the recorded mutant.
⚠⚠ **NEARLY EVERY ONE WAS A BOUNDARY THE EXISTING TESTS APPROACHED AND NEVER
LANDED ON.** `coerce.test.ts` asserted `validate(0, {min: 1})` fails and
`validate(5, …)` passes and **never asserted `validate(1, {min: 1})`**, so `<`
and `<=` were the same test suite. **A range test that stops either side of the
threshold measures the middle of the range, not the rule.** ⚠ The same shape had
already killed three published DCMA `≥` criteria and `pdf.ts:103`. **Look for it
first in whatever you sweep next.**

⛔⛔ **SWEEP EIGHT WAS THE WORST RATE IN THIS RECORD: 33 of 60, 55%**, over
`quality.ts` and `levelling.ts` — against 44 / 43 / 40 / 51 / 33 / 40 before.
**Four of the fourteen DCMA points are never asserted by ref anywhere in
`quality.test.ts`** (3, 4, 6, 8), and **all six lines of check 4 survived**
because `healthy()` is all-FS, so `fsPct` was 100 in every fixture with links and
100 satisfies both readings of every comparison in the check.

⛔⛔ **AND THE SWEEP TOOL WAS SILENTLY TRUNCATING.** `CAP` computed
`step = Math.floor(total / CAP)` — **1** whenever the pool is smaller than twice
the cap — so the filter was the identity and `slice(0, CAP)` took a **PREFIX**.
Two files at `CAP=60` ran all 51 of the first and **9 of the second's 26**, and
printed only *"generated 77 mutants, running 60"*. ✅ Fixed, **and it now prints
its per-file coverage**; the seventeen skipped mutants held **eight** more facts.
⚠⚠ **Read that coverage line. It exists because the previous version lied.**

⛔⛔ **THE FIXTURE BUILT TO KILL A MUTANT FOUND A CRASH THE MUTANT DID NOT — AND
IT TURNED OUT TO BE A CLASS.** `windowFor`'s estimate could be escaped THREE
ways: a long row with an **SS** successor (349d fine, **350d threw**); an
**`actualStart`** more than the pad before `projectStart` (**425 threw, 424
fine, and the pad IS 424** — the actuals were the only caller-supplied dates
missing from the list the window is sized from); and a **working week shorter
than five days** (`1.6` hard-coded *"at most 7/5 of calendar days"*; a one-day
week threw at **108d**). All three fixed.
⛔⛔ **A generator then measured the class: 205 window failures in 400 random
programmes — 51% — against the morning's engine, and ZERO against the fixed one
on the identical seed.** One of its three failure shapes was never found by
reading. ✅ Kept as a property test, so the class is guarded rather than the
instances. ⚠⚠ **The negative only means something because the control found 205
positives** — a generator whose control has not been run measures nothing.

▶▶ **THE STARTABLE WORK IS THE UNSWEPT CODE, NOT THIS LIST.** ▶▶ **THE ENGINE IS FULLY SWEPT — nothing under `engine/` is unmutated.**
**Still never swept AT ALL: `conductor/` and the rest of `model/`** — `state/`,
`ui/` and `sync/` are done. ⚠ `conductor/` is ~268 operators across the 196
actions an agent drives, and **needs splitting so no coverage line reads ⚠ NOT
RUN**; the rest of `model/` is ~829 and too big for one pass. ⛔ **Both figures
are operator counts, and sweep fifteen showed those run HIGH against what the
generator actually emits — run it to price the work.**
⚠ A `model/` defect corrupts what gets STORED rather than what gets computed, so
it survives a reload — a worse class than anything found on 2026-09-01.
⚠⚠ **DO NOT PREDICT THE YIELD.** The 2026-09-01 sweeps ran **43%, 44%, 55%, 31%,
9% and 43%**. A rate measures the TARGET'S FIXTURES, not the tree: the 9% file
already tested its boundaries by name and carried its own controls; the 55% file
had four DCMA points with no by-ref assertion anywhere.

```bash
CAP=60 node tools/mutation-sweep.mjs src/engine/formula/parse.ts src/engine/formula/evaluate.ts
```

⚠⚠ **CHECK THE PER-FILE COVERAGE LINE IT PRINTS BEFORE BELIEVING THE RUN.** It
now reports `<file>: N of M` and names what it did NOT run, because the version
before 2026-09-01 took a PREFIX and called it an even sample.

▶▶ **THE LIST IS `MUTATION_SURVIVORS.md`, WITH `MUTATION_SURVIVORS.json` BESIDE
IT.** Every survivor by file, with the exact `was`/`now` and — for the closed and
the un-killable — **the argument behind the status**. Re-verify before quoting
any number:

```bash
node tools/mutation-sweep.mjs --verify MUTATION_SURVIVORS.json --stamp <YYYY-MM-DD>
```

⛔⛔ **RUN THE SITE CONTROL BEFORE ANY `--verify --stamp`.** On 2026-09-03 the
write-back at the end of `--verify` was keyed `rel|from|to`, which carries no
SITE — so four survivor rows for one line the file holds FOUR times collapsed onto
a single line number, and a `note` recording which test closed a mutant was
overwritten by another row's. **The pass itself was sound; the file it wrote was
not**, and the damage only bites the pass AFTER it, which prints exactly what a
clean pass prints.

```bash
node tools/merge-key-control.mjs   # seconds, runs no trials, both directions
```

✅ Fixed: the merge is identity-keyed, every row carries `occ` (its ordinal among
identical lines), and `pickSite` prefers `occ` over the nearest-line guess. The
record was repaired from `git show 8537c8c:MUTATION_SURVIVORS.json`.
⚠⚠ **It was found by pricing the queue a second way** — grouping the open rows by
enclosing ACTION gave 26 actions where the queue said 29. **The tool, its log and
the suite all looked fine; the disagreement between two counts was the whole
signal.**


⛔⛔ **THE FIGURE THAT STOOD HERE WAS 29 AND HAD NEVER BEEN MEASURED** — it was the
day's survivors minus the day's kills, **a tally beside a list**. Re-running them
said **41**, and **30 of the 71 were already dead**, killed by tests written for
their NEIGHBOURS. ⛔ **And this sentence said they were "listed in `HANDOFF.md`
PART SEVENTEEN and PART EIGHTEEN with file and line". FIVE were.** The rest lived
only in a dead session's `/tmp` scratchpad.

⛔ **They are NOT a defect list.** A survivor is a fact that still needs
classifying — some are equivalent mutants, and **twenty-four are now proven so
and written up rather than retried**, each BY CONTROL, in the test file beside
the code. ⚠ The record once said
*"three"* from 2026-08-31 and there were **two** — it counted `ics.ts:57` twice,
as *"the early return"* and as *"the 75-octet boundary"*, which are one line.
**Classify before fixing, and record the equivalents.** ⚠ `equivalent` is a
status the record and `--verify` both carry, so a classified fact stops being
re-listed as open — and an equivalent that DIES is shouted about.

✅✅ **THE WHOLE RECORD IS CLASSIFIED. 126 CLOSED, 25 un-killable, 1 OPEN.**
Suite 2755 → 2802 → **2831**, every control proven to fail. ⚠ The sentence here
read *"86 closed, 24 un-killable"* and was true at the first session's close;
**41 more were recorded and classified in the second.** Run `--verify` rather
than reading either number.
✅✅ **AND RE-VERIFIED END TO END AT THE CLOSE** — all 111 re-run against the
tree, agreeing with the hand-maintained counts exactly, nothing unlocatable and
no equivalence regressed. ⛔ **That run also found `--verify`'s write-back
STRIPPING EVERY `note`** — confirming all 111 statuses while deleting the
argument behind each. Fixed. **The status is the cheap half; nobody can
re-derive why a mutant cannot be killed without doing the reasoning again.**
⚠⚠ **THREE OF THE FOUR "LEFT OPEN WITH A REASON" TURNED OUT TO BE CLOSABLE, AND
TWO OF THE REASONS WERE SIMPLY WRONG.** `plot.ts:861`'s said the fixture had to
live at `scale.ts`'s tier level; it was two measurements away in the file it was
already in. `xlsx.ts:180`'s said the discriminating sheet was one the product
could not make; it was a `columnIds` argument. **A reason is a claim like any
other — re-read them before trusting one.** ✅✅ **Both io sweeps, both engine files and six of `plot.ts`'s nine are at
0 OPEN.** ⚠ Seven of the ten ENGINE survivors were equivalent or unreachable —
the highest proportion of any file, and what a heavily-tested engine looks like
through this instrument. ✅✅ **BOTH IO SWEEPS ARE AT 0 OPEN** — the interchange exporters and the
importers are carried all the way down. **Everything still open is in `output/`
and `engine/`.** Four in `pdf.ts` — including `:338`, a twin
NOBODY HAD LISTED, because `pdf.ts` decides bold at `>= 600` in **two** places
and a test covering one reads exactly like a test covering both. Three in
`xer.ts`: **exactly 100% complete exported as in-progress**, **remaining duration
emptied on every activity**, and **the project header with no start date**.

⛔⛔ **A SIXTH SWEEP FOUND THE WORST FILE IN THE PRODUCT AND IT HAD NEVER BEEN
SWEPT.** `io/export/mspXml.ts` and `io/export/xer.ts`, 827 lines: **18 survivors
of 41 — 44%**, against 40 / 51 / 33 / 40 for the earlier sweeps. ⚠⚠ **The cause
is structural**: there is no round trip for XER because **there is no XER
importer**, so every assertion is one somebody thought to write.
✅✅ **IT IS NOW FULLY CLASSIFIED — 0 OPEN**, thirteen killed and five proven
equivalent, the first sweep in this record carried all the way down.
⚠⚠ **And writing one of those tests found a defect the mutation did not:** the
"Task name" column carries **no `system` marker**, so every Schedule XML export
reported one more dropped custom column than it dropped. Fixed.

⛔⛔ **A SEVENTH SWEEP TOOK THE IMPORTERS: 26 SURVIVORS OF 60 — 43%**, and on
that side of the boundary the same number reads worse. **An export defect
produces a file somebody else's tool rejects; an import defect silently rewrites
the user's own programme.** `xlsx.ts:168` **inverted every boolean cell in the
workbook**. ✅ All 26 are now classified: 20 killed, 6 equivalent.
⛔ **Four of those tests survived their own controls first** and had to be
rewritten — one of them `if (lead) … else assert.ok(true)`, which asserts nothing
in either branch. **The fifth such test in this record, and all five were caught
by the control, never by review.**

✅ **AND SIX OF `plot.ts`'s NINE** — including a progress line clamped to the
chart's right edge whatever the programme did, and `:1149`, **the plotter half of
`pdf.ts:661`**: one file stopped 600 counting as bold, the other stopped 600 being
written. ⛔ **Three are left OPEN with their reasons written into
`plot.test.ts`** — none equivalent, each needing a fixture the op list cannot
reach cheaply. **A survivor left open with its reason is a different object from
one nobody looked at.**

**THE ONE STILL OPEN**, with its reason in `MUTATION_SURVIVORS.md` and at the
foot of `plot.test.ts` — **re-tested 2026-09-01, and it held**:
- `plot.ts:1264` needs `rowHeightPx` to divide `bodyHeight` with no remainder,
  and neither is settable from a template. `bodyHeight` is `contentHeight −
  headerHeightPx`, both derived from page millimetres through a dpi conversion,
  and sweeping plausible row heights left `bodyH` at 1431 px throughout.
  ⚠ **The route in is `layoutPages`** — exported, and taking `rowHeightPx`,
  `rowCount` and `headerHeightPx` directly.

⚠⚠ **THE NEXT REAL BODY OF WORK IS A NEW SWEEP, NOT THIS LIST.** ⚠ **The whole
of `engine/` is DONE** — do not re-derive it. Never swept at all: `model/`,
`state/`, `conductor/`, `ui/`, `sync/`.

✅ **The method, which has worked eleven times:** generate one-operator mutants, run
the test runner per mutant, and for every survivor either write a test that kills
it **and prove the control fails** or write down why it cannot be killed.
⚠⚠ **The tool is `tools/mutation-sweep.mjs`, in the tree** — it was four
near-identical scripts in a `/tmp` scratchpad until 2026-09-01, differing only in
their target list. ⚠ `--verify <json> --stamp <date>` re-runs every recorded
mutant, **the closed ones too so a kill that regresses shows**, and rewrites the
record in place. ⛔ **It is NOT in `npm test` and `package.json` is untouched on
purpose**: a gate that runs the suite once per mutant is not a gate, and an empty
`git diff v0.5.0-beta.2..HEAD -- package*.json` is load-bearing for ruling A.
⚠⚠ **NEVER run the suite while a sweep is live** — the tree is not yours during
it, and a mutant will read as a red suite. ⚠ **And do not read the tree either:**
`git show HEAD:<path>` is the only honest read while one runs, because the
working copy has a mutant in it and `git status` will show a file you did not
touch.

⚠ **Settings has been measured seven times. Do not re-audit its structure** —
**8 groups, 19 sections, 35 settings** (**26 `user`, 9 `workspace`**), **5
planned**, measured from the tree at the close of 2026-09-01's third session.
⚠⚠ **THIS PARAGRAPH SAID "6 groups, 12 sections, 20 settings" AND FORBADE
RE-AUDITING IT** — every number in it had moved twice, and the instruction not to
check made it worse than a bare figure would have been. **Run
`npm run register`**, which prints the count and cannot go stale.
⚠⚠ **AND IT NEVER SAVED ANYTHING UNTIL 2026-08-31.** `settingsLoad`/`settingsSave`
had zero callers; every preference reset on relaunch. Fixed and driven on `:96`.
⚠⚠ **FIVE PLANNED ROWS REMAIN — `Agent ▸ AI`, `Grid ▸ New sheets`,
`Scheduling ▸ Calendars`, `Advanced ▸ Data`, `Advanced ▸ Developer`.** Seven left
the list on 2026-09-01. ⚠ Count them from the array, never from a sentence.
⚠⚠ **THE TWELVE THAT WERE RE-VERIFIED AGAINST THE CODE ON
2026-09-01, AND THE AUDIT IS DATED IN `model/settingsTree.ts`. NOTHING IN THE
LIST IS BUILDABLE TODAY** — do not re-derive it; redo the check when a blocker's
subject ships.
⛔ **FOUR ARE REFUSALS AND MUST NOT BE "FINISHED"** — Interface ▸ Layout and
▸ Status bar, Output ▸ Templates and ▸ Export. ✅ **Six are genuinely blocked and
each blocker was CONFIRMED by measurement**, not by reading the note: nothing in
`src/` reads a date format or duration style; no `columnSet` code exists; no
calendar library exists; `model/history.ts` says the retention window IS the
history's own reach; the only `diagnostics` hit in `src/` is a comment about
font-scan skip counts.
⛔⛔ **TWO WERE FALSE IN BOTH FIELDS AND ARE CORRECTED.** Scheduling ▸ Defaults
and ▸ Progress claimed *"§18.1's scope ladder has only `user` today"* and told a
CUSTOMER *"settings can so far only be saved for one person"* — while
`quality.highDays` and `quality.tolerancePercent` ship at **workspace** scope in
that same group, one tab away. `LADDER` is `["workspace","project","sheet","view"]`
and `resolveScope` walks all four. **The conclusion was right and the reason was
wrong**: the blocker is that nothing can AUTHOR a project-scoped value, because
there is no project — §1.2 is deferred and `sheetStore` holds one sheet.
⚠⚠ **A FALSE `waitingOn` IS WORSE THAN A FALSE `note`** — the note misleads a
developer, the `waitingOn` misleads a paying customer, and that one denied a
capability the product visibly has. **Read the `note`, then check it against the
code** — that is now four rows caught blaming the wrong thing.

1. ⛔ **Publish `0.5.0-beta.2`** — ruling A, the oldest open item. A session
   CANNOT run it (`publish.mjs` needs `AMED_S3_KEY`/`SECRET`, there is no
   `.env`). **Do not rebuild first** — and note a rebuild now looks DESTRUCTIVE
   rather than merely wrong; see ruling A below. ⚠⚠ A PATCH release is ruled out anyway:
   `surface.json` has moved since the tag — **run `git log v0.5.0-beta.2..HEAD -- surface.json`; no count is written here** — and `release.mjs` refuses a patch
   whose surface changed. The tagged artefacts predate both.
2. ✅✅ **RULED AND CLOSED 2026-08-31 — AND THEY WERE NEVER ONE CASE.**
   **PERT / network diagram → REFUSED** in `spec.md` §0.1; **hammock /
   level-of-effort → ROADMAPPED** as **§4.11** plus a `ROADMAP.md` `## Beyond`
   entry. ⚠ PERT could be refused honestly because an *instead* already exists
   and is built (**§4.9**); hammock could not — nothing derives a duration from
   the span of two arbitrary rows, so the *instead* column would have been empty,
   and §4.8's rollup is containment.
   ⚠⚠ **The §0.1 row refuses THE DIAGRAM, NOT THE READING IT EXISTS FOR** — that
   is what keeps §0.1's closing *"nothing here is load-bearing"* claim true.
   ⚠ **Both are STILL OPEN in the register's checkoff (**8 open, 3 shipped** since
   XER export landed), and
   that is correct**: a ruling records what is *intended*; only a predicate
   against the live product says what is *built*.
   ⚠ `UNRECORDED` in the generator is now **empty and the mechanism kept** — the
   page renders *"Nothing is recorded in neither direction"* rather than losing
   the section, because deleting it would swap a measurement for a silence.
3. ✅ **EXPORT BUILT 2026-08-31 — the interchange promise is now THREE AND A
   HALF of four.** `file.exportXer` ships (**File ▸ Export ▸ XER…**), the
   register's `interchange-xer-export` gap **checked itself off** (9 open/2
   shipped → **8 open/3 shipped**, surface 195 → **196**). **Only XER IMPORT
   remains.**
   ⛔⛔ **NOT VALIDATED — nothing has been opened in P6.** Tables and fields come
   from the format's published description, not from a real `.xer`. **The
   fidelity report says so on screen**, so the person handing a file to a client
   learns it there. **A green suite is not validation.**
   ⛔ **IMPORT is still blocked and for one arithmetic reason**: XER stores
   durations and lags in HOURS, and unlike MSP XML — which hands `HoursPerDay`
   over as a plain element — **XER's is inside the undocumented packed
   `clndr_data`**. Guess it and every duration rescales invisibly.
   ⚠ **What EXPORT still needs is not a fixture but a PERSON WITH P6** to
   confirm the file opens. ✅ **Both asks are now WRITTEN TO BE FORWARDED** at the
   foot of `reconciliation/xer-scoping.md` — plain enough to paste to someone who
   has never seen this repo. ⛔ **Neither has been SENT.**
   ⚠⚠ **`npm run audit` failed the first version on a TRADEMARK** and was
   enforcing the **2026-08-18 naming ruling** — label by the FORMAT, not the
   application. Renamed *"Primavera XER…"* → *"XER…"* rather than exempted.
   ✅ **`export/mspXml.ts`'s ELAPSED-DURATION GAP IS DECLARED — fixed in
   `4304dcc`, and this paragraph went on saying *"not fixed"* through the
   THIRTEEN commits since.** ⚠⚠ **It was written BEFORE the fix and the fix did
   not come back for it** (`git blame` puts it at `904d7c5`, an ancestor of
   `4304dcc`), and **PART EIGHT's re-verification of this very region did not
   catch it** — a claim can be true when written, false an hour later, and
   survive the sweep that exists to find exactly that.
   ⛔ **DECLARED IS NOT CONVERTED.** `7ed` still goes out as `PT56H0M0S`, seven
   WORKING days, because there is no honest conversion — MSP XML expresses
   elapsed through `DurationFormat` codes this exporter does not write and
   cannot verify. The docblock in `src/io/export/mspXml.ts` argues it and
   `report.approximated("elapsed duration", …)` puts it in the fidelity report.
   ⚠ **The DATES are correct either way** — the engine computed them under the
   elapsed rule — so a reader that trusts dates is fine and a reader that
   reschedules is not. ⚠ The XER exporter declares the same thing, plus an
   elapsed **LAG**, which XER cannot carry at all.
   ⚠⚠ **THE GAP WAS THE FIXTURE, NOT THE ASSERTION**: the round trip would have
   caught it and `sampleSheet()` had no elapsed duration to offer it.
   `src/io/export/mspRoundTrip.test.ts` now authors one and asserts the
   declaration.
   ⛔ **The pointer that stood here was dangling in the way that counts** — it
   said *see `reconciliation/xer-scoping.md`*, and that file has **ZERO**
   mentions of `elapsed`. It resolved to a file and not to its subject, which is
   the failure mode a path-existence sweep cannot see. The record is
   `HANDOFF.md` PART SEVEN.
   ✅✅ **RULED AND APPLIED 2026-08-31 — the redundant EXPORT row is removed and
   the IMPORT row stays.** There were **two** rows labelled *"Schedule
   interchange…"*; `file.exportSchedule` stood for a capability that now ships as
   `file.exportXer`, while `file.importP6` is genuinely unbuilt.
   ⚠⚠ **That APPLIES the 2026-08-18 ruling rather than overturning it** —
   *"scoped out of the beta, not out of the product … an unbuilt row belongs in
   the inventory"*. An unbuilt row stays; a row whose capability now ships under
   a clearer name goes. ⛔ **Deleting BOTH was tried on 2026-08-18 and reversed**,
   and the comment left where the row stood says so.
   ⚠ Neither was ever visible to a tester — `withBuiltOnly` drops planned rows on
   the `beta` channel — so nothing a user sees changed. ⚠ Two docblocks made
   FALSE PRESENT-TENSE claims afterwards and were corrected; a third cites the
   collision in the past tense and was left.
4. ✅✅ **DONE — all of Settings is now driven.** Two defects, both from the
   screen: a sentence pointing *"below"* at a control 253 px above it, and the
   foot's legend standing over *"0 settings matching"*. ⚠ Four other claims
   died on measurement. ⚠⚠ **A `§` probe on a dev build cannot audit the
   clause-reference sweep** — `specRef()` renders on beta and vanishes on
   release. ⛔ **It also turned up item 8.**
5. ✅✅ **BUILT 2026-08-31 — `theme.scale` IS APPLIED.** The chrome scales and
   the schedule does not. Five surfaces opt IN by class (`ui-scaled`), so the
   schedule is never inside a scaled subtree and needs no exclusion. `unapplied`
   is gone from the setting and from the register.
   ⚠⚠ **The guard is ARCHITECTURAL** — `ui/` is chrome, `render/` is the
   schedule, and `ui/uiScale.test.ts` gates the class across that boundary, so a
   new surface is safe by default. Proven by deliberately violating it. ⚠ It
   keys on the CLASS TOKEN, never on the word *"zoom"*: `render/` has **67**
   legitimate uses of "zoom" (the timescale), all of which a naive sweep reports.
   ⛔⛔ **DRIVING FOUND A REAL DEFECT AT 1.75.** `zoom` placed directly on the
   bars pushed **30px of the schedule off-screen** — `zoom` on a flex item does
   not feed back into how its container sizes the item's siblings. Each bar now
   scales its **dimension** in a real `calc()` and zooms only its contents.
   Re-measured: rail 70 + holder 1330 = 1400 exactly.
   ✅ Measured 0.75 / 1 / 1.75: menubar 33 / 44 / 77, rail 30 / 40 / 70, and the
   **grid width unchanged at 602.3 at every scale**. Revert exact.
   ✅✅ **BOTH OPEN QUESTIONS ARE NOW ANSWERED, on `:96`, in a REAL MAPPED
   WebKitGTK window** (not `Gtk.OffscreenWindow` — that is the condition that
   made them unanswerable). **dockview WILL refit**: changing `--ui-scale` fires
   a ResizeObserver inside the holder with the corrected width **1330** and the
   dock's right edge lands exactly on the viewport.
   ⛔⛔ **The popup answer was a DEFECT I had shipped.** `zoom` scales an
   element's own lengths **including the `left`/`top` it was positioned with**,
   so at 1.75 a popup placed at `left: 900` rendered at **1575** — 675px adrift,
   490px off a 1400px viewport. ✅ **FIXED PROPERLY the same day**: the
   positioned box keeps its coordinates and an **inner `.uisel-scale` wrapper**
   takes the zoom — **0px drift at 1.75**, measured. ⚠⚠ **`src/common/` was NOT
   the obstacle I assumed**: `chooserDrift.test.ts` pins exactly three files
   (`fileDialogRequest/Accept/Model.ts`), and `Select`, `ContextMenu` and
   `Tooltip` are pinned by nothing and each say *"Sequence owns this copy and may
   diverge freely"*. **The drift-gated files are the untouchable ones — check,
   do not assume.** ✅ **`.modal` still scales** and that was measured too — 420 → 735,
   centre offset 0px on both axes.
   ⚠⚠ **The scoping note's *"positioning needs no change"* was HALF right, and
   the half it got right is the misleading half**: `getBoundingClientRect` does
   return post-zoom coordinates, so reading the TRIGGER is correct — and then the
   popup's own zoom rescales the offsets you computed from it.
   ⛔⛔ **A DEFECT REACHED `main` AND WAS FOUND BY DRIVING THE LAST CORNER.**
   **`--ui-scale` ALREADY EXISTED** in `tokens.css` — declared `1`, commented
   *"chrome only"*, read by ~11 `calc()` rules that nothing ever activated: the
   `calc()` approach this was scoped AGAINST, started and abandoned. Writing it
   turned them all on, and `body { font-size: calc(13px * var(--ui-scale)) }`
   **took the GRID CELL font from 13px to 22.75px**. The setting whose hint says
   *"Not the schedule"* was scaling the schedule, in a pushed build.
   ✅ Fixed: the zoom reads **`--chrome-zoom`**, and the **seventeen dead rules
   and the old declaration are DELETED** — collapsed to the literals they always
   computed to, which is identity while nothing writes the variable. The name is
   gone rather than left inert, because a dead-but-live-looking variable is what
   invited the mistake in the first place. Re-driven at 0.75/1/1.75 — body and grid font stay 13px,
   grid width 602.3 at every scale, popups scale by exactly **1.750** with 0px
   drift (they had compounded to 2.596×).
   ⚠⚠ **The architectural guard could NOT have caught it**: it scans for the
   opt-in CLASS under `render/`, and this leaked through the **CSS
   custom-property cascade**, which carries no class. **A boundary is only
   guarded for the routes you thought of.** A new test pins the variable apart.
   ⛔ **Do not rewrite those tests to read `getComputedStyle().fontSize`** — it
   does not report zoom in WebKit.
6. ⚠ **Draft 51 is waiting on Luke** for whether they may take our
   `command-register --check` gate. Theirs is guarded by nothing.
7. ✅✅ **The AppImage pass is DONE — the gate was ALREADY OPEN on 2026-08-31**
   (accepted 11:14; acceptance keys on the EULA `sha256`, which HEAD matches, so
   it survives rebuilds). Verified behind it: the **Schedule XML row**, the
   **native FileChooser** (wrote 4,185 bytes of valid MSP XML), and **XLSX import
   on a genuinely DEFLATED workbook**. `RowDetailPanel` rendered throughout, and ✅ **`ViewsPanel` was DRIVEN** and is
   live — *Add a condition* creates a real filter row. **Nothing behind the gate
   is unseen now.**
   ⚠⚠ **What was running on `:96` was NOT HEAD** — `/proc/<pid>/exe` was a
   **deleted** inode from **08-27 09:21**, predating both interchange commits.
   **Check the inode, not the path.**
   ✅✅ **Ruling A protected**: nothing was rebuilt; the tagged bundles still
   stamp `08-27 09:26:52`, newer than `version.json`.
8. ⛔ **NEW — `Licence` and `License` are on ONE screen, zero clicks apart.**
   Our subtab vs the VENDORED panel's headings. Not fixable here — the module
   says DO NOT EDIT HERE and its `text` seam takes a full string table, so an
   overlay forks all of it. **Fix here or upstream is Luke's.**

## ⚠⚠ THE RULINGS — NONE YOURS TO START

| # | the ruling | where the analysis is |
|---|---|---|
| **A** | **Publish `0.5.0-beta.2`** — tagged, unpublished, `publish:dry` green. ⚠ **A session CANNOT run it**: `publish.mjs` needs `AMED_S3_KEY`/`SECRET` and there is no `.env`. **Version paths are IMMUTABLE. Do NOT rebuild first** — a rebuild at HEAD stamps a commit that is not the tag. ⚠⚠ **A PATCH release is ruled out regardless**: `release.mjs` step [6] refuses a patch whose surface changed, and it has. ⛔⛔ **NO COUNT IS WRITTEN HERE ANY MORE** — it was 193 at the tag, 195, then 196 within two days. ⚠ This line said *"moved twice"* and was stale within the day, and a tally beside a list has now gone stale three times; **run `git log v0.5.0-beta.2..HEAD -- surface.json`** rather than trusting a tally. **The tagged artefacts predate all of it and are unaffected**, and are now **COPIED OUT OF `target/`** to `/var/home/lrose/Dev/sequence-artefacts-0.5.0-beta.2/` with sha256 sums verified — ⚠⚠ because Tauri EMPTIES `bundle/appimage/` before bundling, so a rebuild deletes them BEFORE writing a replacement — ⛔⛔ **and the build that does it NEED NOT SUCCEED**: Redline 68 watched a renamed `.bak` vanish under a build that FAILED at linuxdeploy and wrote no AppImage. Observed, not inferred. ⛔ Not verified here, since the test is the build that destroys them | `NEXT_SESSION.md` item 1 |
| **B** | **`spec.md` §8.8, the schedule of values** — held back from the Record split because the shed patch moves it and **the patch's own README forbids that**, and the README is the newer file. Record's **D7** decides it | `ROADMAP.md` 6.3a |
| ~~**C**~~ | ✅ **RE-PRICED 2026-08-29 — THE PREMISE WAS FALSE AND D20 IS STRONGER, NOT WEAKER.** *"§12.1 is the only clause wanting a second sheet in the same project"* was wrong: **`spec.md` §4.4 says *"Logic may cross sheets within a project"*, §1.2 says it again, it is UNBUILT** (`predecessorCell.ts` resolves a row number against one sheet's `rowIds`, no sheet qualifier) **and it appeared in neither `plan.md` §10.5 nor the ROADMAP ceiling table.** ⚠ And §12.1 is the WEAKER driver — its own text sources from *"every sheet in this workspace … so new projects are picked up"* and asks for *portfolio* reporting, which §1.2 defers. ⚠ Cost re-derived with definitions: store read sites **~121 → 157**, and they grew while the decision sat parked. **The recommendation — option (a) — is unchanged and unstarted** | `plan.md` §10.5 |
| ~~**D**~~ | ✅✅ **CLOSED 2026-08-30 — THE GUARDS TRAVELLED AND THE GATE SAID SO ITSELF.** Redline merged `fix/plot-drift-gate` into `main` (`9f983aa`), `publishDrift` went red on a clean tree in the direction its own message calls *GOOD NEWS*, and Redline's `lacks` list is now **empty for the first time**. ⚠⚠ Verified by MARKER with a control — grepping for the guard NAMES returned 0 for all four **and 0 for an invented control**, because those names are our labels and not source strings; **a negative whose control is also negative measures nothing**. ⛔ **`name-mismatch` stays in Draft's `lacks` PERMANENTLY and that is a decision, not a backlog**: ours refused a legitimate macOS release and Draft's token rule never had the defect | `reconciliation/README.md`, `src/publishDrift.test.ts` |
| **E** | **Should sessions work on a BRANCH?** Unchanged; the hazard is at the branch level. ⛔ **Do not act on it** | `NEXT_SESSION.md` item 6 |
| ~~**G**~~ | ✅✅ **CLOSED 2026-08-29 — `SHARED_UI.md` EXISTS**, at the workspace root beside `SHARED_ENV.md`, where A11/A14/D7 and most of this repo's pointers already resolved. Built as option 1: a **GENERATED INDEX**, not the divergence log the headers promise — which file, from where, how far apart, never *why*. Gated by `src/sharedUiIndex.test.ts`, and **a dangling `SHARED_UI.md` reference now fails the suite**, which closes the class rather than the instance. ⚠⚠ **The fork set is NINE, not the eight the note measured** — it scanned `src/` and missed `mcp-server/server.mjs`, while `ROADMAP.md` had said nine all along | `tools/shared-ui-index.mjs` |

⚠ **F is CLOSED** (the context menu's z-index) and ⛔ **H was WITHDRAWN** — I
raised it, and **pricing the fix showed it would have hidden the save chooser**.
Both are written up; do not re-open either without reading why.

**THE SIBLINGS — ALL THREE OF THESE CLOSED ON 2026-08-29:**
- ✅ **Draft APPLIED the publish guards** (`c777dec`), our gate went red exactly as
  predicted, and the companion is applied here. **Nothing owed.**
- ✅ **The Record warning was SENT, and Record FIXED its own tool** (`77e31f6`) —
  six role phrases now in `PROTECT`, plus a `--selftest` asserting both halves.
- ✅✅ **Redline MERGED them into `main` on 2026-08-30** (`9f983aa`), so all four
  guards travelled and our `publishDrift` pin for Redline is **empty**. The gate
  announced it by going red on a clean tree. ⚠ Verify by MARKER, not by guard
  name — the names are our labels and a grep for them returns 0 even when the
  guards are present.
- ⛔ **`Amalgative Build` IS OUT OF SCOPE — STOP CARRYING IT.** Luke stopped
  development there until Draft reaches 1.0+. It is not an uncovered gap.

## Non-negotiables

- **NEVER START A GUI WITHOUT `DISPLAY=:96`.** The default is `:0` — Luke's actual
  desktop.
  ⛔⛔ **THE BROWSER PANE CANNOT OPERATE THIS APP — measured 2026-09-01.** It
  delivers **no input at all**: `read_page` returns *"(empty page)"* at viewport
  **0x0**, and `computer{action:"key"}` **reports success while a capture-phase
  `keydown` listener on `document` sees NOTHING**. Screenshots fail too. **The
  tool says "pressed" for every keystroke that never arrived** — an `Escape` and
  three `ctrl+z` were reported as pressed and none happened.
  ✅ **It is still worth using to OBSERVE**: `javascript_tool` reads the real DOM,
  `element.click()` on a real button works, and **`await import('/src/….ts')`
  runs the app's own modules in the BROWSER runtime**, which is how three engine
  fixtures were confirmed outside node.
  ▶▶ **TO OPERATE IT, USE THE DESKTOP RIG** — real `xdotool` input works there,
  and it took about four minutes incrementally. The launch line, the stale
  instance already on `:96`, and the coordinate trap are in
  `NEXT_SESSION_LOCAL.md`. ⚠ Driving the web shell needs the beta EULA cleared
  (`localStorage`, `amalgative-sequence-license`) — **ask before accepting it;
  that is Luke's to click.**
- **ASK BEFORE EVERY PUSH.** Out of GitHub allocation; **approval never carries
  over.** ⚠ Other sessions share this machine — **stage explicit paths, never
  `git add -A`** — and re-check `git log --format='%h %an %s' origin/main..main`
  immediately before pushing.
- ⚠⚠ **NEVER `git checkout` A FILE CARRYING UNCOMMITTED WORK.** Commit before
  mutating.
- **TWO VENDORED TREES — `src/common/` and `src/licensing/`.** ⚠⚠ **`src/common/`
  is NOT uniformly off-limits and this line used to say it was.** On 2026-08-29
  `ContextMenu.tsx` was ruled editable: it is pinned by no drift gate, and its own
  fork header says *"Sequence owns this copy and may diverge freely."* **The
  drift-gated files are the untouchable ones — check `chooserDrift.test.ts`
  before assuming either way.** `src/licensing/` is caught by nothing local and
  carried drift through two green gate runs.

## ⚠⚠ WHAT 2026-08-31's EVENING ADDED — six lessons, each paid for

**1. ⛔⛔ THE FIXTURE IS THE GAP, NOT THE ASSERTION — FIVE TIMES IN ONE DAY.**
Every fixture in this tree gives a row **at most one predecessor**, so every site
combining two bounds was free to be wrong. `demoSheet()` **hides 22 columns**, so
`hidden > 0` and `hidden >= 0` both fire. An empty assignments MAP makes both
readings agree. A **currency-only** sheet cannot tell "all numerics are money"
from "the money column is money". Hour precision was tested and **every test
asserted a DAY**. ⚠ **When a mutant survives, suspect the fixture first.**

**2. ⛔⛔ A TEST THAT PASSES IN BOTH STATES IS NOT A TEST, AND I WROTE THREE.**
Each was caught by its own control, never by review. **Run the mutation you
claim to have killed.** If it still passes, you have written a sentence, not a
guard.

**3. ⚠⚠ ECHOING AN EXIT CODE IS NOT READING IT.** `npm test; echo $?; git commit`
committed against a RED tree — `&&` is the difference. And **`tsx` does not
typecheck**: two wrong argument types and a wrong enum value RAN instead of
failing. `tsc -p tsconfig.test.json` caught all three. ⚠ **A cast is a claim
rather than a check** — `as DrawOp` hid a wrong discriminant twice.

**4. ⚠⚠ A NEGATIVE FROM A SEARCH WHOSE SCOPE YOU CHOSE IS A STATEMENT ABOUT THE
SCOPE.** "Not recoverable" was written into a live document after searching the
repo and the session scratchpads. The logs were in **`~/.cache/s8/`**.

**5. ⚠⚠ DRIVING FINDS WHAT NO TEST CAN, AND THE THIRD ONE WAS PROSE.** Building
two settings groups shrank a list from four items to two and turned a `", "`
join into a grammatical error. **A string can be grammatical to a matcher and
wrong to a reader.** ⚠ The same defect class appeared twice more the same hour in
the ENGINE, where warnings are DATA and a test could reach them — **put
user-facing prose where a test can see it.**

**6. ⛔⛔ AN APPIMAGE BUILD IS NOT BYTE-DETERMINISTIC.** Four builds of identical
source gave four sha256s and two sizes. **"We can always build it again" is
FALSE**: a tagged artefact can only be re-approximated. That is why
`~/Dev/sequence-artefacts-0.5.0-beta.2/` exists.

## ⚠⚠ The four things that actually cost time here

**1. PROVE THE INPUT ARRIVED BEFORE READING THE ANSWER.** This appeared in THREE
costumes on 2026-08-29 alone and every one read as green: a test whose "it was
refused" assertion passed over a handler that **never ran** (zod rejected an
invented id first, so the error field was empty); `elementFromPoint` reporting a
COVERED element as topmost, because `.tooltip` is `pointer-events: none` and it
answers *what receives the pointer*, not *what is painted*; and a mutation that
**did not actually remove the thing** it claimed to, so the sweep's silence meant
nothing. ⚠ Earlier: four dead-looking chords where the keystroke never reached
the page.

**2. A NEGATIVE FROM ONE PROBE IS NOT A MEASUREMENT.** `ls` on one path answered
"absent" four times and I **committed, pushed and told a peer** that a file
existed in no sibling. It is in all five — they keep it at `src/ui/common/`, we
moved ours. ⚠ A peer made the mirror error the same hour: a positive from one
read. **Give a negative a second differently-shaped probe, exactly as you would
give a sweep a known positive.**

**3. EVERY SWEEP MUST RE-FIND A KNOWN POSITIVE, AND THE CONTROL OFTEN LIVES IN
THE PREVIOUS COMMIT.** Of four sweeps on 2026-08-29, **one first version was
wrong three ways and six of its seven findings were extraction faults** — it
scraped labels out of object literals, and was blind to a set defined by
`.filter()` because **a COMPUTED set has no literal to scrape**. The fix each
time: **read the real values at runtime, never retype or scrape them.**

**4. PRICE THE FIX BEFORE BELIEVING THE FINDING.** Ruling H died there: the
"defect" was a comment claiming an overlay sits *over everything* while its
z-index sat low — and raising it would have rendered the save chooser
**underneath the preview**, breaking export. ⚠ **A comment claiming primacy is
not a bug.** The genuine one next to it was real for a different reason: a value
overridden **INLINE**, where the stylesheet a guard reads cannot reach it.

⚠ **A GREEN SUITE IS NOT A WORKING FEATURE.** `.claude/skills/run-sequence`
cannot run (Playwright absent by decision). ⚠⚠ **The Browser pane reports
viewport 0×0, `resize_window` does not change it, and it delivers NO INPUT** —
see the non-negotiable above. **Read the DOM and computed styles instead**, fetch
a source file through the dev server to check what ships, and **go to the desktop
rig for anything about INTERACTION**.

⛔⛔ **THREE SUSPECTED DEFECTS WERE CHASED ON 2026-09-01 AND NONE IS REAL.** They
are written up in `NEXT_SESSION_LOCAL.md` so they are recognised rather than
re-chased: **`Esc` in the grid makes the whole schedule vanish** — that is
`keymap.md`'s Esc ladder rung 4, `api.removePanel(active)`, ruled 2026-08-27, and
it is not a toggle; **`Ctrl+1` does not bring it back** because Grid/Gantt/Board/
Calendar are view MODES inside that panel and **the RAIL reopens it**; and a
synthetic `dblclick` binding an editor to another row's Task name **did not
reproduce with real input**.

⚠ **A value can have fewer PRODUCERS than its clause names**, and that shape
defeats every ordinary sweep: the value has readers, the tests are green, and an
exhaustive roadmap note can declare two *other* gaps in the same feature and miss
it. That is how §13.5's filter subscriptions sat unreachable. ✅ Now gated by
`enumDoors.test.ts`.

⛔ **Do not build the partial-verb sweep as a gate** — run 2026-08-29, 22
candidates, **0 real**, control passing. All 22 are legitimate. It is recorded as
a dead end so nobody builds it twice.

**Ask me what to pick up, with options, before starting anything substantial.**
