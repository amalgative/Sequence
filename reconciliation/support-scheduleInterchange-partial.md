# `support-scheduleInterchange-partial.patch` — the registry gate is RED, and we turned it red

⛔ **NOT APPLIED, and no session here may apply it.** `amalgative-support` was
clean but sitting on **`claude/amalgative-docs-website-amxuvu`**, not `main`, so
another session is live in it. Hand a patch; never write into another checkout.

## What is wrong

`node site/verify.mjs` in `amalgative-support` **exits 1**, today, on a clean
tree — and it is our doing:

```
STALE ABSENCE CLAIMS:
  ! sequence.scheduleInterchange is "planned" and claims src/io/export/mspXml.ts
    does not exist — it is there now, in Amalgative Sequence.
    The entry and its published page are stale.
```

⚠⚠ **This is the cross-repo staleness probe working exactly as designed.** The
entry carried `absent: "src/io/export/mspXml.ts"` — a claim that the file did
not exist — and `ee7f765` created it. **A registry entry cannot go stale
silently while it carries a probe**, which is the whole argument for probes, and
this is the first time one has fired on us.

⚠ It also means the **published page is wrong right now**: `site/content/sequence/files.md`
renders `!status sequence.scheduleInterchange`, so amalgative.com is telling
readers schedule interchange is *planned* while half of it ships.

## What the patch does

`planned` → **`partial`**, because MS-Project-class schedule XML now reads AND
writes while XER has neither direction. It adds the two fields a partial owes:

- **`gap`** — what is still missing, and why it is the commercially important
  half.
- **`evidence`** — `src/io/export/mspXml.ts`, the file that made the old probe
  stale, now doing the opposite job.
- **`absent`** is REPLACED rather than deleted: `{ path: "surface.json", grep: "Xer" }`.
  ⚠⚠ **A probe that has come true must be replaced by one that has not**, or the
  entry goes back to being unwatched — `site/check.mjs`'s own reasoning about
  exemptions, and this repo's about stale exception lists. The new probe reads
  the ACTION CENSUS, so it comes true the moment an XER action is registered and
  cannot be satisfied by a comment or a document.

## How it was verified WITHOUT touching that checkout

`site/` and `docs/` were copied to a scratch directory, the candidate
`status.json` dropped in, and both gates run from the copy — `verify.mjs` takes
`--repos=`, so it still measured the **real** repositories.

| gate | before | after |
|---|---|---|
| `site/verify.mjs --repos=…` | **exit 1**, stale absence claim | **exit 0** — *"every substantiable claim is substantiated"* |
| evidence | 96 verified | **97 verified**, 0 failed, 0 unverifiable |
| states | 8 partial / 9 planned | 9 partial / 8 planned |
| `site/check.mjs` | exit 0 | **exit 0** — 125 entries well-formed |
| `git apply --check` | — | **exit 0**, and their tree was still clean afterwards |

## ⚠⚠ The first draft of this patch was REFUSED, and the reason travels

`site/check.mjs` carries the same rule as our `bundle-audit`: *"This
documentation does not name other companies' products — describe the behaviour
or the format instead."* My first draft named both scheduling products in the
`gap` and the `note`, and it was refused by name.

**The original entry had carefully avoided both, and the regression was mine.**
That is the THIRD time in one day this family's trademark rule has caught this
session — after six hits in `bundle-audit` on the exporter's runtime strings.
⚠ **The rule is not one repo's**: it is enforced independently in the product
bundle and in the documentation site, and a patch crossing between them has to
satisfy both.

## What is owed after this

⚠ `docs/status.json` is BUILD OUTPUT — `site/build.mjs` writes it — so it needs
no edit and will regenerate. Only `site/status.json` is the source.

⚠ The `!status` page that renders this entry will change wording when the site
is rebuilt. Nobody needs to hand-edit `site/content/sequence/files.md`.


---

## ⚠ RE-MEASURED 2026-09-01 — the recorded blocker was not visible

**The reason this patch has not been applied is recorded as *"that repo has a
live session on a branch"*, with uncommitted work.** Re-checked on the host,
read-only, nothing written to that checkout:

- `amalgative-support` is on branch **`claude/amalgative-docs-website-amxuvu`**;
- `git status --short` there is **EMPTY** — no uncommitted work;
- `git apply --check` on `support-scheduleInterchange-partial.patch` **passes**.

⚠⚠ **A clean tree is not proof that no session is active** — one can be between
edits, and this is exactly the kind of inference this repository has been wrong
about before. **It is evidence that the recorded reason is no longer visible, not
evidence that it is gone.**

⛔ **WHO APPLIES THIS IS STILL LUKE'S TO RULE** (`NEXT_SESSION_PROMPT.md` item 5).
Nothing was applied, and the only command run against that checkout was the
read-only `--check` above.
