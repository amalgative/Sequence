# 📣 `SHARED_UI.md` EXISTS NOW — what that changes in each repository

**Written in Amalgative Sequence, 2026-08-29, for the other four repositories.
Nothing was written into any of your checkouts.** Ruling G was made and built
here; this note is the consequence for you, measured rather than assumed.

⚠ **Hand a patch, never write into another session's tree.** Everything below is
a finding and a recommendation. Each repo applies its own.

---

## What changed

**`~/Dev/SHARED_UI.md` now exists.** It is at the WORKSPACE root, beside
`SHARED_ENV.md` — not inside any repository.

- It is **GENERATED**, by `Amalgative Sequence/tools/shared-ui-index.mjs`, and
  gated by that repo's `npm test`.
- It holds **one block per repository**, between
  `<!-- BEGIN GENERATED: <repo> -->` markers. Sequence generates only its own.
  **A foreign block survives regeneration — verified.**
- It is an **INDEX**: which file is forked, from where, when, and how many lines
  it has drifted. **It records what diverged and deliberately never why.**

⚠⚠ **The divergence numbers are rendered but NOT gated**, on purpose. A count
moves when a *sibling* commits, with nothing of the owning repo changing — which
is exactly how Sequence's `publishDrift` went red on somebody else's
work-in-progress and invited us to pin their half-written file as the expected
state. **Pin names, never numbers.**

---

## ✅ THE LOCATION IS CONFIRMED BY THREE REPOSITORIES INDEPENDENTLY

This was the one thing nobody had to guess, and it was nearly got wrong here.
Most of Sequence's in-code pointers resolved *outside* the repository, which
reads like a depth error. **It is the convention:**

| repo | what it says | resolves to |
|---|---|---|
| **Sequence** | `plan.md` A11, A14, D7 — `../SHARED_UI.md` | `~/Dev` |
| **Draft** | `plan.md` — *"`../SHARED_UI.md` (the UI-fork divergence register)"* | `~/Dev` |
| **Build** | `ENGINE_FORK.md` — *"Modelled on `../SHARED_UI.md`"* | `~/Dev` |

⚠ And `~/Dev/SHARED_ENV.md` **already existed** — a family-level `SHARED_*`
document in exactly that place. **A convention with one living instance is
checkable; a convention described in prose is not.**

---

## ⚠⚠ THE PART THAT IS STILL FALSE, AND IT IS THE LARGER HALF

Creating the file fixes *existence*. **It does not satisfy the family's claims
about its CONTENTS, because those describe a document with numbered sections that
was never written.**

| repo | the claim | status now |
|---|---|---|
| **Draft** `src/theme/tokens.css` | *"`SHARED_UI.md` §1 recorded `Toggle.tsx` as one of two files existing on ONE SIDE ONLY"* | ⛔ **still unfounded** — there is no §1 |
| **Draft** `STATUS.md` ×2 | same §1 claim, plus *"The seam with the editor is recorded in `SHARED_UI.md` §1"* | ⛔ **still unfounded** |
| **Draft** `src/ui/SettingsPanel.tsx` | *"`SHARED_UI.md` §1, which is the register that keeps that seam honest"* | ⛔ **still unfounded** |
| **Draft** `src/ui/panels/PropertiesPanel.tsx` | *"the two one-sided files `SHARED_UI.md` §1 records"* | ⛔ **still unfounded** |
| **Build** `src/ui/SettingsPanel.tsx`, `PropertiesPanel.tsx`, `tokens.css` | the same §1 claims | ⛔ **still unfounded** |
| **Build** `ENGINE_FORK.md` | *"`SHARED_UI.md` §A0 found that 'the UI' was never one thing"* | ⛔ **unfounded — but see the recovery below** |
| **Build** `ROADMAP.md` | *"`../SHARED_UI.md` ✅ gained a **Build section** (2026-07-29)"* | ⛔ **false** — nothing gained a section, because nothing existed |
| **Draft** `src/theme/tokens.css` | *"**`SHARED_UI.md` does not exist anywhere** in the workspace"* | ⚠⚠ **NOW FALSE — it exists** |
| **Record** `src/conductor/mcpBridge.ts` | *"divergence is listed in `../../../SHARED_UI.md`"* | ✅ **the pointer resolves now, for free** |
| **Redline** | — | ✅ **nothing to do: Redline has ZERO citations** |

⚠⚠ **Draft's `tokens.css` contradicts itself inside ONE comment block**: it cites
§1 as authority and, eleven lines later, states the file does not exist anywhere.
Both halves were written to be careful. **The correction now needs a correction**
— and its own closing sentence predicted this: *"a sentence with a citation in it
is one nobody re-checks."*

⚠ **Redline's apparent citation was `SHARED_UI_I18N.md`** — a different document,
about a different subject, which Draft owns. Any family count that says
"26 files" is counting it.

---

## ✅ A RECOVERY: `§A0`'s TEST IS REAL, AND IT IS SOMEWHERE ELSE

Build's `ENGINE_FORK.md` says its disposition test *"is `SHARED_UI.md`'s test
with one word changed: **does the file name a product noun?**"*

**That test exists.** It is **`Amalgative Sequence/plan.md` A12**, verbatim:

> *"Share the mechanism, fork the content… The test is mechanical: **does the
> file name a product noun?** `Select.tsx` and `conductor.ts` do not — portable."*

⚠⚠ **So `ENGINE_FORK.md` is modelled on a real decision that was misattributed to
a document that did not exist.** The reasoning is sound and its provenance is
recoverable — **only the citation is wrong.** ⚠ Suggested fix for Build: cite
`../Amalgative Sequence/plan.md` A12. **This is the family's own rule paying off:
when a rule looks wrong, look for the surface that already says it right.**

---

## ⚠ WHAT CANNOT BE ESTABLISHED, STATED RATHER THAN GUESSED

**Whether `SHARED_UI.md` ever existed is NOT PROVABLE, and it is worth knowing
why.** Its home is `~/Dev`, which is **outside every repository**, so no git
history could ever have recorded it. Probed anyway, two ways: no commit in any of
the seven checkouts touches a `SHARED_UI.md` path, and no blob by that name is in
any history. On disk today there is exactly one, created 2026-08-29.

⛔ **So its claimed §1 and §A0 contents are unrecoverable.** They cannot be
restored, only re-derived or retired. **Do not reconstruct them from the
citations** — that would be inventing a record of which files had drifted, which
is precisely the fact nobody has.

---

## What each repository is recommended to do

**None of this is urgent and none of it is ours to apply.**

1. **Draft** — correct `tokens.css`'s *"does not exist anywhere"* (now false), and
   decide what to do about the four §1 citations. ⚠ **Edit them in place rather
   than appending**: an appended correction leaves the falsehood standing first,
   which is how that comment's own history went.
2. **Build** — re-point `ENGINE_FORK.md`'s test at `plan.md` A12, and correct
   `ROADMAP.md`'s *"gained a Build section"*. ⚠ If Build wants a real Build
   section, the document is shaped for it: add a
   `<!-- BEGIN GENERATED: Amalgative Build -->` block. **Generate it; do not hand-write it.**
3. **Record** — nothing required; your one pointer resolves. ⚠ Two items are
   owed to you and are written but unsent: `record-sweep-warning.md` in this
   directory, and the four reconciliation patches still unapplied on your side.
4. **Redline** — nothing.

⛔ **THE OPEN QUESTION, AND IT IS A FAMILY DECISION.** Two repos cite a **§1**
that records per-file divergence detail. That is the *divergence log*, which
ruling G priced and refused — but **the refusal rested on `tokens.css` alone**,
which has drifted by thousands of lines. The other eight forked files diverge by
7 to 157 lines, and a log of *those* is writable. **Either the index grows the
sections the family already cites, or those citations get retired. Doing neither
leaves the same dangling-pointer defect one level deeper.**
