# ⛔ SHELVED — the vendoring is NOT happening; the button fix went app-side

**Ruled 2026-08-30.** Patch `01` (the vendored module) is **shelved**. Patches
`02` and `03` were taken **app-side** instead, as a direct edit to Sequence's and
Redline's own `FileChooser.tsx` — see `filechooser-buttons-for-*.patch` beside
this file.

## Why, and the strongest argument against it was mine

⚠⚠ **I sold the vendoring on stopping silent forking, and then disproved my own
claim.** `chooserDrift` has been asserting byte-identity all along, in all three
repos — a test that FAILS, which is stronger than a registry that records. What
patch 01 actually buys is one source of truth instead of a hand-carry. Real, but
it costs a third sync tool, banners in three repos, drift-tolerance in three
guards and a four-repo coordination window. **Nothing breaks by not doing it.**

The button fix, by contrast, is a live visible defect in two shipped products
and needs none of that.

⚠⚠ **AND THE ORDERING LESSON THAT OUTLIVES THE DECISION** — Draft 50's, and it
is the sharpest thing in the whole exchange: **had the buttons been fixed FIRST,
the move would still have been byte-identical and there would have been no wave
2 at all.** The content-changing step was only hard because it came second. My
ordering was wrong twice — once on the wave split, once on which repos carry the
guard — and both only surfaced by executing it. *Sequence a content change
before a move, never after.*

⚠ Everything below is kept as the record of a plan that was built, verified and
not run. The patches apply and the tooling is mutation-proved; the objection was
cost, never correctness. **If anyone revives it, fix content first.**

---

# The shelved plan — vendoring `common/`

⚠ **Independently verified by Draft 50 against all three live checkouts** —
patch applies into an empty tree (7 new files, 0 modifications); `FileChooser`
matches Redline and Sequence and differs from Draft; the three dialog files are
byte-identical in all three; `sync.mjs --check` against Draft names exactly
those three and never `FileChooser`; the sync introduces **0 content change**,
banner only. **Every claim held, and they found the wave-0 gap below.**

**Patch:** `common-module-for-amalgative-support.patch` — apply in
`amalgative-support`. Creates `common/src/` (4 files, byte-identical to
Sequence's and Redline's live copies), `common/tools/sync.mjs`, `README.md`,
`TODO.md`.

## ⚠⚠ THE CORRECTION — read before quoting the rationale

I first reported these four files as shared with **"no system knowing"**. That
was wrong. `src/common/chooserDrift.test.ts` has asserted all four are
byte-identical to Redline's the whole time — a test that FAILS, which is
stronger than a registry entry that only records. I checked `shared-ui.json` and
the vendoring banners, found neither, and concluded "no system"; I never asked
whether a third mechanism existed.

**So silent forking was already prevented.** What vendoring actually buys is a
single source of truth: today a chooser fix is made in Redline and carried to
Sequence **by hand** down Draft → Redline → Sequence, and the test only says so
afterwards. Luke re-ruled on the corrected picture: land it.

## What was verified, not assumed

- Applies cleanly to `amalgative-support`; its `npm run check` exits 0 before
  and after; **reverted, 0 changes left behind**.
- Full chain driven: hub applied → `sync.mjs` into Sequence → Sequence's diff is
  **+12 lines, four 3-line banners, zero content change** → suite run → both
  trees reverted clean.
- `sync.mjs` mutation-proved four ways: a local edit is drift; a **deleted** file
  is drift rather than a skip; **Draft receives 3 files and NOT `FileChooser`**;
  an unknown app is refused.

## ⛔ The safety property that matters

**`FileChooser.tsx` is never written into Draft.** Draft's copy is 630 lines
ahead — its i18n migration, which the other two have not taken. A tool whose
purpose is keeping copies honest must not destroy the one copy that moved on.
Draft joins by reconciling upstream, not by being overwritten.

## ⚠⚠ Ordering — CORRECTED after testing, and it is the part that can go wrong

There are three patches and they must land in **two separate waves**. Running
them as one wave turns a repo red mid-landing, which I found by doing it.

### ⚠⚠ Wave 0 — THE GUARDS, and this step was MISSING until Draft 50 tested it

⛔ **THREE repos carry a `chooserDrift` guard, not two.** My ordering named
Redline's and not Draft's. **Draft's `src/ui/common/chooserDrift.test.ts`
compares RAW BYTES and its shared list holds all three `fileDialog*` files —
exactly the three Draft receives.** Draft 50 proved it rather than reasoning it:
they prepended the real banner to Draft's `fileDialogModel.ts` and ran the
suite — 14 passed before, 1 failed after.

So **whichever of Draft or Redline syncs first turns the other red, and Draft
turns ITSELF red on sync**, because its guard compares against Redline's
unbannered copy.

0. **Draft and Redline** add the banner tolerance to their own guards, FIRST.
   ✅ Sequence's is already done (`248ed0f`, four mutants). ⚠ **The other two
   must be written twice more in two idioms** — Draft's guard is vitest,
   Redline's is `node:test`. Use the marker anchor, not "three leading comment
   lines": three of these files open with their own `/**`.
   ⚠ And all four mutants, the fourth being Redline 64's: **a banner on both
   sides naming DIFFERENT sources must FAIL.** Mine passed that case until they
   asked.

### Wave 1 — the move, byte-identical

1. **`amalgative-support`** — apply `01`, push. Nothing else can start first: a
   banner naming a source that does not exist fails every app's vendor gate.
2. **Sequence, Redline and Draft** — `node common/tools/sync.mjs "<app>"`,
   commit. Draft receives the three dialog files only, never `FileChooser.tsx`.
   With wave 0 done, any order is safe.
3. **Retire the peer test** once both carry banners —
   `licensingVendorDrift.test.ts` follows the marker to the hub, which names a
   source of truth rather than asserting two peers agree.

### ⚠ Which gates actually go red in wave 1 — measured per repo by Redline 64

**Not the same number in each, and the file everyone assumes is pinned is not.**

| repo | byte-compares | breaks in wave 1 |
|---|---|---|
| **Sequence** (vs Redline) | all four | **4** |
| **Redline** (vs Draft) | the three `fileDialog*` only | **3** |

Redline does **not** byte-compare `FileChooser.tsx` — its copy and Draft's
already differ by ~630 lines (Draft's i18n migration), so that file is
length-sanity-checked instead and is exempt for an unrelated reason. Predicting
"four files everywhere" would have been wrong in the repo that has to act.

### ⚠⚠ `.btn-danger` IS NOT THE SAME THING IN BOTH REPOS — do not assume symmetry

Sequence's is a **red FILL** (`rgb(255,92,92)`, measured in the running app).
Redline's is **OUTLINED** — transparent, `--danger` text and border — and its
comment gives the reason: a red fill *"would be a second visual language for the
same idea, and would also read as the recommended action by sheer weight"*.

So the Sequence symptom — *"`Keep it` sitting beside a red `Move to Trash`,
shouting just as loudly"* — **is true here and does not transfer to Redline**,
where the destructive button is the quieter of the two by design. The mapping
`danger → btn btn-danger` is right in both; what it LOOKS like is not.

⚠⚠ **AND THE QUESTION IT RAISES FOR SEQUENCE IS NOW ANSWERED — the finding
SHRINKS rather than growing, and only measuring settled it.**

Redline 64 offered the caution *"take our question, not our conclusion"*, on the
reasoning that their weight argument applies where `.btn` is already an accent
fill and would be weaker in an app whose `.btn` is neutral. **Sequence's `.btn`
is NOT neutral** — `background: var(--accent)`, borderless, weight 600, measured
in the running app at `rgb(0,162,255)`. So their premise does not hold here and
their argument applies with FULL force, not less.

⚠ But `fileChooser.css` already records the history, and it changes the answer.
The red fill was ADDED here precisely because *"'Replace' and 'Keep it' were
both accent-filled and indistinguishable, which on a confirm about overwriting a
drawing is the one place that must not be a coin-toss."* Someone had already met
this defect and half-fixed it by making the destructive button louder.

**Patch `02` finishes it from the other end**: `Keep it` becomes `tool`, so the
pair goes from red-fill-vs-accent-fill to **red-fill-vs-neutral**. The
coin-toss is gone. Redline's case for OUTLINING the danger button is strongest
where it sits beside an affirming fill — which, after `02`, it no longer does in
this chooser.

✅ **So: no change owed to `.btn-danger`.** It is recorded here because the
reasoning is worth more than the conclusion, and because a later reader
comparing the two products will otherwise ask why they differ.

### Wave 2 — the button vocabulary

4. **`amalgative-support`** — apply `02`, push.
5. **Sequence** — sync, then apply `03` (its call site declares `tool` / `btn` /
   `btn btn-danger`). **Redline needs the equivalent** for its own vocabulary.

⛔ **WHY THE WAVES CANNOT BE MERGED.** `02` changes CONTENT, so the moment one
app syncs it and the other has not, their copies genuinely differ and the peer
test fails on a true statement. Banner-stripping cannot help — and should not.
**Retiring the peer test in wave 1 is what makes wave 2 safe**, which is only
obvious once you have watched it fail: I ran the whole chain and
`⚠⚠ FileChooser.tsx is BYTE-IDENTICAL to Redline's` went red exactly there.

### What `02` does, verified in the running app

All eighteen hardcoded `className="btn"` sites become three REQUIRED props.
⚠ Required, not defaulted to `"btn"`: a default lets a host take the component
and silently keep the defect — the failure `updater` was caught making the same
day. **Proved: with `02` applied and no mapping at the call site, `tsc` fails**
naming all three props.

Measured in Sequence before and after:

| button | before | after |
|---|---|---|
| Back / Forward | accent `rgb(0,162,255)` | neutral `rgb(28,31,38)` |
| `Open` | accent | accent — the one action the surface is for |
| `Cancel` | accent, identical to `Open` | neutral |
| `Move to Trash` | danger red | danger red |
| `Keep it` | **accent — the SAFE option shouting** | neutral |

## Owed next, deliberately not in this patch

`FileChooser`'s footer renders the accept action and `Cancel` both as plain
`btn`. In Sequence and Redline `.btn` is the accent-filled affirming button, so
**the dismissal renders exactly as affirming as the affirming action**; in Draft
`.btn` is neutral, so there the affirming action has no emphasis. One file,
opposite symptoms. The fix is the one `updater` took the same day —
`neutralButtonClass`/`affirmingButtonClass` as host-supplied props — and it is
held back so that **this** patch can be verified with `cmp`. See `common/TODO.md`.
