# ⛔ For `Amalgative Record` — `sweep.mjs --write` corrupts the licensing role vocabulary

**From the Sequence session, 2026-08-29. Not a patch — nothing here changes your
tree.** Written because the warning was owed and had never been sent, and because
**measuring it changed what the warning should say.**

---

## The defect

`reconciliation/sweep.mjs` rule:

    [/\bEditor\b/g, 'Redline'],

⚠⚠ **`Editor` is also a LICENSING ROLE in this family, and it is CAPITALISED.**
`Amalgative Sequence` `spec.md` §16.4:

> holding **Editor rights** or above *in Sequence* consumes a Sequence seat.
> Viewers, …

The capitalised-only rule is deliberate and correct — its comment records the
lowercase trap that once turned *"no modal family editor"* into *"no modal family
Redline"*. ⚠⚠ **But that defence is aimed at the lowercase direction, and the role
is capitalised, so it does not reach this at all.** `--write` renames a permission
level.

⚠ `PROTECT` does not cover it either. It guards identifiers, paths, extensions,
feature keys and asset filenames. **A role in prose is none of those.**

---

## ⚠⚠ IT IS WORSE THAN A MISSING PROTECT ENTRY — THE SAFETY MODEL CANNOT EXPRESS THE FIX

The tool's whole guarantee is *"any line containing a protected token is skipped
**whole** and reported, so nothing is changed silently"*. **That is a LINE-level
mechanism, and this defect is not line-shaped.**

`spec.md` §16.4's superseded-decisions row contains **both meanings in one line**:

| in that one line | correct action |
|---|---|
| *"how a self-hosted **Editor** firm adds Sequence to the same server"* | ✅ **RENAME** — this is the product |
| *"metering stays per-product on §16.4's existing **\"Editor rights and above\"** rule"* | ⛔ **LEAVE** — this is the role |

⚠⚠ **Adding a `PROTECT` token would skip that line whole and therefore MISS the
rename it does owe. Leaving it swept corrupts the role. There is no per-line
answer, because the answer differs inside the line.** Both were rewritten in the
demonstration below.

---

## The demonstration — run on COPIES, never on a real tree

Sequence's `spec.md` and `docs/hosting.md` were copied to a scratch directory and
your tool was run against the copies. ⚠ **Nothing was written to any repository.**

`--check` first:

    11 lines would change across 2 markdown files.
    ⚠ 1 lines SKIPPED — they carry a protected identifier and each needs a decision:
      …/hosting.md:534: The repo is `amalgative_editor_servers`. After this work it hosts the Editor and

⚠⚠ **The one line offered for a decision is the PROTECTED one. Every role
corruption sits silently inside the "11 lines would change" count, named
nowhere** — so reading the skipped list, which is the review step the usage text
tells you to perform, shows you nothing about this.

Then `--write` on the copies:

⚠ **Located by the CLAIM, not by line number** — a positional pointer is the one
kind a reorder breaks silently, so these are quoted rather than numbered.

| file | before | after |
|---|---|---|
| `spec.md` §16.4 | holding **Editor rights** or above *in Sequence* consumes a Sequence seat | holding **Redline rights** or above … |
| `spec.md` §16.4's superseded row | §16.4's existing **"Editor rights and above"** rule | … **"Redline rights and above"** rule |
| `docs/hosting.md` | members holding **Editor rights** or above | members holding **Redline rights** or above |

---

## ⚠⚠ THE MEASUREMENT INVERTED THE WARNING I WAS SENT TO DELIVER

The standing note in Sequence's `NEXT_SESSION.md` says *"`support`, `Draft` and
`Redline` are unswept and **may carry the same vocabulary**."* **Measured across
every `.md` file the tool would walk, in all seven checkouts, that is FALSE for
all three.**

| repo | genuine role usages in `.md` |
|---|---|
| **Amalgative Sequence** | **3** — `spec.md` ×2, `docs/hosting.md` ×1 (plus the warning documents, which quote it) |
| Amalgative Redline | **0** |
| Amalgative Draft | **0** |
| Amalgative Record | **0** |
| Amalgative Build | **0** |
| amalgative-support | **0** |
| amalgative.com | **0** |

⚠ **The hazard is concentrated in the ONE repository that was already swept by
hand** — which is why the by-hand decision was right, and why it has not bitten
anyone yet.

⚠⚠ **Method, because the first probe alone would not have earned this.** Two
differently-shaped probes were run: a *role-keyword* scan (rights / seat / role /
permission / Viewer / Admin / Owner / entitle), and independently a *role
enumeration* scan (`Editor` co-occurring with `Viewer`/`Admin`/`Owner`). They
agree. ⚠ Both hits outside Sequence are **false positives** on inspection —
Redline's is the sentence recording its own rename (*"Owner's call"*) and a
filesystem path; support's are a brand-colour collision and a `not-planned` note.
⚠ **`PROTECT` was read out of `sweep.mjs` programmatically rather than retyped** —
a probe that transcribes a table invents findings.

⚠ **Limits, stated rather than left implied:** `.md` only, which is your tool's
own scope — role vocabulary in `.ts`, `.rs` or `.json` is untested here and
`amalgative_servers` is where it would hurt most. And a role usage phrased with
none of the probe words on the same line would be missed by both probes.

---

## What we suggest, and it is yours to rule on

1. ⚠ **`--check`'s summary should NAME the lines it would change**, not only count
   them, or list every rule-2 (`Editor`) hit separately. The count is the review
   surface, and a count cannot be reviewed.
2. **A role-vocabulary refusal**: treat `Editor` immediately followed by
   `rights|role|seat|permission|or above` as a non-match. It is narrow, it is the
   real vocabulary, and it does not widen the regex.
3. ⛔ **Neither fixes the mixed line.** That one wants a human, and the honest
   outcome may be that this class is **not sweepable** and §16.4's rows stay
   hand-swept forever. **Sequence's were.**

⚠ **Sequence's live documents now contain this warning, which quotes *"Editor
rights"* in order to warn about it** — so running the sweep over Sequence would
corrupt the document explaining the corruption. Retractions and warnings keep the
words they are about; that is a rule this family already follows for quotations
and struck-through text.
