# Reconciliation — patches written HERE, to be applied ELSEWHERE

> ⚠⚠ **CORRECTION, 2026-08-30 — READ BEFORE THE TABLE BELOW.** Redline MERGED
> `fix/plot-drift-gate` into `main` (`9f983aa`). All four guards are on its `main`,
> our `publishDrift` pin for Redline is **empty**, and every "NOT merged / 0 of 4"
> sentence in this file was true when written and is not now. **This file is a
> dated record; it is corrected here rather than rewritten.**

⚠⚠ **NOTHING IN THIS DIRECTORY HAS BEEN APPLIED, AND NO SESSION MAY APPLY IT.**
Written 2026-08-29. **Hand a patch; never write into another session's checkout.**
Both target repositories had a live session when these were written — Draft with
uncommitted `NEXT_SESSION.md` / `STATUS.md`, Redline on the branch
`i18n/portable-text` with `src/version.ts` modified.

⚠ The shape is Record's: it wrote and verified its `reconciliation/` patches and
never applied them, and every one still applied cleanly days later.

---

## ⚠⚠ RE-MEASURED 2026-08-29 (later) — RULING D HAS INVERTED. READ THIS FIRST

**Everything below this section was true when written and is now partly stale.**
Re-measured against the siblings' actual refs, not their working trees.

| repo | state NOW | what our patch is worth |
|---|---|---|
| **Redline** | ✅✅ **APPLIED — Luke ruled, and it is committed and PUSHED** as `12c9c6d` on `fix/plot-drift-gate`. All four guard markers present. ⚠ **NOT merged**: `main`, `origin/main` and its checked-out `i18n/portable-text` are all **0 of 4** | **Delivered. Ruling D's Redline half is CLOSED**, pending only a merge |
| **Draft** | `main` has **orphan-sig** (its own) **and its own name rule**, `VERSIONS_IN_NAME = /\d+\.\d+\.\d+/g` from `57612a0`. Genuinely lacks **partial-set** and the **`cutAt` mtime** half | **Partially owed — and the recommendation below has CHANGED** |
| **Sequence (us)** | ⛔⛔ **OUR OWN NAME RULE IS DEFECTIVE** — see below | **A fix is owed HERE, not just there** |
| `sequence-publishdrift-companion.patch` | ⛔ **STALE — DO NOT APPLY AS IS** | Rewrite required |

### ⛔⛔ OUR `name-mismatch` GUARD REFUSES A LEGITIMATE macOS RELEASE

**Found by Redline the moment the patch landed there — its test went red on the
filename.** Reproduced here against our own `tools/publish.mjs` rule:

```
accepted  Amalgative Sequence_0.5.0_amd64.deb
accepted  Amalgative Sequence_0.5.0_amd64.AppImage
REFUSED   Amalgative Sequence_x64.app.tar.gz       <- Tauri's macOS UPDATER bundle
REFUSED   Amalgative Sequence_x64.app.tar.gz.sig
REFUSED   Amalgative-Manage_0.1.0_amd64.deb        <- correct, the 2026-08-26 defect
```

The clause is `!name.includes(conf.version)`. **Tauri's macOS updater bundle
carries no version token at all**, so a blanket rule judges it "from an EARLIER
BUILD" and `publish` exits 1. ⚠ **Latent here only because we build Linux
today** — it fires on the first mac release.

⚠⚠ **This is the failure mode Redline warned about in the abstract an hour
earlier, arriving as a real defect in our own tool: *a release tool whose failure
mode is blocking a good release is worse than the leak it stops.*** And it is
Draft's mutation lesson (the first-token trap) in the opposite direction.

✅ **Redline's reconciliation is the fix, and it keeps our half that theirs could
not see:** the product-IDENTITY test is unchanged — it is what catches
`Amalgative-Manage_0.1.0` — and the version half becomes the TOKEN rule. *Collect
every `X.Y.Z` in the name; a name carrying none is never judged; a name carrying
some must include `conf.version`.* Reverting it fails two of their tests.

⚠ `PLATFORM_FAMILIES` does **not** have this problem — it skips a platform that
was never built. ⚠⚠ **But the two INTERACT: under the old rule a macOS-only build
is refused by the name check before the family check ever gets to be lenient.**

### ⚠ SO THE RECOMMENDATION FOR DRAFT HAS CHANGED

**Was:** *take name-mismatch and partial-set whole, and only the `cutAt` half of
stale-artefact.*

⛔ **Now: do NOT propagate `name-mismatch` at all.** Draft already has a name rule,
**theirs is the better one** — it is the token rule, so it does not refuse a
version-less filename — and ours carries the macOS defect. Propagating it would
export a defect into a repo that had already avoided it.

✅ **What is genuinely owed to Draft is `partial-set` and the `cutAt` mtime half**,
and the `cutAt` half remains **the only rule in the family that can see a
BETA-COUNTER bump**, because `tauri.conf.json` carries plain `0.5.0` for both
`beta.1` and `beta.2` and no filename rule can see that.

### ✅✅ DRAFT APPLIED IT — and its verification found three things ours did not

**Applied there as `c777dec` on Luke's word.** ✅ Our gate went RED exactly as
predicted, on exactly the one test, and the Draft companion is now applied here —
back to 2622/0/0.

⚠⚠ **`git apply --check` CLEAN IS NOT THE SAME AS "THE SUITE STAYS GREEN", AND
NEITHER OF US CHECKED IT.** Draft's apply turned **three of its existing tests
red**: their fixtures were AppImage-only, and an AppImage-only bundle is now an
INCOMPLETE Linux set, so each test stopped reaching the guard it was actually
about. **Nothing was wrong with the patch — the tests were built on a bundle shape
it now refuses.** ✅ The remedy is cheap and belongs in every future port:
**apply, run the TARGET repo's suite, revert.** ⚠ This is the second time today
that `git apply --check` has been mistaken for evidence of something it does not
measure; the first was reading it as *"the work is still owed"*.

⚠⚠ **CHECK IDENTIFIERS, NOT ONLY IMPORTS.** We verified `statSync`, `basename` and
`join` were imported in Draft's copy. **Draft checked the free bindings and found
our block also references `display`** — defined at its line 51, so fine, **but not
something `git apply --check` could ever have told either of us.** Our own sentence
— *an inserted block referencing a missing import applies cleanly and then throws
at runtime* — **is exactly as true of a missing BINDING, and we only checked half
of it.**

⚠⚠ **A LIMIT OF THE `cutAt` RULE, RECORDED RATHER THAN DISCOVERED: mtime is not
content.** Anything that touches `version.json` — a `git checkout`, a rebase, an
editor save — makes **every** existing artefact look older than the cut. ⚠ It
fails SAFE and the remedy is a rebuild, so it is not being changed; **but it is a
new way to stop a CORRECT release**, which is the exact cost this family spent the
day writing into four files. **Better written down than met.**

✅ **AND AN INDEPENDENT CORROBORATION, which is not the same as an echo.** On
Draft's real bundle, `cutAt` flags **exactly** the two stale `0.1.0` artefacts that
its own `VERSIONS_IN_NAME` flags — **one reads mtime, the other reads the
filename, and neither reads the other.** Two instruments agreeing by different
routes is evidence; two instruments sharing a source is not.

⚠ **Draft killed a mutant that is OURS by implication and it names a load-bearing
line:** removing `if (!present.length) continue;` makes `partial-set` refuse a
**macOS-only** release for failing to be Linux. **Verified present in our copy**,
with its reason inline. It now has a test pointing at it — in Draft.

### ⛔⛔ CORRECTION — DRAFT NEEDS A COMPANION TOO, AND I SAID IT DID NOT

**`sequence-publishdrift-draft-companion.patch`.** I told Draft that applying its
patch would not turn this repo's suite red. **That was wrong**, and I checked it
only after sending. `publishDrift` asserts `deepEqual(missing, pinned)` — **strict
in BOTH directions** — so the moment Draft gains `partial-set` and the `cutAt`
half, `missing` becomes one entry against a pin of three and the gate goes red in
the direction its own message calls *GOOD NEWS*.

⚠ **There are now TWO companions and they are deliberately separate**, because
they are gated on two independent events: Redline's branch MERGING, and Draft
APPLYING. One patch covering both would go red for whichever happened first.

⚠⚠ **`name-mismatch` stays in Draft's `lacks` PERMANENTLY, and the patch says so
in the code.** It is the one gap here ruled never to close. **An exemption list is
only honest if the entries nobody intends to close say so** — otherwise the next
reader meets it as work owed, which is this repo's most expensive documented
failure.

⚠ Break-tested: applying it today fails exactly the Draft test (2621/1); reverting
restores 2622/0. **So it is gated on Draft's action, not on the calendar.**

### ✅ DRAFT'S PATCH IS REGENERATED — two guards, not three, and DRIVEN not assumed

`draft-publish-guards.patch` was rebuilt from **Draft's own `main`**, not edited
as a diff, so the result is verifiable rather than hand-patched. **108 inserted
lines, `git apply --check` clean against Draft's current `main`.**

| guard | in the patch? | why |
|---|---|---|
| `partial-set` | ✅ | genuinely absent there, no equivalent |
| `stale-artefact` (`cutAt` mtime) | ✅ | **the only rule in the family that can see a BETA-COUNTER bump** — `tauri.conf.json` carries plain `0.5.0` for both `beta.1` and `beta.2`, so no filename rule can |
| `name-mismatch` | ⛔ **DROPPED** | Draft already has a token-based name rule (`VERSIONS_IN_NAME`), **theirs is the better one**, and ours refused a legitimate macOS release. Propagating it would export a defect into the repo that avoided it |

⚠ It inserts **ahead of the SigV4 section**, which is where Redline's port went
and why that one applied clean through a rewrite of the upload loop.
⚠ `statSync`, `basename` and `join` are all already imported in Draft's copy —
**checked, because an inserted block referencing a missing import applies cleanly
and then throws at runtime.**

**DRIVEN AGAINST THE PATCHED SCRIPT from fabricated app roots** — nothing was
written into Draft:

| fixture | patched | unpatched (control) |
|---|---|---|
| AppImage only, `targets: "all"` | ⛔ **refused** — *"this is a Linux build and it is INCOMPLETE - 2 of 3 formats are missing"* | ✅ passes both guards |
| complete Linux set, newer than the cut | ✅ passes both, then stops at Draft's OWN unsigned check | same |
| complete set built BEFORE the cut | ⛔ **refused** — *"3 artifact(s) were built BEFORE 0.5.0 B2 was cut"* | ✅ passes both guards |

⚠⚠ **THE CONTROL IS THE HALF THAT MATTERS: unpatched Draft never emits
`INCOMPLETE` or `built BEFORE` for either bad bundle.** It stops at its own
orphan-`.sig` refusal. So both guards are genuinely additive.

⚠ **Draft's pass/fail does not move, and saying otherwise would overstate it** —
it is already blocked by the unsigned check. **What changes is WHICH defect is
named, and how early.** That was true of the original patch and is still true.

### ✅ THE COMPANION PATCH IS REWRITTEN — and it now changes ONLY Redline

**The old one emptied BOTH `lacks` lists.** Only Redline converged, so that would
have asserted Draft lacks nothing while Draft still lacks two guards — **an
exemption list excusing something real, which is the hole its own shrinking half
exists to prevent.** It also claimed Redline's copy was *"byte-identical to
ours"*, which the name-rule reconciliation makes false.

✅ **Regenerated.** Draft's entry is untouched, because its pin is still accurate:
it lacks our three markers, and its own `VERSIONS_IN_NAME` was already recorded
under `gained`. Redline's entry becomes `lacks: []`, gains a `gained` row for its
`unsigned` check — **measured, not assumed: that is the one top-level constant
its converged copy has and ours does not** — and its note records that the copy
is **NOT byte-identical and that the difference travelled BACK to us.**

⛔⛔ **DO NOT APPLY IT UNTIL REDLINE'S PORT IS ON THE BRANCH ITS `HEAD` POINTS
AT.** The port is committed and pushed to `fix/plot-drift-gate`; `main`,
`origin/main` and the checked-out `i18n/portable-text` are **all 0 of 4**.
⚠ **Break-tested in exactly that direction:** applying it today fails precisely
the two Redline tests (2620/2), and reverting restores 2622/0. **So it is not a
no-op, and it is correctly gated on the merge rather than on the calendar.**

### ⚠⚠ THE INSTRUMENT LESSON, AND IT IS THE ONE TO CARRY

**`git apply --check` still passes on the Redline patch, and that is NOT evidence
the work is owed.** It is a fact about the checked-out branch, which never
received the port. **A clean apply-check reads exactly like "still required" and
is a different claim** — the same shape as a skipped cross-repo test reading
green. Ask *which ref*, then ask *what does it contain*.

⚠ And `main`, not `HEAD`, is the ref that means **landed**: Redline's port is
committed, pushed, and invisible at `HEAD`.

⛔ **BUILD IS OUT OF SCOPE — STOP CARRYING IT.** Luke ruled on 2026-08-29 that
development on Build is **STOPPED** until Draft reaches 1.0+, and it may restart
from scratch. It is not an open routing gap and re-raising it costs everyone time.

---

## What these are — ruling **D**

`NEXT_SESSION.md`'s queue, item **D**: *propagate `publish.mjs`'s three guards to
Redline and Draft — both can still publish a dead product name, a partial
platform set or a pre-cut bundle.*

| file | target | effect |
|---|---|---|
| `redline-publish-guards.patch` | `Amalgative Redline` `tools/publish.mjs` | +184 lines — **all four** guards |
| `draft-publish-guards.patch` | `Amalgative Draft` `tools/publish.mjs` | +151 lines — **three** guards (it already has orphan-`.sig`) |
| `sequence-publishdrift-companion.patch` | **THIS repo**, `src/publishDrift.test.ts` | empties both `lacks` lists — see the coupling below |

Both sibling patches were checked with `git apply --check` **in their own target
repositories** and apply cleanly.

---

## ⚠⚠ THE GUARDS ARE NOT THEORETICAL — BOTH FIRE ON THE BUNDLE SITTING THERE TODAY

**Measured 2026-08-29**, by running the ported script from each sibling's own
working directory with `--dry-run`, which mutates nothing. **Nothing was written
to either checkout.**

| repo | `publish:dry` BEFORE | `publish:dry` AFTER | what the new guard caught |
|---|---|---|---|
| **Redline** | **exit 0** — would publish | **exit 1** | **partial-set.** Its bundle holds `.AppImage` only; `.deb` and `.rpm` are absent, with `targets: "all"` in `tauri.conf.json` |
| **Draft** | exit 1 (its own unsigned-target check) | **exit 1** | **name-mismatch**, and it fires EARLIER. `Amalgative Draft_0.1.0_amd64.deb` and `Amalgative Draft-0.1.0-1.x86_64.rpm` are from **0.1.0** while `tauri.conf.json` says **0.5.0** |

⚠⚠ **Redline is the serious one, because it is the one that changes a PASS into a
FAIL.** Today `node tools/publish.mjs --dry-run` in Redline exits 0 and offers to
write `versions.json` with *"1 download(s) for redline"*. ⚠ **The site already
disagrees with that:** `amalgative.com/software/redline/index.html` explains to
the reader that *"AppImage updates itself from within the application. **.deb and
.rpm do not.**"* — a paragraph about two formats the bundle does not contain.

⚠ **Draft's pass/fail does not move, and saying otherwise would overstate this.**
It is already blocked by its own check. What changes is **which** defect gets
reported: fix the signing and Draft would publish two nine-month-old `0.1.0`
binaries under the `draft/0.5.0-beta.1/` URL, and no guard it had would say a
word. That is Sequence's own 2026-08-26 defect, and it was live in Draft.

### ⛔⛔ DRAFT FIXED THIS ITSELF, HOURS LATER — READ THIS BEFORE APPLYING ITS PATCH

**Draft's session measured the same defect independently and landed its own guard
in `57612a0`** (local, unpushed). ⚠ **Its patch still applies cleanly**, checked
after that commit — **but applying it now gives Draft TWO overlapping
stale-artefact checks.**

| | ours (`draft-publish-guards.patch`) | Draft's `57612a0` |
|---|---|---|
| shape | filename must contain `conf.version`, plus an mtime-vs-`version.json` check | collects **every** `\d+.\d+.\d+` token in the name and asks whether any is this version |
| marker | `PRODUCT_IN_NAME` / `cutAt` | `VERSIONS_IN_NAME` |
| ⚠ theirs is better on | a `productName` containing digits — *"Amalgative Draft 2.1.0"* puts a version-shaped token ahead of the real one, and a first-token rule would **refuse a correct build** | |
| ⚠ ours is better on | the **beta-counter** case: `tauri.conf.json` carries plain `0.5.0` for both `beta.1` and `beta.2`, so no filename rule can see a counter bump — only the mtime check can | |

⚠⚠ **They are complementary, not duplicates, and neither subsumes the other.**
**The honest recommendation is: do NOT apply our stale-artefact hunk to Draft
verbatim.** Take our **name-mismatch** and **partial-set** guards, and take the
`cutAt` mtime check *only* — Draft's `VERSIONS_IN_NAME` already covers the
filename half better than ours does. ⛔ **That is a judgement, and ruling D is
Luke's; the patch is left whole rather than pre-split so the decision is visible.**

⚠ Their stated limit is worth carrying: **no filename rule can see a stale
artefact of the SAME version**, because nothing in a Tauri bundle name records
which build produced it. Cleaning `bundle/` before a release build is what closes
that, and no tool here can enforce it.

⚠ **Whether Redline's partial set is a defect or a deliberate AppImage-only
release is NOT a session's call.** The evidence above is what there is; the
ruling is Luke's. **If it is deliberate, the guard is still right and the fix is
to build the other two formats or scope the family — not to drop the guard.**

---

## ⚠⚠ THE PORT IS VERBATIM, COMMENTS INCLUDED — and that was forced, not lazy

The docblocks carry **Sequence's** incidents: the `Amalgative Manage` →
`Amalgative Sequence` rename that produced the stale `.deb`, and the
`0.5.0-beta.2` cut that produced the pre-cut bundle. Reading those inside
Redline's file is odd, and rewording them per repo was considered and **rejected
on a measurement**:

⚠⚠ **`src/publishDrift.test.ts`'s `surplus` check compares RAW lines, not
comment-stripped ones.** It asks *"which of the sibling's lines appear NOWHERE in
ours"*. Every reworded comment line would therefore register as **fresh
divergence**, and the gate written to end this fork would go red for the act of
converging. **The `lacks` half strips comments; the `surplus` half does not** —
they are not symmetric, and only one of them constrains a port.

⚠ So the shared tool keeps a shared incident log. `publish.mjs`'s own header says
it is *"vendored into three repositories"*; this is what that costs. **Recorded
as a decision so the next person does not re-derive it and reword them.**

---

## ⛔⛔ THE COUPLING — APPLYING EITHER SIBLING PATCH TURNS **THIS** REPO'S SUITE RED

**This is by design and it is the gate working, but it is a trap if you meet it
without warning.** `src/publishDrift.test.ts` pins the divergence with a
**shrinking-direction half**: it fails when a listed gap **closes**. Apply
Redline's patch and `npm test` here fails with

> ✅ GOOD NEWS, AND THE LIST IS NOW STALE. Redline has GAINED: …

⚠ **`npm test` is this repo's release gate**, so this is not cosmetic.

**Apply `sequence-publishdrift-companion.patch` in the same change as the sibling
patches.** It empties both `lacks` lists and edits the docblock's three bullets
into the past tense rather than appending a retraction beneath them — *when a
comment goes stale, EDIT it*, this repo's own rule, broken often enough to be
worth naming here.

⚠⚠ **The companion assumes BOTH sibling patches land.** If only one does, empty
only that sibling's `lacks` — the test's failure message names exactly which
entries to remove, so it will tell you.

### ⚠ How far the companion was verified, stated exactly

- ✅ `git apply --check` — applies cleanly to this repo.
- ✅ Its new pins were checked by **replaying the test's own comparison logic**
  against the ported files: both `lacks` lists resolve to empty, Redline's
  surplus to 0, and Draft's to the **same 7 lines already pinned** — its updater
  table, which is the deliberate divergence and is untouched. ⚠ The pinned list
  was read out of the companion file programmatically, **never retyped**: a probe
  that transcribes a table invents findings, and this repo has that on record.
- ✅ **AND IT IS NOW VERIFIED BY ACTUALLY RUNNING `npm test`** — this said it
  could not be, and that was a limit of the first attempt rather than of the
  problem. A throwaway workspace was built where the siblings **resolve**: two
  minimal git repos holding `tools/publish.mjs` at their real `HEAD`, with our
  patches applied **and committed** (the gate reads `git show HEAD:`, so applying
  to a working tree would have proved nothing), plus a copy of this repo with the
  companion applied.
  **Result: all four `publishDrift` tests report `ok` — not `skip`.**
  ⚠⚠ **AND THE DOCUMENTED TRAP SHOWED UP AND WAS READ: `# skipped 14`.** Fourteen
  *other* cross-repo checks skipped in that workspace. **Read the skip count, not
  just the fail count** — had the drift tests been among them, this would have
  read green for the wrong reason.
  ⚠ One unrelated failure, and it is the synthetic workspace rather than the
  patch: `licensingVendorDrift` refuses because `amalgative-support` is absent
  while other siblings are present — **that guard correctly declines to skip when
  the shape looks like a rename rather than a bare clone.** It is a guard working,
  not a defect.

---

## ⚠ What these patches do NOT do

- **They do not close the class.** `publishDrift.test.ts` compares four named
  guards and a line set — **not behaviour**. A guard could be present and broken
  and everything here stays green. It raises the floor.
- **They do not touch Draft's updater table**, which is ahead of ours and stays
  that way. Porting it here on 2026-08-28 took `publish:dry` from exit 0 to exit
  1 on the live `0.5.0-beta.2` artefacts and was **backed out on the
  measurement**. ⚠⚠ **A verbatim convergence in that direction would have broken
  a shipping release** — which is the reason this file insists on the before/after
  table above rather than an argument.
- **They do not propagate anything themselves.** Publishing into another repo is
  a ruling.

---

# ⚠⚠ SEPARATE — A WARNING OWED TO `Amalgative Record`

**Not a patch. A message, and it is the higher-value item of the two.**
See `record-sweep-warning.md` beside this file.

`sweep.mjs --write` **will corrupt any repo using the licensing role
vocabulary.** `Editor` is a **ROLE** in this family — *"holding **Editor rights**
or above in Sequence consumes a Sequence seat"* — and it is **capitalised**, so
the tool's capitalised-only rule, which exists to dodge the lowercase-English
trap, **does not protect it**. `--write` would rename a permission level.

⚠ Sequence's live documents were therefore swept **by hand**.

⚠⚠ **AND THE MEASUREMENT INVERTED THE STANDING WARNING.** `NEXT_SESSION.md` says
*"`support`, `Draft` and `Redline` are unswept and **may carry the same
vocabulary**"* — measured across every `.md` file the tool walks in all seven
checkouts, **that is FALSE for all three: they carry ZERO.** The three genuine
role usages are **all in Sequence**, the one repo already swept by hand.

⚠⚠ **The sharper finding is that the tool's safety model cannot express the fix.**
`spec.md` §16.4's superseded row holds **both meanings in one line** — a product
reference that SHOULD be renamed and a role that must not be — so *skip the line
whole and report it*, which is the tool's entire guarantee, has no correct
setting. **Demonstrated on copies; nothing was written to any repository.**

---

## ⛔⛔ RE-MEASURED 2026-08-29 (later) — REDLINE HAS ALREADY PORTED ALL FOUR, ON A BRANCH

**Read this before applying `redline-publish-guards.patch`.**

`Amalgative Redline` commit **`12c9c6d`** — *"Port Sequence's publish guards, and
reconcile the rule they disagreed with"* — carries **all four guards**, and it is
**PUSHED**, to `origin/fix/plot-drift-gate`.

⚠⚠ **BUT IT HAS NOT LANDED.** That branch is not merged: Redline's `main`,
`origin/main` **and** its checked-out `i18n/portable-text` all carry **0 of 4**.
So the hole is still open on the branch that ships, and the fix already exists
beside it.

| what I checked | answer |
|---|---|
| `git apply --check` on our patch | ✅ still applies |
| does that mean it is still NEEDED? | ⛔ **No** |

⚠⚠ **`git apply --check` PASSING IS A FACT ABOUT THE WORKING TREE, NOT ABOUT
WHETHER THE WORK IS OWED.** Redline's working tree is on a branch that never
received the port, so our patch applies to it perfectly — **and applying it would
duplicate a pushed branch.** A clean apply-check reads exactly like *"still
required"* and is not the same claim.

**What this leaves for Luke, and it is a smaller decision than it was:** merge
`fix/plot-drift-gate`, or apply our patch, **not both**. ⚠ Their commit message
says it *"reconciles the rule they disagreed with"*, so their port is not
byte-identical to ours — **read that reconciliation before choosing**, because
whichever lands becomes the shared copy.

⚠ **Draft is unchanged by this**: 1 of 4 (its own orphan-`.sig`) on `HEAD`,
`main` and `origin/main` alike, so the recommendation above still stands there.

### ⚠ And a correction to our own drift gate's reasoning

`publishDrift.test.ts` was changed earlier today from reading a sibling's WORKING
TREE to reading its committed **`HEAD`**, argued as *"what has this sibling
LANDED?"*. ⚠⚠ **`HEAD` is not "landed" — it is whichever branch happens to be
checked out**, and Redline is proof: its port is committed and pushed while its
`HEAD` shows none of it. **`main` is the ref that means landed.**

⚠ **Measured before changing anything: it makes no difference today** — `HEAD`,
`main` and `origin/main` agree for both siblings — so the pin is accurate and the
gate is not lying. **Recorded as a reasoning error rather than patched on a
guess**, because the change would be invisible in the suite and is therefore
exactly the kind that gets made for the wrong reason.
